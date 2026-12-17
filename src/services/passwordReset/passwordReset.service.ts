import { Transaction } from "sequelize";
import { AUDIT_EVENTS, EVENT_ACTION, EVENT_STATUS } from "../../constants/auditEvents";
import { AppError } from "../../helper/appError";
import {
  EMAIL_DELIVERY_STATUS,
  PASSWORD_RESET_TOKEN_STATUS,
  PasswordResetTokenAttributes,
} from "../../models/passwordResetToken.model";
import { IEmailService, IEmailTemplate } from "../email/email.interfaces";
import { PasswordResetEmailPayload } from "../email/templates/passwordResetEmail.template";
import {
  ForgotPasswordResult,
  IAccountLookupRepository,
  IPasswordHasher,
  IPasswordResetAuditLogger,
  IPasswordResetService,
  IPasswordResetTokenProvider,
  IPasswordResetTokenRepository,
  RequestForensics,
  ResetPasswordResult,
  ResolvedAccount,
  TOKEN_REVOCATION_REASONS,
  VerifyResetTokenResult,
} from "./passwordReset.interfaces";

const GENERIC_FORGOT_PASSWORD_MESSAGE =
  "If an account exists for this email address, a password reset link has been sent.";

const DEFAULT_MAX_REQUESTS_PER_HOUR = 5;

interface DeferredFailureAudit {
  eventId: number;
  record: PasswordResetTokenAttributes | null;
  failureReason: string;
  markExpired?: boolean;
  markRevokedReason?: string;
  incrementAttempt?: boolean;
  extra: Record<string, any>;
}

export interface PasswordResetServiceDependencies {
  accountRepository: IAccountLookupRepository;
  tokenRepository: IPasswordResetTokenRepository;
  tokenProvider: IPasswordResetTokenProvider;
  passwordHasher: IPasswordHasher;
  emailService: IEmailService;
  emailTemplate: IEmailTemplate<PasswordResetEmailPayload>;
  auditLogger: IPasswordResetAuditLogger;
  frontendBaseUrl?: string;
  maxRequestsPerHour?: number;
}

const maskEmail = (email: string): string => {
  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) return "***";
  if (localPart.length <= 2) {
    return `${localPart[0] ?? "*"}***@${domain}`;
  }
  return `${localPart.slice(0, 2)}***@${domain}`;
};

/**
 * Functional SOLID factory orchestrating Forgot Password, Verify Reset Token, and Reset Password.
 *
 * - SRP: Orchestrates domain rules only; delegates crypto, hashing, persistence, email, and auditing.
 * - DIP: Depends solely on injected interfaces via closure (no `class` or `this`).
 * - OCP / LSP: Any concrete provider can be swapped without modifying this factory.
 */
