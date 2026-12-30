import { Op, Transaction, fn, col } from "sequelize";
import * as models from "../models";
import { AppError } from "../helper/appError";
import { INVENTORY_ITEM_STATUS, RECEIVING_CONDITION } from "../constants";
import { getExcludedInventoryStatuses, InventoryStatusFilterInput } from "../utils/inventoryStatusFilter.util";
import { scoped } from "../utils/scoped";
import { getNextSequenceNumber, getPreviewSequenceNumber } from "../services/sequence.service";
import { SEQUENCE_MODEL } from "../constants/sequenceTypes";
import { requestContext } from "../utils/requestContext";
import { AuthRequest } from "../middleware/authMiddleware";
import { buildEffectiveSellingPriceWhere, buildSlabWhere } from "./product.repository";

// Create SIPL
export async function createSIPL(siplData: any, transaction?: Transaction) {
  return await scoped(models.SIPL).create(siplData, { transaction });
}

// Get latest invoice number preview
export const getInvoiceNumber = async () => {
  const store = requestContext.getStore();
  const clientId = store?.clientId || 0;

  const clientInvoiceNumber = await getPreviewSequenceNumber({
    clientId,
    modelName: SEQUENCE_MODEL.SIPL,
  });

  return {
    clientInvoiceNumber,
    poSiplNumber: 1,
  };
};

// Get SIPL by ID with less data
export const findSIPLByIdSimple = async (id: number) => {

  return await models.SIPL.findByPk(id);
};

