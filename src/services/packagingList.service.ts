import { INVENTORY_ITEM_STATUS, SALES_TAX } from "../constants";
import { AppError } from "../helper/appError";
import * as notesRepository from "../repositories/notes.repository";

import _ from "lodash";
import { Op, Transaction, WhereOptions } from "sequelize";
import { sequelize } from "../config/database";
import * as models from "../models";

import * as decimal from '../helper/decimal';
import * as deliveryRepository from "../repositories/delivery.repository";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import * as journalEntryRepository from "../repositories/journalEntry.repository";
import * as ledgerAccountRepository from "../repositories/ledgerAccount.repository";
import * as loadingOrderRepository from "../repositories/loadingOrder.repository";
import * as packagingListRepository from "../repositories/packagingList.repository";
import * as salesOrderRepository from "../repositories/salesOrder.repository";
import * as salesOrderProductRepository from "../repositories/salesOrderProduct.repository";
import * as soInvoiceRepository from "../repositories/soInvoice.repository";
import * as salesOrderInvoiceServiceRepository from "../repositories/salesOrderInvoiceService.repository";
import { INVOICE_SERVICE_SOURCE_TYPES } from "../models/salesOrderInvoiceService.model";
import * as termsConditionRepository from "../repositories/termsCondition.repository";
import * as packagingListService from "../services/packagingList.service";
import * as salesOrderProductService from "../services/salesOrderProduct.service";
import * as tradeServiceRepository from "../repositories/tradeService.repository";
import * as tradeServiceService from '../services/tradeService.service';
import { isPickupDeliveryType, isSalesOrderClosed, isSalesOrderDraft, isSalesOrderPickup } from "../utils/salesOrder.util";
import { calculateVariableServiceQuantity, getServiceRateUnit } from "../utils/tradeService.util";

import Decimal from "decimal.js";
import { DEFAULT_LEDGER_ACCOUNT_KEYS } from "../constants/coa";
import {
  ACTIVITY_REFERENCE_TYPE,
  ACTIVITY_TYPE,
  JOURNAL_ENTRY_FOR_TYPES,
  JOURNAL_ENTRY_PROCESS_TYPE,
  JOURNAL_ENTRY_REFERENCE_TYPES,
  JOURNAL_ENTRY_SUB_REFERENCE_TYPES,
  JOURNAL_ENTRY_TYPE,
  LEDGER_ACCOUNT_REFERENCE_TYPES,
  NOTES_REFERENCE_TYPES,
  NOTES_TYPE,
  PACKAGING_LIST_STAGES,
  SALE_ORDER_PRODUCT_STAGES
} from "../constants/tableTypes";
import { getPercentageValue, removeDuplicatesWithUnitPrice } from "../helper";
import { Return, SalesOrderInvoice, LoadingOrder, PackagingList } from "../models";
import { TRADE_SERVICE_REFERENCE_TYPES } from "../models/tradeService.model";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import * as activityService from "../services/activity.service";
import { scoped } from "../utils/scoped";
import { createJournalEntriesForTradeServicesOfPackagingList } from "./journalEntry.service";
import * as ledgerAccountService from "./ledgerAccount.service";
import { assertNotPastDate } from "../utils/date.util";

// Create new LO
export const createPackagingList = async (data: any) => {
  assertNotPastDate(data.expDeliveryDate, "Exp. Delivery Date");

  return await withAuditEvent(AUDIT_EVENTS.PACKAGING_LIST_CREATE, async ({ transaction }) => {
    const { salesOrderId } = await salesOrderProductService.validateSalesOrderProducts(data.soProducts);

    const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(salesOrderId, transaction);
    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }
    if (isSalesOrderDraft(salesOrder)) {
      throw new AppError("Cannot create a Pick List for an unconfirmed Sales Order. Please confirm the Sales Order first.", 400);
    }
    if (isSalesOrderClosed(salesOrder)) {
      throw new AppError("Cannot create a Pick List for a closed or cancelled Sales Order.", 400);
    }

    const effectiveDeliveryType = isSalesOrderPickup(salesOrder)
      ? "pickup"
      : data.deliveryType || salesOrder.deliveryType || "delivery";

    const effectiveShippingAddressId = isPickupDeliveryType(effectiveDeliveryType)
      ? null
      : (data.shippingAddressId ?? salesOrder.shippingAddressId ?? null);

    if (!isPickupDeliveryType(effectiveDeliveryType) && !effectiveShippingAddressId) {
      throw new AppError("Delivery Location is required for delivery Pick Lists.", 400);
    }

    let packagingList: any = await packagingListRepository.createPackagingList(
      {
        ...data,
        salesOrderId,
        deliveryType: effectiveDeliveryType,
        shippingAddressId: effectiveShippingAddressId,
      },
      transaction
    );

    packagingList = packagingList.get({ plain: true });

    // Create trade services for packaging list if it exists
    // -------------------- 
    if (Array.isArray(data.services)) {
      if (data.services.length > 0) {
        await tradeServiceService.createMultipleTradeServices(
          data.services,
          TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST,
          packagingList.id,
          data.clientId,
          "sale",
          transaction
        );
      }
    } else {
      const soServices: any[] = await scoped(models.TradeService).findAll({
        where: {
          referenceType: TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER,
          referenceId: salesOrderId,
        },
        include: [{ association: "service" }],
        transaction,
      });

      const applicableSoServices = soServices.filter(
        (s: any) => !s.appliedTo || s.appliedTo === 'packagingList' || s.appliedTo === 'all'
      );

      let mergedSoProducts: any[] = [];
      if (applicableSoServices.length > 0 && Array.isArray(data.soProducts) && data.soProducts.length > 0) {
        const sopIds = data.soProducts.map((p: any) => Number(p.id));
        const dbProducts: any[] = await scoped(models.SalesOrderProduct).findAll({
          where: { id: { [Op.in]: sopIds } },
          include: [
            {
              association: "inventoryProduct",
              include: [{ association: "slab" }, { association: "product" }],
            },
          ],
          transaction,
        });
        const inputMap = new Map<number, any>(data.soProducts.map((p: any) => [Number(p.id), p]));
        mergedSoProducts = dbProducts.map((prodInstance: any) => {
          const prod = prodInstance.get ? prodInstance.get({ plain: true }) : prodInstance;
          const input = inputMap.get(Number(prod.id));
          return {
            ...prod,
            plRemeasureLength: input?.plRemeasureLength ?? prod.plRemeasureLength,
            plRemeasureWidth: input?.plRemeasureWidth ?? prod.plRemeasureWidth,
          };
        });
      }

      for (const soServiceInstance of applicableSoServices) {
        const soService = soServiceInstance.get ? soServiceInstance.get({ plain: true }) : soServiceInstance;
        const isVariable = soService.chargeType !== 'fixed';
        const quantity = isVariable
          ? calculateVariableServiceQuantity(soService, mergedSoProducts, 'pl')
          : 1;
        if (isVariable && quantity <= 0) {
          continue;
        }
        await tradeServiceRepository.createTradeService(
          {
            referenceType: TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST,
            referenceId: packagingList.id,
            serviceId: soService.serviceId,
            chargeType: soService.chargeType,
            price: soService.price,
            quantity,
            rateUnit: getServiceRateUnit(soService),
            taxPercentage: salesOrder.taxId ? (SALES_TAX.find((e) => e.id == salesOrder.taxId)?.value || 0) : 0,
            clientId: data.clientId || salesOrder.clientId,
          },
          transaction
        );
      }
    }

    // -------------------- 

    let updatedProducts = [];

    if (data?.soProducts) {
      // Set packagingListId, salesOrderId and stage to packagingList for each product
      const productsToUpdate = data.soProducts.map((e: any) => ({
        ...e,
        packagingListId: packagingList.id,
        stage: SALE_ORDER_PRODUCT_STAGES.PACKAGING_LIST,
      }));

      updatedProducts = await salesOrderProductService.updateSalesOrderProducts(
        productsToUpdate,
        transaction
      );
    } else {
      throw new AppError("SO products are required.", 400);
    }

    // Create internal note (if provided)
    const { internalNote, printableNote } = await createLONotes(data, packagingList, transaction);

    return { ...packagingList, products: updatedProducts, internalNote, printableNote };
  });
};