export const createPasswordResetService = (
  deps: PasswordResetServiceDependencies
): IPasswordResetService => {
  const {
    accountRepository,
    tokenRepository,
    tokenProvider,
    passwordHasher,
    emailService,
    emailTemplate,
    auditLogger,
  } = deps;

  const frontendBaseUrl = (
    deps.frontendBaseUrl ||
    process.env.FRONTEND_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  const maxRequestsPerHour =
    deps.maxRequestsPerHour ?? DEFAULT_MAX_REQUESTS_PER_HOUR;

  // Always use server-configured FRONTEND_URL to prevent Host/Origin password-reset poisoning.
  const buildResetUrl = (rawToken: string): string =>
    `${frontendBaseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

  /**
   * Flushes failure-side tracking and audit log updates strictly AFTER the business
   * transaction has rolled back and released all InnoDB row/FK locks.
   */
  const flushDeferredFailure = async (failure: DeferredFailureAudit): Promise<void> => {
    const {
      eventId,
      record,
      failureReason,
      markExpired,
      markRevokedReason,
      incrementAttempt,
      extra,
    } = failure;

    if (record) {
      if (markExpired && record.status === PASSWORD_RESET_TOKEN_STATUS.ACTIVE) {
        await tokenRepository.markAsExpired(record.id);
      }
      if (markRevokedReason && record.status === PASSWORD_RESET_TOKEN_STATUS.ACTIVE) {
        await tokenRepository.markAsRevoked(record.id, markRevokedReason);
      }
      if (incrementAttempt) {
        await tokenRepository.incrementAttemptCount(record.id);
      }
    }

    await auditLogger.updateEventContext(eventId, {
      userId: record?.userId ?? null,
      clientId: record?.clientId ?? null,
      companyId: record?.companyId ?? null,
      metadata: {
        tokenRecordId: record?.id ?? null,
        jti: record?.jti ?? extra.jti ?? null,
        accountId: record?.accountId ?? null,
        email: record?.email ?? null,
        tokenStatusAtCheck: record?.status ?? "UNKNOWN",
        outcome: "FAILED",
        failureReason,
        ...extra,
      },
    });

    await auditLogger.recordEventLog({
      eventId,
      action: EVENT_ACTION.UPDATE,
      entity: "PasswordResetToken",
      entityId: record ? String(record.id) : "unknown",
      newData: {
        jti: record?.jti ?? extra.jti ?? null,
        accountId: record?.accountId ?? null,
        email: record?.email ?? null,
        status: record?.status ?? "UNKNOWN",
        failureReason,
        ...extra,
      },
    });
  };

  /**
   * Shared internal helper to validate a reset token against DB tracking state & JWT signature.
   * Registers any failure audit data in `onFailure` so it executes after transaction rollback
   * (avoiding InnoDB lock wait timeouts while ensuring every invalid attempt is recorded).
   */
  const validateTokenRecord = async (params: {
    rawToken: string;
    eventId: number;
    forensics: RequestForensics;
    lockRow?: boolean;
    transaction?: Transaction;
    onFailure: (failure: DeferredFailureAudit) => void;
  }): Promise<{ record: PasswordResetTokenAttributes; account: ResolvedAccount }> => {
    const { rawToken, eventId, forensics, lockRow, transaction, onFailure } = params;
    const incomingHash = tokenProvider.hashToken(rawToken);
    const decodedUnverified = tokenProvider.decodeUnverified(rawToken);

    const record = decodedUnverified?.jti
      ? await tokenRepository.findByJti(decodedUnverified.jti, {
          transaction,
          lock: lockRow,
        })
      : await tokenRepository.findByTokenHash(incomingHash, {
          transaction,
          lock: lockRow,
        });

    if (!record) {
      onFailure({
        eventId,
        record: null,
        failureReason: "TOKEN_NOT_FOUND",
        extra: { jti: decodedUnverified?.jti ?? null, forensics },
      });
      throw new AppError("Invalid or expired password reset link.", 400);
    }

    // Constant-time hash verification against stored SHA-256 hash
    if (!tokenProvider.constantTimeHashEquals(record.tokenHash, incomingHash)) {
      onFailure({
        eventId,
        record,
        failureReason: "TOKEN_HASH_MISMATCH",
        incrementAttempt: true,
        extra: { forensics },
      });
      throw new AppError("Invalid password reset link.", 400);
    }

    if (record.status === PASSWORD_RESET_TOKEN_STATUS.USED) {
      onFailure({
        eventId,
        record,
        failureReason: "TOKEN_ALREADY_USED",
        incrementAttempt: true,
        extra: { usedAt: record.usedAt, forensics },
      });
      throw new AppError(
        "This password reset link has already been used. Please request a new one.",
        400
      );
    }

    if (record.status === PASSWORD_RESET_TOKEN_STATUS.REVOKED) {
      onFailure({
        eventId,
        record,
        failureReason: "TOKEN_REVOKED",
        incrementAttempt: true,
        extra: {
          revokedAt: record.revokedAt,
          revokedReason: record.revokedReason,
          forensics,
        },
      });
      throw new AppError(
        "This password reset link is no longer valid. Please request a new one.",
        400
      );
    }

    const now = new Date();
    if (
      record.status === PASSWORD_RESET_TOKEN_STATUS.EXPIRED ||
      new Date(record.expiresAt).getTime() <= now.getTime()
    ) {
      onFailure({
        eventId,
        record,
        failureReason: "TOKEN_EXPIRED",
        markExpired: true,
        incrementAttempt: true,
        extra: { expiresAt: record.expiresAt, forensics },
      });
      throw new AppError(
        "This password reset link has expired. Please request a new one.",
        400
      );
    }

    const account = await accountRepository.findById(record.accountId);
    if (!account) {
      onFailure({
        eventId,
        record,
        failureReason: "ACCOUNT_NOT_FOUND",
        incrementAttempt: true,
        extra: { forensics },
      });
      throw new AppError("Invalid or expired password reset link.", 400);
    }

    // Cryptographically verify JWT signature (bound to current password hash) & claims
    try {
      const verified = tokenProvider.verify(rawToken, account.passwordHash);
      if (verified.jti !== record.jti || verified.accountId !== record.accountId) {
        throw new Error("Token claims do not match tracking record");
      }
    } catch (verifyErr: any) {
      const isExpiredError = verifyErr?.name === "TokenExpiredError";
      onFailure({
        eventId,
        record,
        failureReason: isExpiredError ? "JWT_EXPIRED" : "JWT_SIGNATURE_INVALID",
        markExpired: isExpiredError,
        markRevokedReason: isExpiredError
          ? undefined
          : TOKEN_REVOCATION_REASONS.PASSWORD_ALREADY_CHANGED,
        incrementAttempt: true,
        extra: { jwtError: verifyErr?.message, forensics },
      });
      throw new AppError(
        isExpiredError
          ? "This password reset link has expired. Please request a new one."
          : "This password reset link is no longer valid. Please request a new one.",
        400
      );
    }

    await auditLogger.updateEventContext(
      eventId,
      {
        userId: record.userId ?? null,
        clientId: record.clientId ?? null,
        companyId: record.companyId ?? null,
        metadata: {
          tokenRecordId: record.id,
          jti: record.jti,
          accountId: record.accountId,
          email: record.email,
          tokenStatusAtCheck: record.status,
        },
      },
      transaction
    );

    return { record, account };
  };

  /**
   * Step 1: Request a password reset email.
   * Always returns a generic 200 response for non-existent / throttled accounts to prevent enumeration.
   */
  const requestPasswordReset = async (
    rawEmail: string,
    forensics: RequestForensics
  ): Promise<ForgotPasswordResult> => {
    const normalizedEmail = rawEmail.trim().toLowerCase();
    const requestedAt = new Date();

    const account = await accountRepository.findByEmail(normalizedEmail);

    let dispatchContext: {
      eventId: number;
      tokenRecordId: number;
      jti: string;
      rawToken: string;
      expiresAt: Date;
      expiresInMinutes: number;
      account: ResolvedAccount;
    } | null = null;

    await auditLogger.runAuditedOperation(
      {
        eventType: AUDIT_EVENTS.PASSWORD_RESET_REQUESTED,
        userId: account?.userId ?? null,
        clientId: account?.clientId ?? null,
        companyId: account?.companyId ?? null,
        metadata: {
          email: normalizedEmail,
          accountFound: Boolean(account),
          accountId: account?.accountId ?? null,
          accountType: account?.accountType ?? "unknown",
          forensics,
          requestedAt: requestedAt.toISOString(),
        },
      },
      async ({ transaction, eventId }) => {
        if (!account) {
          await auditLogger.recordEventLog({
            eventId,
            action: EVENT_ACTION.CREATE,
            entity: "PasswordResetRequest",
            entityId: normalizedEmail,
            newData: {
              email: normalizedEmail,
              accountFound: false,
              outcome: "ACCOUNT_NOT_FOUND_SILENT_OK",
              forensics,
            },
            transaction,
          });
          await auditLogger.updateEventContext(
            eventId,
            {
              metadata: {
                outcome: "ACCOUNT_NOT_FOUND_SILENT_OK",
                emailDeliveryStatus: "SKIPPED",
              },
            },
            transaction
          );
          return;
        }

        // Per-account hourly throttle protection (silent anti-enumeration)
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
        const recentCount = await tokenRepository.countRecentByAccountId(
          account.accountId,
          oneHourAgo,
          transaction
        );

        if (recentCount >= maxRequestsPerHour) {
          await auditLogger.recordEventLog({
            eventId,
            action: EVENT_ACTION.CREATE,
            entity: "PasswordResetRequest",
            entityId: String(account.accountId),
            newData: {
              accountId: account.accountId,
              email: normalizedEmail,
              recentRequestsInLastHour: recentCount,
              maxAllowedPerHour: maxRequestsPerHour,
              outcome: "RATE_LIMITED_SILENT_OK",
              forensics,
            },
            transaction,
          });
          await auditLogger.updateEventContext(
            eventId,
            {
              metadata: {
                outcome: "RATE_LIMITED_SILENT_OK",
                recentRequestsInLastHour: recentCount,
                emailDeliveryStatus: "SKIPPED",
              },
            },
            transaction
          );
          return;
        }

        // Revoke any previously active tokens for this account
        const previousTokensRevokedCount =
          await tokenRepository.revokeActiveByAccountId(
            account.accountId,
            TOKEN_REVOCATION_REASONS.SUPERSEDED_BY_NEW_REQUEST,
            undefined,
            transaction
          );

        // Generate signed JWT reset token bound to current password state
        const generated = tokenProvider.generate(account);

        // Persist hashed token tracking row (Sequelize afterCreate hook writes to event_logs)
        const tokenRecord = await tokenRepository.create(
          {
            jti: generated.jti,
            tokenHash: generated.tokenHash,
            accountId: account.accountId,
            userId: account.userId,
            clientId: account.clientId,
            companyId: account.companyId,
            email: account.email,
            status: PASSWORD_RESET_TOKEN_STATUS.ACTIVE,
            expiresAt: generated.expiresAt,
            requestedIpAddress: forensics.ipAddress ?? null,
            requestedUserAgent: forensics.userAgent ?? null,
            emailDeliveryStatus: EMAIL_DELIVERY_STATUS.PENDING,
          },
          transaction
        );

        // Pass `transaction` so the UPDATE shares the same InnoDB lock context as `event_logs` FK check
        await auditLogger.updateEventContext(
          eventId,
          {
            metadata: {
              tokenRecordId: tokenRecord.id,
              jti: generated.jti,
              expiresAt: generated.expiresAt.toISOString(),
              expiresInMinutes: generated.expiresInMinutes,
              previousTokensRevokedCount,
              emailDeliveryStatus: EMAIL_DELIVERY_STATUS.PENDING,
            },
          },
          transaction
        );

        dispatchContext = {
          eventId,
          tokenRecordId: tokenRecord.id,
          jti: generated.jti,
          rawToken: generated.rawToken,
          expiresAt: generated.expiresAt,
          expiresInMinutes: generated.expiresInMinutes,
          account,
        };
      }
    );

    // Send email outside DB transaction so no row locks are held during SMTP I/O
    // and failed deliveries remain recorded in password_reset_tokens + events + event_logs.
    if (dispatchContext) {
      const ctx = dispatchContext as {
        eventId: number;
        tokenRecordId: number;
        jti: string;
        rawToken: string;
        expiresAt: Date;
        expiresInMinutes: number;
        account: ResolvedAccount;
      };

      const resetUrl = buildResetUrl(ctx.rawToken);

      try {
        const sendResult = await emailService.sendTemplatedEmail(
          ctx.account.email,
          emailTemplate,
          {
            recipientName: ctx.account.displayName,
            resetUrl,
            expiresInMinutes: ctx.expiresInMinutes,
            requestedIpAddress: forensics.ipAddress ?? null,
            requestedAt,
          }
        );

        await tokenRepository.updateEmailDeliveryStatus(ctx.tokenRecordId, {
          emailDeliveryStatus: EMAIL_DELIVERY_STATUS.SENT,
          emailMessageId: sendResult.messageId,
          emailError: null,
        });

        await auditLogger.recordEventLog({
          eventId: ctx.eventId,
          action: EVENT_ACTION.UPDATE,
          entity: "PasswordResetToken",
          entityId: String(ctx.tokenRecordId),
          oldData: { emailDeliveryStatus: EMAIL_DELIVERY_STATUS.PENDING },
          newData: {
            emailDeliveryStatus: EMAIL_DELIVERY_STATUS.SENT,
            emailMessageId: sendResult.messageId,
            providerHost: sendResult.providerHost,
            accepted: sendResult.accepted,
            rejected: sendResult.rejected,
          },
          diff: {
            emailDeliveryStatus: {
              from: EMAIL_DELIVERY_STATUS.PENDING,
              to: EMAIL_DELIVERY_STATUS.SENT,
            },
          },
        });

        await auditLogger.updateEventContext(ctx.eventId, {
          metadata: {
            outcome: "EMAIL_SENT",
            emailDeliveryStatus: EMAIL_DELIVERY_STATUS.SENT,
            emailMessageId: sendResult.messageId,
            providerHost: sendResult.providerHost,
          },
        });
      } catch (emailErr: any) {
        const sanitizedError = String(emailErr?.message || "SMTP delivery failed").slice(
          0,
          1000
        );

        await tokenRepository.updateEmailDeliveryStatus(ctx.tokenRecordId, {
          emailDeliveryStatus: EMAIL_DELIVERY_STATUS.FAILED,
          emailError: sanitizedError,
        });

        await tokenRepository.markAsRevoked(
          ctx.tokenRecordId,
          TOKEN_REVOCATION_REASONS.EMAIL_DELIVERY_FAILED
        );

        await auditLogger.recordEventLog({
          eventId: ctx.eventId,
          action: EVENT_ACTION.UPDATE,
          entity: "PasswordResetToken",
          entityId: String(ctx.tokenRecordId),
          oldData: {
            status: PASSWORD_RESET_TOKEN_STATUS.ACTIVE,
            emailDeliveryStatus: EMAIL_DELIVERY_STATUS.PENDING,
          },
          newData: {
            status: PASSWORD_RESET_TOKEN_STATUS.REVOKED,
            revokedReason: TOKEN_REVOCATION_REASONS.EMAIL_DELIVERY_FAILED,
            emailDeliveryStatus: EMAIL_DELIVERY_STATUS.FAILED,
            emailError: sanitizedError,
          },
          diff: {
            status: {
              from: PASSWORD_RESET_TOKEN_STATUS.ACTIVE,
              to: PASSWORD_RESET_TOKEN_STATUS.REVOKED,
            },
            emailDeliveryStatus: {
              from: EMAIL_DELIVERY_STATUS.PENDING,
              to: EMAIL_DELIVERY_STATUS.FAILED,
            },
          },
        });

        await auditLogger.updateEventContext(ctx.eventId, {
          status: EVENT_STATUS.FAILED,
          errorMessage: sanitizedError,
          metadata: {
            outcome: "EMAIL_DELIVERY_FAILED",
            emailDeliveryStatus: EMAIL_DELIVERY_STATUS.FAILED,
            emailError: sanitizedError,
          },
        });

        throw new AppError(
          "Unable to send password reset email right now. Please try again later.",
          500
        );
      }
    }

    return { message: GENERIC_FORGOT_PASSWORD_MESSAGE };
  };

  /**
   * Step 2: Verify whether a reset token is currently valid before showing the reset form.
   */
  const verifyResetToken = async (
    rawToken: string,
    forensics: RequestForensics
  ): Promise<VerifyResetTokenResult> => {
    let pendingFailure: DeferredFailureAudit | null = null;

    try {
      return await auditLogger.runAuditedOperation(
        {
          eventType: AUDIT_EVENTS.PASSWORD_RESET_TOKEN_VERIFIED,
          metadata: {
            forensics,
            checkedAt: new Date().toISOString(),
          },
        },
        async ({ transaction, eventId }) => {
          const { record, account } = await validateTokenRecord({
            rawToken,
            eventId,
            forensics,
            lockRow: false,
            transaction,
            onFailure: (f) => {
              pendingFailure = f;
            },
          });

          await tokenRepository.incrementAttemptCount(record.id, transaction);

          await auditLogger.updateEventContext(
            eventId,
            {
              metadata: {
                outcome: "TOKEN_VALID",
                accountType: account.accountType,
                expiresAt: record.expiresAt.toISOString(),
              },
            },
            transaction
          );

          return {
            valid: true,
            email: maskEmail(account.email),
            expiresAt: record.expiresAt,
          };
        }
      );
    } catch (error) {
      if (pendingFailure) {
        await flushDeferredFailure(pendingFailure);
      }
      throw error;
    }
  };

  /**
   * Step 3: Atomically reset the account password and mark the tracking token USED.
   */
  const resetPassword = async (
    rawToken: string,
    newPassword: string,
    forensics: RequestForensics
  ): Promise<ResetPasswordResult> => {
    let pendingFailure: DeferredFailureAudit | null = null;

    try {
      return await auditLogger.runAuditedOperation(
        {
          eventType: AUDIT_EVENTS.PASSWORD_RESET_COMPLETED,
          metadata: {
            forensics,
            attemptedAt: new Date().toISOString(),
          },
        },
        async ({ transaction, eventId }) => {
          // Lock the token row FOR UPDATE to prevent concurrent double-use race conditions
          const { record, account } = await validateTokenRecord({
            rawToken,
            eventId,
            forensics,
            lockRow: true,
            transaction,
            onFailure: (f) => {
              pendingFailure = f;
            },
          });

          // Disallow reusing the exact same password
          const isSamePassword = await passwordHasher.compare(
            newPassword,
            account.passwordHash
          );
          if (isSamePassword) {
            pendingFailure = {
              eventId,
              record,
              failureReason: "SAME_AS_OLD_PASSWORD",
              incrementAttempt: true,
              extra: { forensics },
            };
            throw new AppError(
              "New password must be different from your current password.",
              400
            );
          }

          const hashedPassword = await passwordHasher.hash(newPassword);
          const usedAt = new Date();

          // 1. Update Account password (Sequelize afterUpdate hook records redacted diff in event_logs)
          await accountRepository.updatePassword(
            account.accountId,
            hashedPassword,
            transaction
          );

          // 2. Mark tracking token USED with full forensics
          await tokenRepository.markAsUsed(
            record.id,
            {
              usedAt,
              usedIpAddress: forensics.ipAddress ?? null,
              usedUserAgent: forensics.userAgent ?? null,
            },
            transaction
          );

          // 3. Defense-in-depth: revoke any other active tokens for this account
          const otherTokensRevoked =
            await tokenRepository.revokeActiveByAccountId(
              account.accountId,
              TOKEN_REVOCATION_REASONS.PASSWORD_RESET_COMPLETED,
              record.id,
              transaction
            );

          await auditLogger.updateEventContext(
            eventId,
            {
              metadata: {
                outcome: "PASSWORD_RESET_SUCCESS",
                accountType: account.accountType,
                usedAt: usedAt.toISOString(),
                otherTokensRevoked,
              },
            },
            transaction
          );

          return {
            message:
              "Password has been reset successfully. You can now sign in with your new password.",
          };
        }
      );
    } catch (error) {
      if (pendingFailure) {
        await flushDeferredFailure(pendingFailure);
      }
      throw error;
    }
  };

  return {
    requestPasswordReset,
    verifyResetToken,
    resetPassword,
  };
};
