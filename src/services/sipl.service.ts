import { Op, Transaction } from "sequelize";
import { sequelize } from "../config/database";
import { AppError } from "../helper/appError";
import { PAYMENT_BILL_REFERENCE_TYPES, SIPL_STATUS, CREDIT_NOTE_REFERENCE_TYPES } from "../constants/tableTypes";
import * as models from "../models";

import * as containerRepository from "../repositories/container.repository";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import * as poRepository from "../repositories/purchaseOrder.repository";
import * as requestedPurchaseProductsRepository from "../repositories/requestedPurchaseProduct.repository";
import * as siplRepository from "../repositories/sipl.repository";
import * as siplProductsRepository from "../repositories/siplProducts.repository";
import * as slabRepository from "../repositories/slab.repository";
import * as journalEntryService from "../services/journalEntry.service";
import * as siplService from "../services/sipl.service";
import * as slabService from "../services/slab.service";
import * as paymentBillRepository from "../repositories/paymentBills.repository";
import { PAYMENT_TERMS, INVENTORY_ITEM_STATUS, RECEIVING_CONDITION } from "../constants";
import { randomId, sumDecimal, isSIPLLocked } from "../helper";
import * as genericProductRepository from "../repositories/genericProduct.repository";
import * as productRepository from "../repositories/product.repository";
import * as s3FileService from "../services/s3File.service";
import * as siplFileService from "../services/siplFile.service";
import _ from "lodash";
import * as decimal from "../helper/decimal";
import { withAuditEvent } from "../utils/auditContext";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import { scoped } from "../utils/scoped";
import { SubmitSiplReceivingInfoInput } from "../validators";
import { assertNotPastDate } from "../utils/date.util";
import {
  decimalAdd,
  decimalDivide,
  decimalGreaterThan,
  decimalMultiply,
} from "../helper/decimal";

// Processes the inventory reception by updating slab and generic product statuses.
export const receiveInventory = async (siplId: number, receivedDate: string, clientId: number, locationId: number): Promise<number> => {
  return await withAuditEvent(AUDIT_EVENTS.SIPL_RECEIVE_INVENTORY, async ({ transaction }) => {
    const sipl = await siplRepository.findSIPLByIdSimple(siplId);
    if (!sipl) {
      throw new AppError("SIPL not found.", 404);
    }
    if (isSIPLLocked(sipl)) {
      throw new AppError("Cannot receive inventory. The SIPL is locked (received or canceled).", 400);
    }

    // Check if all slabs are fully filled before receiving inventory
    const slabsCheck = await slabService.checkSiplSlabsFullyFilled(siplId);

    if (!slabsCheck.allFilled) {
      throw new AppError(
        `Cannot receive inventory. ${slabsCheck.message}. Unfilled slab IDs: ${slabsCheck.unfilledSlabIds.join(', ')}`,
        400
      );
    }

    // Update the status of all slabs in the SIPL to IN_INVENTORY.
    const updatedSlab = await slabRepository.updateSlabStatusBySipl(siplId, transaction);

    // Update the status of all generic products in the SIPL to IN_INVENTORY.
    const updatedGenericProduct = await genericProductRepository.updateGenericProductStatusBySipl(siplId, transaction);

    if (!(updatedSlab + updatedGenericProduct)) {
      throw new AppError("No slab and generic product exists.", 400);
    }

    // Update SIPL inventoryReceived status.
    await siplRepository.updateSIPL(
      siplId,
      { inventoryReceived: true, receivingInfoSubmitted: true, receivedDate },
      transaction
    );
    const calculations = await siplService.getSiplCalculations(siplId, transaction);

    // Set landed unit cost and FOB cost for each product in inventory products
    await Promise.all(
      calculations.dataAccordingToProduct.map(
        async (productCalc: any) => {
          // Update landed unit cost and FOB cost in inventory products (not in slabs or generic products)
          return await inventoryProductRepository.setInventoryProductLandedUnitCostAndFOBcost(
            siplId,
            productCalc.product.id,
            productCalc.landedUnitCost,
            productCalc.unitCost,
            transaction
          );
        }
      )
    );

    // Update all related inventory products to IN_INVENTORY and set receivedDate
    await inventoryProductRepository.updateInventoryProductStatusBySipl(
      siplId,
      INVENTORY_ITEM_STATUS.IN_INVENTORY,
      receivedDate,
      transaction
    );

    // Create Journal entry for Inventory Reception START.
    await journalEntryService.createJournalEntryForReceiveInventory(siplId, clientId, transaction, locationId);

    return updatedSlab + updatedGenericProduct; // Return total count of updated items
  });
};

// Create SIPL
export async function createSIPLService(siplData: any, locationId: number, transaction?: Transaction) {
  assertNotPastDate(siplData.expiryDate, "PO Expiry Date");

  const execute = async (tx: Transaction) => {
    const combinedSiplKeys = await siplRepository.getCombinedSIPlNumber(siplData, tx);

    // Create SIPL
    let sipl: any = await siplRepository.createSIPL({ ...siplData, ...combinedSiplKeys }, tx);

    sipl = sipl.get({ plain: true });

    let container;
    if (siplData.container) {
      container = await addContainer({ name: siplData.container }, sipl.id, siplData.clientId, tx);
    }

    const productsWithSIPLId: any[] = [];

    // Create SIPL Products (if provided)
    if (!siplData.products?.length) {
      throw new AppError("SIPL could not be created without products.", 400);
    }

    for (const product of siplData.products) {
      const existingProduct = await requestedPurchaseProductsRepository.findById(
        product.requestedPurchaseProductId,
        tx
      );

      if (!existingProduct) {
        throw new Error(`Requested Product with ID ${product.requestedPurchaseProductId} not found in given PO.`);
      }

      const prod = await models.Product.findByPk(product.productId, { transaction: tx }) as any;
      if (prod?.isSlabType && (product.noOfSlabs === undefined || product.noOfSlabs === null || product.noOfSlabs <= 0)) {
        throw new AppError(`Number of slabs is required for slab product "${prod.name}"`, 400);
      }

      productsWithSIPLId.push({
        ...product,
        siplId: sipl.id,
      });
    }

    await siplProductsRepository.createBulkSIPLProducts(productsWithSIPLId, tx);

    // Create Journal entry for SIPL START.
    const siplJournalEntry = await journalEntryService.createJournalEntryForSIPL(sipl.id, siplData, tx, locationId);
    // Create Journal entry for SIPL END.

    // Create Freight Detail (if provided)
    if (siplData.freightDetail) {
      await poRepository.createFreightDetail(siplData.freightDetail, { siplId: sipl.id }, tx);
    }

    return { sipl, container, siplJournalEntry };
  };

  if (transaction) {
    return await execute(transaction);
  }
  return await withAuditEvent(AUDIT_EVENTS.SIPL_CREATE, async ({ transaction: tx }) => {
    return await execute(tx);
  });
}

