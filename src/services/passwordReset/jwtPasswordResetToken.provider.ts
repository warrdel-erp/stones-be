import crypto from "crypto";
import jwt, { JwtPayload } from "jsonwebtoken";
import { AppError } from "../../helper/appError";
import {
  DecodedResetTokenPayload,
  GeneratedResetToken,
  IPasswordResetTokenProvider,
  PASSWORD_RESET_TOKEN_PURPOSE,
  ResolvedAccount,
} from "./passwordReset.interfaces";

const DEFAULT_EXPIRY_MINUTES = 15;
const MIN_EXPIRY_MINUTES = 5;
const MAX_EXPIRY_MINUTES = 120;

const getBaseSecret = (): string => {
  const secret = process.env.JWT_RESET_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new AppError("JWT secret environment variable is not configured", 500);
  }
  return secret;
};

const deriveSigningKey = (currentPasswordHash: string): string =>
  crypto
    .createHmac("sha256", getBaseSecret())
    .update(`password-reset-v1:${currentPasswordHash}`)
    .digest("hex");

const hashToken = (rawToken: string): string =>
  crypto.createHash("sha256").update(rawToken).digest("hex");

const constantTimeHashEquals = (hashA: string, hashB: string): boolean => {
  if (!hashA || !hashB) return false;
  const bufA = Buffer.from(hashA, "utf8");
  const bufB = Buffer.from(hashB, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Functional Single Responsibility provider for JWT-based password reset tokens.
 */
export const createJwtPasswordResetTokenProvider = (
  customExpiryMinutes?: number
): IPasswordResetTokenProvider => {
  const rawEnv = process.env.PASSWORD_RESET_EXPIRY_MINUTES;
  const parsed =
    customExpiryMinutes ?? (rawEnv ? Number(rawEnv) : DEFAULT_EXPIRY_MINUTES);
  const expiryMinutes = Number.isFinite(parsed)
    ? Math.min(MAX_EXPIRY_MINUTES, Math.max(MIN_EXPIRY_MINUTES, Math.floor(parsed)))
    : DEFAULT_EXPIRY_MINUTES;

  const getExpiryMinutes = (): number => expiryMinutes;

  const generate = (account: ResolvedAccount): GeneratedResetToken => {
    const jti = crypto.randomUUID();
    const signingKey = deriveSigningKey(account.passwordHash);
    const expiresInSeconds = expiryMinutes * 60;
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

    const payload: DecodedResetTokenPayload = {
      jti,
      sub: String(account.accountId),
      accountId: account.accountId,
      userId: account.userId,
      clientId: account.clientId,
      purpose: PASSWORD_RESET_TOKEN_PURPOSE,
    };

    const rawToken = jwt.sign(payload, signingKey, {
      algorithm: "HS256",
      expiresIn: expiresInSeconds,
    });

    return {
      rawToken,
      jti,
      tokenHash: hashToken(rawToken),
      expiresAt,
      expiresInMinutes: expiryMinutes,
    };
  };

  const decodeUnverified = (rawToken: string): DecodedResetTokenPayload | null => {
    try {
      const decoded = jwt.decode(rawToken);
      if (!decoded || typeof decoded === "string") {
        return null;
      }
      const payload = decoded as JwtPayload & Partial<DecodedResetTokenPayload>;
      if (
        payload.purpose !== PASSWORD_RESET_TOKEN_PURPOSE ||
        typeof payload.jti !== "string" ||
        typeof payload.accountId !== "number"
      ) {
        return null;
      }

      return {
        jti: payload.jti,
        sub: String(payload.sub ?? payload.accountId),
        accountId: payload.accountId,
        userId: typeof payload.userId === "number" ? payload.userId : null,
        clientId: typeof payload.clientId === "number" ? payload.clientId : null,
        purpose: PASSWORD_RESET_TOKEN_PURPOSE,
        iat: payload.iat,
        exp: payload.exp,
      };
    } catch {
      return null;
    }
  };

  const verify = (
    rawToken: string,
    currentPasswordHash: string
  ): DecodedResetTokenPayload => {
    const signingKey = deriveSigningKey(currentPasswordHash);
    const verified = jwt.verify(rawToken, signingKey, {
      algorithms: ["HS256"],
    }) as JwtPayload & Partial<DecodedResetTokenPayload>;

    if (
      !verified ||
      typeof verified === "string" ||
      verified.purpose !== PASSWORD_RESET_TOKEN_PURPOSE ||
      typeof verified.jti !== "string" ||
      typeof verified.accountId !== "number"
    ) {
      throw new AppError("Invalid password reset token", 400);
    }

    return {
      jti: verified.jti,
      sub: String(verified.sub ?? verified.accountId),
      accountId: verified.accountId,
      userId: typeof verified.userId === "number" ? verified.userId : null,
      clientId: typeof verified.clientId === "number" ? verified.clientId : null,
      purpose: PASSWORD_RESET_TOKEN_PURPOSE,
      iat: verified.iat,
      exp: verified.exp,
    };
  };

  return {
    generate,
    decodeUnverified,
    verify,
    hashToken,
    constantTimeHashEquals,
    getExpiryMinutes,
  };
};
