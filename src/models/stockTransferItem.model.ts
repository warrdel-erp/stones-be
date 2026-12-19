import { DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import Client from "./client.model";
import StockTransfer from "./stockTransfer.model";
import InventoryProduct from "./inventoryProduct.model";
import Product from "./product.model";
import Location from "./location.model";
import Bin from "./bin.model";
import { STOCK_TRANSFER_ITEM_STATUS } from "../constants/tableTypes";

const StockTransferItem = sequelize.define(
  "StockTransferItem",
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
    stockTransferId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: StockTransfer,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    inventoryProductId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: InventoryProduct,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Product,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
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
    fromBinId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Bin,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    toBinId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: Bin,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    status: {
      type: DataTypes.ENUM(...Object.values(STOCK_TRANSFER_ITEM_STATUS)),
      allowNull: false,
      defaultValue: STOCK_TRANSFER_ITEM_STATUS.DRAFT,
    },
    transferredAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: "stock_transfer_items",
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ["stockTransferId", "inventoryProductId"],
      },
      {
        fields: ["clientId", "inventoryProductId", "status"],
      },
    ],
  }
);

(StockTransferItem as any).scopeConfig = {
  client: true,
  location: false,
};

export default StockTransferItem;
