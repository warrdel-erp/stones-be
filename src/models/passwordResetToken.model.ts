import { DataTypes, Model, Optional } from "sequelize";
import { sequelize } from "../config/database";
import Account from "./Account.model";
import Client from "./client.model";
import User from "./user.model";

export const PASSWORD_RESET_TOKEN_STATUS = {
  ACTIVE: "ACTIVE",
  USED: "USED",
  REVOKED: "REVOKED",
  EXPIRED: "EXPIRED",
} as const;

export type PasswordResetTokenStatus =
  (typeof PASSWORD_RESET_TOKEN_STATUS)[keyof typeof PASSWORD_RESET_TOKEN_STATUS];

export const EMAIL_DELIVERY_STATUS = {
  PENDING: "PENDING",
  SENT: "SENT",
  FAILED: "FAILED",
} as const;

export type EmailDeliveryStatus =
  (typeof EMAIL_DELIVERY_STATUS)[keyof typeof EMAIL_DELIVERY_STATUS];

export interface PasswordResetTokenAttributes {
  id: number;
  jti: string;
  tokenHash: string;
  accountId: number;
  userId?: number | null;
  clientId?: number | null;
  companyId?: number | null;
  email: string;
  status: PasswordResetTokenStatus;
  expiresAt: Date;
  usedAt?: Date | null;
  revokedAt?: Date | null;
  revokedReason?: string | null;
  requestedIpAddress?: string | null;
  requestedUserAgent?: string | null;
  usedIpAddress?: string | null;
  usedUserAgent?: string | null;
  emailDeliveryStatus: EmailDeliveryStatus;
  emailMessageId?: string | null;
  emailError?: string | null;
  attemptCount: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export type PasswordResetTokenCreationAttributes = Optional<
  PasswordResetTokenAttributes,
  | "id"
  | "userId"
  | "clientId"
  | "companyId"
  | "status"
  | "usedAt"
  | "revokedAt"
  | "revokedReason"
  | "requestedIpAddress"
  | "requestedUserAgent"
  | "usedIpAddress"
  | "usedUserAgent"
  | "emailDeliveryStatus"
  | "emailMessageId"
  | "emailError"
  | "attemptCount"
  | "createdAt"
  | "updatedAt"
>;

export interface PasswordResetTokenInstance
  extends Model<PasswordResetTokenAttributes, PasswordResetTokenCreationAttributes>,
    PasswordResetTokenAttributes {}

const PasswordResetToken = sequelize.define<PasswordResetTokenInstance>(
  "PasswordResetToken",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    jti: {
      type: DataTypes.STRING(64),
      allowNull: false,
      unique: true,
    },
    tokenHash: {
      type: DataTypes.STRING(128),
      allowNull: false,
      unique: true,
    },
    accountId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Account,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    userId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: User,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    clientId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Client,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    companyId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    email: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM(...Object.values(PASSWORD_RESET_TOKEN_STATUS)),
      allowNull: false,
      defaultValue: PASSWORD_RESET_TOKEN_STATUS.ACTIVE,
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    usedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    revokedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    revokedReason: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    requestedIpAddress: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    requestedUserAgent: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    usedIpAddress: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    usedUserAgent: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    emailDeliveryStatus: {
      type: DataTypes.ENUM(...Object.values(EMAIL_DELIVERY_STATUS)),
      allowNull: false,
      defaultValue: EMAIL_DELIVERY_STATUS.PENDING,
    },
    emailMessageId: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    emailError: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    attemptCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
  },
  {
    tableName: "password_reset_tokens",
    timestamps: true,
  }
);

// Public authentication flow operates outside authenticated tenant requestContext;
// clientId/companyId are explicitly persisted per token from the resolved account.
(PasswordResetToken as any).scopeConfig = {
  client: false,
  location: false,
};

export default PasswordResetToken;
