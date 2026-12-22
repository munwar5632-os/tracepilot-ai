import type pg from 'pg';
import type {
  CheckFailureCategory,
  CheckOutcome,
  HealthStateTransition,
  HttpProbeMethod,
  ServiceStatus,
} from '@tracepilot/monitoring';
import type { ClaimedDueService, ExecutableServiceRecord } from './monitoring.types.js';

export interface PersistScheduledCheckInput {
  service: ExecutableServiceRecord;
  executionId: string;
  configurationVersion: number;
  scheduledAt: Date;
  startedAt: Date;
  completedAt: Date;
  latencyMs: number;
  httpStatusCode: number | null;
  outcome: CheckOutcome;
  failureCategory: CheckFailureCategory | null;
  safeErrorMessage: string | null;
  computeTransition: (fresh: {
    currentStatus: ServiceStatus;
    consecutiveFailures: number;
    consecutiveSuccesses: number;
    failureThreshold: number;
    recoveryThreshold: number;
  }) => HealthStateTransition;
}

export interface PersistScheduledCheckOutput {
  inserted: boolean;
  transitionApplied: boolean;
  nextServiceStatus: ServiceStatus | null;
}

export function createMonitoringRepository(pool: pg.Pool) {
  return {
    /**
     * Atomically claims a bounded batch of due, active services with FOR UPDATE SKIP LOCKED.
     * Holds a short DB lease ONLY during enqueueing — never during HTTP network I/O.
     */
    async claimDueServices(
      now: Date,
      batchSize: number,
      leaseMs: number,
    ): Promise<ClaimedDueService[]> {
      const leaseUntil = new Date(now.getTime() + leaseMs);
      const { rows } = await pool.query<{
        id: string;
        workspace_id: string;
        project_id: string;
        environment_id: string;
        configuration_version: number;
        check_interval_seconds: number;
        next_check_at: Date | null;
      }>(
        `WITH due AS (
           SELECT ms.id
           FROM monitored_services ms
           INNER JOIN projects p ON p.id = ms.project_id AND p.workspace_id = ms.workspace_id
           INNER JOIN workspaces w ON w.id = ms.workspace_id
           WHERE ms.is_enabled = true
             AND ms.archived_at IS NULL
             AND p.archived_at IS NULL
             AND w.archived_at IS NULL
             AND (ms.next_check_at IS NULL OR ms.next_check_at <= $1)
             AND (ms.scheduling_lease_until IS NULL OR ms.scheduling_lease_until <= $1)
           ORDER BY ms.next_check_at ASC NULLS FIRST, ms.id ASC
           LIMIT $2
           FOR UPDATE OF ms SKIP LOCKED
         )
         UPDATE monitored_services ms
         SET scheduling_lease_until = $3
         FROM due
         WHERE ms.id = due.id
         RETURNING
           ms.id,
           ms.workspace_id,
           ms.project_id,
           ms.environment_id,
           ms.configuration_version,
           ms.check_interval_seconds,
           ms.next_check_at`,
        [now, batchSize, leaseUntil],
      );

      return rows.map((row) => ({
        id: row.id,
        workspaceId: row.workspace_id,
        projectId: row.project_id,
        environmentId: row.environment_id,
        configurationVersion: row.configuration_version,
        checkIntervalSeconds: row.check_interval_seconds,
        nextCheckAt: row.next_check_at,
      }));
    },

    /**
     * Advances next_check_at & clears lease ONLY if configuration_version has not changed.
     */
    async markServiceDispatched(params: {
      serviceId: string;
      configurationVersion: number;
      scheduledAt: Date;
      nextCheckAt: Date;
    }): Promise<boolean> {
      const result = await pool.query(
        `UPDATE monitored_services
         SET last_scheduled_at = $3,
             next_check_at = $4,
             scheduling_lease_until = NULL
         WHERE id = $1
           AND configuration_version = $2
           AND is_enabled = true
           AND archived_at IS NULL`,
        [params.serviceId, params.configurationVersion, params.scheduledAt, params.nextCheckAt],
      );
      return (result.rowCount ?? 0) > 0;
    },

    async releaseServiceLease(serviceId: string): Promise<void> {
      await pool.query(
        `UPDATE monitored_services
         SET scheduling_lease_until = NULL
         WHERE id = $1`,
        [serviceId],
      );
    },

    async findServiceForExecution(serviceId: string): Promise<ExecutableServiceRecord | null> {
      const { rows } = await pool.query<{
        id: string;
        workspace_id: string;
        project_id: string;
        environment_id: string;
        target_url: string;
        http_method: HttpProbeMethod;
        expected_status_code: number;
        check_interval_seconds: number;
        timeout_ms: number;
        failure_threshold: number;
        recovery_threshold: number;
        configuration_version: number;
        is_enabled: boolean;
        current_status: ServiceStatus;
        consecutive_failures: number;
        consecutive_successes: number;
        archived_at: Date | null;
        project_archived_at: Date | null;
        workspace_archived_at: Date | null;
      }>(
        `SELECT
           ms.id,
           ms.workspace_id,
           ms.project_id,
           ms.environment_id,
           ms.target_url,
           ms.http_method,
           ms.expected_status_code,
           ms.check_interval_seconds,
           ms.timeout_ms,
           ms.failure_threshold,
           ms.recovery_threshold,
           ms.configuration_version,
           ms.is_enabled,
           ms.current_status,
           ms.consecutive_failures,
           ms.consecutive_successes,
           ms.archived_at,
           p.archived_at AS project_archived_at,
           w.archived_at AS workspace_archived_at
         FROM monitored_services ms
         INNER JOIN projects p ON p.id = ms.project_id AND p.workspace_id = ms.workspace_id
         INNER JOIN workspaces w ON w.id = ms.workspace_id
         WHERE ms.id = $1`,
        [serviceId],
      );

      const row = rows[0];
      if (!row) return null;

      return {
        id: row.id,
        workspaceId: row.workspace_id,
        projectId: row.project_id,
        environmentId: row.environment_id,
        targetUrl: row.target_url,
        httpMethod: row.http_method,
        expectedStatusCode: row.expected_status_code,
        checkIntervalSeconds: row.check_interval_seconds,
        timeoutMs: row.timeout_ms,
        failureThreshold: row.failure_threshold,
        recoveryThreshold: row.recovery_threshold,
        configurationVersion: row.configuration_version,
        isEnabled: row.is_enabled,
        currentStatus: row.current_status,
        consecutiveFailures: row.consecutive_failures,
        consecutiveSuccesses: row.consecutive_successes,
        archivedAt: row.archived_at,
        projectArchivedAt: row.project_archived_at,
        workspaceArchivedAt: row.workspace_archived_at,
      };
    },

    async hasExecutionId(executionId: string): Promise<boolean> {
      const { rows } = await pool.query(`SELECT 1 FROM health_checks WHERE execution_id = $1`, [
        executionId,
      ]);
      return rows.length > 0;
    },

    /**
     * Atomically inserts the scheduled health check (deduped on execution_id) and updates
     * service health state if and only if the check was newly inserted AND the service is
     * still active at the exact matching configurationVersion.
     */
    async persistScheduledCheckAndTransition(
      input: PersistScheduledCheckInput,
    ): Promise<PersistScheduledCheckOutput> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const insertRes = await client.query<{ id: string }>(
          `INSERT INTO health_checks (
             workspace_id,
             project_id,
             environment_id,
             service_id,
             configuration_version,
             execution_id,
             trigger_type,
             scheduled_at,
             started_at,
             completed_at,
             latency_ms,
             http_status_code,
             outcome,
             failure_category,
             safe_error_message
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'SCHEDULED', $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (execution_id) DO NOTHING
           RETURNING id`,
          [
            input.service.workspaceId,
            input.service.projectId,
            input.service.environmentId,
            input.service.id,
            input.configurationVersion,
            input.executionId,
            input.scheduledAt,
            input.startedAt,
            input.completedAt,
            input.latencyMs,
            input.httpStatusCode,
            input.outcome,
            input.failureCategory,
            input.safeErrorMessage,
          ],
        );

        if ((insertRes.rowCount ?? 0) === 0) {
          await client.query('COMMIT');
          return { inserted: false, transitionApplied: false, nextServiceStatus: null };
        }

        const freshRes = await client.query<{
          is_enabled: boolean;
          archived_at: Date | null;
          configuration_version: number;
          current_status: ServiceStatus;
          consecutive_failures: number;
          consecutive_successes: number;
          failure_threshold: number;
          recovery_threshold: number;
        }>(
          `SELECT
             is_enabled,
             archived_at,
             configuration_version,
             current_status,
             consecutive_failures,
             consecutive_successes,
             failure_threshold,
             recovery_threshold
           FROM monitored_services
           WHERE id = $1
           FOR UPDATE`,
          [input.service.id],
        );

        const fresh = freshRes.rows[0];
        if (
          !fresh ||
          !fresh.is_enabled ||
          fresh.archived_at !== null ||
          fresh.configuration_version !== input.configurationVersion
        ) {
          await client.query('COMMIT');
          return {
            inserted: true,
            transitionApplied: false,
            nextServiceStatus: fresh?.current_status ?? null,
          };
        }

        const transition = input.computeTransition({
          currentStatus: fresh.current_status,
          consecutiveFailures: fresh.consecutive_failures,
          consecutiveSuccesses: fresh.consecutive_successes,
          failureThreshold: fresh.failure_threshold,
          recoveryThreshold: fresh.recovery_threshold,
        });

        if (!transition.applied) {
          await client.query('COMMIT');
          return {
            inserted: true,
            transitionApplied: false,
            nextServiceStatus: fresh.current_status,
          };
        }

        await client.query(
          `UPDATE monitored_services
           SET current_status = $2,
               consecutive_failures = $3,
               consecutive_successes = $4,
               last_checked_at = $5,
               last_scheduled_check_at = $5,
               last_latency_ms = $6,
               last_successful_at = CASE WHEN $7 THEN $5 ELSE last_successful_at END,
               last_failed_at = CASE WHEN $8 THEN $5 ELSE last_failed_at END
           WHERE id = $1
             AND configuration_version = $9
             AND is_enabled = true
             AND archived_at IS NULL`,
          [
            input.service.id,
            transition.nextStatus,
            transition.consecutiveFailures,
            transition.consecutiveSuccesses,
            input.completedAt,
            input.latencyMs,
            transition.updateLastSuccessfulAt,
            transition.updateLastFailedAt,
            input.configurationVersion,
          ],
        );

        await client.query('COMMIT');
        return {
          inserted: true,
          transitionApplied: true,
          nextServiceStatus: transition.nextStatus,
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    /**
     * Deletes at most `batchSize` expired health_checks rows in a single small statement.
     * Never deletes services, monitoring windows, environments, projects, workspaces, or users.
     */
    async deleteExpiredHealthChecks(cutoff: Date, batchSize: number): Promise<number> {
      const result = await pool.query(
        `DELETE FROM health_checks
         WHERE id IN (
           SELECT id
           FROM health_checks
           WHERE started_at < $1
           ORDER BY started_at ASC
           LIMIT $2
         )`,
        [cutoff, batchSize],
      );
      return result.rowCount ?? 0;
    },

    /**
     * Deletes at most `batchSize` expired log_entries rows in a single small statement.
     * Never deletes audit logs, services, environments, projects, workspaces, or users.
     */
    async deleteExpiredLogEntries(cutoff: Date, batchSize: number): Promise<number> {
      const result = await pool.query(
        `DELETE FROM log_entries
         WHERE id IN (
           SELECT id
           FROM log_entries
           WHERE ingested_at < $1
           ORDER BY ingested_at ASC
           LIMIT $2
         )`,
        [cutoff, batchSize],
      );
      return result.rowCount ?? 0;
    },

    /**
     * Deletes at most `batchSize` expired service_metric_intervals rows in a single small statement.
     * Never deletes audit logs, services, environments, projects, workspaces, or users.
     */
    async deleteExpiredMetricIntervals(cutoff: Date, batchSize: number): Promise<number> {
      const result = await pool.query(
        `DELETE FROM service_metric_intervals
         WHERE id IN (
           SELECT id
           FROM service_metric_intervals
           WHERE ingested_at < $1
           ORDER BY ingested_at ASC
           LIMIT $2
         )`,
        [cutoff, batchSize],
      );
      return result.rowCount ?? 0;
    },
  };
}

export type MonitoringRepository = ReturnType<typeof createMonitoringRepository>;
