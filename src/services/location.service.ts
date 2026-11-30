import { AppError } from "../helper/appError";
import * as locationRepository from "../repositories/location.repository";
import * as warehouseRepository from "../repositories/warehouse.repository";
import { sequelize } from "../config/database";
import { requestContext } from "../utils/requestContext";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const createLocation = async (data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.LOCATION_CREATE, async ({ transaction }) => {
    const location = await locationRepository.createLocation(data, transaction);

    // Set locationId in context for subsequent operations (like warehouse creation)
    const store = requestContext.getStore();
    if (store) {
      store.locationId = location.id;
    }

    // Create warehouse for this location
    await warehouseRepository.createWarehouse({
      locationId: location.id,
      clientId: data.clientId
    }, transaction);

    return location.get({ plain: true });
  });
};

export const getLocationById = async (id: number, clientId?: number) => {
  const location = await locationRepository.getLocationById(id, clientId);

  if (!location) {
    throw new AppError("Location not found", 404);
  }

  return location.get({ plain: true });
};

export const updateLocation = async (id: number, data: any, clientId?: number) => {
  return await withAuditEvent(AUDIT_EVENTS.LOCATION_UPDATE, async ({ transaction }) => {
    const location = await locationRepository.getLocationById(id, clientId, transaction);

    if (!location) {
      throw new AppError("Location not found", 404);
    }

    await locationRepository.updateLocation(id, data, clientId, transaction);

    const updatedLocation = await locationRepository.getLocationById(id, clientId, transaction);
    return updatedLocation!.get({ plain: true });
  });
};



/**
 * Attaches slabCount and genericProductCount to each location.
 */
export const attachInventoryCounts = async (locations: any[] | null) => {
  const list = locations || [];
  const { slabs, genericProducts } = await locationRepository.getInventoryCountsByLocation(
    list.map((l: any) => l.id)
  );
  const toMap = (rows: any[]) =>
    new Map(rows.map((r: any) => [Number(r.locationId), Number(r.count)]));
  const slabMap = toMap(slabs);
  const genericMap = toMap(genericProducts);

  return list.map((l: any) => ({
    ...(typeof l.toJSON === "function" ? l.toJSON() : l),
    slabCount: slabMap.get(Number(l.id)) || 0,
    genericProductCount: genericMap.get(Number(l.id)) || 0,
  }));
};
