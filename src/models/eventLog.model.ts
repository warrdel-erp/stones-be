import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import Event from "./event.model";
import { EVENT_ACTION } from "../constants/auditEvents";

export interface EventLogAttributes {
  id?: number;
  eventId: number;
  action: string;
  entity: string;
  entityId: string;
  oldData?: any;
  newData?: any;
  diff?: any;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface EventLogInstance extends Model<EventLogAttributes>, EventLogAttributes {}

const EventLog = sequelize.define(
  "EventLog",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    eventId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Event,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    action: {
      type: DataTypes.ENUM(...Object.values(EVENT_ACTION)),
      allowNull: false,
    },
    entity: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    entityId: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    oldData: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    newData: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    diff: {
      type: DataTypes.JSON,
      allowNull: true,
    },
  },
  {
    tableName: "event_logs",
    timestamps: true,
  }
);

(EventLog as any).scopeConfig = {
  client: false,
  location: false,
};

export default EventLog;