// Get all PL (Pick Lists)
export const getAllPackagingLists = async (page: number, limit: number, clientId: number, filters?: any) => {
  const data = await packagingListRepository.getAllPackagingLists(page, limit, clientId, filters);

  data.data = data.data.map((packagingList: any) => {
    packagingList = packagingList.get({ plain: true });

    // Filter deliveryAddresses to exclude those with rejected deliveries
    if (packagingList.deliveryAddresses) {
      packagingList.deliveryAddresses = packagingList.deliveryAddresses.filter((deliveryAddress: any) => {
        // Keep deliveryAddress if it doesn't have a delivery, or if delivery status is not rejected
        return !deliveryAddress.delivery || deliveryAddress.delivery.status !== 'rejected';
      });
    }

    const products = packagingList.salesOrderProducts || [];
    const calcs = salesOrderProductRepository.getTotalsOfSalesOrderProducts(
      products,
      packagingList.salesOrder?.discountPercentage,
      products[0]?.salesOrder?.tax?.value || products[0]?.taxPercentage || 0
    );

    const serviceTotal = decimal.decimalSum((packagingList.tradeServices || []).map((e: any) => Number(e.total) || 0));
    const serviceTax = decimal.decimalSum((packagingList.tradeServices || []).map((e: any) => Number(e.taxAmount) || 0));
    packagingList.serviceTotal = serviceTotal;
    packagingList.serviceTax = serviceTax;

    if (packagingList.loadingOrders && packagingList.loadingOrders.length > 0) {
      packagingList.loAmounts = {
        ...calcs.loadingOrder,
        serviceCharges: serviceTotal,
        serviceTax,
        totalWithServices: decimal.decimalSum([calcs.loadingOrder.total, serviceTotal, serviceTax]),
      };
    } else {
      packagingList.amounts = {
        ...calcs.packagingList,
        serviceCharges: serviceTotal,
        serviceTax,
        totalWithServices: decimal.decimalSum([calcs.packagingList.total, serviceTotal, serviceTax]),
      };
    }

    packagingList.quantities = calcs.quantities;

    const totalItems = products.length;
    const pickedItems = products.filter((p: any) => Boolean(p.picked)).length;
    const invoicedItems = products.filter(
      (p: any) => Boolean(p.salesOrderInvoiceId) || p.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED
    ).length;
    const slabCount = products.filter((p: any) => Boolean(p.isSlabType)).length;
    const nonSlabCount = totalItems - slabCount;
    const activeLoadingOrders = (packagingList.loadingOrders || []).filter((lo: any) => lo.status !== "canceled");
    const deliveryAssignedCount = products.filter((p: any) =>
      (p.deliveryItems || []).some(
        (di: any) => di.delivery && ["pending", "approved", "started", "completed"].includes(di.delivery.status)
      )
    ).length;

    packagingList.itemStats = {
      totalItems,
      pickedItems,
      invoicedItems,
      slabCount,
      nonSlabCount,
      loadingOrderCount: activeLoadingOrders.length,
      deliveryAssignedCount,
    };

    return packagingList;
  }) as any;

  return data;
};

// Get Pick List summary KPIs
export const getPackagingListSummary = async (clientId: number) => {
  const records = await packagingListRepository.getPackagingListsForSummary(clientId);
  const todayStr = new Date().toISOString().split("T")[0];

  const summary = {
    total: records.length,
    initiated: 0,
    inLoading: 0,
    invoiced: 0,
    canceled: 0,
    deliveryCount: 0,
    pickupCount: 0,
    overdueCount: 0,
    totalItems: 0,
    pickedItems: 0,
    invoicedItems: 0,
    slabCount: 0,
    nonSlabCount: 0,
    totalSqFt: 0,
  };

  for (const record of records) {
    const pl: any = record.get({ plain: true });
    const stage = pl.stage;

    if (stage === PACKAGING_LIST_STAGES.INITIATED) {
      summary.initiated += 1;
    } else if (
      stage === PACKAGING_LIST_STAGES.LOADING_ORDER ||
      stage === PACKAGING_LIST_STAGES.PARTIAL_LOADING_ORDER
    ) {
      summary.inLoading += 1;
    } else if (stage === PACKAGING_LIST_STAGES.INVOICED) {
      summary.invoiced += 1;
    } else if (stage === PACKAGING_LIST_STAGES.CANCELED) {
      summary.canceled += 1;
    }

    if (stage !== PACKAGING_LIST_STAGES.CANCELED) {
      if (pl.deliveryType === "delivery") {
        summary.deliveryCount += 1;
      } else if (pl.deliveryType === "pickup") {
        summary.pickupCount += 1;
      }

      if (
        stage !== PACKAGING_LIST_STAGES.INVOICED &&
        pl.expDeliveryDate &&
        String(pl.expDeliveryDate) < todayStr
      ) {
        summary.overdueCount += 1;
      }

      const products = pl.salesOrderProducts || [];
      for (const p of products) {
        summary.totalItems += 1;
        if (p.picked) {
          summary.pickedItems += 1;
        }
        if (Boolean(p.salesOrderInvoiceId) || p.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED) {
          summary.invoicedItems += 1;
        }
        if (p.isSlabType) {
          summary.slabCount += 1;
          const area = Number(p.plSqrFt) || Number(p.loSqrFt) || Number(p.receivingAreaSqFt) || 0;
          summary.totalSqFt = decimal.decimalAddDP(summary.totalSqFt, area, 2);
        } else {
          summary.nonSlabCount += 1;
        }
      }
    }
  }

  return summary;
};

