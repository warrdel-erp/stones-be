import { Op, Transaction } from "sequelize";
import * as models from "../models";
import { scoped } from "../utils/scoped";
import { STOCK_TRANSFER_ITEM_STATUS, STOCK_TRANSFER_STATUS } from "../constants/tableTypes";

const actorInclude = (as: string) => ({
  model: models.Account,
  as,
  attributes: ["id", "email"],
  include: [
    {
      model: models.User,
      as: "user",
      attributes: ["id", "firstName", "lastName", "userid"],
    },
    {
      model: models.Client,
      as: "client",
      attributes: ["id", "firstName", "lastName", "companyName"],
    },
  ],
});

const locationAttributes = ["id", "locationName", "locationCode", "address", "status"];

export interface FindStockTransfersFilter {
  page: number;
  limit: number;
  status?: string;
  direction?: "all" | "outgoing" | "incoming";
  operatingLocationId?: number;
  restrictedLocationId?: number;
  search?: string;
  fromDate?: string;
  toDate?: string;
}

export const findAllPaginated = async (filter: FindStockTransfersFilter) => {
  const {
    page,
    limit,
    status,
    direction,
    operatingLocationId,
    restrictedLocationId,
    search,
    fromDate,
    toDate,
  } = filter;

  const offset = (page - 1) * limit;
  const andConditions: any[] = [];

  if (status && Object.values(STOCK_TRANSFER_STATUS).includes(status as any)) {
    andConditions.push({ status });
  }

  // Enforce location visibility for location-scoped users
  if (restrictedLocationId) {
    andConditions.push({
      [Op.or]: [
        { fromLocationId: restrictedLocationId },
        { toLocationId: restrictedLocationId },
      ],
    });
  }

  // Direction filtering relative to operating/restricted location
  const activeLocId = operatingLocationId || restrictedLocationId;
  if (direction === "outgoing" && activeLocId) {
    andConditions.push({ fromLocationId: activeLocId });
  } else if (direction === "incoming" && activeLocId) {
    andConditions.push({ toLocationId: activeLocId });
  }

  if (fromDate || toDate) {
    const dateCond: any = {};
    if (fromDate) dateCond[Op.gte] = fromDate;
    if (toDate) dateCond[Op.lte] = toDate;
    andConditions.push({ transferDate: dateCond });
  }

  if (search && search.trim()) {
    const term = `%${search.trim()}%`;
    andConditions.push({
      [Op.or]: [
        { code: { [Op.like]: term } },
        { reason: { [Op.like]: term } },
        { remarks: { [Op.like]: term } },
        { "$fromLocation.locationName$": { [Op.like]: term } },
        { "$toLocation.locationName$": { [Op.like]: term } },
      ],
    });
  }

  const where = andConditions.length > 0 ? { [Op.and]: andConditions } : {};

  const { count, rows } = await scoped(models.StockTransfer).findAndCountAll({
    where,
    include: [
      {
        model: models.Location,
        as: "fromLocation",
        attributes: locationAttributes,
      },
      {
        model: models.Location,
        as: "toLocation",
        attributes: locationAttributes,
      },
      actorInclude("createdBy"),
      actorInclude("confirmedBy"),
      {
        model: models.StockTransferItem,
        as: "items",
        attributes: ["id", "inventoryProductId", "productId", "status"],
        include: [
          {
            model: models.InventoryProduct,
            as: "inventoryProduct",
            attributes: ["id", "isSlabType", "combinedNumber"],
            include: [
              {
                model: models.Slab,
                attributes: ["id", "receivingLength", "receivingWidth", "packageLength", "packageWidth"],
              },
            ],
          },
        ],
      },
    ],
    distinct: true,
    subQuery: false,
    order: [["createdAt", "DESC"]],
    limit,
    offset,
  });

  return { count, rows };
};

