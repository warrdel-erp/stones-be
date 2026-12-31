import { DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { SIPL_FILE_TYPE } from "../constants";
import SIPL from "./sipl.model";
import S3File from "./s3File.model";
import Bill from "./bill.model";
import Client from "./client.model";
import Account from "./Account.model";

const SiplFile = sequelize.define(
  "SiplFile",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    siplId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: SIPL,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    s3FileId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: S3File,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    fileType: {
      type: DataTypes.ENUM(...Object.values(SIPL_FILE_TYPE)),
      allowNull: false,
      defaultValue: SIPL_FILE_TYPE.SIPL_DOCUMENT,
    },
    billId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Bill,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    clientId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Client,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    uploadedById: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Account,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
  },
  {
    tableName: "sipl_files",
    timestamps: true,
  }
);

(SiplFile as any).scopeConfig = {
  client: true,
};

export default SiplFile;
