import { DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import Client from "./client.model";
import Location from "./location.model";
import Account from "./Account.model";
import { STOCK_TRANSFER_STATUS } from "../constants/tableTypes";
import { getNextSequenceNumber } from "../services/sequence.service";
import { SEQUENCE_MODEL } from "../constants/sequenceTypes";
import { AppError } from "../helper/appError";

const StockTransfer = sequelize.define(
  "StockTransfer",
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
      onDelete: "RESTRICT",
    },
    clientTransferNumber: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    code: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    fromLocationId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Location,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    toLocationId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Location,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    transferDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    expectedArrivalDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
    },
    reason: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    remarks: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM(...Object.values(STOCK_TRANSFER_STATUS)),
      allowNull: false,
      defaultValue: STOCK_TRANSFER_STATUS.DRAFT,
    },
    createdById: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Account,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    submittedById: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Account,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    submittedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    confirmedById: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Account,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    confirmedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    cancelledById: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Account,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    cancelledAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    cancellationReason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    tableName: "stock_transfers",
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ["clientId", "clientTransferNumber"],
      },
      {
        unique: true,
        fields: ["clientId", "code"],
      },
    ],
  }
);

StockTransfer.beforeUpdate(async (transfer: any) => {
  if (transfer.changed("clientTransferNumber") || transfer.changed("code")) {
    throw new AppError("Transfer number and code are immutable and cannot be updated.", 400);
  }
});

StockTransfer.beforeCreate(async (transfer: any, options: any) => {
  if (!transfer.clientId) {
    throw new Error("Client ID is required to generate clientTransferNumber.");
  }

  if (!transfer.clientTransferNumber) {
    transfer.clientTransferNumber = await getNextSequenceNumber({
      clientId: transfer.clientId,
      modelName: SEQUENCE_MODEL.STOCK_TRANSFER,
      transaction: options?.transaction,
    });
  }

  if (!transfer.code) {
    transfer.code = `TRF-${String(transfer.clientTransferNumber).padStart(4, "0")}`;
  }
});

// Stock transfers span two locations (fromLocationId & toLocationId),
// so tenant scoping is enforced by scoped() and location visibility is enforced explicitly in repository/service.
(StockTransfer as any).scopeConfig = {
  client: true,
  location: false,
};

export default StockTransfer;