// Get all PL without pagination.
export const getAllPackagingListsWithoutPagination = async (filters: WhereOptions) => {
  let loadingOrders = await packagingListRepository.getAllPackagingListsWithoutPagination(filters);

  // get total amount of all LOs'
  loadingOrders = packagingListWithTotalAmount(loadingOrders);

  return loadingOrders;
};

// Get packaging list by Id
export const getPackagingListById = async (id: number) => {
  const packagingList = await packagingListRepository.getPackagingListById(id);

  packagingList.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(packagingList.salesOrderProducts, packagingList.salesOrder?.discountPercentage, packagingList.salesOrderProducts[0]?.salesOrder?.tax?.value || packagingList.salesOrderProducts[0]?.taxPercentage || 0);

  // so product as per product and unitPrice.
  packagingList.products = getNestedSalesOrderProductAccordingToIdAndUnitPrice(packagingList.salesOrderProducts, packagingList.salesOrder?.discountPercentage);

  const internalNoteRecord = packagingList.notes?.find((n: any) => n.type === "internal");
  if (!packagingList.internalNotes && internalNoteRecord?.description) {
    packagingList.internalNotes = internalNoteRecord.description;
  }

  return packagingList;
};

// Get packaging list / loading order document with sales order products for initiating a return
export const getPackagingListForInitiateReturn = async (
  id: number,
  options: { isInvoice?: boolean; isLo?: boolean } = {}
) => {
  let isLo = options.isLo;
  let targetId = id;
  let invoiceInstance: any = null;

  if (options.isInvoice) {
    invoiceInstance = await SalesOrderInvoice.findByPk(id);
    if (!invoiceInstance) {
      throw new AppError("Invoice not found.", 404);
    }
    if (invoiceInstance.loadingOrderId) {
      isLo = true;
      targetId = invoiceInstance.loadingOrderId;
    } else if (invoiceInstance.packagingListId) {
      isLo = false;
      targetId = invoiceInstance.packagingListId;
    } else {
      throw new AppError("Invoice has no associated Packaging List or Loading Order.", 400);
    }
  } else if (isLo === undefined) {
    const possibleInvoice: any = await SalesOrderInvoice.findByPk(id);
    if (possibleInvoice && (possibleInvoice.loadingOrderId || possibleInvoice.packagingListId)) {
      invoiceInstance = possibleInvoice;
      if (possibleInvoice.loadingOrderId) {
        isLo = true;
        targetId = possibleInvoice.loadingOrderId;
      } else {
        isLo = false;
        targetId = possibleInvoice.packagingListId;
      }
    } else {
      const possiblePl = await PackagingList.findByPk(id);
      if (possiblePl) {
        isLo = false;
        targetId = id;
      } else {
        isLo = true;
        targetId = id;
      }
    }
  }

  const doc = await packagingListRepository.getDocForInitiateReturn(targetId, isLo);

  if (!doc) {
    throw new AppError(`${isLo ? "Loading Order" : "Packaging List"} does not exist.`, 404);
  }

  if (!doc.salesOrderInvoice && invoiceInstance) {
    doc.salesOrderInvoice = invoiceInstance.get({ plain: true });
  }

  doc.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(
    doc.salesOrderProducts || [],
    doc.salesOrder?.discountPercentage,
    doc.salesOrderProducts?.[0]?.salesOrder?.tax?.value || doc.salesOrderProducts?.[0]?.taxPercentage || 0
  );

  doc.products = getNestedSalesOrderProductAccordingToIdAndUnitPrice(
    doc.salesOrderProducts || [],
    doc.salesOrder?.discountPercentage
  );

  return doc;
};

// Get packaging list with salesOrderProducts, which are available for return as per returnId.
export const getPackagingListAsPerReturn = async (returnId: number) => {
  const returnData = (await Return.findByPk(returnId, {
    include: [
      {
        association: 'soInvoice'
      }
    ]
  }))?.get({ plain: true })

  if (!returnData) {
    throw new AppError('Return does not exists.', 400);
  }

  // this packaging list does have only return products that belong to given returnId
  let packagingListId = returnData.soInvoice?.packagingListId;
  let isLo = false;
  let targetId = packagingListId;

  if (!packagingListId && returnData.soInvoice?.loadingOrderId) {
    targetId = returnData.soInvoice.loadingOrderId;
    isLo = true;
  }

  if (!targetId) {
    throw new AppError('Packaging List / Loading Order ID not found on the associated invoice.', 400);
  }

  const packagingList = await packagingListRepository.getPackagingListAsPerReturn(targetId, returnId, isLo);

  if (!packagingList) {
    throw new AppError('Packaging List / Loading Order does not exists.', 400);
  }

  // Calculate total amount added in SO.
  packagingList.amounts = salesOrderProductRepository.getTotalsOfSalesOrderProducts(packagingList.salesOrderProducts, packagingList.salesOrder?.discountPercentage, packagingList.salesOrderProducts[0]?.salesOrder?.tax?.value || packagingList.salesOrderProducts[0]?.taxPercentage || 0);

  // so product as per product and unitPrice.
  packagingList.products = getNestedSalesOrderProductAccordingToIdAndUnitPrice(packagingList?.salesOrderProducts, packagingList?.salesOrder?.discountPercentage);


  return { ...packagingList, returnData };
};

// Get packaging list by Id
export const getPackagingListOnlyAsPerReturn = async (returnId: number) => {
  const returnData = (await Return.findByPk(returnId, {
    include: [
      {
        association: 'soInvoice'
      },
    ]
  }))?.get({ plain: true })

  if (!returnData) {
    throw new AppError('Return does not exists.', 400);
  }

  let packagingListId = returnData.soInvoice?.packagingListId;
  let isLo = false;
  let targetId = packagingListId;

  if (!packagingListId && returnData.soInvoice?.loadingOrderId) {
    targetId = returnData.soInvoice.loadingOrderId;
    isLo = true;
  }

  if (!targetId) {
    throw new AppError('Packaging List / Loading Order ID not found on the associated invoice.', 400);
  }

  const packagingList = await packagingListRepository.getPackagingListAsPerReturn(targetId, returnId, isLo);

  if (!packagingList) {
    throw new AppError('Packaging List / Loading Order does not exists.', 400);
  }

  // Calculate total amount added in SO.
  packagingList.amounts = salesOrderProductRepository.getTotalsOfSalesOrderProducts(packagingList.salesOrderProducts, packagingList.salesOrder?.discountPercentage, packagingList.salesOrderProducts[0]?.salesOrder?.tax?.value || packagingList.salesOrderProducts[0]?.taxPercentage || 0);


  // so product as per product and unitPrice.
  packagingList.products = getNestedSalesOrderProductAccordingToIdAndUnitPrice(packagingList?.salesOrderProducts, packagingList?.salesOrder?.discountPercentage);

  // get payment terms constant data.


  return { ...packagingList, returnData };
};


