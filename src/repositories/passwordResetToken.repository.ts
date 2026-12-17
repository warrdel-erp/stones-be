import { Op, Transaction } from "sequelize";
import PasswordResetToken, {
  EmailDeliveryStatus,
  PASSWORD_RESET_TOKEN_STATUS,
  PasswordResetTokenCreationAttributes,
  PasswordResetTokenInstance,
} from "../models/passwordResetToken.model";
import { scoped } from "../utils/scoped";
import { IPasswordResetTokenRepository } from "../services/passwordReset/passwordReset.interfaces";

/**
 * Functional repository for `password_reset_tokens` table.
 * All DB queries strictly go through `scoped(PasswordResetToken)` and trigger
 * Sequelize instance hooks so changes are captured in `event_logs`.
 */
export const createPasswordResetTokenRepository = (): IPasswordResetTokenRepository => ({
  create: async (
    data: PasswordResetTokenCreationAttributes,
    transaction?: Transaction
  ): Promise<PasswordResetTokenInstance> =>
    await scoped(PasswordResetToken).create(data, { transaction }),

  findByJti: async (
    jti: string,
    options?: { transaction?: Transaction; lock?: boolean }
  ): Promise<PasswordResetTokenInstance | null> =>
    await scoped(PasswordResetToken).findOne({
      where: { jti },
      transaction: options?.transaction,
      lock: options?.lock && options?.transaction ? options.transaction.LOCK.UPDATE : undefined,
    }),

  findByTokenHash: async (
    tokenHash: string,
    options?: { transaction?: Transaction; lock?: boolean }
  ): Promise<PasswordResetTokenInstance | null> =>
    await scoped(PasswordResetToken).findOne({
      where: { tokenHash },
      transaction: options?.transaction,
      lock: options?.lock && options?.transaction ? options.transaction.LOCK.UPDATE : undefined,
    }),

  revokeActiveByAccountId: async (
    accountId: number,
    reason: string,
    excludeId?: number,
    transaction?: Transaction
  ): Promise<number> => {
    const where: Record<string, any> = {
      accountId,
      status: PASSWORD_RESET_TOKEN_STATUS.ACTIVE,
    };

    if (excludeId !== undefined) {
      where.id = { [Op.ne]: excludeId };
    }

    const activeTokens: PasswordResetTokenInstance[] = await scoped(
      PasswordResetToken
    ).findAll({
      where,
      transaction,
    });

    if (activeTokens.length === 0) {
      return 0;
    }

    const revokedAt = new Date();
    for (const token of activeTokens) {
      await token.update(
        {
          status: PASSWORD_RESET_TOKEN_STATUS.REVOKED,
          revokedAt,
          revokedReason: reason,
        },
        { transaction }
      );
    }

    return activeTokens.length;
  },

  countRecentByAccountId: async (
    accountId: number,
    since: Date,
    transaction?: Transaction
  ): Promise<number> =>
    await scoped(PasswordResetToken).count({
      where: {
        accountId,
        createdAt: { [Op.gte]: since },
      },
      transaction,
    }),

  markAsUsed: async (
    id: number,
    metadata: {
      usedAt: Date;
      usedIpAddress?: string | null;
      usedUserAgent?: string | null;
    },
    transaction?: Transaction
  ): Promise<PasswordResetTokenInstance | null> => {
    const record: PasswordResetTokenInstance | null = await scoped(
      PasswordResetToken
    ).findByPk(id, { transaction });

    if (!record) return null;

    return await record.update(
      {
        status: PASSWORD_RESET_TOKEN_STATUS.USED,
        usedAt: metadata.usedAt,
        usedIpAddress: metadata.usedIpAddress ?? null,
        usedUserAgent: metadata.usedUserAgent ?? null,
        attemptCount: (record.attemptCount ?? 0) + 1,
      },
      { transaction }
    );
  },

  markAsRevoked: async (
    id: number,
    reason: string,
    transaction?: Transaction
  ): Promise<PasswordResetTokenInstance | null> => {
    const record: PasswordResetTokenInstance | null = await scoped(
      PasswordResetToken
    ).findByPk(id, { transaction });

    if (!record) return null;

    return await record.update(
      {
        status: PASSWORD_RESET_TOKEN_STATUS.REVOKED,
        revokedAt: new Date(),
        revokedReason: reason,
      },
      { transaction }
    );
  },

  markAsExpired: async (
    id: number,
    transaction?: Transaction
  ): Promise<PasswordResetTokenInstance | null> => {
    const record: PasswordResetTokenInstance | null = await scoped(
      PasswordResetToken
    ).findByPk(id, { transaction });

    if (!record) return null;

    return await record.update(
      {
        status: PASSWORD_RESET_TOKEN_STATUS.EXPIRED,
      },
      { transaction }
    );
  },

  updateEmailDeliveryStatus: async (
    id: number,
    data: {
      emailDeliveryStatus: EmailDeliveryStatus;
      emailMessageId?: string | null;
      emailError?: string | null;
    },
    transaction?: Transaction
  ): Promise<PasswordResetTokenInstance | null> => {
    const record: PasswordResetTokenInstance | null = await scoped(
      PasswordResetToken
    ).findByPk(id, { transaction });

    if (!record) return null;

    return await record.update(
      {
        emailDeliveryStatus: data.emailDeliveryStatus,
        emailMessageId: data.emailMessageId ?? record.emailMessageId ?? null,
        emailError: data.emailError ?? null,
      },
      { transaction }
    );
  },

  incrementAttemptCount: async (
    id: number,
    transaction?: Transaction
  ): Promise<number> => {
    const record: PasswordResetTokenInstance | null = await scoped(
      PasswordResetToken
    ).findByPk(id, { transaction });

    if (!record) return 0;

    const nextCount = (record.attemptCount ?? 0) + 1;
    await record.update({ attemptCount: nextCount }, { transaction });
    return nextCount;
  },
});