export const addContainer = async (containerData: object, siplId: number, clientId: number, transaction?: Transaction) => {
  if (transaction) {
    return await containerRepository.createContainer(
      {
        ...containerData,
        siplId,
        clientId,
      },
      transaction
    );
  }
  return await withAuditEvent(AUDIT_EVENTS.SIPL_ADD_CONTAINER, async ({ transaction: tx }) => {
    return await containerRepository.createContainer(
      {
        ...containerData,
        siplId,
        clientId,
      },
      tx
    );
  });
};

// Create slabs for SIPL
export async function handleCreateSlabs(slabData: any, existingTx?: Transaction) {
  const execute = async (transaction: Transaction) => {
    if (!slabData.quantity || slabData.quantity < 1) {
      throw new Error("Quantity must be at least 1.");
    }

    const sipl: any = await siplRepository.findSIPLByIdSimple(slabData.siplId);

    if (!sipl) {
      throw new AppError("SIPL not found.", 404);
    }

    if (isSIPLLocked(sipl)) {
      throw new AppError("Cannot add slabs. The SIPL is locked (received or canceled).", 400);
    }

    const sellingPrice = (await productRepository.getProductByIdSimple(slabData.productId, transaction))?.singleUnitPrice;

    // Create a new InventoryProduct for each Slab with combined numbers
    const inventoryProducts: any = await inventoryProductRepository.createInventoryProductsWithCombinedNumbers(
      slabData.binId,
      slabData.quantity,
      slabData.siplId,
      true, // isSlabType = true for slabs
      sellingPrice,
      slabData.productId,
      slabData.clientId,
      transaction
    );

    const lastSerialNumber = await slabRepository.getLastSerialNumber(sipl.purchaseOrderId, slabData.siplId);
    let lastSlabNumber = await slabRepository.getLastSlabNumber(slabData.productId, slabData.siplId);

    if (slabData.slabNumber > lastSlabNumber) {
      lastSlabNumber = Number(slabData.slabNumber) - 1;
    }

    // Pair each slab with its own inventory product
    const slabs = inventoryProducts.map((inventoryProduct: any, index: number) => ({
      ...slabData, // Ensure each slab has unique data
      inventoryProductId: inventoryProduct.id,
      purchaseOrderId: sipl.purchaseOrderId,
      serialNumber: lastSerialNumber + index + 1,
      slabNumber: lastSlabNumber + index + 1,
      barcode: randomId().toUpperCase(),
    }));

    const createdSlabs = await slabRepository.createSlabs(slabs, transaction);

    // Newly added slabs do not have receiving dimensions yet, so mark receiving info as pending again
    if (sipl.receivingInfoSubmitted) {
      await siplRepository.updateSIPL(slabData.siplId, { receivingInfoSubmitted: false }, transaction);
    }

    return createdSlabs;
  };

  if (existingTx) {
    return await execute(existingTx);
  }
  return await withAuditEvent(AUDIT_EVENTS.SIPL_ADD_SLAB, async ({ transaction }) => {
    return await execute(transaction);
  });
}

// Create generic Products for SIPL
export async function handleCreateGenericProduct(data: any, existingTx?: Transaction) {
  const execute = async (transaction: Transaction) => {
    if (!data.quantity || data.quantity < 1) {
      throw new Error("Quantity must be at least 1.");
    }

    const sipl: any = await siplRepository.findSIPLByIdSimple(data.siplId);

    if (!sipl) {
      throw new AppError("SIPL not found.", 404);
    }

    if (isSIPLLocked(sipl)) {
      throw new AppError("Cannot add generic products. The SIPL is locked (received or canceled).", 400);
    }

    const product = await productRepository.getProductByIdSimple(data.productId, transaction);

    const sellingPrice = product?.singleUnitPrice;

    // Create a new InventoryProduct for each generic Product with combined numbers
    const inventoryProducts: any = await inventoryProductRepository.createInventoryProductsWithCombinedNumbers(
      data.binId,
      data.quantity,
      data.siplId,
      false, // isSlabType = false for generic products
      sellingPrice,
      data.productId,
      data.clientId,
      transaction
    );

    // Pair each generic Product with its own inventory product
    const genericProduct = inventoryProducts.map((inventoryProduct: any, index: number) => ({
      ...data, // Ensure each generic Product has unique data
      inventoryProductId: inventoryProduct.id,
      purchaseOrderId: sipl.purchaseOrderId,
      barcode: randomId().toUpperCase(),
    }));

    const createdGenericProduct = await genericProductRepository.createGenericProduct(genericProduct, transaction);

    return createdGenericProduct;
  };

  if (existingTx) {
    return await execute(existingTx);
  }
  return await withAuditEvent(AUDIT_EVENTS.SIPL_ADD_GENERIC_PRODUCT, async ({ transaction }) => {
    return await execute(transaction);
  });
}

// Get new PO number
export const getInvoiceNumber = async () => {
  return await siplRepository.getInvoiceNumber();
};