export const findByIdWithDetails = async (id: number, transaction?: Transaction) => {
  return await scoped(models.StockTransfer).findByPk(id, {
    include: [
      {
        model: models.Location,
        as: "fromLocation",
        attributes: locationAttributes,
      },
      {
        model: models.Location,
        as: "toLocation",
        attributes: locationAttributes,
      },
      actorInclude("createdBy"),
      actorInclude("submittedBy"),
      actorInclude("confirmedBy"),
      actorInclude("cancelledBy"),
      {
        model: models.StockTransferItem,
        as: "items",
        include: [
          {
            model: models.Product,
            as: "product",
            attributes: ["id", "name", "alternativeName", "isSlabType", "singleUnitPrice"],
          },
          {
            model: models.Location,
            as: "fromLocation",
            attributes: locationAttributes,
          },
          {
            model: models.Location,
            as: "toLocation",
            attributes: locationAttributes,
          },
          {
            model: models.Bin,
            as: "fromBin",
            attributes: ["id", "name", "locationId"],
          },
          {
            model: models.Bin,
            as: "toBin",
            attributes: ["id", "name", "locationId"],
          },
          {
            model: models.InventoryProduct,
            as: "inventoryProduct",
            attributes: [
              "id",
              "combinedNumber",
              "status",
              "isSlabType",
              "binId",
              "locationId",
              "qrCode",
              "productId",
            ],
            include: [
              {
                model: models.Slab,
                attributes: [
                  "id",
                  "serialNumber",
                  "slabNumber",
                  "block",
                  "lot",
                  "packageLength",
                  "packageWidth",
                  "receivingLength",
                  "receivingWidth",
                  "barcode",
                  "isBroken",
                ],
              },
              {
                model: models.GenericProduct,
                as: "genericProduct",
                attributes: ["id", "barcode", "status"],
              },
              {
                model: models.Bin,
                attributes: ["id", "name"],
              },
              {
                model: models.InventoryProductHold,
                as: "holdItems",
                attributes: ["id", "holdId"],
              },
            ],
          },
        ],
      },
    ],
    transaction,
  });
};

export const findById = async (id: number, transaction?: Transaction) => {
  return await scoped(models.StockTransfer).findByPk(id, {
    include: [
      {
        model: models.StockTransferItem,
        as: "items",
      },
    ],
    transaction,
  });
};

export const createStockTransfer = async (data: any, transaction?: Transaction) => {
  return await scoped(models.StockTransfer).create(data, { transaction });
};

export const bulkCreateItems = async (items: any[], transaction?: Transaction) => {
  return await scoped(models.StockTransferItem).bulkCreate(items, {
    transaction,
    individualHooks: true,
  });
};

export const deleteItemsByTransferId = async (
  stockTransferId: number,
  transaction?: Transaction
) => {
  return await scoped(models.StockTransferItem).destroy({
    where: { stockTransferId },
    individualHooks: true,
    transaction,
  });
};

export const updateStockTransfer = async (
  id: number,
  data: any,
  transaction?: Transaction
) => {
  return await scoped(models.StockTransfer).update(data, {
    where: { id },
    individualHooks: true,
    transaction,
  });
};

export const updateItemsByTransferId = async (
  stockTransferId: number,
  data: any,
  transaction?: Transaction
) => {
  return await scoped(models.StockTransferItem).update(data, {
    where: { stockTransferId },
    individualHooks: true,
    transaction,
  });
};

export const updateTransferItem = async (
  id: number,
  data: any,
  transaction?: Transaction
) => {
  return await scoped(models.StockTransferItem).update(data, {
    where: { id },
    individualHooks: true,
    transaction,
  });
};

export const findPendingTransferItemsByInventoryIds = async (
  inventoryProductIds: number[],
  excludeTransferId?: number,
  transaction?: Transaction
) => {
  if (!inventoryProductIds.length) return [];

  const where: any = {
    inventoryProductId: { [Op.in]: inventoryProductIds },
    status: STOCK_TRANSFER_ITEM_STATUS.PENDING,
  };

  if (excludeTransferId) {
    where.stockTransferId = { [Op.ne]: excludeTransferId };
  }

  return await scoped(models.StockTransferItem).findAll({
    where,
    include: [
      {
        model: models.StockTransfer,
        as: "stockTransfer",
        attributes: ["id", "code", "status"],
      },
    ],
    transaction,
  });
};

