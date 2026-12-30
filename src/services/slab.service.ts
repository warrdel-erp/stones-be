import { Op, Transaction } from "sequelize";
import { sequelize } from "../config/database";
import { AppError } from "../helper/appError";
import * as siplRepository from "../repositories/sipl.repository";
import * as slabRepository from "../repositories/slab.repository";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import * as productRepository from "../repositories/product.repository";
import * as journalEntryService from "../services/journalEntry.service";
import * as models from "../models";
import { INVENTORY_ITEM_STATUS, RECEIVING_CONDITION } from "../constants";
import { randomId, isSIPLLocked } from "../helper";
import { scoped } from "../utils/scoped";
import * as genericProductRepository from "../repositories/genericProduct.repository";
import * as inventoryProductService from "./inventoryProduct.service";
import {
  decimalAdd,
  decimalDivide,
  decimalGreaterThan,
  decimalMultiply,
} from "../helper/decimal";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export async function getSlabLogsBySlabIdService(slabId: number) {
  return await slabRepository.findByIdWithLogs(slabId);
}

// Get all slabs.
export const fetchAllSlabs = async (filters?: any, transaction?: Transaction, locationId?: number) => {
  return await slabRepository.getAllSlabs(filters, transaction, locationId);
};

// Get only split slabs.
export const fetchSplitSlabs = async (transaction?: Transaction, locationId?: number) => {
  return await slabRepository.getSplitSlabs(transaction, locationId);
};

// Update slab
export const updateSlab = async (slabId: number, updateData: any) => {
  const sipl = await siplRepository.findSIPLBySlabId(slabId);

  if (isSIPLLocked(sipl)) {
    throw new AppError("Slab cannot be updated as the SIPL is locked (received or canceled)", 400);
  }

  return await withAuditEvent(AUDIT_EVENTS.SLAB_UPDATE, async ({ transaction }) => {
    return await slabRepository.updateSlabById(slabId, updateData, transaction);
  });
};

// Bulk update slabs (packaging fields only; receiving dimensions & bin are submitted via Warehouse receiving flow)
const ALLOWED_BULK_PACKAGING_FIELDS = [
  "block",
  "lot",
  "packageLength",
  "packageWidth",
  "notes",
  "slabNumber",
] as const;

export const bulkUpdateSlabs = async (slabsData: Array<{ id: number;[key: string]: any }>) => {
  if (!slabsData || slabsData.length === 0) return 0;

  return await withAuditEvent(AUDIT_EVENTS.SLAB_BULK_UPDATE, async ({ transaction }) => {
    let affectedRows = 0;

    for (const slabData of slabsData) {
      const { id } = slabData;

      if (!id) {
        throw new AppError("id is mandatory to all slabs to update.", 400);
      }

      const slab: any = await scoped(models.Slab).findOne({
        where: { id },
        attributes: ["id", "siplId"],
        transaction,
      });

      if (!slab) {
        throw new AppError(`Slab with id ${id} not found`, 404);
      }

      if (slab.siplId) {
        const sipl: any = await scoped(models.SIPL).findOne({
          where: { id: slab.siplId },
          attributes: ["inventoryReceived", "status"],
          transaction,
        });

        if (isSIPLLocked(sipl)) {
          throw new AppError(`Slab with id ${id} cannot be updated because the SIPL is already received or canceled.`, 400);
        }
      }

      const packagingUpdates: Record<string, any> = {};
      for (const field of ALLOWED_BULK_PACKAGING_FIELDS) {
        if (slabData[field] !== undefined) {
          packagingUpdates[field] = slabData[field];
        }
      }

      if (Object.keys(packagingUpdates).length === 0) {
        continue;
      }

      const [updatedCount] = await slabRepository.updateSlabById(id, packagingUpdates, transaction);
      affectedRows += updatedCount;
    }

    return affectedRows;
  });
};