// get SIPL by ID
export const getSIPLById = async (id: number) => {
  let sipl: any = await siplRepository.findSIPLById(id);

  if (!sipl) {
    throw new AppError("SIPL does not found", 400);
  }

  sipl = sipl?.get({ plain: true });

  if (!sipl) {
    throw new Error("SIPL not found");
  }

  if (sipl.s3File && sipl.s3File.s3Bucket && sipl.s3File.s3Key) {
    sipl.s3File.url = await s3FileService.generateSignedGetUrl(sipl.s3File.s3Bucket, sipl.s3File.s3Key);
  }

  // Fetch multi-file documents attached to this SIPL (with signed URLs, linked bills, and per-file AI status)
  const siplFiles = await siplFileService.getSiplFilesWithDetails(id);
  sipl.files = siplFiles;

  // Calculate totalReceivedQuantity, totalPackagingQuantity, and condition counts
  let siplRequiresInspectionCount = 0;
  let siplBrokenSlabsCount = 0;
  let siplGoodItemsCount = 0;

  sipl.siplProducts = sipl.siplProducts.map((siplProduct: any) => {
    const slabs = siplProduct.slabs || [];
    const genericProducts = siplProduct.genericProducts || [];

    const rootSlabs = slabs.filter((s: any) => !s.parentSlabId);
    const activeSlabs = slabs.filter(
      (s: any) => !s.isBroken && s.inventoryProduct?.status !== INVENTORY_ITEM_STATUS.BROKEN
    );

    const totalReceivedQuantity = sumDecimal(activeSlabs, "receivedSqrFt");
    const totalPackagingQuantity = sumDecimal(rootSlabs, "packagedSqrFt");
    const itemUnitCost = totalPackagingQuantity ? decimalDivide(siplProduct.totalCost, totalPackagingQuantity) : 0;

    let productRequiresInspectionCount = 0;
    let productBrokenSlabsCount = 0;

    slabs.forEach((s: any) => {
      const ip = s.inventoryProduct;
      const isBroken = Boolean(s.isBroken) || ip?.status === INVENTORY_ITEM_STATUS.BROKEN;
      if (isBroken) {
        productBrokenSlabsCount++;
        siplBrokenSlabsCount++;
      } else if (ip?.receivingCondition === RECEIVING_CONDITION.REQUIRES_INSPECTION) {
        productRequiresInspectionCount++;
        siplRequiresInspectionCount++;
      } else {
        siplGoodItemsCount++;
      }
    });

    genericProducts.forEach((gp: any) => {
      const ip = gp.inventoryProduct;
      if (ip?.status === INVENTORY_ITEM_STATUS.BROKEN) {
        productBrokenSlabsCount++;
        siplBrokenSlabsCount++;
      } else if (ip?.receivingCondition === RECEIVING_CONDITION.REQUIRES_INSPECTION) {
        productRequiresInspectionCount++;
        siplRequiresInspectionCount++;
      } else {
        siplGoodItemsCount++;
      }
    });

    return {
      ...siplProduct,
      totalReceivedQuantity,
      totalPackagingQuantity,
      itemUnitCost,
      requiresInspectionCount: productRequiresInspectionCount,
      brokenSlabsCount: productBrokenSlabsCount,
    };
  });

  // Calculate total for every bill and attach linked bill documents
  sipl.bills = sipl.bills.map((bill: any) => {
    const total = bill.billItems.reduce((total: number, billItem: any) => total + Number(billItem.amount), 0);
    const attachedFiles = siplFiles.filter((f: any) => Number(f.billId) === Number(bill.id));
    return {
      ...bill,
      total,
      files: attachedFiles,
    };
  });

  const calculations = await getSiplCalculations(id);

  let totalPaidBillAmount = 0;

  await Promise.all(
    sipl.bills.map(async (bill: any) => {
      totalPaidBillAmount += await paymentBillRepository.getTotalPaidAmountOfBill(
        bill.id,
        PAYMENT_BILL_REFERENCE_TYPES.BILL
      );
    })
  );

  const totalPaidSiloAmount = await paymentBillRepository.getTotalPaidAmountOfBill(
    sipl.id,
    PAYMENT_BILL_REFERENCE_TYPES.SIPL
  );

  const creditNotes = await models.CreditDebitNote.findAll({
    where: {
      referenceType: CREDIT_NOTE_REFERENCE_TYPES.SIPL,
      referenceId: id
    }
  });

  sipl.creditNotes = creditNotes.map((cn: any) => cn.get({ plain: true }));

  const latestTempItem: any = await models.TempAiExtractedSiplItem.findOne({
    where: {
      siplId: id,
    },
    order: [["createdAt", "DESC"]],
  });

  let aiScanStatus: "none" | "pending" | "confirmed" = "none";
  let pendingDraftCount = 0;
  let confirmedCount = 0;
  let tempExtractedItems = null;

  if (latestTempItem) {
    if (latestTempItem.status === "pending") {
      aiScanStatus = "pending";
      pendingDraftCount = Array.isArray(latestTempItem.extractedData) ? latestTempItem.extractedData.length : 0;
      tempExtractedItems = { tempId: latestTempItem.id, items: latestTempItem.extractedData || [] };
    } else if (latestTempItem.status === "confirmed") {
      aiScanStatus = "confirmed";
      confirmedCount = Array.isArray(latestTempItem.extractedData) ? latestTempItem.extractedData.length : 0;
    }
  }

  const isScanned = aiScanStatus === "pending";
  const isScanConfirmed = aiScanStatus === "confirmed";

  return {
    ...sipl,
    ...calculations,
    totalPaidBillAmount,
    totalPaidSiloAmount,
    requiresInspectionCount: siplRequiresInspectionCount,
    brokenSlabsCount: siplBrokenSlabsCount,
    goodItemsCount: siplGoodItemsCount,
    isScanned,
    isScanConfirmed,
    aiScanStatus,
    pendingDraftCount,
    confirmedCount,
    tempExtractedItems,
  };
};

