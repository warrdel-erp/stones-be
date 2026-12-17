import bcrypt from "bcryptjs";
import { IPasswordHasher } from "./passwordReset.interfaces";

const DEFAULT_SALT_ROUNDS = 10;

/**
 * Functional Single Responsibility password hashing provider backed by bcryptjs.
 */
export const createBcryptPasswordHasher = (
  saltRounds = DEFAULT_SALT_ROUNDS
): IPasswordHasher => ({
  hash: async (plainPassword: string): Promise<string> =>
    bcrypt.hash(plainPassword, saltRounds),

  compare: async (plainPassword: string, hashedPassword: string): Promise<boolean> =>
    bcrypt.compare(plainPassword, hashedPassword),
});
