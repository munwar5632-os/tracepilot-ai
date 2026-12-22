import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const emailSchema = z
  .string({ required_error: 'Email is required.' })
  .trim()
  .min(3, 'Email is required.')
  .max(254, 'Email must be at most 254 characters.')
  .email('Please provide a valid email address.');

export const registerRequestSchema = z
  .object({
    fullName: z
      .string({ required_error: 'Full name is required.' })
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(100, 'Full name must be at most 100 characters.'),
    email: emailSchema,
    // Do NOT trim, lowercase, or enforce arbitrary character composition rules.
    password: z
      .string({ required_error: 'Password is required.' })
      .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
      .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`),
  })
  .strict();

export const loginRequestSchema = z
  .object({
    email: emailSchema,
    // Keep login validation generic (non-empty + reasonable cap) so policy isn't leaked.
    password: z
      .string({ required_error: 'Password is required.' })
      .min(1, 'Password is required.')
      .max(PASSWORD_MAX_LENGTH, 'Invalid credentials format.'),
  })
  .strict();

export const sessionIdParamSchema = z.object({
  sessionId: z.string().uuid('Invalid session identifier.'),
});

export const verifyEmailRequestSchema = z
  .object({
    token: z
      .string({ required_error: 'Verification token is required.' })
      .min(1, 'Verification token is required.')
      .max(256, 'Invalid verification token format.'),
  })
  .strict();

export const resendVerificationRequestSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const forgotPasswordRequestSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const resetPasswordRequestSchema = z
  .object({
    token: z
      .string({ required_error: 'Reset token is required.' })
      .min(1, 'Reset token is required.')
      .max(256, 'Invalid reset token format.'),
    newPassword: z
      .string({ required_error: 'New password is required.' })
      .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
      .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`),
  })
  .strict();

export type RegisterRequestBody = z.infer<typeof registerRequestSchema>;
export type LoginRequestBody = z.infer<typeof loginRequestSchema>;
export type SessionIdParams = z.infer<typeof sessionIdParamSchema>;
export type VerifyEmailRequestBody = z.infer<typeof verifyEmailRequestSchema>;
export type ResendVerificationRequestBody = z.infer<typeof resendVerificationRequestSchema>;
export type ForgotPasswordRequestBody = z.infer<typeof forgotPasswordRequestSchema>;
export type ResetPasswordRequestBody = z.infer<typeof resetPasswordRequestSchema>;