// Get SIPL by ID
export const getSIPLByIdSimple = async (id: number) => {
  let sipl: any = await siplRepository.findSIPLByIdSimple(id);
  if (!sipl) {
    throw new AppError("SIPL does not found", 400);
  }
  sipl = sipl?.get({ plain: true });
  if (!sipl) {
    throw new Error("SIPL not found");
  }
  return sipl;
}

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
  let { rows, count }: any = await siplRepository.getAllSIPLs(
    page,
    limit,
    clientId,
    supplierId,
    inventoryReceived,
    search,
    receivingInfoSubmitted,
    requiresInspection
  );

  const siplIds = rows.map((r: any) => Number(r.id)).filter(Boolean);
  const conditionCountsMap = await siplRepository.getReceivingConditionCountsBySiplIds(siplIds);

  rows = await Promise.all(rows.map(async (sipl: any) => {
    sipl = sipl.get({ plain: true });

    if (sipl.s3File && sipl.s3File.s3Bucket && sipl.s3File.s3Key) {
      sipl.s3File.url = await s3FileService.generateSignedGetUrl(sipl.s3File.s3Bucket, sipl.s3File.s3Key);
    }

    if (sipl.purchaseOrder?.supplier?.paymentTerms) {
      sipl.purchaseOrder.supplier.paymentTerms = PAYMENT_TERMS.find((e) => e.id == sipl.purchaseOrder.supplier.paymentTerms);
    }

    sipl.calculations = await getSiplCalculations(sipl.id);
    const counts = conditionCountsMap[Number(sipl.id)] || { requiresInspectionCount: 0, brokenSlabsCount: 0 };
    sipl.requiresInspectionCount = counts.requiresInspectionCount;
    sipl.brokenSlabsCount = counts.brokenSlabsCount;

    return sipl;
  }))

  return {
    total: count,
    page,
    limit,
    data: rows,
  };
};

