import Decimal from "decimal.js";
import _ from "lodash";
import { Op, Transaction } from "sequelize";
import { sequelize } from "../config/database";
import { INVENTORY_ITEM_STATUS, SALES_TAX } from "../constants";
import { ACTIVITY_REFERENCE_TYPE, ACTIVITY_TYPE, HOLD_STAGES, PACKAGING_LIST_STAGES, SALES_ORDER_STATUS, SALE_ORDER_PRODUCT_STAGES } from "../constants/tableTypes";
import { getPercentageValueFromValue, sumDecimal } from "../helper";
import { AppError } from "../helper/appError";
import { decimalAdd } from "../helper/decimal";
import * as models from "../models";
import * as clientRepository from "../repositories/client.repository";
import * as customerRepository from "../repositories/customer.repository";
import * as deliveryRepository from "../repositories/delivery.repository";
import * as holdRepository from "../repositories/hold.repository";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import * as loadingOrderRepository from "../repositories/loadingOrder.repository";
import * as notesRepository from "../repositories/notes.repository";
import * as packagingListRepository from "../repositories/packagingList.repository";
import * as salesOrderRepository from "../repositories/salesOrder.repository";
import * as salesOrderProductRepository from "../repositories/salesOrderProduct.repository";
import * as salesOrderInvoiceServiceRepository from "../repositories/salesOrderInvoiceService.repository";
import * as activityService from "../services/activity.service";
import * as cartItemService from "../services/cartItem.service";
import * as packagingListService from "../services/packagingList.service";
import * as salesOrderProductService from "../services/salesOrderProduct.service";
import { isHoldClosed } from "../utils/hold.util";
import { isPickupDeliveryType, isSalesOrderClosed, isSalesOrderDraft, isSalesOrderPickup } from "../utils/salesOrder.util";
import { scoped } from "../utils/scoped";
import { TRADE_SERVICE_REFERENCE_TYPES } from "../models/tradeService.model";
import * as opportunityRepository from "../repositories/opportunity.repository";
import { withAuditEvent } from "./audit.service";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import { assertNotPastDate, normalizeDateString } from "../utils/date.util";

export const createSalesOrder = async (data: any, externalTransaction?: any) => {
  assertNotPastDate(data.expDeliveryDate, "Expected Delivery Date");

  const executeCreate = async (transaction: Transaction) => {
    if (data.paymentTermId === undefined && data.paymentTerms !== undefined) {
      data.paymentTermId = data.paymentTerms ? Number(data.paymentTerms) : null;
    }

    // Fetch customer to get taxId and paymentTermId
    if (data.customerId) {
      const customer = await customerRepository.getCustomerByIdSimple(data.customerId, transaction);
      data.taxId = customer?.salesTaxId;

      if (!data.paymentTermId) {
        data.paymentTermId = customer?.paymentTermId;
      }
    }

    if (!data.paymentTermId) {
      const client: any = await clientRepository.getClientById(data.clientId, { transaction });
      if (client?.defaultPaymentTerms) {
        data.paymentTermId = client.defaultPaymentTerms;
      }
    }

    let holdObj: any = null;
    if (data.holdId) {
      holdObj = await holdRepository.getHoldById(data.holdId, transaction);
      if (!holdObj) {
        throw new AppError("Hold not found", 404);
      }
      if (isHoldClosed(holdObj)) {
        throw new AppError("A Sales Order cannot be created from a closed Hold.", 400);
      }
    }

    // If cart item exists for any inventory product then first delete it before creating new sales order with account validation
    await validateAndDeleteCartItemForInventoryProductId(data, transaction);

    if (isPickupDeliveryType(data.deliveryType)) {
      data.shippingAddressId = null;
    } else if (!data.shippingAddressId) {
      throw new AppError("Delivery Location is required for delivery orders.", 400);
    }

    // Create sales order
    const salesOrder: any = await salesOrderRepository.createSalesOrder(data, transaction);

    // Update hold stage to soCreated if holdId is specified
    if (data.holdId) {
      if (!data.quotationId) {
        await holdRepository.updateHold(
          data.holdId,
          { stage: HOLD_STAGES.SO_CREATED },
          transaction
        );
      }

      if (holdObj && holdObj.opportunityId) {
        await opportunityRepository.updateOpportunity(
          holdObj.opportunityId,
          data.clientId,
          { status: "SALES_ORDER" },
          transaction
        );

        if (!data.quotationId) {
          // Mark all Opportunity Quotations as SUPERSEDED by this Hold
          await models.OpportunityQuotation.update(
            { status: "SUPERSEDED", supersededByHoldId: data.holdId },
            { where: { opportunityId: holdObj.opportunityId, clientId: data.clientId }, transaction }
          );
        }
      }
    }

    // Create sales order products (if any provided)
    let salesOrderProducts: any[] = [];
    if (data.products && data.products.length > 0) {
      salesOrderProducts = await salesOrderProductService.createSalesOrderProducts(
        data.products,
        salesOrder.id,
        transaction
      );
    }

    // Create internal note (if provided)
    let internalNote: any = null;
    const internalNoteText = data?.internalNote || data?.internalNotes;
    if (internalNoteText) {
      internalNote = await notesRepository.createNote(
        {
          description: internalNoteText,
          type: "internal",
          referenceType: "sales_order",
          referenceId: salesOrder?.id,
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
          type: "printable",
          referenceType: "sales_order",
          referenceId: salesOrder?.id, // Temporarily null, updated after PO creation
        },
        transaction
      );
    }

    await activityService.logActivity(
      {
        clientId: salesOrder.clientId,
        activityType: ACTIVITY_TYPE.SALES_ORDER_CREATION,
        referenceId: salesOrder.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_ORDER,
        title: "Sales Order Created",
        description: `Sales Order #${salesOrder.clientSoNumber} was created successfully.`,
        locationId: salesOrder.locationId,
      },
      transaction
    );

    return { salesOrder, salesOrderProducts, internalNote, printableNote };
  };

  if (externalTransaction) {
    return await executeCreate(externalTransaction);
  }

  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_CREATE, async ({ transaction }) => {
    return await executeCreate(transaction);
  });
};