async function createLONotes(data: any, packagingList: any, transaction: Transaction) {
  let internalNote: any = null;
  if (data?.internalNote) {
    internalNote = await notesRepository.createNote(
      {
        description: data?.internalNote,
        type: NOTES_TYPE.INTERNAL,
        referenceType: NOTES_REFERENCE_TYPES.PACKAGING_LIST,
        referenceId: packagingList?.id,
      },
      transaction
    );
  }

  // Create printable note (if provided)
  let printableNote: any = null;
  if (data?.printableNote) {
    printableNote = await notesRepository.createNote(
      {
        description: data?.printableNote,
        type: NOTES_TYPE.INTERNAL,
        referenceType: NOTES_REFERENCE_TYPES.PACKAGING_LIST,
        referenceId: packagingList?.id,
      },
      transaction
    );
  }
  return { internalNote, printableNote };
}

export function getTotalPackagingListAmount(salesOrderProducts: any[], tax: number) {
  let totalAmount = 0;
  let taxableAmount = 0;

  for (const salesOrderProduct of salesOrderProducts) {
    // Calculate total amount.
    if (salesOrderProduct?.inventoryProduct?.slab) {
      totalAmount += (salesOrderProduct.plRemeasureLength * salesOrderProduct.plRemeasureWidth * salesOrderProduct.unitPrice) / 144;
    } else {
      totalAmount += Number(salesOrderProduct.unitPrice);
    }

    taxableAmount = totalAmount;
  }

  const taxAmount = getPercentageValue(taxableAmount, tax)

  return {
    totalAmount,
    taxableAmount,
    taxAmount,
  }
}

export function getTotalLOQuantity(salesOrderProducts: any[], isSlabType: boolean) {
  if (isSlabType) {
    return _.sumBy(
      salesOrderProducts,
      (salesOrderProduct: any) => (salesOrderProduct.plRemeasureLength * salesOrderProduct.plRemeasureWidth) / 144
    );
  }

  return salesOrderProducts.length;
}

export function getTotalLoOrderQuantity(salesOrderProducts: any[], isSlabType: boolean) {
  if (!isSlabType) {
    return salesOrderProducts.length;
  } else {
    return _.sumBy(
      salesOrderProducts,
      (salesOrderProduct: any) => {
        if (salesOrderProduct?.inventoryProduct?.slab) {
          return (salesOrderProduct.inventoryProduct.slab.receivingLength *
            salesOrderProduct.inventoryProduct.slab.receivingWidth) /
            144
        } else {
          return salesOrderProduct.unitPrice;
        }
      }
    );
  }
}

export function getTotalPlAmount(salesOrderProducts: any[], tax: number) {
  let totalAmount = 0;

  for (const salesOrderProduct of salesOrderProducts) {
    if (salesOrderProduct.inventoryProduct.slab) {
      totalAmount += (salesOrderProduct.loRemeasureLength * salesOrderProduct.loRemeasureWidth * salesOrderProduct.unitPrice) / 144;
    } else {
      totalAmount += Number(salesOrderProduct.unitPrice);
    }
  }

  let taxableAmount = 0;
  for (const salesOrderProduct of salesOrderProducts) {
    if (salesOrderProduct.taxApplied) {
      if (salesOrderProduct.inventoryProduct.slab) {
        taxableAmount += (salesOrderProduct.loRemeasureLength * salesOrderProduct.loRemeasureWidth * salesOrderProduct.unitPrice) / 144;
      } else {
        taxableAmount += Number(salesOrderProduct.unitPrice);
      }
    }
  }
  const taxAmount = getPercentageValue(taxableAmount, tax)

  return {
    totalAmount,
    taxableAmount,
    taxAmount,
  }
}

export function getNestedSalesOrderProductAccordingToIdAndUnitPrice(salesOrderProducts: any[] = [], discountPercentage: number = 0) {

  const products = removeDuplicatesWithUnitPrice(
    salesOrderProducts.map((salesOrderProduct: any) => ({
      ...salesOrderProduct?.inventoryProduct?.product,
      unitPrice: salesOrderProduct.unitPrice,
    }))
  );

  // Map slabs to products
  const nestedProducts = products.map((product) => {

    const salesOrderProductsAsPerProduct = salesOrderProducts.filter(
      (salesOrderProduct: any) => {
        const productId = salesOrderProduct.inventoryProduct.productId;

        return (productId === product.id)
          &&
          (salesOrderProduct.unitPrice === product.unitPrice)
      }
    );

    const calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(salesOrderProductsAsPerProduct, discountPercentage, salesOrderProductsAsPerProduct[0]?.salesOrder?.tax?.value || salesOrderProductsAsPerProduct[0]?.taxPercentage || 0);

    return {
      ...product,

      salesOrderProduct: salesOrderProductsAsPerProduct,
      calculations,
      totalQuantity: calculations.quantities.packagingList,
      totalOrderQuantity: calculations.quantities.receiving,
    };
  });

  return nestedProducts;
}

// Get packaging list by SO id
export const getPackagingListsBySalesOrderId = async (salesOrderId: number) => {
  return await packagingListRepository.getPackagingListsBySalesOrderId(salesOrderId);
};

// Update Packaging List
export const updatePackagingList = async (id: number, data: any) => {
  if (data?.expDeliveryDate !== undefined) {
    assertNotPastDate(data.expDeliveryDate, "Exp. Delivery Date");
  }
  return await withAuditEvent(AUDIT_EVENTS.PACKAGING_LIST_UPDATE, async ({ transaction }) => {
    return await packagingListRepository.updatePackagingList(id, data, transaction);
  });
};