/**
 * Check if all slabs and generic products in a SIPL are ready for receiving inventory.
 * Requirements:
 * - Root slabs must have packaging details: block, bundle (lot), packageLength > 0, packageWidth > 0
 * - Active (non-broken) slabs must have receiving details: receivingLength > 0, receivingWidth > 0
 * - Broken root slabs must have at least one descending child slab with receivingLength > 0 and receivingWidth > 0
 * - No active inventory product (slab or generic product) may be marked as "requires_inspection"
 * Bin assignment remains optional.
 */
export const checkSiplSlabsFullyFilled = async (siplId: number) => {
  // Fetch slabs and generic products with inventory products
  const [slabs, genericProducts] = await Promise.all([
    slabRepository.getSlabsWithInventoryProductBySiplId(siplId),
    scoped(models.GenericProduct).findAll({
      where: { siplId },
      attributes: ['id', 'inventoryProductId'],
      include: [
        {
          association: 'inventoryProduct',
          attributes: ['id', 'status', 'receivingCondition'],
          required: false,
        },
      ],
    }),
  ]);

  // No slabs and no generic products
  if (slabs.length === 0 && genericProducts.length === 0) {
    return {
      allFilled: false,
      totalSlabs: 0,
      filledSlabs: 0,
      unfilledSlabs: 0,
      unfilledSlabIds: [],
      missingPackagingSlabIds: [],
      missingReceivingSlabIds: [],
      requiresInspectionCount: 0,
      requiresInspectionInventoryProductIds: [],
      message: 'No slabs or generic products found for this SIPL'
    };
  }

  const requiresInspectionInventoryProductIds: number[] = [];

  // Check generic products for Requires Inspection
  genericProducts.forEach((gp: any) => {
    const gpData = gp.get ? gp.get({ plain: true }) : gp;
    const ip = gpData.inventoryProduct;
    if (
      ip &&
      ip.status !== INVENTORY_ITEM_STATUS.BROKEN &&
      ip.receivingCondition === RECEIVING_CONDITION.REQUIRES_INSPECTION
    ) {
      requiresInspectionInventoryProductIds.push(ip.id);
    }
  });

  // Handle generic-only SIPL (no slabs)
  if (slabs.length === 0) {
    const inspectionCount = requiresInspectionInventoryProductIds.length;
    if (inspectionCount > 0) {
      return {
        allFilled: false,
        totalSlabs: 0,
        filledSlabs: 0,
        unfilledSlabs: 0,
        unfilledSlabIds: [],
        missingPackagingSlabIds: [],
        missingReceivingSlabIds: [],
        requiresInspectionCount: inspectionCount,
        requiresInspectionInventoryProductIds,
        message: `${inspectionCount} item(s) are marked as Requires Inspection. Please inspect and update their condition before receiving inventory.`,
      };
    }

    return {
      allFilled: true,
      totalSlabs: 0,
      filledSlabs: 0,
      unfilledSlabs: 0,
      unfilledSlabIds: [],
      missingPackagingSlabIds: [],
      missingReceivingSlabIds: [],
      requiresInspectionCount: 0,
      requiresInspectionInventoryProductIds: [],
      message: 'No slabs found for this SIPL, but generic products are present. Ready for inventory reception.'
    };
  }

  const plainSlabs = slabs.map((s: any) => (s.get ? s.get({ plain: true }) : s));
  const rootSlabs = plainSlabs.filter((s: any) => !s.parentSlabId);
  const childSlabsByParent = new Map<number, any[]>();

  plainSlabs.forEach((s: any) => {
    if (s.parentSlabId) {
      const pid = Number(s.parentSlabId);
      const list = childSlabsByParent.get(pid) || [];
      list.push(s);
      childSlabsByParent.set(pid, list);
    }

    const ip = s.inventoryProduct;
    const isBroken = Boolean(s.isBroken) || ip?.status === INVENTORY_ITEM_STATUS.BROKEN;
    if (
      !isBroken &&
      ip &&
      ip.receivingCondition === RECEIVING_CONDITION.REQUIRES_INSPECTION
    ) {
      requiresInspectionInventoryProductIds.push(ip.id);
    }
  });

  // Process root slabs and check packaging + receiving info
  let filledCount = 0;
  const unfilledSlabIds: number[] = [];
  const missingPackagingSlabIds: number[] = [];
  const missingReceivingSlabIds: number[] = [];

  rootSlabs.forEach((slabData: any) => {
    const hasBlock = slabData.block !== null && slabData.block !== undefined && String(slabData.block).trim().length > 0;
    const hasLot = slabData.lot !== null && slabData.lot !== undefined && String(slabData.lot).trim().length > 0;
    const hasPackageLength = Number(slabData.packageLength) > 0;
    const hasPackageWidth = Number(slabData.packageWidth) > 0;

    const hasPackagingInfo = hasBlock && hasLot && hasPackageLength && hasPackageWidth;

    const isBroken = Boolean(slabData.isBroken) || slabData.inventoryProduct?.status === INVENTORY_ITEM_STATUS.BROKEN;
    let hasReceivingInfo = false;

    if (isBroken) {
      const children = childSlabsByParent.get(Number(slabData.id)) || [];
      hasReceivingInfo =
        children.length > 0 &&
        children.every(
          (child: any) => Number(child.receivingLength) > 0 && Number(child.receivingWidth) > 0
        );
    } else {
      hasReceivingInfo = Number(slabData.receivingLength) > 0 && Number(slabData.receivingWidth) > 0;
    }

    if (!hasPackagingInfo) {
      missingPackagingSlabIds.push(slabData.id);
    }
    if (!hasReceivingInfo) {
      missingReceivingSlabIds.push(slabData.id);
    }

    if (hasPackagingInfo && hasReceivingInfo) {
      filledCount++;
    } else {
      unfilledSlabIds.push(slabData.id);
    }
  });

  const requiresInspectionCount = requiresInspectionInventoryProductIds.length;
  const allFilled =
    filledCount === rootSlabs.length && requiresInspectionCount === 0;

  let message = 'All slabs are fully filled';
  if (missingPackagingSlabIds.length > 0 && missingReceivingSlabIds.length > 0) {
    message = `${unfilledSlabIds.length} slab(s) are missing packaging or receiving details (Block, Bundle, Packaging Length/Width, and Receiving Length/Width)`;
  } else if (missingPackagingSlabIds.length > 0) {
    message = `${missingPackagingSlabIds.length} slab(s) are missing packaging details (Block, Bundle, or Packaging Length/Width)`;
  } else if (missingReceivingSlabIds.length > 0) {
    message = `${missingReceivingSlabIds.length} slab(s) are missing receiving details (Receiving Length/Width). Please submit receiving info first.`;
  } else if (requiresInspectionCount > 0) {
    message = `${requiresInspectionCount} item(s) are marked as Requires Inspection. Please inspect and update their condition before receiving inventory.`;
  }

  return {
    allFilled,
    totalSlabs: rootSlabs.length,
    filledSlabs: filledCount,
    unfilledSlabs: rootSlabs.length - filledCount,
    unfilledSlabIds,
    missingPackagingSlabIds,
    missingReceivingSlabIds,
    requiresInspectionCount,
    requiresInspectionInventoryProductIds,
    message,
  };
};