// get common calculations for SIPL
export const getSiplCalculations = async (siplId: number, transaction?: Transaction) => {
  const siplData = (await siplRepository.findSIPLById(siplId, transaction))?.get({ plain: true });

  // Calculate other bills total amount.
  const totalBillsCharges = siplData.bills.reduce(
    (total: number, bill: any) =>
      total + bill.billItems.reduce((sum: number, billItem: any) => sum + Number(billItem.amount), 0),
    0
  );

  // Calculate total trade services amount
  const totalTradeServicesAmount = sumDecimal(
    (siplData.tradeServices || []).map((ts: any) => ({
      amount: Number(ts.quantity || 0) * Number(ts.price || 0),
    })),
    "amount"
  );

  // Calculate total area of root slabs that were packaged (exclude split child slabs).
  const totalPackagingArea = Number(
    siplData.siplProducts
      .reduce(
        (sum: number, siplProduct: any) => {
          const rootSlabs = (siplProduct.slabs || []).filter((s: any) => !s.parentSlabId);
          return sum + sumDecimal(rootSlabs, "packagedSqrFt");
        },
        0
      )
  );

  // Total quantity exists in a SIPL
  const totalQuantity = sumDecimal(siplData.siplProducts, "quantity");

  // Total amount of a SIPL (products + trade services)
  const totalProductsAmount = sumDecimal(
    siplData.siplProducts.map((sp: any) => ({
      amount: sp.quantity * sp.unitPrice,
    })),
    "amount"
  );


  // Calculate total received quantity across all active (non-broken) products.
  const totalReceivingQuantity = siplData.siplProducts.reduce(
    (sum: number, siplProduct: any) => {
      const activeSlabs = (siplProduct.slabs || []).filter(
        (s: any) => !s.isBroken && s.inventoryProduct?.status !== INVENTORY_ITEM_STATUS.BROKEN
      );
      const productReceivedQty = siplProduct.requestedPurchaseProduct?.product?.isSlabType
        ? sumDecimal(activeSlabs, "receivedSqrFt")
        : (siplProduct.genericProducts?.length || 0);
      return decimal.decimalAdd(sum, productReceivedQty);
    },
    0
  );

  // Cost basis quantity falls back to root packaging area when receiving dimensions are not yet entered.
  const totalCostBasisQuantity = siplData.siplProducts.reduce(
    (sum: number, siplProduct: any) => {
      let productBasisQty: number;
      if (siplProduct.requestedPurchaseProduct?.product?.isSlabType) {
        const activeSlabs = (siplProduct.slabs || []).filter(
          (s: any) => !s.isBroken && s.inventoryProduct?.status !== INVENTORY_ITEM_STATUS.BROKEN
        );
        const rootSlabs = (siplProduct.slabs || []).filter((s: any) => !s.parentSlabId);
        const receivedArea = sumDecimal(activeSlabs, "receivedSqrFt");
        productBasisQty = receivedArea > 0 ? receivedArea : sumDecimal(rootSlabs, "packagedSqrFt");
      } else {
        productBasisQty = siplProduct.genericProducts?.length || 0;
      }
      return decimal.decimalAdd(sum, productBasisQty);
    },
    0
  );

  // Fetch credit notes
  const creditNotes = await models.CreditDebitNote.findAll({
    where: {
      referenceType: CREDIT_NOTE_REFERENCE_TYPES.SIPL,
      referenceId: siplId,
      status: { [Op.ne]: 'canceled' }
    },
    transaction,
  });
  
  const allNotes = creditNotes.map((cn: any) => cn.get({ plain: true }));
  const totalCreditNotesAmount = sumDecimal(allNotes.filter((cn: any) => cn.type === 'credit'), "amount");
  const totalDebitNotesAmount = sumDecimal(allNotes.filter((cn: any) => cn.type === 'debit'), "amount");

  const totalAmountBeforeNotes = sumDecimal([totalProductsAmount, totalTradeServicesAmount, totalBillsCharges]);
  const totalAmount = Number(decimal.decimalAdd(decimal.decimalSubtract(totalAmountBeforeNotes, totalCreditNotesAmount), totalDebitNotesAmount));

  // Unit freight (D / B) is based on total received quantity (or packaging fallback if receiving dimensions aren't filled yet).
  const unitBillPrice = totalCostBasisQuantity > 0 ? decimalDivide(totalBillsCharges, totalCostBasisQuantity) : 0;
  const unitServicePrice = totalQuantity > 0 ? decimalDivide(totalTradeServicesAmount, totalQuantity) : 0;
  const netNoteEffect = decimal.decimalSubtract(totalCreditNotesAmount, totalDebitNotesAmount);
  const unitCreditNotePrice = totalQuantity > 0 ? decimalDivide(netNoteEffect, totalQuantity) : 0;

  // Calculation according to product.
  const dataAccordingToProduct = siplData.siplProducts.map((siplProduct: any) => {
    const activeSlabs = (siplProduct.slabs || []).filter(
      (s: any) => !s.isBroken && s.inventoryProduct?.status !== INVENTORY_ITEM_STATUS.BROKEN
    );
    const rootSlabs = (siplProduct.slabs || []).filter((s: any) => !s.parentSlabId);

    // total received area as per product (active/non-broken slabs only).
    let totalReceivedQuantity = sumDecimal(activeSlabs, "receivedSqrFt");

    if (!siplProduct.requestedPurchaseProduct.product.isSlabType) {
      totalReceivedQuantity = siplProduct.genericProducts.length;
    }

    // total packaging area as per product (root packaged slabs only).
    let totalPackagingAreaPerProduct = sumDecimal(rootSlabs, "packagedSqrFt");

    if (!siplProduct.requestedPurchaseProduct.product.isSlabType) {
      totalPackagingAreaPerProduct = siplProduct.genericProducts.length;
    }

    // Effective quantity for cost calculations: use received qty when entered, else fall back to packaging area.
    const costBasisQty = totalReceivedQuantity > 0 ? totalReceivedQuantity : totalPackagingAreaPerProduct;

    // Total SIPL price as per product.
    const totalSIPLProductPrice = siplProduct.quantity * siplProduct.unitPrice;
    const totalPackagingPrice = totalPackagingAreaPerProduct * siplProduct.unitPrice;

    const unitCost = siplProduct.unitPrice;

    // Net unit cost (C = A / B): total billed product cost divided by received quantity (or packaging fallback).
    const netUnitCost =
      costBasisQty > 0
        ? decimalDivide(totalSIPLProductPrice, costBasisQty)
        : 0;

    // Allocated freight for this product based on its share of effective quantity (D_i = D * B_i / B_total).
    const totalFreight =
      totalCostBasisQuantity > 0 && costBasisQty > 0
        ? decimalDivide(decimalMultiply(totalBillsCharges, costBasisQty), totalCostBasisQuantity)
        : 0;

    // Unit freight (E = D / B) for this product.
    const unitFreight = costBasisQty > 0 ? unitBillPrice : 0;

    // Total landed unit cost (F = C + E), adjusted by any trade services and credit/debit notes.
    let landedUnitCost =
      costBasisQty > 0
        ? decimal.decimalSum([Number(netUnitCost), Number(unitFreight), Number(unitServicePrice)])
        : 0;
    if (costBasisQty > 0) {
      landedUnitCost = Number(decimal.decimalSubtract(landedUnitCost, Number(unitCreditNotePrice)));
    }

    let data: object = {}

    if (!siplProduct.requestedPurchaseProduct.product.isSlabType) {
      data = {
        siplProductId: siplProduct.id,
        product: {
          id: siplProduct.requestedPurchaseProduct.product.id,
          name: siplProduct.requestedPurchaseProduct.product.name,
          isSlabType: siplProduct.requestedPurchaseProduct.product.isSlabType,
        },

        totalGenericQuantity: siplProduct.genericProducts.length,

        siplProductQuantity: siplProduct.quantity,

        totalPrice: totalSIPLProductPrice,
        totalPackagingPrice,
        totalFreight,
        unitFreight,

        unitCost,
        netUnitCost,
        landedUnitCost,
      };
    } else {
      data = {
        siplProductId: siplProduct.id,
        product: {
          id: siplProduct.requestedPurchaseProduct.product.id,
          name: siplProduct.requestedPurchaseProduct.product.name,
          isSlabType: siplProduct.requestedPurchaseProduct.product.isSlabType,
        },

        siplProductQuantity: siplProduct.quantity,

        totalSlabs: activeSlabs.length,
        totalPrice: totalSIPLProductPrice,
        totalPackagingPrice,
        totalFreight,
        unitFreight,

        totalReceivedArea: totalReceivedQuantity,
        totalPackagingArea: totalPackagingAreaPerProduct,

        unitCost,
        netUnitCost,
        landedUnitCost,
      };
    }

    return data;
  });

  const totalItemPrice = sumDecimal(dataAccordingToProduct, "totalPrice");
  const totalPackagingPrice = sumDecimal(dataAccordingToProduct, "totalPackagingPrice");
  
  const diffBeforeNotes = Number(decimal.decimalSubtract(Number(totalPackagingPrice), Number(totalItemPrice)));
  const diffAfterDebitNotes = Number(decimal.decimalSubtract(diffBeforeNotes, totalDebitNotesAmount));
  const packagingBilledDifference = Number(decimal.decimalAdd(diffAfterDebitNotes, totalCreditNotesAmount));

  return {
    dataAccordingToProduct,
    totalBillsCharges,
    totalPackagingArea,
    totalReceivingQuantity,
    totalQuantity,
    totalAmountBeforeNotes,
    totalCreditNotesAmount,
    totalDebitNotesAmount,
    totalAmount,
    totalItemPrice,
    totalPackagingPrice,
    packagingBilledDifference,
    unitBillCharge: unitBillPrice,
    totalTradeServicesAmount,
    unitServicePrice,
    inventoryReceived: siplData.inventoryReceived,
  };
};

export const getSIPLByVendor = async (vendorId: number) => {
  let sipls: any[] = await siplRepository.getSIPLByVendor(vendorId);

  sipls = await Promise.all(
    sipls.map(async (sipl) => {
      sipl = sipl.get({ plain: true });
      const calculations = await getSiplCalculations(sipl.id);

      return { 
        ...sipl, 
        totalAmount: calculations.totalAmount,
        totalAmountBeforeNotes: calculations.totalAmountBeforeNotes,
        totalCreditNotesAmount: calculations.totalCreditNotesAmount,
        totalDebitNotesAmount: calculations.totalDebitNotesAmount
      };
    })
  );

  return sipls;
};