// Invoice Packaging List
export const invoicePackagingList = async (id: number, clientId: number, locationId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.PACKAGING_LIST_INVOICE, async ({ transaction }) => {
    const packagingList: any = await packagingListService.getPackagingListById(Number(id));

    if (!packagingList) {
      throw new AppError(`Loading order does not exists with given id: ${id}`, 400);
    }

    // Check if packaging list is invoiced then can't invoice it again.
    if (packagingList.stage == PACKAGING_LIST_STAGES.INVOICED) {
      throw new AppError("Cannot invoice Packaging List as it is already invoiced.", 400);
    }

    if (isSalesOrderDraft(packagingList.salesOrder)) {
      throw new AppError("Cannot invoice a Packaging List for an unconfirmed Sales Order.", 400);
    }

    // Filter products that are not assigned to a loading order.
    const allProducts = packagingList.salesOrderProducts || [];
    const productsToInvoice = allProducts.filter((p: any) => p.loadingOrderId === null);

    // If PL doesn't have any unassigned products.
    if (!productsToInvoice.length) {
      throw new AppError(`Packaging list with id: ${id} does not have any product available for invoicing (all assigned to LO).`, 400);
    }

    // Check if an LO was created from this PL without selecting all products (partial LO)
    const hasAssignedToLO = allProducts.some((p: any) => p.loadingOrderId !== null);
    const isPartialLO = hasAssignedToLO && productsToInvoice.length > 0;

    // Replace salesOrderProducts so that calculations only consider the unassigned ones
    packagingList.salesOrderProducts = productsToInvoice;
    packagingList.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(packagingList.salesOrderProducts, packagingList.salesOrder?.discountPercentage, packagingList.salesOrderProducts[0]?.salesOrder?.tax?.value || packagingList.salesOrderProducts[0]?.taxPercentage || 0);

    const invoiceAmountObj = packagingList.calculations.packagingList;

    let serviceTotals = 0;
    let serviceTax = 0;

    // If partial LO was created from this PL, PL's services are not applicable during invoice from PL
    if (!isPartialLO && packagingList?.tradeServices?.length) {
      serviceTotals = decimal.decimalSum(packagingList.tradeServices.map((e: any) => e.total));
      serviceTax = decimal.decimalSum(packagingList.tradeServices.map((e: any) => e.taxAmount || 0));
    }

    const totalTaxable = decimal.decimalAdd(invoiceAmountObj.taxable, serviceTotals);
    const totalTax = decimal.decimalAdd(invoiceAmountObj.tax, serviceTax);

    // Fetch terms and conditions
    const termsRecord: any = await termsConditionRepository.getTermsConditionByFilter({ clientId }, transaction);
    if (!termsRecord || !termsRecord.details) {
      throw new AppError("Please set Commercial Terms & Conditions first.", 400);
    }

    // create invoice
    const invoice: any = await soInvoiceRepository.createInvoice(
      {
        clientId: clientId,
        customerId: packagingList.salesOrder.customerId,
        packagingListId: packagingList.id,
        amount: invoiceAmountObj.subTotal - (invoiceAmountObj.inlineDiscountAmount || 0),
        taxableAmount: totalTaxable,
        taxValue: totalTax,
        totalServiceCharges: serviceTotals,
        salesOrderId: packagingList.salesOrder.id,
        discountPercentage: packagingList.salesOrder.discountPercentage,
        discountAmount: invoiceAmountObj.discountAmount,
        termsAndConditions: termsRecord.details,
        deliveryNotes: packagingList.deliveryNotes || null,
        internalNotes: packagingList.internalNotes || null,
      },
      transaction
    );

    if (!isPartialLO && packagingList?.tradeServices?.length) {
      await salesOrderInvoiceServiceRepository.bulkCreateInvoiceServices(
        packagingList.tradeServices.map((ts: any) => {
          const chargeType: "fixed" | "variable" = ts.chargeType === "fixed" ? "fixed" : "variable";
          const quantity = chargeType === "fixed" ? 1 : (Number(ts.quantity) || 1);
          const price = Number(ts.price || 0);
          const total = Number(ts.total ?? (chargeType === "fixed" ? price : decimal.decimalMultiply(price, quantity)));
          const taxPercentage = Number(ts.taxPercentage || 0);
          const taxAmount = Number(ts.taxAmount ?? decimal.decimalValueByPercentage(total, taxPercentage));
          return {
            salesOrderInvoiceId: invoice.id,
            serviceId: Number(ts.serviceId),
            sourceTradeServiceId: ts.id,
            sourceReferenceType: INVOICE_SERVICE_SOURCE_TYPES.PACKAGING_LIST,
            sourceReferenceId: packagingList.id,
            sourceCode: packagingList.code || `PL #${packagingList.id}`,
            quantity,
            price,
            chargeType,
            taxPercentage,
            rateUnit: ts.rateUnit || null,
            applyToCustomer: Boolean(ts.applyToCustomer),
            total,
            taxAmount,
            clientId,
          };
        }),
        transaction
      );
    }

    // Create Journal Entry for Invoice START
    const ledgerAccount: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      referenceId: packagingList.salesOrder.customerId,
      referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER,
    });

    // Get ledger account for goods sold.
    const ledgerAccountForGoodsSold: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.GOODS_SOLD,
      clientId,
    });

    const customerTax = packagingList.salesOrder?.tax || (packagingList.salesOrder?.taxId ? SALES_TAX.find((e: any) => e.id === packagingList.salesOrder.taxId) : null) || 0;

    // -------- Journal entry for Services ------------
    const tradeServices = packagingList.tradeServices;

    // for (const tradeService of tradeServices) {

    //   // ----- Journal entry for Service -----
    //   await journalEntryRepository.create(
    //     {
    //       amount: tradeService.total,
    //       ledgerId: tradeService.service.ledgerAccountId,
    //       type: JOURNAL_ENTRY_TYPE.CR,

    //       // ----- Trade service reference -----
    //       subReferenceType: JOURNAL_ENTRY_SUB_REFERENCE_TYPES.TRADE_SERVICE,
    //       subReferenceId: tradeService.id,

    //       // ----- Loading order invoice reference -----
    //       referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
    //       referenceId: invoice.id,

    //       // ----- Loading order entry for -----
    //       entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
    //       entryForId: packagingList.id,

    //       processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
    //       locationId,
    //       partyLedgerAccountId: ledgerAccount.id,
    //     },
    //     transaction
    //   );

    //   // ----- Journal entry for Service Party Ledger Account -----
    //   // await journalEntryRepository.create(
    //   //   {
    //   //     amount: tradeService.total,
    //   //     ledgerId: ledgerAccount.id,
    //   //     type: JOURNAL_ENTRY_TYPE.DR,

    //   //     // ----- Trade service reference -----
    //   //     subReferenceType: JOURNAL_ENTRY_SUB_REFERENCE_TYPES.TRADE_SERVICE,
    //   //     subReferenceId: tradeService.id,

    //   //     // ----- Loading order invoice reference -----
    //   //     referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
    //   //     referenceId: invoice.id,

    //   //     // ----- Loading order entry for -----
    //   //     entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
    //   //     entryForId: packagingList.id,

    //   //     processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
    //   //     locationId,
    //   //     partyLedgerAccountId: tradeService.service.ledgerAccountId,
    //   //   },
    //   //   transaction
    //   // );

    // }

    // Journal Entry for with tax (Goods total + service tax).
    await journalEntryRepository.create(
      {
        amount: decimal.decimalAdd(invoiceAmountObj.total, serviceTax),
        ledgerId: ledgerAccount.id,
        type: JOURNAL_ENTRY_TYPE.DR,

        // reference
        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE,
        referenceId: invoice.id,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
        entryForId: packagingList.id,

        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
        locationId,
        partyLedgerAccountId: ledgerAccountForGoodsSold.id,
      },
      transaction
    );

    // Journal Entry for Without tax (Gross Revenue before discounts).
    await journalEntryRepository.create(
      {
        amount: invoiceAmountObj.subTotal,
        ledgerId: ledgerAccountForGoodsSold.id,
        type: JOURNAL_ENTRY_TYPE.CR,

        // reference
        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE,
        referenceId: invoice.id,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
        entryForId: packagingList.id,

        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
        locationId,
        partyLedgerAccountId: ledgerAccount.id,
      },
      transaction
    );

    const totalDiscountAmount = decimal.decimalAddDP(
      invoiceAmountObj.inlineDiscountAmount || 0,
      invoiceAmountObj.discountAmount || 0,
      2
    );

    if (totalDiscountAmount > 0) {
      let ledgerAccountForSalesDiscounts: any =
        await ledgerAccountService.getSalesDiscountsLedgerAccount(
          clientId,
          transaction
        );

      if (!ledgerAccountForSalesDiscounts) {
        ledgerAccountForSalesDiscounts =
          await ledgerAccountService.createSalesDiscountsLedgerAccount(
            clientId,
            transaction
          );
      }

      await journalEntryRepository.create(
        {
          amount: totalDiscountAmount,
          ledgerId: ledgerAccountForSalesDiscounts.id,
          type: JOURNAL_ENTRY_TYPE.DR,

          // reference
          referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE,
          referenceId: invoice.id,

          entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
          entryForId: packagingList.id,

          processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
          locationId,
          partyLedgerAccountId: ledgerAccount.id,
        },
        transaction
      );
    }

    // Get ledger account for State tax.
    const ledgerAccountForStateTax: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.STATE_TAX,
      clientId,
    });

    // Get ledger account for State tax.
    const ledgerAccountForCountyTax: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.COUNTY_TAX,
      clientId,
    });

    const stateTaxRate = customerTax?.stateTax || 0;
    const stateTaxAmount = getPercentageValue(totalTaxable, stateTaxRate);
    const countyTaxAmount = decimal.decimalSubtract(totalTax, stateTaxAmount);

    // Journal Entry for state tax.
    await journalEntryRepository.create(
      {
        amount: stateTaxAmount,
        ledgerId: ledgerAccountForStateTax.id,
        type: JOURNAL_ENTRY_TYPE.CR,

        // reference
        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE,
        referenceId: invoice.id,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
        entryForId: packagingList.id,

        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
        locationId,
        partyLedgerAccountId: ledgerAccount.id,
      },
      transaction
    );

    // Journal Entry for county tax.
    await journalEntryRepository.create(
      {
        amount: countyTaxAmount,
        ledgerId: ledgerAccountForCountyTax.id,
        type: JOURNAL_ENTRY_TYPE.CR,

        // reference
        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE,
        referenceId: invoice.id,

        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
        entryForId: packagingList.id,
        locationId,
        partyLedgerAccountId: ledgerAccount.id,
      },
      transaction
    );
    // Create Journal Entry for Invoice END

    // Get ledger account for finished goods.
    const ledgerAccountForFinishedGoods: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.FINISHED_GOODS,
      clientId,
    });

    // Get ledger account for finished cogs.
    const ledgerAccountForCogs: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.COGS,
      clientId,
    });

    // Mark corresponding products as SOLD
    for (const salesOrderProduct of packagingList.salesOrderProducts) {

      // Update inventory product status to SOLD
      await inventoryProductRepository.updateInventoryProductStatusById(
        salesOrderProduct.inventoryProductId,
        INVENTORY_ITEM_STATUS.SOLD,
        transaction
      );

      // Update stage to INVOICED in Sales Order Product and freeze soDiscountPercentage.
      await salesOrderProductRepository.updateSalesOrderProduct(
        salesOrderProduct.id,
        {
          salesOrderInvoiceId: invoice.id,
          stage: SALE_ORDER_PRODUCT_STAGES.INVOICED,
          picked: true,
          soDiscountPercentage: Number(salesOrderProduct.soDiscountPercentage ?? packagingList.salesOrder?.discountPercentage) || 0,
        },
        transaction
      );

      // Create journal entries (only for slabs as they have landed unit cost)
      if (salesOrderProduct?.inventoryProduct?.isSlabType) {
        await journalEntryRepository.create(
          {
            amount: salesOrderProduct.inventoryProduct.assetValue,
            ledgerId: ledgerAccountForFinishedGoods.id,
            type: JOURNAL_ENTRY_TYPE.CR,

            subReferenceType: JOURNAL_ENTRY_SUB_REFERENCE_TYPES.SLAB,
            subReferenceId: salesOrderProduct.inventoryProduct.slab.id,

            referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE,
            referenceId: invoice.id,

            processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,

            entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
            entryForId: packagingList.id,
            locationId,
            partyLedgerAccountId: ledgerAccountForCogs.id,
          },
          transaction
        );

        await journalEntryRepository.create(
          {
            amount: salesOrderProduct.inventoryProduct.assetValue,
            ledgerId: ledgerAccountForCogs.id,
            type: JOURNAL_ENTRY_TYPE.DR,

            subReferenceType: JOURNAL_ENTRY_SUB_REFERENCE_TYPES.SLAB,
            subReferenceId: salesOrderProduct.inventoryProduct.slab.id,

            referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE,
            referenceId: invoice.id,

            processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,

            entryFor: JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST,
            entryForId: packagingList.id,

            locationId,
            partyLedgerAccountId: ledgerAccountForFinishedGoods.id,
          },
          transaction
        );
      }
    }

    // Update stage to INVOICED in Packaging List.
    await packagingListRepository.updatePackagingList(id, { stage: PACKAGING_LIST_STAGES.INVOICED }, transaction);

    // Create journal entries for trade services if applicable
    if (serviceTotals > 0) {
      await createJournalEntriesForTradeServicesOfPackagingList(packagingList, locationId, transaction);
    }

    await activityService.logActivity(
      {
        clientId: clientId,
        activityType: ACTIVITY_TYPE.SALES_INVOICE_CREATION,
        referenceId: invoice.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_INVOICE,
        title: "Sales Invoice Created",
        description: `Sales Invoice #${invoice.invoiceCode || invoice.id} was created for Packaging List #${packagingList.clientPlNumber}.`,
        locationId,
      },
      transaction
    );

    // ---- Auto-settle any unsettled Advanced Deposits for this SO (FIFO) ----
    const autoSettlements = await autoSettleAdvancedDeposits(
      packagingList.salesOrder.id,
      invoice.id,
      Number(invoice.finalAmount),
      transaction
    );
    // ---- End auto-settle ----

    return { packagingList, invoice, autoSettlements };
  });
};