// Get all sales orders
export const getAllSalesOrders = async (
  page: number,
  limit: number,
  clientId: number,
  filter: { [key: string]: any }
) => {
  let data: any;
  const search = filter.search;

  // Clean filter by removing tab and search
  const cleanFilter = { ...filter };
  delete cleanFilter.tab;
  delete cleanFilter.search;

  if (filter.tab == "PACKAGING_LIST") {
    data = await salesOrderRepository.getAllSalesOrdersOnlyWithPackagingList(page, limit, clientId, search);
  } else if (filter.tab == "LOADING_ORDER") {
    data = await salesOrderRepository.getAllSalesOrdersOnlyWithLoadingOrder(page, limit, clientId, search);
  } else if (filter.tab == "OPEN") {
    data = await salesOrderRepository.getAllSalesOrders(page, limit, clientId, { ...cleanFilter, status: SALES_ORDER_STATUS.OPEN }, search);
  } else if (filter.tab == "CLOSED") {
    data = await salesOrderRepository.getAllSalesOrders(page, limit, clientId, { ...cleanFilter, status: SALES_ORDER_STATUS.CLOSED }, search);
  } else if (filter.tab == "CANCELLED") {
    data = await salesOrderRepository.getAllSalesOrders(page, limit, clientId, { ...cleanFilter, status: SALES_ORDER_STATUS.CANCELLED }, search);
  } else if (filter.tab == "DRAFT") {
    data = await salesOrderRepository.getAllSalesOrders(page, limit, clientId, { ...cleanFilter, status: SALES_ORDER_STATUS.DRAFT }, search);
  } else {
    data = await salesOrderRepository.getAllSalesOrders(page, limit, clientId, cleanFilter, search);
  }

  data.data = data.data.map((salesOrder: any) => {
    salesOrder = salesOrder.get({ plain: true });

    salesOrder.totalAmount = getTotalAmount(salesOrder.salesOrderProducts);

    salesOrder.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(salesOrder.salesOrderProducts, salesOrder.discountPercentage, salesOrder?.tax?.value || salesOrder.salesOrderProducts[0]?.taxPercentage || 0);
    salesOrder.fulFilled = getPercentageValueFromValue(salesOrder.salesOrderProducts.length, salesOrder.salesOrderProducts.filter((e: any) => e.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED).length)

    const internalNote = salesOrder.notes?.find((n: any) => n.type === "internal");
    salesOrder.internalNotes = internalNote?.description || "";

    return salesOrder;
  }) as any;

  return data;
};

