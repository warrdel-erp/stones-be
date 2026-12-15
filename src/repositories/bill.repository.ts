import { col, fn, Op, Transaction, where, WhereOptions } from "sequelize";
import * as models from "../models";
import { BILL_REFERENCE_TYPES, PAYMENT_BILL_REFERENCE_TYPES } from "../constants/tableTypes";
import { scoped } from "../utils/scoped";
import { getPreviewSequenceNumber } from "../services/sequence.service";
import { SEQUENCE_MODEL } from "../constants/sequenceTypes";

export const createBill = async (billData: any, transaction?: Transaction) => {
  return await scoped(models.Bill).create(billData, { transaction });
};

export const getBillByPk = async (id: number) => {
  return await models.Bill.findByPk(id, {
    include: [
      {
        model: models.BillItem,
        as: "billItems",
      },
    ],
  });
};

export const findOne = async (filter: WhereOptions) => {
  return await scoped(models.Bill).findOne({
    where: filter,
  });
};

export const getAllBills = async (page: number, limit: number, clientId: number, filters?: { [key: string]: any }) => {
  const offset = (page - 1) * limit;

  // Build where clause dynamically if filters are provided
  const whereClause = filters ? { ...filters, clientId } : {};

  return await scoped(models.Bill).findAndCountAll({
    where: whereClause,
    include: [
      {
        model: models.BillItem,
        as: "billItems",
      },
      {
        model: models.Vendor,
        as: 'vendor'
      }
    ],
    limit,
    offset,
    order: [["createdAt", "DESC"]],
  });
};

export const getAllBillsForVendor = async (filters?: { [key: string]: any }) => {
  // Build where clause dynamically if filters are provided
  const whereClause = filters ? { ...filters } : {};

  return await scoped(models.Bill).findAll({
    where: whereClause,
    include: [
      {
        model: models.BillItem,
        as: "billItems",
      },
      {
        model: models.SIPL,
        as: "sipl",
        include: [
          {
            model: models.PurchaseOrder,
            as: "purchaseOrder",
          },
        ],
      },
    ],
    order: [["createdAt", "DESC"]],
  });
};

// Get latest Bill number
export const getBillNumber = async (clientId: number) => {
  const nextNumber = await getPreviewSequenceNumber({
    clientId,
    modelName: SEQUENCE_MODEL.BILL,
  });

  return { clientBillNumber: nextNumber };
};

// does all given bills belong to the given vendor
export const areBillsBelongingToVendor = async (vendorId: number, billIds: number[]): Promise<boolean> => {
  const count = await scoped(models.Bill).count({
    where: {
      id: {
        [Op.in]: billIds, // Get only bills that match the given IDs
      },
      vendorId, // Ensure the vendorId matches
    },
  });

  return count === billIds.length; // If count matches the number of IDs, all belong to vendor
};

export const getTotalBillValueByClient = async (clientId: number) => {
  const result = await scoped(models.Bill).findOne({
    include: [
      {
        model: models.User,
        as: "creator",
        where: {
          clientId,
        },
        required: true,
      },
    ],
    attributes: [[fn("SUM", col("amount")), "totalValue"]],
    group: ["bills.id"]
  });

  return Number(result?.dataValues?.totalValue) || 0;
};

export const getLastBillAsPerSIPL = async (siplId: number) => {
  return await scoped(models.Bill).findOne({
    where: {
      referenceType: BILL_REFERENCE_TYPES.SIPL,
      referenceId: siplId,
    },
    order: [["siplBillNumber", "DESC"]],
  });
};

export const findBillByIdScoped = async (id: number, transaction?: Transaction) => {
  return await scoped(models.Bill).findOne({
    where: { id },
    include: [
      {
        model: models.BillItem,
        as: "billItems",
      },
    ],
    transaction,
  });
};

export const updateBill = async (id: number, data: Record<string, any>, transaction?: Transaction) => {
  await scoped(models.Bill).update(data, {
    where: { id },
    transaction,
    individualHooks: true,
  });

  return await findBillByIdScoped(id, transaction);
};

export const deleteBill = async (id: number, transaction?: Transaction) => {
  return await scoped(models.Bill).destroy({
    where: { id },
    transaction,
    individualHooks: true,
  });
};

export const hasBillPayments = async (billId: number, transaction?: Transaction): Promise<boolean> => {
  const count = await scoped(models.PaymentBill).count({
    where: {
      referenceType: PAYMENT_BILL_REFERENCE_TYPES.BILL,
      referenceId: billId,
    },
    transaction,
  });

  return count > 0;
};