/**
 * Auto-settle unsettled advanced deposits for a Sales Order against an invoice (FIFO).
 * Settles oldest deposits first. Each settlement is min(remaining deposit balance, remaining invoice balance).
 * Returns an array of settlement summaries.
 */
export async function autoSettleAdvancedDeposits(
  salesOrderId: number,
  invoiceId: number,
  invoiceFinalAmount: number,
  transaction: any
): Promise<Array<{ depositId: number; depositCode: string; settledAmount: number }>> {
  // Get all deposits for this SO in creation order (FIFO)
  const deposits: any[] = await scoped(models.AdvancedDeposit).findAll({
    where: { salesOrderId },
    order: [['createdAt', 'ASC']],
    include: [
      {
        association: 'settlements',
        attributes: ['amount'],
      }
    ],
    transaction,
  });

  let remainingInvoiceBalance = new Decimal(invoiceFinalAmount);
  const settlementResults: Array<{ depositId: number; depositCode: string; settledAmount: number }> = [];

  if (deposits.length === 0) {
    return settlementResults;
  }

  const soInvoice: any = await models.SalesOrderInvoice.findByPk(invoiceId, { transaction });
  const customerLedgerAccount: any = soInvoice
    ? await ledgerAccountRepository.getLedgerAccountByFilter(
      {
        referenceId: soInvoice.customerId,
        referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER,
      },
      transaction
    )
    : null;

  let ledgerAccountForCustomerAdvances: any = null;
  if (soInvoice?.clientId && soInvoice?.customerId) {
    const customerRecord: any = await scoped(models.Customer).findByPk(soInvoice.customerId, {
      attributes: ["id", "name"],
      transaction,
    });

    ledgerAccountForCustomerAdvances =
      await ledgerAccountService.getOrCreateCustomerAdvanceLedgerAccount(
        {
          id: soInvoice.customerId,
          name: customerRecord?.name || customerLedgerAccount?.name || `Customer #${soInvoice.customerId}`,
        },
        soInvoice.clientId,
        transaction
      );
  }

  for (const deposit of deposits) {
    if (remainingInvoiceBalance.lte(0)) break;

    const depositAmount = new Decimal(deposit.amount);
    const totalAlreadySettled = deposit.settlements?.reduce(
      (sum: Decimal, s: any) => sum.plus(new Decimal(s.amount)),
      new Decimal(0)
    ) ?? new Decimal(0);

    const remainingDepositBalance = depositAmount.minus(totalAlreadySettled);
    if (remainingDepositBalance.lte(0)) continue;

    // Settle min(remaining deposit balance, remaining invoice balance)
    const settleAmount = Decimal.min(remainingDepositBalance, remainingInvoiceBalance);

    await scoped(models.AdvancedDepositSettlement).create(
      {
        amount: settleAmount.toNumber(),
        soInvoiceId: invoiceId,
        advancedDepositId: deposit.id,
      },
      { transaction }
    );

    if (customerLedgerAccount && ledgerAccountForCustomerAdvances) {
      await journalEntryRepository.create(
        {
          amount: settleAmount.toNumber(),
          ledgerId: ledgerAccountForCustomerAdvances.id,
          type: JOURNAL_ENTRY_TYPE.DR,
          referenceId: deposit.id,
          referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.ADVANCE_DEPOSIT,
          locationId: deposit.locationId || soInvoice.locationId,
          partyLedgerAccountId: customerLedgerAccount.id,
          processType: JOURNAL_ENTRY_PROCESS_TYPE.ADVANCE_DEPOSIT,
        },
        transaction
      );

      await journalEntryRepository.create(
        {
          amount: settleAmount.toNumber(),
          ledgerId: customerLedgerAccount.id,
          type: JOURNAL_ENTRY_TYPE.CR,
          referenceId: deposit.id,
          referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.ADVANCE_DEPOSIT,
          locationId: deposit.locationId || soInvoice.locationId,
          partyLedgerAccountId: ledgerAccountForCustomerAdvances.id,
          processType: JOURNAL_ENTRY_PROCESS_TYPE.ADVANCE_DEPOSIT,
        },
        transaction
      );
    }

    settlementResults.push({
      depositId: deposit.id,
      depositCode: deposit.code,
      settledAmount: settleAmount.toNumber(),
    });

    remainingInvoiceBalance = remainingInvoiceBalance.minus(settleAmount);
  }

  return settlementResults;
}