// Get sales order by ID
export const getSalesOrderSummary = async (id: number) => {
  const salesOrder: any = (await salesOrderRepository.getSalesOrderById(id))?.get({ plain: true });
  if (!salesOrder) return null;

  const calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(salesOrder.salesOrderProducts, salesOrder.discountPercentage, salesOrder?.tax?.value || salesOrder.salesOrderProducts[0]?.taxPercentage || 0);
  const totalAdvancedDeposit = _.sumBy(salesOrder.advancedDeposits, (e: any) => Number(e.amount));

  const activeProducts = (salesOrder.salesOrderProducts || []).filter(
    (p: any) => p.stage !== SALE_ORDER_PRODUCT_STAGES.CANCELED
  );
  const totalItems = activeProducts.length;
  const totalSlabs = activeProducts.filter(
    (p: any) => Boolean(p.isSlabType || p.inventoryProduct?.isSlabType || p.inventoryProduct?.slab)
  ).length;
  const totalSqft = activeProducts.reduce((acc: number, p: any) => {
    if (p.inventoryProduct?.slab) {
      return acc + ((p.inventoryProduct.slab.receivingLength * p.inventoryProduct.slab.receivingWidth) / 144);
    }
    return acc;
  }, 0) || 0;

  const numPickLists = salesOrder.loadingOrders?.length || 0;
  const numLoadingOrders = salesOrder.actualLoadingOrders?.length || 0;

  const invoicedAmount = sumDecimal(
    (salesOrder.salesOrderInvoices || []).map((inv: any) => Number(inv.finalAmount) || 0)
  );

  // Strip password defensively if present
  const safeCreatedBy = salesOrder.createdBy
    ? (() => {
        const { password: _pw, ...rest } = salesOrder.createdBy;
        return rest;
      })()
    : null;

  return {
    customer: salesOrder.customer,
    financials: calculations,
    advancedDeposit: totalAdvancedDeposit,
    invoicedAmount,
    quantities: {
      totalItems,
      totalSlabs,
      totalSqft: Number(totalSqft.toFixed(2))
    },
    logistics: {
      pickLists: numPickLists,
      loadingOrders: numLoadingOrders
    },
    salesRep: salesOrder.salesRep,
    createdBy: safeCreatedBy,
    status: salesOrder.status,
    soNumber: salesOrder.soNumber,
    clientSoNumber: salesOrder.clientSoNumber
  };
};

export const getSalesOrderById = async (id: number) => {
  const salesOrder: any = (await salesOrderRepository.getSalesOrderById(id))?.get({ plain: true });

  salesOrder.totalAdvancedDeposit = _.sumBy(salesOrder.advancedDeposits, (e: any) => Number(e.amount));

  // Calculations for sales order products.
  salesOrder.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(salesOrder.salesOrderProducts, salesOrder.discountPercentage, salesOrder?.tax?.value || salesOrder.salesOrderProducts[0]?.taxPercentage || 0);

  salesOrder.totalInvoicedAmount = sumDecimal(
    (salesOrder.salesOrderInvoices || []).map((inv: any) => Number(inv.finalAmount) || 0)
  );

  // Calculations for LoadingOrders (actualLoadingOrders)
  if (salesOrder.actualLoadingOrders) {
    salesOrder.actualLoadingOrders = salesOrder.actualLoadingOrders.map((lo: any) => {
      lo.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(lo.salesOrderProducts, salesOrder.discountPercentage, salesOrder?.tax?.value || lo.salesOrderProducts[0]?.taxPercentage || 0);
      const loServiceTotal = sumDecimal((lo.tradeServices || []).map((ts: any) => Number(ts.total) || 0));
      const loServiceTax = sumDecimal((lo.tradeServices || []).map((ts: any) => Number(ts.taxAmount) || 0));
      lo.serviceTotal = loServiceTotal;
      lo.serviceTax = loServiceTax;
      lo.finalTotalWithServices = sumDecimal([lo.calculations.final.total, loServiceTotal, loServiceTax]);
      lo.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(lo.salesOrderProducts, salesOrder.discountPercentage);
      delete lo.salesOrderProducts;
      return lo;
    });
  }

  salesOrder.loadingOrders = salesOrder.loadingOrders.map((packagingList: any) => {
    packagingList.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(packagingList.salesOrderProducts, salesOrder.discountPercentage, salesOrder?.tax?.value || packagingList.salesOrderProducts[0]?.taxPercentage || 0);
    const plServiceTotal = sumDecimal((packagingList.tradeServices || []).map((ts: any) => Number(ts.total) || 0));
    const plServiceTax = sumDecimal((packagingList.tradeServices || []).map((ts: any) => Number(ts.taxAmount) || 0));
    packagingList.serviceTotal = plServiceTotal;
    packagingList.serviceTax = plServiceTax;
    packagingList.finalTotalWithServices = sumDecimal([packagingList.calculations.packagingList.total, plServiceTotal, plServiceTax]);
    packagingList.allProductsInLO = packagingList.salesOrderProducts?.length > 0 && packagingList.salesOrderProducts.every((p: any) => p.loadingOrderId !== null);
    packagingList.totalProducts = packagingList.salesOrderProducts?.length || 0;
    packagingList.assignedProducts = packagingList.salesOrderProducts?.filter((p: any) => p.loadingOrderId !== null).length || 0;
    packagingList.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(packagingList.salesOrderProducts, salesOrder.discountPercentage);
    delete packagingList.salesOrderProducts;
    return packagingList;
  });

  // Group Products by productId and unit price.
  salesOrder.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(salesOrder.salesOrderProducts, salesOrder.discountPercentage);

  // delete salesOrder.salesOrderProducts because it is in products;
  delete salesOrder.salesOrderProducts;

  const internalNote = salesOrder.notes?.find((n: any) => n.type === "internal");
  salesOrder.internalNotes = internalNote?.description || "";

  return salesOrder;
};

