import { Op, Transaction } from "sequelize";
import * as models from "../models";
import { scoped } from "../utils/scoped";

export const bulkCreateInvoiceServices = async (
  services: Array<{
    salesOrderInvoiceId: number;
    serviceId: number;
    sourceTradeServiceId?: number | null;
    sourceReferenceType?: "packagingList" | "loadingOrder" | "salesOrder" | null;
    sourceReferenceId?: number | null;
    sourceCode?: string | null;
    quantity: number;
    price: number;
    chargeType: "fixed" | "variable";
    taxPercentage: number;
    rateUnit?: string | null;
    applyToCustomer?: boolean;
    total: number;
    taxAmount: number;
    clientId: number;
  }>,
  transaction?: Transaction
) => {
  if (!services.length) return [];
  return await scoped(models.SalesOrderInvoiceService).bulkCreate(services, { transaction });
};

export const getInvoiceServicesByInvoiceId = async (
  salesOrderInvoiceId: number,
  transaction?: Transaction
) => {
  return await scoped(models.SalesOrderInvoiceService).findAll({
    where: { salesOrderInvoiceId },
    include: [
      {
        association: "service",
        include: [{ association: "serviceCategory" }],
      },
    ],
    order: [["id", "ASC"]],
    transaction,
  });
};

export const getBilledSourceServicesBySalesOrderId = async (
  salesOrderId: number,
  transaction?: Transaction
) => {
  return await scoped(models.SalesOrderInvoiceService).findAll({
    where: {
      sourceTradeServiceId: { [Op.ne]: null },
    },
    include: [
      {
        association: "salesOrderInvoice",
        where: { salesOrderId },
        attributes: ["id", "invoiceCode", "salesOrderId"],
        required: true,
      },
    ],
    transaction,
  });
};