export const findLocationById = async (locationId: number, transaction?: Transaction) => {
  return await scoped(models.Location).findByPk(locationId, { transaction });
};

export const findInventoryProductsForValidation = async (
  inventoryProductIds: number[],
  transaction?: Transaction
) => {
  return await scoped(models.InventoryProduct).findAll({
    where: {
      id: { [Op.in]: inventoryProductIds },
    },
    include: [
      {
        model: models.InventoryProductHold,
        as: "holdItem",
        required: false,
      },
      {
        model: models.InventoryProductHold,
        as: "holdItems",
        required: false,
      },
      {
        model: models.Slab,
        required: false,
      },
      {
        model: models.GenericProduct,
        as: "genericProduct",
        required: false,
      },
      {
        model: models.Bin,
        required: false,
      },
    ],
    transaction,
  });
};

export const relocateInventoryProducts = async (
  inventoryProductIds: number[],
  toLocationId: number,
  transaction?: Transaction
) => {
  return await scoped(models.InventoryProduct).update(
    {
      locationId: toLocationId,
      binId: null,
    },
    {
      where: {
        id: { [Op.in]: inventoryProductIds },
      },
      individualHooks: true,
      transaction,
    }
  );
};

export const relocateSlabs = async (
  inventoryProductIds: number[],
  toLocationId: number,
  transaction?: Transaction
) => {
  if (!inventoryProductIds.length) return;
  return await scoped(models.Slab).update(
    {
      locationId: toLocationId,
    },
    {
      where: {
        inventoryProductId: { [Op.in]: inventoryProductIds },
      },
      individualHooks: true,
      transaction,
    }
  );
};

export const relocateGenericProducts = async (
  inventoryProductIds: number[],
  toLocationId: number,
  transaction?: Transaction
) => {
  if (!inventoryProductIds.length) return;
  return await scoped(models.GenericProduct).update(
    {
      locationId: toLocationId,
    },
    {
      where: {
        inventoryProductId: { [Op.in]: inventoryProductIds },
      },
      individualHooks: true,
      transaction,
    }
  );
};

export const findInventoryProductTransferHistory = async (
  inventoryProductId: number,
  includeAllStatuses: boolean = false
) => {
  const where: any = {
    inventoryProductId,
  };

  if (!includeAllStatuses) {
    where.status = STOCK_TRANSFER_ITEM_STATUS.TRANSFERRED;
  }

  return await scoped(models.StockTransferItem).findAll({
    where,
    include: [
      {
        model: models.StockTransfer,
        as: "stockTransfer",
        attributes: [
          "id",
          "code",
          "transferDate",
          "expectedArrivalDate",
          "reason",
          "remarks",
          "status",
          "submittedAt",
          "confirmedAt",
          "cancelledAt",
          "cancellationReason",
          "createdAt",
        ],
        include: [
          actorInclude("createdBy"),
          actorInclude("submittedBy"),
          actorInclude("confirmedBy"),
          actorInclude("cancelledBy"),
        ],
      },
      {
        model: models.Location,
        as: "fromLocation",
        attributes: locationAttributes,
      },
      {
        model: models.Location,
        as: "toLocation",
        attributes: locationAttributes,
      },
      {
        model: models.Bin,
        as: "fromBin",
        attributes: ["id", "name"],
      },
      {
        model: models.Bin,
        as: "toBin",
        attributes: ["id", "name"],
      },
      {
        model: models.Product,
        as: "product",
        attributes: ["id", "name", "isSlabType"],
      },
    ],
    order: [
      ["transferredAt", "DESC"],
      ["createdAt", "DESC"],
    ],
  });
};