// Get sales order by ID

export const getSalesOrderByIdForCreateActualLO = async (id: number) => {
  const salesOrder: any = (await salesOrderRepository.getSalesOrderByIdForCreateActualLO(id))?.get({ plain: true });

  if (salesOrder?.salesOrderProducts) {
    salesOrder.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(salesOrder.salesOrderProducts, salesOrder.discountPercentage);
    delete salesOrder.salesOrderProducts;
  }
  return salesOrder;
};

export const getSalesOrderByIdForCreateInvoice = async (id: number) => {
  const salesOrder: any = (await salesOrderRepository.getSalesOrderByIdForCreateInvoice(id))?.get({ plain: true });

  if (!salesOrder) {
    return salesOrder;
  }

  const rawProducts: any[] = salesOrder.salesOrderProducts || [];
  const plCodeMap = new Map<number, string>();
  const loCodeMap = new Map<number, string>();

  for (const sop of rawProducts) {
    if (sop.packagingListId) {
      plCodeMap.set(sop.packagingListId, sop.packagingList?.code || `PL #${sop.packagingListId}`);
    }
    if (sop.loadingOrderId) {
      loCodeMap.set(sop.loadingOrderId, sop.loadingOrder?.code || `LO #${sop.loadingOrderId}`);
    }
  }

  const plIds = Array.from(plCodeMap.keys());
  const loIds = Array.from(loCodeMap.keys());

  const orConditions: any[] = [
    {
      referenceType: TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER,
      referenceId: salesOrder.id,
    },
  ];
  if (plIds.length > 0) {
    orConditions.push({
      referenceType: TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST,
      referenceId: { [Op.in]: plIds },
    });
  }
  if (loIds.length > 0) {
    orConditions.push({
      referenceType: TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER,
      referenceId: { [Op.in]: loIds },
    });
  }

  const [tradeServiceInstances, billedServices] = await Promise.all([
    scoped(models.TradeService).findAll({
      where: { [Op.or]: orConditions },
      include: [
        {
          association: "service",
          include: [{ association: "serviceCategory" }],
        },
      ],
      order: [["id", "ASC"]],
    }),
    salesOrderInvoiceServiceRepository.getBilledSourceServicesBySalesOrderId(salesOrder.id),
  ]);

  const billedMap = new Map<
    number,
    Array<{ invoiceId: number; invoiceCode: string; quantity: number; total: number }>
  >();

  for (const billedInstance of billedServices as any[]) {
    const billed = billedInstance.get ? billedInstance.get({ plain: true }) : billedInstance;
    if (!billed.sourceTradeServiceId) continue;
    const list = billedMap.get(billed.sourceTradeServiceId) || [];
    list.push({
      invoiceId: billed.salesOrderInvoice?.id || billed.salesOrderInvoiceId,
      invoiceCode: billed.salesOrderInvoice?.invoiceCode || `#${billed.salesOrderInvoiceId}`,
      quantity: Number(billed.quantity || 1),
      total: Number(billed.total || 0),
    });
    billedMap.set(billed.sourceTradeServiceId, list);
  }

  const allTradeServices = (tradeServiceInstances as any[]).map((ts) =>
    ts.get ? ts.get({ plain: true }) : ts
  );

  // PL and LO services always come directly from their respective documents.
  // SO-level services are included if they target 'salesOrder' (never copied to PL/LO).
  const plLoServices = allTradeServices.filter(
    (ts) =>
      ts.referenceType === TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST ||
      ts.referenceType === TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER
  );

  const soOnlyServices = allTradeServices.filter(
    (ts) =>
      ts.referenceType === TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER &&
      ts.appliedTo === "salesOrder"
  );

  const mapService = (ts: any) => {
    let sourceCode = salesOrder.code || `SO #${salesOrder.id}`;
    if (ts.referenceType === TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST) {
      sourceCode = plCodeMap.get(ts.referenceId) || `PL #${ts.referenceId}`;
    } else if (ts.referenceType === TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER) {
      sourceCode = loCodeMap.get(ts.referenceId) || `LO #${ts.referenceId}`;
    }
    const invoicedOn = billedMap.get(ts.id) || [];
    return {
      ...ts,
      sourceTradeServiceId: ts.id,
      sourceReferenceType: ts.referenceType,
      sourceReferenceId: ts.referenceId,
      sourceCode,
      alreadyInvoiced: invoicedOn.length > 0,
      invoicedOn,
    };
  };

  salesOrder.availableServices = [
    ...plLoServices.map(mapService),
    ...soOnlyServices.map(mapService),
  ];

  if (salesOrder?.salesOrderProducts) {
    salesOrder.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(
      salesOrder.salesOrderProducts,
      salesOrder.discountPercentage
    );
    delete salesOrder.salesOrderProducts;
  }
  return salesOrder;
};