// Get SIPL by ID with tenant scoping
export const findSIPLByIdScoped = async (id: number, transaction?: Transaction, lock = false) => {
  return await scoped(models.SIPL).findOne({
    where: { id },
    transaction,
    ...(lock && transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
};



// Get SIPL by ID
export const findSIPLById = async (id: number, transaction?: Transaction) => {
  return await models.SIPL.findByPk(id, {
    include: [
      {
        model: models.S3File,
        as: "s3File",
      },
      {
        model: models.PurchaseOrder,
        as: "purchaseOrder",
        include: [
          {
            model: models.FreightDetail,
            as: "freightDetail",
            include: [
              {
                model: models.Vendor,
                as: "freightForwarder",
                attributes: ["name"],
              },
            ],
          },
          {
            model: models.Vendor,
            as: "supplier",
            attributes: [
              "name", 
              "remitAddress", 
              "remitSuite", 
              "remitCity", 
              "remitState", 
              "remitZip", 
              "remitCountry", 
              "primaryPhoneNo", 
              "email"
            ],
          },
          {
            model: models.Location,
            as: "shipmentLocation",
            attributes: ["locationName", "contactName", "contactNumber", "contactMail", "address", "addressLine"],
          },
          {
            model: models.Location,
            as: "purchaseLocation",
            attributes: ["locationName", "contactName", "contactNumber", "contactMail", "address", "addressLine"],
          },
        ],
      },
      {
        model: models.Container,
        as: "containers",
      },
      {
        model: models.FreightDetail,
        as: "freightDetail",
        include: [
          {
            model: models.Vendor,
            as: "freightForwarder",
            attributes: ["name"],
          },
        ],
      },
      {
        model: models.Bill,
        where: { type: "freight" },
        as: "bills",
        required: false,
        include: [
          {
            model: models.Vendor,
            as: "vendor",
            attributes: ["name"],
          },
          {
            model: models.BillItem,
            as: "billItems",
            include: [
              {
                model: models.LedgerAccount,
                as: "ledgerAccount",
              },
            ],
          },
        ],
      },
      {
        model: models.SIPLProduct,
        as: "siplProducts",
        include: [
          {
            model: models.RequestedPurchaseProduct,
            as: "requestedPurchaseProduct",
            include: [
              {
                model: models.Product,
                as: "product",
              },
            ],
          },
          {
            model: models.Slab,
            as: "slabs",
            include: [
              {
                model: models.InventoryProduct,
                as: "inventoryProduct",
                include: [
                  {
                    model: models.Bin,
                    as: "bin",
                    include: [
                      {
                        model: models.Warehouse,
                        as: "warehouse",
                        include: [
                          {
                            model: models.Location,
                            as: "location",
                            attributes: ["locationName"],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            model: models.GenericProduct,
            as: "genericProducts",
            include: [
              {
                model: models.InventoryProduct,
                as: "inventoryProduct",
                include: [
                  {
                    model: models.Bin,
                    as: "bin",
                    include: [
                      {
                        model: models.Warehouse,
                        as: "warehouse",
                        include: [
                          {
                            model: models.Location,
                            as: "location",
                            attributes: ["locationName"],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        model: models.Location,
        as: "shipmentLocation",
        attributes: ["locationName", "contactName", "contactNumber", "contactMail", "address", "addressLine"],
      },
      {
        model: models.Location,
        as: "purchaseLocation",
        attributes: ["locationName", "contactName", "contactNumber", "contactMail", "address", "addressLine"],
      },
      {
        association: 'paymentBills',
        include: [{
          association: 'payment',
          attributes: ['transactionCode']

        }]
      },
      {
        association: 'tradeServices'
      }
    ],
    transaction,
  });
};

// Get all SIPLs
export const getAllSIPLs = async (
  page: number,
  limit: number,
  clientId: number,
  supplierId?: number,
  inventoryReceived?: boolean,
  search?: string,
  receivingInfoSubmitted?: boolean,
  requiresInspection?: boolean
) => {
  const offset = (Number(page) - 1) * Number(limit);

  const where: any = { clientId };
  if (inventoryReceived !== undefined) {
    where.inventoryReceived = inventoryReceived;
  }
  if (receivingInfoSubmitted !== undefined) {
    where.receivingInfoSubmitted = receivingInfoSubmitted;
  }
  if (requiresInspection === true) {
    const inspectionRows: any[] = await scoped(models.InventoryProduct).findAll({
      where: {
        siplId: { [Op.ne]: null },
        status: { [Op.ne]: INVENTORY_ITEM_STATUS.BROKEN },
        receivingCondition: RECEIVING_CONDITION.REQUIRES_INSPECTION,
      },
      attributes: [[fn("DISTINCT", col("siplId")), "siplId"]],
      raw: true,
    });
    const matchingSiplIds = inspectionRows.map((r: any) => Number(r.siplId)).filter(Boolean);
    if (matchingSiplIds.length === 0) {
      return { rows: [], count: 0 };
    }
    where.id = { [Op.in]: matchingSiplIds };
  }
  if (search) {
    where[Op.or] = [
      { invoiceCode: { [Op.like]: `%${search}%` } },
      { "$purchaseOrder.supplier.name$": { [Op.like]: `%${search}%` } },
      { "$containers.number$": { [Op.like]: `%${search}%` } }
    ];
  }

  return await scoped(models.SIPL).findAndCountAll({
    where,
    include: [
      {
        model: models.S3File,
        as: "s3File",
      },
      {
        model: models.PurchaseOrder,
        as: "purchaseOrder",
        where: supplierId ? { supplierId } : undefined,
        required: !!supplierId,
        include: [
          {
            model: models.Vendor,
            as: "supplier"
          }
        ]
      },
      {
        model: models.Container,
        as: "containers",
        required: false,
      },
      {
        model: models.Location,
        as: 'shipmentLocation'
      },
      {
        model: models.FreightDetail,
        as: "freightDetail",
        include: [
          {
            model: models.Vendor,
            as: 'freightForwarder'
          }
        ]
      }
    ],
    limit: Number(limit),
    offset: Number(offset),
    distinct: true,
    order: [["createdAt", "DESC"]],
  });
};

export const findSIPLBySlabId = async (slabId: number) => {
  const sipl = await scoped(models.SIPL).findOne({
    include: [
      {
        model: models.Slab,
        as: "slabs",
        where: { id: slabId },
        required: true,
      },
    ],
  });
  return sipl?.get({ plain: true });
};

// Get SIPL by Product for inventory product
export const getSIPLByProduct = async (req: AuthRequest, productId: number, locationId: number, statusFilter: InventoryStatusFilterInput = false) => {
  const inventoryProductsWhere: any = {
    productId,
    status: { [Op.ne]: INVENTORY_ITEM_STATUS.BROKEN },
  };

  const excludedStatuses = getExcludedInventoryStatuses(statusFilter);
  if (excludedStatuses.length > 0) {
    inventoryProductsWhere.status = {
      [Op.and]: [
        { [Op.ne]: INVENTORY_ITEM_STATUS.BROKEN },
        { [Op.notIn]: excludedStatuses }
      ]
    };
  }

  const effectiveSellingPriceWhere = buildEffectiveSellingPriceWhere(req.query);
  if (effectiveSellingPriceWhere) {
    Object.assign(inventoryProductsWhere, effectiveSellingPriceWhere);
  }

  if (req.query.ipIds) {
    const ids = String(req.query.ipIds).split(',').map((id: string) => Number(id.trim())).filter((id: number) => !isNaN(id));
    if (ids.length > 0) {
      inventoryProductsWhere.id = { [Op.in]: ids };
    }
  }

  const slabWhere = buildSlabWhere(req.query);

  const SIPLs = await scoped(models.SIPL).findAll({
    include: [
      {
        association: "inventoryProducts",
        where: inventoryProductsWhere,
        required: true,
        include: [
          {
            association: 'product',
            attributes: ['singleUnitPrice'],
            required: false,
          },
          {
            association: 'holdItems',
            attributes: ['id']
          },
          {
            association: "cartItem",
            where: {
              accountId: req.user?.accountId

            },
            required: false
          },
          {
            association: "genericProduct",
          },
          {
            association: "slab",
            where: slabWhere || undefined,
            required: !!slabWhere,
          },
          {
            association: "bin",
            // required: true,
            include: [
              {
                association: "warehouse",
                where: { locationId },
                // required: true,
                include: [
                  {
                    association: "location",
                    attributes: ["locationName"],
                  },
                ]
              },
            ],
          },

        ],
      },
      {
        association: "purchaseOrder",
        attributes: ["id", "clientPoNumber"],
      },
    ],
    order: [["createdAt", "DESC"]],
  });
  return SIPLs;
};
export const getOverdueSIPLsByVendor = async (supplierId: number, clientId: number, page: number, limit: number) => {
  const offset = (page - 1) * limit;

  return await scoped(models.SIPL).findAndCountAll({
    where: {
      clientId,
      dueDate: {
        [Op.lt]: new Date(),
      },
      status: {
        [Op.ne]: 'paid',
      }
    },
    include: [
      {
        model: models.PurchaseOrder,
        as: "purchaseOrder",
        where: { supplierId },
        required: true,
      },
    ],
    limit,
    offset,
    distinct: true,
    order: [["dueDate", "ASC"]],
  });
};

export const getSIPLByVendor = async (supplierId: number) => {
  return await scoped(models.SIPL).findAll({
    include: [
      {
        model: models.PurchaseOrder,
        as: "purchaseOrder",
        required: true,
        where: {
          supplierId,
        },
      },
    ],
  });
};

// update SIPL
export const updateSIPL = async (id: number, data: any, transaction: Transaction) => {
  await scoped(models.SIPL).update(data, {
    where: { id },
    transaction,
    individualHooks: true,
  });
};

// does all given bills belong to the given vendor
export const areSIPLsBelongingToVendor = async (supplierId: number, siplIds: number[]): Promise<boolean> => {
  const count = await scoped(models.SIPL).count({
    where: {
      id: {
        [Op.in]: siplIds, // Get only sipl that match the given IDs
      },
    },
    include: [
      {
        model: models.PurchaseOrder,
        as: "purchaseOrder",
        where: { supplierId },
        required: true,
      },
    ],
  });

  return count === siplIds.length; // If count matches the number of IDs, all belong to vendor
};

export const getCombinedSIPlNumber = async (sipl: any, transaction: Transaction) => {
  if (!sipl.purchaseOrderId) {
    throw new AppError("purchaseOrderId is required to generate poSiplNumber.", 400);
  }

  const purchaseOrder: any = await models.PurchaseOrder.findByPk(sipl.purchaseOrderId, { transaction });
  if (!purchaseOrder) {
    throw new AppError("Purchase order not found", 404);
  }

  const poSiplNumber = await getNextSequenceNumber({
    clientId: purchaseOrder.clientId,
    modelName: SEQUENCE_MODEL.PO_SIPL,
    scopeKey: String(sipl.purchaseOrderId),
    transaction,
  });

  return {
    poSiplNumber,
    invoiceCode: `VI ${purchaseOrder.clientPoNumber}-${poSiplNumber}`,
    paymentTermId: sipl.paymentTermId || purchaseOrder.paymentTermId,
  };
};

export const updateSiplS3FileId = async (
  siplId: number,
  s3FileId: number,
  transaction?: Transaction
) => {
  return await models.SIPL.update(
    { s3FileId },
    { where: { id: siplId }, transaction, individualHooks: true }
  );
};

// Get grouped receiving condition counts (requiresInspectionCount, brokenSlabsCount) for a list of SIPL IDs
export const getReceivingConditionCountsBySiplIds = async (
  siplIds: number[]
): Promise<Record<number, { requiresInspectionCount: number; brokenSlabsCount: number }>> => {
  const result: Record<number, { requiresInspectionCount: number; brokenSlabsCount: number }> = {};
  if (!siplIds || siplIds.length === 0) return result;

  const rows: any[] = await scoped(models.InventoryProduct).findAll({
    where: {
      siplId: { [Op.in]: siplIds },
    },
    attributes: [
      "siplId",
      "receivingCondition",
      "status",
      [fn("COUNT", col("id")), "count"],
    ],
    group: ["siplId", "receivingCondition", "status"],
    raw: true,
  });

  for (const row of rows) {
    const sid = Number(row.siplId);
    if (!sid) continue;
    if (!result[sid]) {
      result[sid] = { requiresInspectionCount: 0, brokenSlabsCount: 0 };
    }
    const cnt = Number(row.count) || 0;
    const isBroken = row.status === INVENTORY_ITEM_STATUS.BROKEN || row.receivingCondition === RECEIVING_CONDITION.BROKEN;
    if (isBroken) {
      result[sid].brokenSlabsCount += cnt;
    } else if (row.receivingCondition === RECEIVING_CONDITION.REQUIRES_INSPECTION) {
      result[sid].requiresInspectionCount += cnt;
    }
  }

  return result;
};