/**
 * Split a slab into multiple pieces
 * Only IN_INVENTORY InventoryProduct can be split
 * Marks the original slab and InventoryProduct as isBroken
 * Creates new slabs with new barcode, serialNumber, slabNumber, and parentSlabId
 * Creates corresponding InventoryProducts for the new slabs
 * @param slabId - ID of the slab to split
 * @param slabsData - Array of objects containing receivingLength, receivingWidth, and slabNumber for each new piece (validated by middleware)
 * @param userId - ID of the user performing the split
 * @param clientId - ID of the client (for authorization check)
 */
export const splitSlab = async (slabId: number, slabsData: Array<{ receivingLength: number; receivingWidth: number; slabNumber?: number }>, userId?: number, clientId?: number) => {
  const pieces = slabsData.length;

  return await withAuditEvent(AUDIT_EVENTS.SLAB_SPLIT, async ({ transaction }) => {
    // Get the original slab with its inventory product
    const originalSlab: any = await models.Slab.findByPk(slabId, {
      include: [
        {
          association: "inventoryProduct",
          required: true,
        },
        {
          association: "sipl",
          attributes: ["id", "purchaseOrderId"],
        },
      ],
      transaction,
    });

    if (!originalSlab) {
      throw new AppError("Slab not found", 404);
    }

    // Validate that the slab belongs to the correct client
    if (clientId && originalSlab.clientId !== clientId) {
      throw new AppError("Slab does not belong to your client", 403);
    }

    const inventoryProduct = originalSlab.inventoryProduct;

    // Validate total area of split slabs
    validateSplitSlabs(originalSlab, slabsData)

    if (!inventoryProduct) {
      throw new AppError("Slab does not have an associated inventory product", 400);
    }


    // Check if the inventory product status is IN_INVENTORY
    if (inventoryProduct.status !== INVENTORY_ITEM_STATUS.IN_INVENTORY) {
      throw new AppError(
        `Only IN_INVENTORY inventory products can be split. Current status: ${inventoryProduct.status}`,
        400
      );
    }

    // Check if the slab is already broken
    if (originalSlab.isBroken) {
      throw new AppError("This slab is already marked as broken", 400);
    }

    await inventoryProductService.checkTiedToPublishedQuotation(inventoryProduct.id, transaction);

    // Mark the original slab and inventory product as broken
    await scoped(models.Slab).update(
      { isBroken: true, updatedBy: userId },
      { where: { id: slabId }, transaction, individualHooks: true }
    );

    await scoped(models.InventoryProduct).update(
      { status: INVENTORY_ITEM_STATUS.BROKEN, receivingCondition: RECEIVING_CONDITION.BROKEN },
      { where: { id: inventoryProduct.id }, transaction, individualHooks: true }
    );

    // Get the SIPL to get purchaseOrderId if available
    const sipl = originalSlab.sipl;
    const purchaseOrderId = sipl ? sipl.purchaseOrderId : null;
    const siplId = originalSlab.siplId || null;

    // Get selling price from product
    const product: any = await productRepository.getProductByIdSimple(originalSlab.productId, transaction);
    const sellingPrice = product?.singleUnitPrice;

    // Construct base combined number hierarchically
    const baseCombinedNumber = inventoryProduct.combinedNumber || "";

    // Create new InventoryProducts for the split pieces with IN_INVENTORY status and landedUnitCost
    const newInventoryProductsData = Array.from({ length: pieces }, (_, index) => ({
      binId: inventoryProduct.binId,
      combinedNumber: `${baseCombinedNumber}-${index + 1}`,
      isSlabType: true,
      sellingPrice,
      siplId,
      productId: originalSlab.productId,
      clientId: originalSlab.clientId,
      status: INVENTORY_ITEM_STATUS.IN_INVENTORY,
      landedUnitCost: inventoryProduct.landedUnitCost,
      receivedDate: inventoryProduct.receivedDate,
      FOBcost: inventoryProduct.FOBcost,
    }));

    const newInventoryProducts = await scoped(models.InventoryProduct).bulkCreate(
      newInventoryProductsData,
      { transaction, individualHooks: true }
    );

    // Get the last serial number for the SIPL
    const lastSerialNumber = await slabRepository.getLastSerialNumber(purchaseOrderId, siplId);

    // Automatically get the last slab number to increment sequentially
    const lastSlabNumber = await slabRepository.getLastSlabNumber(originalSlab.productId, siplId);

    // Create new slabs for each piece
    const newSlabs = newInventoryProducts.map((invProd: any, index: number) => ({
      serialNumber: lastSerialNumber + index + 1,
      slabNumber: lastSlabNumber + index + 1,
      barcode: randomId().toUpperCase(),
      entryUnit: originalSlab.entryUnit,
      packageLength: slabsData[index].receivingLength, // Packaging data should go into package length & width
      packageWidth: slabsData[index].receivingWidth,
      receivingLength: slabsData[index].receivingLength,
      receivingWidth: slabsData[index].receivingWidth,
      block: originalSlab.block,
      lot: originalSlab.lot,
      notes: originalSlab.notes,
      status: originalSlab.status,
      inventoryProductId: invProd.id,
      purchaseOrderId,
      siplId,
      siplProductId: originalSlab.siplProductId || null,
      productId: originalSlab.productId,
      clientId: originalSlab.clientId,
      parentSlabId: slabId,
      createdBy: userId,
      updatedBy: userId,
      isBroken: false,
    }));

    const createdSlabs = await slabRepository.createSlabs(newSlabs, transaction);

    // Update assetValue for each new split inventory product proportionally
    const originalArea = decimalDivide(decimalMultiply(originalSlab.receivingLength, originalSlab.receivingWidth), 144);
    const originalAssetValue = Number(inventoryProduct.assetValue) || 0;

    for (let i = 0; i < newInventoryProducts.length; i++) {
      const invProd = newInventoryProducts[i];
      const slabData = slabsData[i];
      const area = decimalDivide(decimalMultiply(slabData.receivingLength, slabData.receivingWidth), 144);
      
      let assetValue = 0;
      if (originalArea > 0) {
        assetValue = decimalDivide(decimalMultiply(area, originalAssetValue), originalArea);
      }

      invProd.assetValue = assetValue;
      if (invProd.dataValues) {
        invProd.dataValues.assetValue = assetValue;
      }

      await scoped(models.InventoryProduct).update(
        { assetValue },
        { where: { id: invProd.id }, transaction, individualHooks: true }
      );

      createdSlabs[i].inventoryProduct = invProd;
      if (createdSlabs[i].dataValues) {
        createdSlabs[i].dataValues.inventoryProduct = invProd;
      }
    }

    // Create journal entries for slab split (CR for original, DR for new slabs)
    await journalEntryService.createJournalEntriesForSlabSplit(
      originalSlab,
      inventoryProduct,
      createdSlabs,
      originalSlab.siplId,
      originalSlab.clientId,
      transaction
    );

    return {
      originalSlab: {
        id: originalSlab.id,
        isBroken: true,
      },
      newSlabs: createdSlabs,
    };
  });
};