export const getSalesOrderByIdForCreateLO = async (id: number) => {
  const salesOrder: any = (await salesOrderRepository.getSalesOrderByIdForCreateLO(id))?.get({ plain: true });

  if (salesOrder?.salesOrderProducts) {
    // Group Products by productId and unit price.
    salesOrder.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(salesOrder.salesOrderProducts, salesOrder.discountPercentage);

    // delete salesOrder.salesOrderProducts because it is in products;
    delete salesOrder.salesOrderProducts;
  }

  return salesOrder;
};

// Get new PO number
export const getSONumber = async (clientId: number) => {
  return await salesOrderRepository.getSoNumber(clientId);
};

async function validateAndDeleteCartItemForInventoryProductId(data: any, transaction: Transaction) {
  if (data.products && Array.isArray(data.products) && data.accountId) {

    const inventoryProductIds = data.products
      .map((product: any) => product.inventoryProductId)
      .filter((id: any) => id !== undefined && id !== null);

    if (inventoryProductIds.length > 0) {
      // Validate cart items exist and belong to the accountId
      await cartItemService.validateCartItemsByInventoryProductIds(
        inventoryProductIds,
        data.accountId,
        transaction
      );

      // Delete cart items after validation
      await cartItemService.deleteCartItemsByInventoryProductIds(
        inventoryProductIds,
        data.accountId,
        transaction
      );
    }
  }
}

export function getTotalQuantity(salesOrderProducts: any[]) {
  return (
    _.sumBy(
      salesOrderProducts,
      (salesOrderProduct: any) =>
        salesOrderProduct?.inventoryProduct?.slab?.receivingLength * salesOrderProduct?.inventoryProduct?.slab?.receivingWidth
    ) / 144
  );
}

function getTotalAmount(salesOrderProducts: any) {

  // if salesOrderProduct.inventoryProduct.isSlabType is false then just add unit Price

  return (
    _.sumBy(
      salesOrderProducts,
      (salesOrderProduct: any) => {

        if (salesOrderProduct.inventoryProduct.isSlabType) {
          return Number(salesOrderProduct?.inventoryProduct?.slab?.receivingLength *
            salesOrderProduct?.inventoryProduct?.slab?.receivingWidth *
            salesOrderProduct?.unitPrice / 144)
        }

        return Number(salesOrderProduct?.unitPrice)
      }
    )
  );
}

// Get count of open purchase orders by client
export const getOpenSOCountByClient = async (clientId: number) => {
  const count = await salesOrderRepository.countOpenSOByClientId(clientId);
  return { count };
};


export const getPaidAmountForSO = async (id: number) => {
  const invoiceIds = await salesOrderRepository.getInvoiceIdsForSalesOrder(id);
  const paymentBillSum = await salesOrderRepository.getPaymentBillsSumForInvoices(invoiceIds);
  const settlementSum = await salesOrderRepository.getAdvancedDepositSettlementsSumForInvoices(invoiceIds);
  const totalPaidAmount = decimalAdd(paymentBillSum, settlementSum);
  return {
    id,
    totalPaidAmount,
  };
};

export const updateSalesOrderTax = async (id: number, taxId: number, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_TAX_UPDATE, async ({ transaction }) => {
    const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(id, transaction);
    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }
    if (salesOrder.clientId !== clientId) {
      throw new AppError("Unauthorized access to this Sales Order", 403);
    }

    if (isSalesOrderClosed(salesOrder)) {
      throw new AppError("Sales Order is closed or cancelled and cannot be edited.", 400);
    }

    // Check if there are any invoices
    const invoiceCount = await models.SalesOrderInvoice.count({
      where: { salesOrderId: id },
      transaction,
    });
    if (invoiceCount > 0) {
      throw new AppError("Tax can be changed only before the first invoice has been created for this Sales Order.", 400);
    }

    // Find the new tax percentage
    const taxMatch = SALES_TAX.find((t) => t.id === taxId);
    if (!taxMatch) {
      throw new AppError("Invalid Tax ID selected", 400);
    }

    // Update SalesOrder taxId
    await salesOrder.update({ taxId }, { transaction });

    // Update taxPercentage on all SalesOrderProducts where taxApplied is true
    await models.SalesOrderProduct.update(
      { taxPercentage: taxMatch.value },
      {
        where: {
          salesOrderId: id,
        },
        transaction,
        individualHooks: true,
      }
    );

    // Update taxPercentage on all TradeServices belonging to this SO's PLs and LOs
    const pls: any[] = await scoped(models.PackagingList).findAll({
      where: { salesOrderId: id },
      attributes: ["id"],
      transaction,
    });
    const plIds = pls.map((pl: any) => pl.id);

    const los: any[] = await scoped(models.LoadingOrder).findAll({
      where: { salesOrderId: id },
      attributes: ["id"],
      transaction,
    });
    const loIds = los.map((lo: any) => lo.id);

    const tradeServiceConditions: any[] = [
      {
        referenceType: TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER,
        referenceId: id,
      },
    ];
    if (plIds.length > 0) {
      tradeServiceConditions.push({
        referenceType: TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST,
        referenceId: { [Op.in]: plIds },
      });
    }
    if (loIds.length > 0) {
      tradeServiceConditions.push({
        referenceType: TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER,
        referenceId: { [Op.in]: loIds },
      });
    }

    if (tradeServiceConditions.length > 0) {
      await scoped(models.TradeService).update(
        { taxPercentage: taxMatch.value },
        {
          where: {
            [Op.or]: tradeServiceConditions,
          },
          transaction,
          individualHooks: true,
        }
      );
    }

    await activityService.logActivity(
      {
        clientId: salesOrder.clientId,
        activityType: ACTIVITY_TYPE.SALES_ORDER_CREATION,
        referenceId: salesOrder.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_ORDER,
        title: "Sales Order Tax Updated",
        description: `Sales Order #${salesOrder.clientSoNumber} tax was updated to ${taxMatch.label} (${taxMatch.value}%).`,
        locationId: salesOrder.locationId,
      },
      transaction
    );
  });

  // Fetch and return the updated sales order after transaction commits
  return await getSalesOrderById(id);
};

