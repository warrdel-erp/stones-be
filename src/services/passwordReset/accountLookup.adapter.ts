import { Transaction } from "sequelize";
import * as accountRepository from "../../repositories/account.repository";
import { IAccountLookupRepository, ResolvedAccount } from "./passwordReset.interfaces";

const mapAccount = (account: any): ResolvedAccount | null => {
  if (!account) return null;

  const plain = typeof account.get === "function" ? account.get({ plain: true }) : account;
  const user = plain.user || null;
  const client = plain.client || null;

  if (user) {
    return {
      accountId: plain.id,
      email: plain.email,
      passwordHash: plain.password,
      accountType: "user",
      userId: user.id,
      clientId: user.clientId ?? user.companyId ?? null,
      companyId: user.companyId ?? user.clientId ?? null,
      displayName: user.username || plain.email,
    };
  }

  if (client) {
    const fullName = [client.firstName, client.lastName].filter(Boolean).join(" ").trim();
    return {
      accountId: plain.id,
      email: plain.email,
      passwordHash: plain.password,
      accountType: "client",
      // Event.userId and PasswordResetToken.userId reference `users.id`, so keep null when only Client exists.
      userId: null,
      clientId: client.id,
      companyId: client.id,
      displayName: fullName || plain.email,
    };
  }

  return null;
};

/**
 * Functional adapter implementing IAccountLookupRepository over account.repository.ts.
 */
export const createAccountLookupAdapter = (): IAccountLookupRepository => ({
  findByEmail: async (email: string): Promise<ResolvedAccount | null> => {
    const normalizedEmail = email.trim().toLowerCase();
    const account = await accountRepository.getAccountByEmail(normalizedEmail);
    return mapAccount(account);
  },

  findById: async (accountId: number): Promise<ResolvedAccount | null> => {
    const account = await accountRepository.getAccountById(accountId);
    return mapAccount(account);
  },

  updatePassword: async (
    accountId: number,
    hashedPassword: string,
    transaction?: Transaction
  ): Promise<void> => {
    await accountRepository.updateAccount(
      accountId,
      { password: hashedPassword },
      transaction
    );
  },
});
