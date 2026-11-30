import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import Client from "./client.model";
import User from "./user.model";
import { EVENT_STATUS } from "../constants/auditEvents";

export interface EventAttributes {
  id?: number;
  eventType: string;
  status?: string;
  userId?: number | null;
  clientId?: number | null;
  companyId?: number | null;
  metadata?: any;
  errorMessage?: string | null;
  startedAt?: Date;
  completedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface EventInstance extends Model<EventAttributes>, EventAttributes {}

const Event = sequelize.define(
  "Event",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    eventType: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM(...Object.values(EVENT_STATUS)),
      allowNull: false,
      defaultValue: EVENT_STATUS.PENDING,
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
    metadata: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    errorMessage: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    startedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    completedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: "events",
    timestamps: true,
  }
);

(Event as any).scopeConfig = {
  client: false,
  location: false,
};

export default Event;