/**
 * Get split history for a slab
 * Returns the child slab and all its parents (from immediate parent to root)
 */
export const getSlabSplitHistory = async (slabId: number, clientId?: number) => {
  // First verify the slab exists and belongs to the client
  const slab: any = await models.Slab.findByPk(slabId, {
    include: [
      {
        association: "inventoryProduct",
      },
    ],
  });

  if (!slab) {
    throw new AppError("Slab not found", 404);
  }

  // Validate that the slab belongs to the correct client
  if (clientId && slab.clientId !== clientId) {
    throw new AppError("Slab does not belong to your client", 403);
  }

  const history = await slabRepository.getSlabSplitHistory(slabId);

  if (!history) {
    throw new AppError("Could not retrieve split history", 500);
  }

  return history;
};


function validateSplitSlabs(originalSlab: any, slabsData: Array<{ receivingLength: number; receivingWidth: number }>) {

  const originalArea = decimalDivide(
    decimalMultiply(originalSlab.receivingLength, originalSlab.receivingWidth),
    144
  );

  let runningArea = 0;
  let currentLength = 0;
  let currentWidth = 0;

  for (const slab of slabsData) {

    const area = decimalDivide(
      decimalMultiply(slab.receivingLength, slab.receivingWidth),
      144
    );

    runningArea = decimalAdd(runningArea, area);

    currentLength = decimalAdd(currentLength, slab.receivingLength);
    if (decimalGreaterThan(currentLength, originalSlab.receivingLength)) {
      throw new AppError(
        `Total slab length cannot exceed ${originalSlab.receivingLength}`,
        400
      );
    }

    currentWidth = decimalAdd(currentWidth, slab.receivingWidth);

    if (decimalGreaterThan(currentWidth, originalSlab.receivingWidth)) {
      throw new AppError(
        `Total slab width cannot exceed ${originalSlab.receivingWidth}`,
        400
      );
    }

    if (decimalGreaterThan(runningArea, originalArea)) {
      throw new AppError(
        "Total split slab area cannot exceed original slab area",
        400
      );
    }

  }

}

