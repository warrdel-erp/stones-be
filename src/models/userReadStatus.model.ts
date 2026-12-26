import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import Client from "./client.model";
import Account from "./Account.model";

export interface UserReadStatusAttributes {
  id?: number;
  clientId: number;
  accountId: number;
  entityType: string;
  entityId: number;
  readAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UserReadStatusInstance
  extends Model<UserReadStatusAttributes>,
    UserReadStatusAttributes {}

const UserReadStatus = sequelize.define<UserReadStatusInstance>(
  "UserReadStatus",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    clientId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Client,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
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
    entityType: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    entityId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    readAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: "user_read_status",
    timestamps: true,
    indexes: [
      {
        unique: true,
        name: "uq_user_read_status_client_account_entity",
        fields: ["clientId", "accountId", "entityType", "entityId"],
      },
    ],
  }
);

(UserReadStatus as any).scopeConfig = {
  client: true,
  location: false,
};

export default UserReadStatus;