export const updateSalesOrderDiscount = async (
  id: number,
  discountPercentage: number,
  clientId: number
) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_DISCOUNT_UPDATE, async ({ transaction }) => {
    const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(id, transaction);
    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }
    if (salesOrder.clientId !== clientId) {
      throw new AppError("Unauthorized access to this Sales Order", 403);
    }

    if (isSalesOrderClosed(salesOrder)) {
      throw new AppError("Sales Order is closed or cancelled and cannot be edited.", 400);
    }
    if (isSalesOrderClosed(salesOrder)) {
      throw new AppError("Cannot update discount on a closed Sales Order.", 400);
    }

    await salesOrder.update({ discountPercentage }, { transaction });

    const editableStages = [
      SALE_ORDER_PRODUCT_STAGES.SALES_ORDER,
      SALE_ORDER_PRODUCT_STAGES.PACKAGING_LIST,
      SALE_ORDER_PRODUCT_STAGES.LOADING_ORDER,
    ];

    const [updatedCount] = await scoped(models.SalesOrderProduct).update(
      { soDiscountPercentage: discountPercentage },
      {
        where: {
          salesOrderId: id,
          clientId,
          stage: {
            [Op.in]: editableStages,
          },
        },
        transaction,
        individualHooks: true,
      }
    );

    const frozenCount = await scoped(models.SalesOrderProduct).count({
      where: {
        salesOrderId: id,
        clientId,
        stage: {
          [Op.notIn]: editableStages,
        },
      },
      transaction,
    });

    await activityService.logActivity(
      {
        clientId: salesOrder.clientId,
        activityType: ACTIVITY_TYPE.SALES_ORDER_CREATION,
        referenceId: salesOrder.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_ORDER,
        title: "Sales Order Discount Updated",
        description: `Sales Order #${salesOrder.clientSoNumber} discount was updated to ${discountPercentage}%.`,
        locationId: salesOrder.locationId,
      },
      transaction
    );

    return {
      id,
      discountPercentage,
      updatedCount,
      frozenCount,
    };
  });
};

export const publishSalesOrder = async (
  id: number,
  clientId: number,
  _accountId?: number
) => {
  await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_PUBLISH, async ({ transaction }) => {
    const salesOrder: any = await scoped(models.SalesOrder).findOne({
      where: { id, clientId },
      transaction,
    });
    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }

    if (salesOrder.status === SALES_ORDER_STATUS.OPEN) {
      throw new AppError("Sales Order is already confirmed.", 400);
    }

    if (isSalesOrderClosed(salesOrder)) {
      throw new AppError(`Cannot confirm a ${salesOrder.status} Sales Order.`, 400);
    }

    if (!isSalesOrderDraft(salesOrder)) {
      throw new AppError("Only DRAFT Sales Orders can be confirmed.", 400);
    }

    // Validate that at least one product has been added
    const productCount = await scoped(models.SalesOrderProduct).count({
      where: { salesOrderId: id, clientId },
      transaction,
    });

    if (productCount === 0) {
      throw new AppError("Cannot confirm Sales Order without adding at least one product.", 400);
    }

    await salesOrder.update({ status: SALES_ORDER_STATUS.OPEN }, { transaction });

    await activityService.logActivity(
      {
        clientId: salesOrder.clientId,
        activityType: ACTIVITY_TYPE.SALES_ORDER_CREATION,
        referenceId: salesOrder.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_ORDER,
        title: "Sales Order Confirmed",
        description: `Sales Order #${salesOrder.clientSoNumber || salesOrder.id} was confirmed successfully.`,
        locationId: salesOrder.locationId,
      },
      transaction
    );
  });

  return await getSalesOrderById(id);
};