export const getOverdueSIPLsByVendor = async (vendorId: number, clientId: number, page: number, limit: number) => {
  let { rows, count }: any = await siplRepository.getOverdueSIPLsByVendor(vendorId, clientId, page, limit);

  rows = await Promise.all(
    rows.map(async (sipl: any) => {
      sipl = sipl.get({ plain: true });
      const calculations = await getSiplCalculations(sipl.id);

      return { 
        ...sipl, 
        totalAmount: calculations.totalAmount,
        totalAmountBeforeNotes: calculations.totalAmountBeforeNotes,
        totalCreditNotesAmount: calculations.totalCreditNotesAmount,
        totalDebitNotesAmount: calculations.totalDebitNotesAmount
      };
    })
  );

  return {
    total: count,
    page,
    limit,
    data: rows,
  };
};

// Get all barcode of an SIPL
export const getAllBarcode: any = async (siplId: number) => {
  return await slabRepository.getOnlyBarcode(siplId);
};

export const getAllQrCodes: any = async (siplId: number) => {
  return await inventoryProductRepository.getQrCodesBySiplId(siplId);
};

// Get new combined slab number
export const getNewCombinedSlabNumberService = async (siplId: number) => {
  return await inventoryProductRepository.getNewCombinedNumber(siplId);
};

// Get all containers of a SIPL
export const getSIPLContainers = async (siplId: number) => {
  return await containerRepository.getContainersBySiplId(siplId);
};

export const cancelSIPLService = async (siplId: number, locationId: number, clientId: number, transaction?: Transaction) => {
  const execute = async (tx: Transaction) => {
    const sipl = await siplRepository.findSIPLById(siplId, tx);

    if (!sipl) {
      throw new AppError("SIPL not found", 404);
    }

    const siplData = sipl.get({ plain: true });

    if (siplData.inventoryReceived) {
      throw new AppError("Cannot cancel an SIPL that has already been received.", 400);
    }

    if (siplData.status === 'canceled') {
      throw new AppError("SIPL is already canceled.", 400);
    }

    // 1. Update SIPL status to 'canceled'
    await siplRepository.updateSIPL(siplId, { status: SIPL_STATUS.CANCELED }, tx);

    // 2. Update all inventory products for this SIPL to 'CANCELED'
    await inventoryProductRepository.updateInventoryProductStatusBySipl(
      siplId,
      INVENTORY_ITEM_STATUS.CANCELED,
      null as any,
      tx
    );

    // 3. Reverse journal entries
    await journalEntryService.reverseJournalEntriesForSIPL(siplId, tx, locationId);

    // 4. Cancel credit notes and reverse their entries
    const creditNotes = await models.CreditDebitNote.findAll({
      where: {
        referenceType: CREDIT_NOTE_REFERENCE_TYPES.SIPL,
        referenceId: siplId,
        status: { [Op.ne]: 'canceled' }
      },
      transaction: tx
    });

    if (creditNotes && creditNotes.length > 0) {
      await models.CreditDebitNote.update(
        { status: 'canceled' },
        {
          where: {
            referenceType: CREDIT_NOTE_REFERENCE_TYPES.SIPL,
            referenceId: siplId,
          },
          transaction: tx,
          individualHooks: true
        }
      );
      await journalEntryService.reverseJournalEntriesForSiplCreditNotes(siplId, tx, locationId);
    }

    return { success: true, message: "SIPL canceled successfully" };
  };

  if (transaction) {
    return await execute(transaction);
  }
  return await withAuditEvent(AUDIT_EVENTS.SIPL_CANCEL, async ({ transaction: tx }) => {
    return await execute(tx);
  });
};

