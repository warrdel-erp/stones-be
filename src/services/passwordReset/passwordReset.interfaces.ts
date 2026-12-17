import { Transaction } from "sequelize";
import {
  EmailDeliveryStatus,
  PasswordResetTokenAttributes,
  PasswordResetTokenCreationAttributes,
} from "../../models/passwordResetToken.model";
import { AuditEventContext, AuditEventOptions } from "../../utils/withAuditEvent";

export const PASSWORD_RESET_TOKEN_PURPOSE = "PASSWORD_RESET" as const;

export const TOKEN_REVOCATION_REASONS = {
  SUPERSEDED_BY_NEW_REQUEST: "SUPERSEDED_BY_NEW_REQUEST",
  EMAIL_DELIVERY_FAILED: "EMAIL_DELIVERY_FAILED",
  PASSWORD_ALREADY_CHANGED: "PASSWORD_ALREADY_CHANGED",
  PASSWORD_RESET_COMPLETED: "PASSWORD_RESET_COMPLETED",
  SECURITY_REVOCATION: "SECURITY_REVOCATION",
} as const;

export type TokenRevocationReason =
  (typeof TOKEN_REVOCATION_REASONS)[keyof typeof TOKEN_REVOCATION_REASONS];

export interface RequestForensics {
  ipAddress?: string | null;
  forwardedFor?: string | null;
  userAgent?: string | null;
  origin?: string | null;
  referer?: string | null;
  acceptLanguage?: string | null;
  requestId?: string | null;
}

export interface ResolvedAccount {
  accountId: number;
  email: string;
  passwordHash: string;
  accountType: "user" | "client";
  userId: number | null;
  clientId: number | null;
  companyId: number | null;
  displayName: string;
}

export interface GeneratedResetToken {
  rawToken: string;
  jti: string;
  tokenHash: string;
  expiresAt: Date;
  expiresInMinutes: number;
}

export interface DecodedResetTokenPayload {
  jti: string;
  sub: string;
  accountId: number;
  userId: number | null;
  clientId: number | null;
  purpose: typeof PASSWORD_RESET_TOKEN_PURPOSE;
  iat?: number;
  exp?: number;
}

/**
 * ISP / DIP contract for password reset token generation, hashing, and verification.
 */
export interface IPasswordResetTokenProvider {
  generate(account: ResolvedAccount): GeneratedResetToken;
  decodeUnverified(rawToken: string): DecodedResetTokenPayload | null;
  verify(rawToken: string, currentPasswordHash: string): DecodedResetTokenPayload;
  hashToken(rawToken: string): string;
  constantTimeHashEquals(hashA: string, hashB: string): boolean;
  getExpiryMinutes(): number;
}

/**
 * ISP / DIP contract for password hashing and verification.
 */
export interface IPasswordHasher {
  hash(plainPassword: string): Promise<string>;
  compare(plainPassword: string, hashedPassword: string): Promise<boolean>;
}

/**
 * ISP / DIP contract for password reset token tracking persistence.
 */
export interface IPasswordResetTokenRepository {
  create(
    data: PasswordResetTokenCreationAttributes,
    transaction?: Transaction
  ): Promise<PasswordResetTokenAttributes>;

  findByJti(
    jti: string,
    options?: { transaction?: Transaction; lock?: boolean }
  ): Promise<PasswordResetTokenAttributes | null>;

  findByTokenHash(
    tokenHash: string,
    options?: { transaction?: Transaction; lock?: boolean }
  ): Promise<PasswordResetTokenAttributes | null>;

  revokeActiveByAccountId(
    accountId: number,
    reason: string,
    excludeId?: number,
    transaction?: Transaction
  ): Promise<number>;

  countRecentByAccountId(
    accountId: number,
    since: Date,
    transaction?: Transaction
  ): Promise<number>;

  markAsUsed(
    id: number,
    metadata: {
      usedAt: Date;
      usedIpAddress?: string | null;
      usedUserAgent?: string | null;
    },
    transaction?: Transaction
  ): Promise<PasswordResetTokenAttributes | null>;

  markAsRevoked(
    id: number,
    reason: string,
    transaction?: Transaction
  ): Promise<PasswordResetTokenAttributes | null>;

  markAsExpired(
    id: number,
    transaction?: Transaction
  ): Promise<PasswordResetTokenAttributes | null>;

  updateEmailDeliveryStatus(
    id: number,
    data: {
      emailDeliveryStatus: EmailDeliveryStatus;
      emailMessageId?: string | null;
      emailError?: string | null;
    },
    transaction?: Transaction
  ): Promise<PasswordResetTokenAttributes | null>;

  incrementAttemptCount(
    id: number,
    transaction?: Transaction
  ): Promise<number>;
}

/**
 * ISP / DIP contract for account lookup and credential updates.
 */
export interface IAccountLookupRepository {
  findByEmail(email: string): Promise<ResolvedAccount | null>;
  findById(accountId: number): Promise<ResolvedAccount | null>;
  updatePassword(
    accountId: number,
    hashedPassword: string,
    transaction?: Transaction
  ): Promise<void>;
}

/**
 * ISP / DIP contract for writing structured security telemetry to events & event_logs.
 */
export interface IPasswordResetAuditLogger {
  runAuditedOperation<T>(
    options: AuditEventOptions,
    callback: (ctx: AuditEventContext) => Promise<T>
  ): Promise<T>;

  updateEventContext(
    eventId: number,
    updates: {
      userId?: number | null;
      clientId?: number | null;
      companyId?: number | null;
      status?: "PENDING" | "SUCCESS" | "FAILED";
      errorMessage?: string | null;
      metadata?: Record<string, any>;
    },
    transaction?: Transaction
  ): Promise<void>;

  recordEventLog(data: {
    eventId: number;
    action: "CREATE" | "UPDATE" | "DELETE";
    entity: string;
    entityId: string;
    oldData?: any;
    newData?: any;
    diff?: any;
    transaction?: Transaction;
  }): Promise<void>;
}

export interface ForgotPasswordResult {
  message: string;
}

export interface VerifyResetTokenResult {
  valid: boolean;
  email: string;
  expiresAt: Date;
}

export interface ResetPasswordResult {
  message: string;
}

export interface IPasswordResetService {
  requestPasswordReset(
    rawEmail: string,
    forensics: RequestForensics
  ): Promise<ForgotPasswordResult>;
  verifyResetToken(
    rawToken: string,
    forensics: RequestForensics
  ): Promise<VerifyResetTokenResult>;
  resetPassword(
    rawToken: string,
    newPassword: string,
    forensics: RequestForensics
  ): Promise<ResetPasswordResult>;
}