export const updateSalesOrder = async (
  id: number,
  data: {
    deliveryType?: string;
    shippingAddressId?: number | null;
    customerPo?: string | null;
    customerPoDate?: string | null;
    expDeliveryDate?: string | null;
    paymentTermId?: number | null;
    deliveryNotes?: string | null;
    internalNotes?: string | null;
    internalNote?: string | null;
  },
  clientId: number
) => {
  await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_UPDATE, async ({ transaction }) => {
    const salesOrder: any = await scoped(models.SalesOrder).findOne({
      where: { id, clientId },
      transaction,
    });

    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }

    if (isSalesOrderClosed(salesOrder)) {
      throw new AppError("Sales Order is closed or cancelled and cannot be edited.", 400);
    }

    const updateFields: any = {};
    if (data.deliveryType !== undefined) {
      if (isPickupDeliveryType(data.deliveryType) && !isSalesOrderPickup(salesOrder)) {
        const soProducts: any[] = await scoped(models.SalesOrderProduct).findAll({
          where: { salesOrderId: id },
          attributes: ["id"],
          raw: true,
          transaction,
        });
        const sopIds = soProducts.map((p) => p.id);
        if (sopIds.length > 0) {
          const activeDeliveryItem = await models.DeliveryItem.findOne({
            where: { salesOrderProductId: { [Op.in]: sopIds } },
            include: [
              {
                association: "delivery",
                where: { status: { [Op.in]: ["pending", "approved", "started", "completed"] } },
                required: true,
              },
            ],
            transaction,
          });
          if (activeDeliveryItem) {
            throw new AppError(
              "Cannot change Sales Order to Pickup because items are already assigned to a delivery.",
              400
            );
          }
        }
      }
      updateFields.deliveryType = data.deliveryType;
    }
    const effectiveDeliveryType =
      data.deliveryType !== undefined ? data.deliveryType : salesOrder.deliveryType;

    if (isPickupDeliveryType(effectiveDeliveryType)) {
      updateFields.shippingAddressId = null;
    } else {
      const resolvedShippingAddressId =
        data.shippingAddressId !== undefined ? data.shippingAddressId : salesOrder.shippingAddressId;
      if (!resolvedShippingAddressId) {
        throw new AppError("Delivery Location is required for delivery orders.", 400);
      }
      if (data.shippingAddressId !== undefined) {
        updateFields.shippingAddressId = data.shippingAddressId;
      }
    }
    if (data.customerPo !== undefined) updateFields.customerPo = data.customerPo;
    if (data.customerPoDate !== undefined) {
      updateFields.customerPoDate = data.customerPoDate ? (normalizeDateString(data.customerPoDate) || data.customerPoDate) : null;
    }
    if (data.expDeliveryDate !== undefined) {
      const normalizedExpDate = data.expDeliveryDate
        ? (normalizeDateString(data.expDeliveryDate) || data.expDeliveryDate)
        : null;
      assertNotPastDate(normalizedExpDate, "Expected Delivery Date");
      updateFields.expDeliveryDate = normalizedExpDate;
    }
    if (data.paymentTermId !== undefined) updateFields.paymentTermId = data.paymentTermId;
    if (data.deliveryNotes !== undefined) updateFields.deliveryNotes = data.deliveryNotes;

    if (Object.keys(updateFields).length > 0) {
      await salesOrder.update(updateFields, { transaction });
    }

    if (updateFields.deliveryType && isPickupDeliveryType(updateFields.deliveryType)) {
      await scoped(models.PackagingList).update(
        { deliveryType: "pickup", shippingAddressId: null },
        {
          where: {
            salesOrderId: id,
            stage: { [Op.ne]: PACKAGING_LIST_STAGES.CANCELED },
          },
          transaction,
          individualHooks: true,
        }
      );
    }

    const internalNoteText = data.internalNotes !== undefined ? data.internalNotes : data.internalNote;
    if (internalNoteText !== undefined) {
      const existingInternalNote: any = await notesRepository.findNoteByReference(
        id,
        "sales_order",
        "internal",
        transaction
      );
      if (existingInternalNote) {
        if (internalNoteText) {
          await notesRepository.updateNote(existingInternalNote.id, { description: internalNoteText }, transaction);
        } else {
          await notesRepository.deleteNote(existingInternalNote.id, transaction);
        }
      } else if (internalNoteText) {
        await notesRepository.createNote(
          {
            description: internalNoteText,
            type: "internal",
            referenceType: "sales_order",
            referenceId: id,
            clientId,
          },
          transaction
        );
      }
    }

    await activityService.logActivity(
      {
        clientId: salesOrder.clientId,
        activityType: ACTIVITY_TYPE.SALES_ORDER_CREATION,
        referenceId: salesOrder.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_ORDER,
        title: "Sales Order Updated",
        description: `Sales Order #${salesOrder.clientSoNumber || salesOrder.id} details were updated.`,
        locationId: salesOrder.locationId,
      },
      transaction
    );
  });

  return await getSalesOrderById(id);
};

