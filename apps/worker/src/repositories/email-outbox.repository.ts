import crypto from 'node:crypto';
import type pg from 'pg';
import type { EmailDeliveryType } from '@tracepilot/validation';

interface DeliveryLockRow {
  id: string;
  user_id: string;
  type: EmailDeliveryType;
  status: 'PENDING' | 'SENT' | 'FAILED' | 'CANCELLED';
  correlation_id: string | null;
  attempts: number;
  expires_at: Date;
  full_name: string;
  email: string;
  email_verified_at: Date | null;
  user_status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  password_hash: string;
}

export interface AlertNotificationMeta {
  severity: string;
  title: string;
  message: string;
  linkUrl: string | null;
}

export type PreparedDelivery =
  | {
      status: 'ready';
      deliveryId: string;
      userId: string;
      type: EmailDeliveryType;
      correlationId: string | null;
      to: string;
      fullName: string;
      rawToken: string | null;
      tokenHash: string | null;
      ttlMinutes: number;
      alert?: AlertNotificationMeta;
    }
  | {
      status: 'skip';
      reason: string;
    };

export interface PendingDeliveryRef {
  id: string;
  type: EmailDeliveryType;
  correlationId: string;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function generateRawToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Pure PostgreSQL outbox repository for the background worker.
 * Avoids importing Express or duplicating the Prisma Client in apps/worker.
 * Raw tokens are generated ONLY inside prepareDelivery and NEVER stored in PostgreSQL.
 */
export function createEmailOutboxRepository(pool: pg.Pool) {
  return {
    async prepareDelivery(
      deliveryId: string,
      ttls: { verificationTtlMinutes: number; resetTtlMinutes: number },
    ): Promise<PreparedDelivery> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const res = await client.query<DeliveryLockRow>(
          `
          SELECT
            d.id,
            d.user_id,
            d.type,
            d.status,
            d.correlation_id,
            d.attempts,
            d.expires_at,
            u.full_name,
            u.email,
            u.email_verified_at,
            u.status AS user_status,
            u.password_hash
          FROM email_deliveries d
          INNER JOIN users u ON u.id = d.user_id
          WHERE d.id = $1
          FOR UPDATE OF d
          `,
          [deliveryId],
        );

        const row = res.rows[0];
        if (!row) {
          await client.query('COMMIT');
          return { status: 'skip', reason: 'delivery_not_found' };
        }

        if (row.status !== 'PENDING') {
          await client.query('COMMIT');
          return { status: 'skip', reason: `status_${row.status.toLowerCase()}` };
        }

        const now = new Date();
        if (row.expires_at <= now) {
          await client.query(
            `UPDATE email_deliveries SET status = 'CANCELLED', last_error = 'Delivery request expired', updated_at = now() WHERE id = $1`,
            [deliveryId],
          );
          await client.query('COMMIT');
          return { status: 'skip', reason: 'expired' };
        }

        if (row.type === 'VERIFY_EMAIL') {
          if (row.user_status !== 'ACTIVE' || row.email_verified_at !== null) {
            await client.query(
              `UPDATE email_deliveries SET status = 'CANCELLED', last_error = 'Account not eligible for verification', updated_at = now() WHERE id = $1`,
              [deliveryId],
            );
            await client.query('COMMIT');
            return { status: 'skip', reason: 'ineligible_for_verification' };
          }

          // Cancel any older pending verification deliveries for this user (latest authoritative).
          await client.query(
            `UPDATE email_deliveries SET status = 'CANCELLED', last_error = 'Superseded by newer request', updated_at = now()
             WHERE user_id = $1 AND type = 'VERIFY_EMAIL' AND status = 'PENDING' AND id <> $2 AND created_at < (SELECT created_at FROM email_deliveries WHERE id = $2)`,
            [row.user_id, deliveryId],
          );

          // Invalidate previous unconsumed verification tokens so only this token is active.
          await client.query(
            `UPDATE email_verification_tokens SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL`,
            [row.user_id],
          );

          const rawToken = generateRawToken();
          const tokenHash = hashToken(rawToken);
          const tokenExpiry = new Date(
            Math.min(
              now.getTime() + ttls.verificationTtlMinutes * 60_000,
              row.expires_at.getTime(),
            ),
          );

          await client.query(
            `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
            [row.user_id, tokenHash, tokenExpiry],
          );

          await client.query('COMMIT');
          return {
            status: 'ready',
            deliveryId: row.id,
            userId: row.user_id,
            type: row.type,
            correlationId: row.correlation_id,
            to: row.email,
            fullName: row.full_name,
            rawToken,
            tokenHash,
            ttlMinutes: ttls.verificationTtlMinutes,
          };
        }

        if (row.type === 'RESET_PASSWORD') {
          const isLoginCapable = row.password_hash.startsWith('$argon2id$');
          if (row.user_status !== 'ACTIVE' || !isLoginCapable) {
            await client.query(
              `UPDATE email_deliveries SET status = 'CANCELLED', last_error = 'Account not eligible for reset', updated_at = now() WHERE id = $1`,
              [deliveryId],
            );
            await client.query('COMMIT');
            return { status: 'skip', reason: 'ineligible_for_reset' };
          }

          await client.query(
            `UPDATE email_deliveries SET status = 'CANCELLED', last_error = 'Superseded by newer request', updated_at = now()
             WHERE user_id = $1 AND type = 'RESET_PASSWORD' AND status = 'PENDING' AND id <> $2 AND created_at < (SELECT created_at FROM email_deliveries WHERE id = $2)`,
            [row.user_id, deliveryId],
          );

          await client.query(
            `UPDATE password_reset_tokens SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL`,
            [row.user_id],
          );

          const rawToken = generateRawToken();
          const tokenHash = hashToken(rawToken);
          const tokenExpiry = new Date(
            Math.min(now.getTime() + ttls.resetTtlMinutes * 60_000, row.expires_at.getTime()),
          );

          await client.query(
            `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
            [row.user_id, tokenHash, tokenExpiry],
          );

          await client.query('COMMIT');
          return {
            status: 'ready',
            deliveryId: row.id,
            userId: row.user_id,
            type: row.type,
            correlationId: row.correlation_id,
            to: row.email,
            fullName: row.full_name,
            rawToken,
            tokenHash,
            ttlMinutes: ttls.resetTtlMinutes,
          };
        }

        if (row.type === 'ALERT_NOTIFICATION') {
          const alertRes = await client.query<{
            severity: string;
            title: string;
            message: string;
            link_url: string | null;
          }>(
            `SELECT severity, title, message, link_url FROM notifications WHERE email_delivery_id = $1 LIMIT 1`,
            [row.id],
          );
          const alertRow = alertRes.rows[0];
          if (!alertRow) {
            await client.query(
              `UPDATE email_deliveries SET status = 'CANCELLED', last_error = 'Linked notification missing', updated_at = now() WHERE id = $1`,
              [deliveryId],
            );
            await client.query('COMMIT');
            return { status: 'skip', reason: 'alert_notification_missing' };
          }
          await client.query('COMMIT');
          return {
            status: 'ready',
            deliveryId: row.id,
            userId: row.user_id,
            type: row.type,
            correlationId: row.correlation_id,
            to: row.email,
            fullName: row.full_name,
            rawToken: null,
            tokenHash: null,
            ttlMinutes: 0,
            alert: {
              severity: alertRow.severity,
              title: alertRow.title,
              message: alertRow.message,
              linkUrl: alertRow.link_url,
            },
          };
        }

        // PASSWORD_CHANGED notification (carries no token)
        await client.query('COMMIT');
        return {
          status: 'ready',
          deliveryId: row.id,
          userId: row.user_id,
          type: row.type,
          correlationId: row.correlation_id,
          to: row.email,
          fullName: row.full_name,
          rawToken: null,
          tokenHash: null,
          ttlMinutes: 0,
        };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async markDeliverySent(params: {
      deliveryId: string;
      userId: string;
      type: EmailDeliveryType;
      correlationId: string | null;
    }): Promise<void> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `UPDATE email_deliveries
           SET status = 'SENT', sent_at = now(), attempts = attempts + 1, last_error = NULL, updated_at = now()
           WHERE id = $1`,
          [params.deliveryId],
        );

        if (params.type === 'PASSWORD_CHANGED') {
          await client.query(
            `INSERT INTO audit_logs (workspace_id, actor_user_id, action, resource_type, resource_id, correlation_id, metadata)
             VALUES (NULL, $1, 'AUTH_PASSWORD_CHANGED_NOTIFICATION', 'email_delivery', $2, $3, $4::jsonb)`,
            [
              params.userId,
              params.deliveryId,
              params.correlationId,
              JSON.stringify({ delivered: true }),
            ],
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async markDeliveryFailed(params: {
      deliveryId: string;
      userId: string;
      type: EmailDeliveryType;
      correlationId: string | null;
      tokenHashToInvalidate: string | null;
      isFinalAttempt: boolean;
      errorMessage: string;
    }): Promise<void> {
      const safeError = params.errorMessage.slice(0, 480);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Invalidate unsent token created for this failed attempt so retries never leave stale active tokens.
        if (params.tokenHashToInvalidate) {
          if (params.type === 'VERIFY_EMAIL') {
            await client.query(
              `UPDATE email_verification_tokens SET consumed_at = now() WHERE token_hash = $1 AND consumed_at IS NULL`,
              [params.tokenHashToInvalidate],
            );
          } else if (params.type === 'RESET_PASSWORD') {
            await client.query(
              `UPDATE password_reset_tokens SET consumed_at = now() WHERE token_hash = $1 AND consumed_at IS NULL`,
              [params.tokenHashToInvalidate],
            );
          }
        }

        await client.query(
          `UPDATE email_deliveries
           SET status = $2::email_delivery_status,
               attempts = attempts + 1,
               last_error = $3,
               updated_at = now()
           WHERE id = $1 AND status = 'PENDING'`,
          [params.deliveryId, params.isFinalAttempt ? 'FAILED' : 'PENDING', safeError],
        );

        await client.query(
          `INSERT INTO audit_logs (workspace_id, actor_user_id, action, resource_type, resource_id, correlation_id, metadata)
           VALUES (NULL, $1, 'EMAIL_DELIVERY_FAILED', 'email_delivery', $2, $3, $4::jsonb)`,
          [
            params.userId,
            params.deliveryId,
            params.correlationId,
            JSON.stringify({ type: params.type, finalAttempt: params.isFinalAttempt }),
          ],
        );

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async findPendingDeliveries(limit = 25, minAgeSeconds = 3): Promise<PendingDeliveryRef[]> {
      const res = await pool.query<{
        id: string;
        type: EmailDeliveryType;
        correlation_id: string | null;
      }>(
        `SELECT id, type, correlation_id
         FROM email_deliveries
         WHERE status = 'PENDING'
           AND expires_at > now()
           AND created_at <= now() - ($2 || ' seconds')::interval
         ORDER BY created_at ASC
         LIMIT $1`,
        [limit, String(minAgeSeconds)],
      );

      return res.rows.map((r) => ({
        id: r.id,
        type: r.type,
        correlationId: r.correlation_id ?? r.id,
      }));
    },
  };
}

export type EmailOutboxRepository = ReturnType<typeof createEmailOutboxRepository>;