export const deleteSlab = async (slabId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.SLAB_DELETE, async ({ transaction }) => {
    const slab: any = await models.Slab.findByPk(slabId, {
      include: [
        { model: models.SIPL, as: 'sipl' },
        { model: models.InventoryProduct, as: 'inventoryProduct' }
      ],
      transaction
    });

    if (!slab) {
      throw new AppError("Slab not found", 404);
    }

    if (isSIPLLocked(slab.sipl)) {
      throw new AppError("Slab cannot be deleted as the SIPL is locked (received or canceled)", 400);
    }

    if (slab.parentSlabId) {
      throw new AppError("Split child slabs cannot be deleted directly here. Edit the parent slab's receiving info instead.", 400);
    }

    const childSlabs: any[] = await scoped(models.Slab).findAll({
      where: { parentSlabId: slabId },
      attributes: ["id", "inventoryProductId"],
      transaction,
    });
    const childSlabIds = childSlabs.map((c: any) => c.id);
    const childInvProdIds = childSlabs.map((c: any) => c.inventoryProductId).filter(Boolean);

    const { inventoryProductId, siplId } = slab;
    const allSlabIdsToDelete = [...childSlabIds, slabId];
    const allInvProdIdsToDelete = [...childInvProdIds, ...(inventoryProductId ? [inventoryProductId] : [])];

    if (inventoryProductId) {
      const newerInvProd = await scoped(models.InventoryProduct).findOne({
        where: {
          siplId,
          id: {
            [Op.gt]: inventoryProductId,
            ...(childInvProdIds.length > 0 ? { [Op.notIn]: childInvProdIds } : {}),
          },
        },
        transaction
      });

      if (newerInvProd) {
        throw new AppError("Only the last created inventory product for this SIPL can be deleted", 400);
      }

      for (const ipId of allInvProdIdsToDelete) {
        await inventoryProductService.checkTiedToPublishedQuotation(ipId, transaction);
      }

      await models.InventoryProductImage.destroy({
        where: { inventoryProductId: { [Op.in]: allInvProdIdsToDelete } },
        transaction,
        individualHooks: true
      });
    }

    await scoped(models.SlabRemeasurement).destroy({
      where: { slabId: { [Op.in]: allSlabIdsToDelete } },
      transaction,
      individualHooks: true
    });

    if (childSlabIds.length > 0) {
      await scoped(models.Slab).destroy({
        where: { id: { [Op.in]: childSlabIds } },
        transaction,
        individualHooks: true
      });
    }

    await scoped(models.Slab).destroy({
      where: { id: slabId },
      transaction,
      individualHooks: true
    });

    if (allInvProdIdsToDelete.length > 0) {
      await scoped(models.InventoryProduct).destroy({
        where: { id: { [Op.in]: allInvProdIdsToDelete } },
        transaction,
        individualHooks: true
      });
    }

    return { success: true, message: "Slab deleted successfully" };
  });
};