/**
 * Preview what would happen when invoicing a Packaging List:
 * returns invoice amount breakdown + which ADs would be auto-settled and for how much.
 */
export const getInvoicePreview = async (packagingListId: number) => {
  const packagingList: any = await packagingListService.getPackagingListById(Number(packagingListId));

  if (!packagingList) {
    throw new AppError(`Packaging List not found with id: ${packagingListId}`, 400);
  }

  if (packagingList.stage === PACKAGING_LIST_STAGES.INVOICED) {
    throw new AppError('Packaging List is already invoiced.', 400);
  }

  // Check if an LO was created from this PL without selecting all products (partial LO)
  const allProducts = packagingList.salesOrderProducts || [];
  const productsToInvoice = allProducts.filter((p: any) => p.loadingOrderId === null);
  const hasAssignedToLO = allProducts.some((p: any) => p.loadingOrderId !== null);
  const isPartialLO = hasAssignedToLO && productsToInvoice.length > 0;

  // If products are unassigned, calculate based on unassigned products
  let invoiceAmountObj = packagingList.loadingOrder
    ? packagingList.calculations.loadingOrder
    : packagingList.calculations.packagingList;

  if (productsToInvoice.length > 0 && productsToInvoice.length < allProducts.length) {
    const unassignedCalcs = salesOrderProductRepository.getTotalsOfSalesOrderProducts(
      productsToInvoice,
      packagingList.salesOrder?.discountPercentage,
      productsToInvoice[0]?.salesOrder?.tax?.value || productsToInvoice[0]?.taxPercentage || 0
    );
    invoiceAmountObj = unassignedCalcs.packagingList;
  }

  let serviceTotals = 0;
  let serviceTax = 0;
  // If partial LO was created from this PL, PL's services are not applicable during invoice from PL
  if (!isPartialLO && packagingList.tradeServices?.length) {
    serviceTotals = decimal.decimalSum(packagingList.tradeServices.map((e: any) => e.total));
    serviceTax = decimal.decimalSum(packagingList.tradeServices.map((e: any) => e.taxAmount || 0));
  }

  const totalTax = decimal.decimalAdd(invoiceAmountObj.tax, serviceTax);
  // finalAmount = total (with product tax) + services + service tax
  const invoiceTotal = decimal.decimalSum([invoiceAmountObj.total, serviceTotals, serviceTax]);

  // Get deposits for this SO and compute what would be auto-settled
  const salesOrderId = packagingList.salesOrder.id;
  const deposits: any[] = await scoped(models.AdvancedDeposit).findAll({
    where: { salesOrderId },
    order: [['createdAt', 'ASC']],
    include: [
      {
        association: 'settlements',
        attributes: ['amount'],
      }
    ],
  });

  let remainingInvoiceBalance = new Decimal(invoiceTotal);
  const depositPreviews: Array<{
    depositId: number;
    depositCode: string;
    depositAmount: number;
    alreadySettled: number;
    availableBalance: number;
    willBeSettled: number;
  }> = [];

  let totalWillBeSettled = 0;

  for (const deposit of deposits) {
    const depositAmount = new Decimal(deposit.amount);
    const totalAlreadySettled = deposit.settlements?.reduce(
      (sum: Decimal, s: any) => sum.plus(new Decimal(s.amount)),
      new Decimal(0)
    ) ?? new Decimal(0);

    const remainingDepositBalance = depositAmount.minus(totalAlreadySettled);
    if (remainingDepositBalance.lte(0)) {
      depositPreviews.push({
        depositId: deposit.id,
        depositCode: deposit.code,
        depositAmount: depositAmount.toNumber(),
        alreadySettled: totalAlreadySettled.toNumber(),
        availableBalance: 0,
        willBeSettled: 0,
      });
      continue;
    }

    const willSettle = remainingInvoiceBalance.lte(0)
      ? new Decimal(0)
      : Decimal.min(remainingDepositBalance, remainingInvoiceBalance);

    depositPreviews.push({
      depositId: deposit.id,
      depositCode: deposit.code,
      depositAmount: depositAmount.toNumber(),
      alreadySettled: totalAlreadySettled.toNumber(),
      availableBalance: remainingDepositBalance.toNumber(),
      willBeSettled: willSettle.toNumber(),
    });

    totalWillBeSettled = decimal.decimalAdd(totalWillBeSettled, willSettle.toNumber());
    remainingInvoiceBalance = remainingInvoiceBalance.minus(willSettle);
  }

  return {
    invoiceSummary: {
      subTotal: invoiceAmountObj.subTotal,
      taxable: decimal.decimalAdd(invoiceAmountObj.taxable, serviceTotals),
      tax: totalTax,
      serviceCharges: serviceTotals,
      serviceTax,
      total: invoiceTotal,
    },
    depositPreviews,
    totalWillBeSettled,
    remainingDueAfterSettlement: decimal.decimalAdd(invoiceTotal, -totalWillBeSettled),
    products: packagingList.products || [],
  };
};