export const cancelSalesOrder = async (id: number, clientId: number) => {
  await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_CANCEL, async ({ transaction }) => {
    const salesOrder: any = await salesOrderRepository.findSalesOrderByIdAndClientId(id, clientId, transaction);

    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }

    if (salesOrder.status === SALES_ORDER_STATUS.CANCELLED) {
      throw new AppError("Sales Order is already cancelled.", 400);
    }

    if (salesOrder.status === SALES_ORDER_STATUS.CLOSED) {
      throw new AppError("Cannot cancel a closed Sales Order.", 400);
    }

    // 1. Block if any invoice exists or any SO product / Pick List has been invoiced
    const [invoiceCount, salesOrderProducts, packagingLists, loadingOrders] = await Promise.all([
      salesOrderRepository.countInvoicesForSalesOrder(id, transaction),
      salesOrderProductRepository.getSalesOrderProductsBySalesOrderIdSimple(id, transaction),
      packagingListRepository.getPackagingListsBySalesOrderIdSimple(id, transaction),
      loadingOrderRepository.getLoadingOrdersBySalesOrderIdSimple(id, transaction),
    ]);

    const hasInvoicedProduct = salesOrderProducts.some(
      (sop: any) => sop.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED
    );
    const hasInvoicedPackagingList = packagingLists.some(
      (pl: any) => pl.stage === PACKAGING_LIST_STAGES.INVOICED
    );

    if (invoiceCount > 0 || hasInvoicedProduct || hasInvoicedPackagingList) {
      throw new AppError(
        "Cannot cancel Sales Order because one or more invoices have already been created.",
        400
      );
    }

    // 2. Block if any active delivery exists (status not rejected / canceled)
    const plIds = packagingLists.map((pl: any) => pl.id);
    const loIds = loadingOrders.map((lo: any) => lo.id);
    const sopIds = salesOrderProducts.map((sop: any) => sop.id);

    const hasActiveDeliveries = await deliveryRepository.hasActiveDeliveriesForSalesOrder(
      plIds,
      loIds,
      sopIds,
      transaction
    );
    if (hasActiveDeliveries) {
      throw new AppError(
        "Cannot cancel Sales Order because active deliveries are present.",
        400
      );
    }

    // 3. Block if any unsettled advance deposits exist
    const deposits: any[] = await salesOrderRepository.getAdvancedDepositsWithSettlementsForSO(
      id,
      transaction
    );
    const hasUnsettledDeposit = deposits.some((deposit: any) => {
      const settled = sumDecimal(deposit.settlements || [], "amount");
      return new Decimal(deposit.amount || 0).minus(new Decimal(settled)).gt(0);
    });
    if (hasUnsettledDeposit) {
      throw new AppError(
        "Cannot cancel Sales Order because unsettled advance deposits exist.",
        400
      );
    }

    // 4. Collect inventory products allocated to non-canceled SO products so we only release active allocations
    const inventoryProductIds = Array.from(
      new Set(
        salesOrderProducts
          .filter((sop: any) => sop.stage !== SALE_ORDER_PRODUCT_STAGES.CANCELED)
          .map((sop: any) => sop.inventoryProductId)
          .filter(Boolean)
      )
    ) as number[];

    // 5. Cancel all non-canceled Pick Lists, Loading Orders, and Sales Order Products
    await packagingListRepository.cancelNonCanceledPackagingListsBySalesOrderId(id, transaction);
    await loadingOrderRepository.cancelNonCanceledLoadingOrdersBySalesOrderId(id, transaction);
    await salesOrderProductRepository.cancelNonCanceledSalesOrderProductsBySalesOrderId(id, transaction);

    // 6. Release allocated inventory products back to IN_INVENTORY
    if (inventoryProductIds.length > 0) {
      await inventoryProductRepository.updateInventoryProductStatusesByIds(
        inventoryProductIds,
        INVENTORY_ITEM_STATUS.IN_INVENTORY,
        transaction
      );
    }

    // 7. Update Sales Order status to cancelled
    await salesOrderRepository.updateSalesOrderStatus(id, SALES_ORDER_STATUS.CANCELLED, transaction);

    // 8. Log activity
    await activityService.logActivity(
      {
        clientId: salesOrder.clientId,
        activityType: ACTIVITY_TYPE.SALES_ORDER_CREATION,
        referenceId: salesOrder.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_ORDER,
        title: "Sales Order Cancelled",
        description: `Sales Order #${salesOrder.clientSoNumber || salesOrder.id} was cancelled.`,
        locationId: salesOrder.locationId,
      },
      transaction
    );
  });

  return await getSalesOrderById(id);
};