// Submit or update receiving info (receivingLength, receivingWidth, condition, broken descending slabs, optional bin) for an SIPL before inventory is received
export const submitSiplReceivingInfo = async (
  siplId: number,
  payload: SubmitSiplReceivingInfoInput,
  userId?: number
) => {
  return await withAuditEvent(AUDIT_EVENTS.SIPL_SUBMIT_RECEIVING_INFO, async ({ transaction }) => {
    const sipl: any = await siplRepository.findSIPLByIdScoped(siplId, transaction, true);
    if (!sipl) {
      throw new AppError("SIPL not found.", 404);
    }

    if (isSIPLLocked(sipl)) {
      throw new AppError(
        "Cannot update receiving info. The SIPL is locked (inventory already received or canceled).",
        400
      );
    }

    // Fetch all root slabs (parentSlabId is null) with their inventory product
    const existingRootSlabs: any[] = await scoped(models.Slab).findAll({
      where: { siplId, parentSlabId: { [Op.is]: null } },
      include: [
        {
          association: "inventoryProduct",
          required: false,
        },
      ],
      transaction,
    });

    const existingGenericProducts: any[] = await scoped(models.GenericProduct).findAll({
      where: { siplId },
      attributes: ["id", "inventoryProductId"],
      transaction,
    });

    if (existingRootSlabs.length === 0 && existingGenericProducts.length === 0) {
      throw new AppError("No inventory products found for this SIPL. Add packaging info first.", 400);
    }

    const existingSlabMap = new Map<number, any>(
      existingRootSlabs.map((s: any) => [Number(s.id), s.get({ plain: true })])
    );
    const existingGenericMap = new Map<number, any>(
      existingGenericProducts.map((g: any) => [Number(g.id), g.get({ plain: true })])
    );

    const submittedSlabs = payload.slabs || [];
    const submittedGenerics = payload.genericProducts || [];

    // Ensure every submitted slab belongs to this SIPL's root slabs and no duplicates
    const seenSlabIds = new Set<number>();
    for (const s of submittedSlabs) {
      if (!existingSlabMap.has(s.id)) {
        throw new AppError(`Slab ID ${s.id} does not belong to this SIPL.`, 400);
      }
      if (seenSlabIds.has(s.id)) {
        throw new AppError(`Duplicate slab ID ${s.id} in request.`, 400);
      }
      seenSlabIds.add(s.id);
    }

    // Ensure every root slab in the SIPL has receiving info supplied
    if (seenSlabIds.size !== existingSlabMap.size) {
      const missingIds = Array.from(existingSlabMap.keys()).filter((id) => !seenSlabIds.has(id));
      throw new AppError(
        `Receiving info is required for all slabs in this SIPL. Missing ${missingIds.length} slab(s).`,
        400
      );
    }

    // Ensure every submitted generic product belongs to this SIPL
    const seenGenericIds = new Set<number>();
    for (const g of submittedGenerics) {
      if (!existingGenericMap.has(g.id)) {
        throw new AppError(`Generic product ID ${g.id} does not belong to this SIPL.`, 400);
      }
      if (seenGenericIds.has(g.id)) {
        throw new AppError(`Duplicate generic product ID ${g.id} in request.`, 400);
      }
      seenGenericIds.add(g.id);
    }

    // Validate broken pieces dimensions against parent slab packaging dimensions
    for (const s of submittedSlabs) {
      const condition = s.condition || RECEIVING_CONDITION.GOOD;
      if (condition === RECEIVING_CONDITION.BROKEN) {
        const parentSlab = existingSlabMap.get(s.id);
        const pieces = s.brokenPieces || [];
        if (pieces.length < 1) {
          throw new AppError(
            `Slab ${parentSlab?.inventoryProduct?.combinedNumber || s.id} is marked Broken and requires at least one descending slab piece.`,
            400
          );
        }

        const parentPkgLength = Number(parentSlab?.packageLength) || 0;
        const parentPkgWidth = Number(parentSlab?.packageWidth) || 0;
        const parentPkgArea =
          parentPkgLength > 0 && parentPkgWidth > 0
            ? decimalDivide(decimalMultiply(parentPkgLength, parentPkgWidth), 144)
            : 0;

        let runningArea = 0;
        for (const piece of pieces) {
          if (parentPkgLength > 0 && decimalGreaterThan(piece.receivingLength, parentPkgLength)) {
            throw new AppError(
              `Descending piece length (${piece.receivingLength}) cannot exceed original slab packaging length (${parentPkgLength}) for slab ${parentSlab?.inventoryProduct?.combinedNumber || s.id}.`,
              400
            );
          }
          if (parentPkgWidth > 0 && decimalGreaterThan(piece.receivingWidth, parentPkgWidth)) {
            throw new AppError(
              `Descending piece width (${piece.receivingWidth}) cannot exceed original slab packaging width (${parentPkgWidth}) for slab ${parentSlab?.inventoryProduct?.combinedNumber || s.id}.`,
              400
            );
          }
          const pieceArea = decimalDivide(decimalMultiply(piece.receivingLength, piece.receivingWidth), 144);
          runningArea = decimalAdd(runningArea, pieceArea);
        }

        if (parentPkgArea > 0 && decimalGreaterThan(runningArea, parentPkgArea)) {
          throw new AppError(
            `Total descending pieces area (${runningArea.toFixed(2)} SF) cannot exceed original slab packaging area (${parentPkgArea.toFixed(2)} SF) for slab ${parentSlab?.inventoryProduct?.combinedNumber || s.id}.`,
            400
          );
        }
      }
    }

    // Validate all non-null binIds across slabs, broken pieces, and generic products
    const allBinIds: Array<number | null | undefined> = [
      ...submittedSlabs.map((s) => s.binId),
      ...submittedSlabs.flatMap((s) => (s.brokenPieces || []).map((p) => p.binId)),
      ...submittedGenerics.map((g) => g.binId),
    ];
    const uniqueBinIds = Array.from(
      new Set(allBinIds.filter((binId): binId is number => typeof binId === "number" && binId > 0))
    );

    if (uniqueBinIds.length > 0) {
      const validBins: any[] = await scoped(models.Bin).findAll({
        where: { id: { [Op.in]: uniqueBinIds } },
        attributes: ["id"],
        transaction,
      });
      if (validBins.length !== uniqueBinIds.length) {
        throw new AppError("One or more selected bins are invalid or not available in this location.", 400);
      }
    }

    // Remove any previously generated pre-receive child slabs for this SIPL so edits/reversals stay clean and sequential
    const existingChildSlabs: any[] = await scoped(models.Slab).findAll({
      where: { siplId, parentSlabId: { [Op.ne]: null } },
      attributes: ["id", "inventoryProductId"],
      transaction,
    });

    if (existingChildSlabs.length > 0) {
      const childSlabIds = existingChildSlabs.map((c: any) => c.id);
      const childInvProdIds = existingChildSlabs
        .map((c: any) => c.inventoryProductId)
        .filter(Boolean);

      await scoped(models.SlabRemeasurement).destroy({
        where: { slabId: { [Op.in]: childSlabIds } },
        transaction,
        individualHooks: true,
      });

      if (childInvProdIds.length > 0) {
        await models.InventoryProductImage.destroy({
          where: { inventoryProductId: { [Op.in]: childInvProdIds } },
          transaction,
          individualHooks: true,
        });
      }

      await scoped(models.Slab).destroy({
        where: { id: { [Op.in]: childSlabIds } },
        transaction,
        individualHooks: true,
      });

      if (childInvProdIds.length > 0) {
        await scoped(models.InventoryProduct).destroy({
          where: { id: { [Op.in]: childInvProdIds } },
          transaction,
          individualHooks: true,
        });
      }
    }

    // Track sequential serialNumber and per-product slabNumber for newly created descending slabs
    let runningSerialNumber = await slabRepository.getLastSerialNumber(
      sipl.purchaseOrderId,
      siplId,
      transaction
    );
    const runningSlabNumberByProduct = new Map<number, number>();
    const sellingPriceByProduct = new Map<number, number | undefined>();

    let createdChildSlabsCount = 0;
    let brokenSlabsCount = 0;
    let requiresInspectionCount = 0;

    // Process each root slab
    for (const s of submittedSlabs) {
      const existingSlab = existingSlabMap.get(s.id);
      const condition = s.condition || RECEIVING_CONDITION.GOOD;

      if (condition === RECEIVING_CONDITION.BROKEN) {
        brokenSlabsCount++;
        const pieces = s.brokenPieces || [];

        // Mark parent slab as broken and its InventoryProduct as BROKEN (matching splitSlab flow; slabs.status is deprecated and does not include BROKEN)
        await slabRepository.updateSlabById(
          s.id,
          {
            isBroken: true,
            receivingLength: existingSlab.packageLength || existingSlab.receivingLength || null,
            receivingWidth: existingSlab.packageWidth || existingSlab.receivingWidth || null,
            ...(userId ? { updatedBy: userId } : {}),
          },
          transaction
        );

        if (existingSlab?.inventoryProductId) {
          await scoped(models.InventoryProduct).update(
            {
              status: INVENTORY_ITEM_STATUS.BROKEN,
              receivingCondition: RECEIVING_CONDITION.BROKEN,
              binId: null,
            },
            {
              where: { id: existingSlab.inventoryProductId },
              transaction,
              individualHooks: true,
            }
          );
        }

        // Resolve product selling price & next slabNumber for this product
        const productId = Number(existingSlab.productId);
        if (!sellingPriceByProduct.has(productId)) {
          const prod: any = await productRepository.getProductByIdSimple(productId, transaction);
          sellingPriceByProduct.set(productId, prod?.singleUnitPrice);
        }
        if (!runningSlabNumberByProduct.has(productId)) {
          const lastSlabNo = await slabRepository.getLastSlabNumber(productId, siplId, transaction);
          runningSlabNumberByProduct.set(productId, lastSlabNo);
        }

        const sellingPrice =
          existingSlab.inventoryProduct?.sellingPrice ?? sellingPriceByProduct.get(productId);
        const baseCombinedNumber = existingSlab.inventoryProduct?.combinedNumber || "";

        // Create child InventoryProducts with hierarchical combinedNumber (<parent>-1, <parent>-2, ...)
        const newInventoryProductsData = pieces.map((piece, index) => ({
          binId: piece.binId ?? null,
          combinedNumber: `${baseCombinedNumber}-${index + 1}`,
          isSlabType: true,
          sellingPrice,
          siplId,
          productId,
          clientId: existingSlab.clientId,
          status: INVENTORY_ITEM_STATUS.INITIATE,
          receivingCondition: RECEIVING_CONDITION.GOOD,
        }));

        const newInventoryProducts: any[] = await scoped(models.InventoryProduct).bulkCreate(
          newInventoryProductsData,
          { transaction, individualHooks: true }
        );

        let currentSlabNo = runningSlabNumberByProduct.get(productId) || 0;
        const newSlabsData = newInventoryProducts.map((invProd: any, index: number) => {
          runningSerialNumber += 1;
          currentSlabNo += 1;
          const piece = pieces[index];
          return {
            serialNumber: runningSerialNumber,
            slabNumber: currentSlabNo,
            barcode: randomId().toUpperCase(),
            entryUnit: existingSlab.entryUnit,
            packageLength: piece.receivingLength,
            packageWidth: piece.receivingWidth,
            receivingLength: piece.receivingLength,
            receivingWidth: piece.receivingWidth,
            block: existingSlab.block,
            lot: existingSlab.lot,
            notes: existingSlab.notes,
            status: INVENTORY_ITEM_STATUS.INITIATE,
            inventoryProductId: invProd.id,
            purchaseOrderId: existingSlab.purchaseOrderId ?? sipl.purchaseOrderId,
            siplId,
            siplProductId: existingSlab.siplProductId || null,
            productId,
            clientId: existingSlab.clientId,
            parentSlabId: existingSlab.id,
            createdBy: userId ?? existingSlab.createdBy,
            updatedBy: userId ?? existingSlab.updatedBy,
            isBroken: false,
          };
        });
        runningSlabNumberByProduct.set(productId, currentSlabNo);

        await slabRepository.createSlabs(newSlabsData, transaction);
        createdChildSlabsCount += newSlabsData.length;
      } else {
        if (condition === RECEIVING_CONDITION.REQUIRES_INSPECTION) {
          requiresInspectionCount++;
        }

        // Good or Requires Inspection: keep/restore slab as active INITIATE
        await slabRepository.updateSlabById(
          s.id,
          {
            isBroken: false,
            status: INVENTORY_ITEM_STATUS.INITIATE,
            receivingLength: s.receivingLength,
            receivingWidth: s.receivingWidth,
            ...(userId ? { updatedBy: userId } : {}),
          },
          transaction
        );

        if (existingSlab?.inventoryProductId) {
          await scoped(models.InventoryProduct).update(
            {
              status: INVENTORY_ITEM_STATUS.INITIATE,
              receivingCondition: condition,
              ...(s.binId !== undefined ? { binId: s.binId ?? null } : {}),
            },
            {
              where: { id: existingSlab.inventoryProductId },
              transaction,
              individualHooks: true,
            }
          );
        }
      }
    }

    // Update condition & optional binId for generic products
    for (const g of submittedGenerics) {
      const existingGeneric = existingGenericMap.get(g.id);
      const condition = g.condition || RECEIVING_CONDITION.GOOD;
      if (condition === RECEIVING_CONDITION.REQUIRES_INSPECTION) {
        requiresInspectionCount++;
      }

      if (existingGeneric?.inventoryProductId) {
        await scoped(models.InventoryProduct).update(
          {
            receivingCondition: condition,
            ...(g.binId !== undefined ? { binId: g.binId ?? null } : {}),
          },
          {
            where: { id: existingGeneric.inventoryProductId },
            transaction,
            individualHooks: true,
          }
        );
      }
    }

    // Mark SIPL receiving info as submitted (can still be updated until inventory is received)
    await siplRepository.updateSIPL(siplId, { receivingInfoSubmitted: true }, transaction);

    return {
      siplId,
      updatedSlabsCount: submittedSlabs.length,
      updatedGenericProductsCount: submittedGenerics.length,
      brokenSlabsCount,
      createdChildSlabsCount,
      requiresInspectionCount,
      receivingInfoSubmitted: true,
    };
  });
};