export const checkIfPackagingListInvoiced = async (packagingListId: number, operation: string) => {
  const packagingList = (await packagingListRepository.getPackagingListByIdSimple(packagingListId))?.get({ plain: true });

  if (!packagingList) {
    throw new AppError("Packaging List not found", 404);
  }

  // Check if packaging list is invoiced then can't create loading order.
  if (packagingList.stage == PACKAGING_LIST_STAGES.INVOICED) {
    throw new AppError(`Cannot ${operation} for an invoiced Packaging List`, 400);
  }

  return packagingList;
};

// Get new PL number
export const getPLNumber = async (clientId: number, salesOrderId?: number) => {
  return await packagingListRepository.getPlNumber(clientId, salesOrderId);
};

function packagingListWithTotalAmount(loadingOrders: any) {
  return loadingOrders.map((packagingList: any) => {
    packagingList = packagingList.get({ plain: true });

    const salesTax = SALES_TAX.find(e => e.id == packagingList.salesOrder.customer.salesTax);

    if (!salesTax) {
      throw new AppError('Error in getting tax value', 400);
    }

    // Calculate total amount added in LO.
    packagingList.amounts = getTotalPackagingListAmount(packagingList.salesOrderProducts, salesTax?.value);

    return packagingList;
  });
}

// Helper to validate packaging list state for cancellation
const validatePackagingListForCancel = (packagingList: any) => {
  if (!packagingList) {
    throw new AppError("Packaging List not found", 404);
  }

  if (packagingList.stage === PACKAGING_LIST_STAGES.INVOICED) {
    throw new AppError("Cannot cancel an invoiced Packaging List.", 400);
  }

  if (packagingList.stage === PACKAGING_LIST_STAGES.CANCELED) {
    throw new AppError("Packaging List is already canceled.", 400);
  }
};

// Helper to check and validate active deliveries
const validateNoActiveDeliveries = async (
  packagingListId: number,
  loIds: number[],
  sopIds: number[],
  transaction: Transaction
) => {
  const hasActiveDeliveries = await deliveryRepository.hasActiveDeliveriesForSalesOrder(
    [packagingListId],
    loIds,
    sopIds,
    transaction
  );
  if (hasActiveDeliveries) {
    throw new AppError("Cannot cancel Packaging List because active deliveries are present.", 400);
  }
};

// Helper to update all packaging list related records to canceled
const performPackagingListCancelUpdates = async (
  id: number,
  salesOrderProducts: any[],
  transaction: Transaction
) => {
  // Update Packaging List stage
  await packagingListRepository.updatePackagingList(id, { stage: PACKAGING_LIST_STAGES.CANCELED }, transaction);

  // Revert Sales Order Products back to Sales Order stage (still allocated to SO)
  await salesOrderProductRepository.updateSalesOrderProductsByPackagingListId(
    id,
    {
      stage: SALE_ORDER_PRODUCT_STAGES.SALES_ORDER,
      packagingListId: null,
      loadingOrderId: null,
      picked: false,
      plRemeasureLength: null,
      plRemeasureWidth: null,
      loRemeasureLength: null,
      loRemeasureWidth: null,
    },
    transaction
  );

  // Keep Inventory Products as ALLOCATED since they are still part of the Sales Order
  const inventoryProductIds = Array.from(
    new Set(salesOrderProducts.map((sop: any) => sop.inventoryProductId).filter(Boolean))
  ) as number[];
  if (inventoryProductIds.length > 0) {
    await inventoryProductRepository.updateInventoryProductStatusesByIds(
      inventoryProductIds,
      INVENTORY_ITEM_STATUS.ALLOCATED,
      transaction
    );
  }

  // Update Loading Order status to canceled
  await loadingOrderRepository.updateLoadingOrderByPackagingListId(
    id,
    { status: "canceled" },
    transaction
  );
};

// Cancel Packaging List
export const cancelPackagingList = async (id: number) => {
  return await withAuditEvent(AUDIT_EVENTS.PACKAGING_LIST_CANCEL, async ({ transaction }) => {
    // 1. Fetch simple packaging list
    const packagingList: any = await packagingListRepository.getPackagingListByIdSimple(id, transaction);

    // 2. State validation
    validatePackagingListForCancel(packagingList);

    // 3. Fetch associated sales order products & ensure none are invoiced
    const salesOrderProducts = await salesOrderProductRepository.getSalesOrderProductsByPackagingListId(id, transaction);
    const hasInvoicedProduct = salesOrderProducts.some(
      (sop: any) => sop.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED
    );
    if (hasInvoicedProduct) {
      throw new AppError("Cannot cancel Packaging List because one or more of its products have already been invoiced.", 400);
    }

    // 4. Active deliveries check across PL, associated LOs, and SO products
    const loIds = Array.from(
      new Set(salesOrderProducts.map((sop: any) => sop.loadingOrderId).filter(Boolean))
    ) as number[];
    const sopIds = salesOrderProducts.map((sop: any) => sop.id);
    await validateNoActiveDeliveries(id, loIds, sopIds, transaction);

    // 5. Update stages, cancel associated LOs, and keep inventory allocated to SO
    await performPackagingListCancelUpdates(id, salesOrderProducts, transaction);

    const { clientId, locationId } = packagingList;

    // 5. Log activity
    await activityService.logActivity(
      {
        clientId,
        activityType: ACTIVITY_TYPE.PACKAGING_LIST_CANCELLATION,
        referenceId: id,
        referenceType: ACTIVITY_REFERENCE_TYPE.PACKAGING_LIST,
        title: "Packaging List Canceled",
        description: `Packaging List #${packagingList.clientPlNumber || packagingList.id} was canceled.`,
        locationId,
      },
      transaction
    );

    return { success: true, message: "Packaging List canceled successfully" };
  });
};
