import * as models from "../models";
import { scoped } from "../utils/scoped";
import { sequelize } from "../config/database";
import { INVENTORY_ITEM_STATUS } from "../constants";

export async function findBinsByLocation(locationId: number) {
  return await scoped(models.Bin).findAll({
    attributes: ["id", "name"],
    include: [
      {
        model: models.Warehouse,
        where: { locationId }, // Filter warehouses by locationId
        attributes: [],
      },
    ],
  });
}

export const createBin = async (payload: any, options: any = {}) => {
  return await scoped(models.Bin).create(payload, options);
};

export const getAllBins = async (status?: string) => {
  const validStatuses = Object.values(INVENTORY_ITEM_STATUS) as string[];
  const statusFilterSql =
    status && validStatuses.includes(status)
      ? `AND ip.status = '${status}'`
      : `AND ip.status NOT IN ('SOLD', 'CANCELED')`;

  return await scoped(models.Bin).findAll({
    attributes: {
      include: [
        [
          sequelize.literal(`(
            SELECT COUNT(*)
            FROM inventory_products AS ip
            WHERE ip.binId = bins.id
              AND ip.clientId = bins.clientId
              AND ip.isSlabType = true
              ${statusFilterSql}
          )`),
          "slabCount",
        ],
        [
          sequelize.literal(`(
            SELECT COUNT(*)
            FROM inventory_products AS ip
            WHERE ip.binId = bins.id
              AND ip.clientId = bins.clientId
              AND ip.isSlabType = false
              ${statusFilterSql}
          )`),
          "genericCount",
        ],
        [
          sequelize.literal(`(
            SELECT COUNT(*)
            FROM inventory_products AS ip
            WHERE ip.binId = bins.id
              AND ip.clientId = bins.clientId
              AND ip.status = '${INVENTORY_ITEM_STATUS.INITIATE}'
          )`),
          "initiatedCount",
        ],
      ],
    },
    include: [
      {
        model: models.Warehouse,
        attributes: ["id", "locationId"],
      },
      {
        model: models.Area,
        as: "area",
        attributes: ["id", "name"],
      },
    ],
  });
};

export const getBinById = async (id: number) => {
  return await scoped(models.Bin).findOne({
    where: { id },
    include: [
      {
        model: models.Warehouse,
        attributes: ["id", "locationId"],
      },
      {
        model: models.Area,
        as: "area",
        attributes: ["id", "name"],
      },
    ],
  });
};

export const updateBin = async (id: number, data: any, options: any = {}) => {
  return await scoped(models.Bin).update(data, { where: { id }, individualHooks: true, ...options });
};

export const deleteBin = async (id: number, options: any = {}) => {
  const bin = await scoped(models.Bin).findOne({
    where: { id },
    ...options,
  });

  if (bin) {
    return await scoped(models.Bin).destroy({ where: { id }, individualHooks: true, ...options });
  }

  return 0;
};
