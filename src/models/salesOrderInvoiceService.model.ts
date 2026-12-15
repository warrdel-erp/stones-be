import { DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import SalesOrderInvoice from "./salesOrderInvoice.model";
import Service from "./service.model";
import TradeService from "./tradeService.model";
import Client from "./client.model";

export const INVOICE_SERVICE_SOURCE_TYPES = {
  PACKAGING_LIST: "packagingList",
  LOADING_ORDER: "loadingOrder",
  SALES_ORDER: "salesOrder",
} as const;

export type InvoiceServiceSourceType =
  (typeof INVOICE_SERVICE_SOURCE_TYPES)[keyof typeof INVOICE_SERVICE_SOURCE_TYPES];

const SalesOrderInvoiceService = sequelize.define(
  "SalesOrderInvoiceService",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    salesOrderInvoiceId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: SalesOrderInvoice,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    serviceId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: Service,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    sourceTradeServiceId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: TradeService,
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    sourceReferenceType: {
      type: DataTypes.ENUM(...Object.values(INVOICE_SERVICE_SOURCE_TYPES)),
      allowNull: true,
    },
    sourceReferenceId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    sourceCode: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    quantity: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 1,
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    chargeType: {
      type: DataTypes.ENUM("fixed", "variable"),
      allowNull: false,
      defaultValue: "variable",
    },
    taxPercentage: {
      type: DataTypes.FLOAT,
      allowNull: true,
      defaultValue: 0,
    },
    rateUnit: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    applyToCustomer: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: false,
    },
    total: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    taxAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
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
  },
  {
    tableName: "sales_order_invoice_services",
    timestamps: true,
    indexes: [
      { fields: ["salesOrderInvoiceId"] },
      { fields: ["sourceTradeServiceId"] },
      { fields: ["clientId"] },
    ],
  }
);

(SalesOrderInvoiceService as any).scopeConfig = {
  client: true,
  location: false,
};

export default SalesOrderInvoiceService;
