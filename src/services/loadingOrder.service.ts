import Decimal from 'decimal.js';
import { Op } from "sequelize";
import { sequelize } from "../config/database";
import { INVENTORY_ITEM_STATUS, PAYMENT_TERMS, SALES_TAX } from "../constants";
import { DEFAULT_LEDGER_ACCOUNT_KEYS } from "../constants/coa";
import { ACTIVITY_REFERENCE_TYPE, ACTIVITY_TYPE, JOURNAL_ENTRY_FOR_TYPES, JOURNAL_ENTRY_PROCESS_TYPE, JOURNAL_ENTRY_REFERENCE_TYPES, JOURNAL_ENTRY_SUB_REFERENCE_TYPES, JOURNAL_ENTRY_TYPE, LEDGER_ACCOUNT_REFERENCE_TYPES, PACKAGING_LIST_STAGES, SALE_ORDER_PRODUCT_STAGES } from "../constants/tableTypes";
import { getPercentageValue } from "../helper";
import { AppError } from "../helper/appError";
import * as decimal from '../helper/decimal';
import * as models from '../models';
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
import * as tradeServiceRepository from "../repositories/tradeService.repository";
import * as tradeServiceService from "../services/tradeService.service";
import { TRADE_SERVICE_REFERENCE_TYPES } from "../models/tradeService.model";
import * as activityService from "../services/activity.service";
import * as journalEntryService from "../services/journalEntry.service";
import * as ledgerAccountService from "../services/ledgerAccount.service";
import * as packagingListService from "../services/packagingList.service";
import * as salesOrderProductService from "../services/salesOrderProduct.service";
import { scoped } from '../utils/scoped';
import { isSalesOrderClosed, isSalesOrderDraft } from "../utils/salesOrder.util";
import { calculateVariableServiceQuantity, getServiceRateUnit } from "../utils/tradeService.util";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

// Create new PL
export const createLoadingOrder = async (data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.LOADING_ORDER_CREATE, async ({ transaction }) => {
    if (!data?.soProducts || !Array.isArray(data.soProducts) || data.soProducts.length === 0) {
      throw new AppError("SO products are required.", 400);
    }

    if (!data?.salesOrderId) {
      throw new AppError("Sales order ID is required.", 400);
    }

    const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(data.salesOrderId, transaction);
    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }
    if (isSalesOrderDraft(salesOrder)) {
      throw new AppError("Cannot create a Loading Order for an unconfirmed Sales Order. Please confirm the Sales Order first.", 400);
    }
    if (isSalesOrderClosed(salesOrder)) {
      throw new AppError("Cannot create a Loading Order for a closed or cancelled Sales Order.", 400);
    }

    // Determine the distinct packaging lists involved.
    const packagingListIds = new Set<number>();

    // Ensure products are not assigned to a delivery
    const sopIds = data.soProducts.map((p: any) => p.id);
    const existingDeliveryItems = await sequelize.models.DeliveryItem.findAll({
      where: { salesOrderProductId: { [Op.in]: sopIds } },
      include: [{
        association: 'delivery',
        where: { status: { [Op.ne]: 'rejected' } } // Fallback hardcoded string since DELIVERY_STATUS might not be imported correctly if I messed up
      }],
      transaction
    });

    if (existingDeliveryItems && existingDeliveryItems.length > 0) {
      const conflictSopId = (existingDeliveryItems[0] as any).salesOrderProductId;
      throw new AppError(`Product ${conflictSopId} is already assigned to a delivery and cannot be added to a loading order.`, 400);
    }

    // Check concurrency and ensure none of the selected products already have a loadingOrderId
    for (const product of data.soProducts) {
      const existingProduct = await salesOrderProductRepository.findByIdSimple(product.id, transaction);
      if (existingProduct.loadingOrderId) {
        throw new AppError(`Product ${product.id} is already assigned to a loading order.`, 400);
      }
      if (existingProduct.packagingListId) {
        packagingListIds.add(existingProduct.packagingListId);
      }
    }

    let loadingOrder: any = await loadingOrderRepository.createLoadingOrder(
      {
        ...data,
        salesOrderId: data.salesOrderId,
        deliveryNotes: data.deliveryNotes ?? null,
        internalNotes: data.internalNotes ?? data.internalNote ?? null,
      },
      transaction
    );
    loadingOrder = loadingOrder.get({ plain: true });

    // Create trade services for loading order (use explicitly passed array when provided, otherwise copy SO default services)
    if (Array.isArray(data.services)) {
      if (data.services.length > 0) {
        await tradeServiceService.createMultipleTradeServices(
          data.services,
          TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER,
          loadingOrder.id,
          data.clientId || salesOrder.clientId,
          "sale",
          transaction
        );
      }
    } else {
      const soServices: any[] = await scoped(models.TradeService).findAll({
        where: {
          referenceType: TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER,
          referenceId: data.salesOrderId,
        },
        include: [{ association: "service" }],
        transaction,
      });

      const applicableSoServices = soServices.filter(
        (s: any) => !s.appliedTo || s.appliedTo === 'loadingOrder' || s.appliedTo === 'all'
      );

      let mergedSoProducts: any[] = [];
      if (applicableSoServices.length > 0 && sopIds.length > 0) {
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
            loRemeasureLength: input?.loRemeasureLength ?? prod.loRemeasureLength,
            loRemeasureWidth: input?.loRemeasureWidth ?? prod.loRemeasureWidth,
          };
        });
      }

      for (const soServiceInstance of applicableSoServices) {
        const soService = soServiceInstance.get ? soServiceInstance.get({ plain: true }) : soServiceInstance;
        const isVariable = soService.chargeType !== 'fixed';
        const quantity = isVariable
          ? calculateVariableServiceQuantity(soService, mergedSoProducts, 'lo')
          : 1;
        if (isVariable && quantity <= 0) {
          continue;
        }
        await tradeServiceRepository.createTradeService(
          {
            referenceType: TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER,
            referenceId: loadingOrder.id,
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

    const productsToUpdate = data.soProducts.map((e: any) => ({
      ...e,
      loadingOrderId: loadingOrder.id,
      stage: SALE_ORDER_PRODUCT_STAGES.LOADING_ORDER,
    }));

    const updatedProducts = await salesOrderProductService.updateSalesOrderProducts(
      productsToUpdate,
      transaction
    );

    // Update stages of all involved packaging lists
    for (const plId of packagingListIds) {
      const allPlProducts = await salesOrderProductRepository.getSalesOrderProductsByPackagingListId(plId, transaction);
      // Calculate how many products are still unassigned in this PL
      // Unassigned = no loadingOrderId and not in current productsToUpdate
      const unassignedCount = allPlProducts.filter((p: any) => !p.loadingOrderId && !data.soProducts.find((u: any) => Number(u.id) === Number(p.id))).length;

      const newStage = unassignedCount > 0
        ? PACKAGING_LIST_STAGES.PARTIAL_LOADING_ORDER
        : PACKAGING_LIST_STAGES.LOADING_ORDER;

      await packagingListRepository.updatePackagingList(
        plId,
        { stage: newStage },
        transaction
      );
    }

    return { loadingOrder, updatedProducts };
  });
};

// Get all PL
export const getAllLoadingOrders = async (page: number = 1, limit: number = 20, clientId?: number, filters?: any) => {
  const result = await loadingOrderRepository.getAllLoadingOrders(page, limit, clientId, filters);

  result.data = result.data.map((record: any) => {
    const lo = record.get({ plain: true });
    const products = lo.salesOrderProducts || [];

    const calcs = salesOrderProductRepository.getTotalsOfSalesOrderProducts(
      products,
      lo.salesOrder?.discountPercentage,
      products[0]?.salesOrder?.tax?.value || products[0]?.taxPercentage || 0
    );

    const totalItems = products.length;
    const pickedItems = products.filter((p: any) => Boolean(p.picked)).length;
    const invoicedItems = products.filter(
      (p: any) => Boolean(p.salesOrderInvoiceId) || p.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED
    ).length;
    const slabCount = products.filter((p: any) => Boolean(p.isSlabType)).length;
    const nonSlabCount = totalItems - slabCount;
    const deliveryAssignedCount = products.filter((p: any) =>
      (p.deliveryItems || []).some(
        (di: any) => di.delivery && ["pending", "approved", "started", "completed"].includes(di.delivery.status)
      )
    ).length;
    const deliveredCount = products.filter((p: any) =>
      (p.deliveryItems || []).some((di: any) => di.delivery && di.delivery.status === "completed")
    ).length;

    const invoice = lo.salesOrderInvoice || lo.packagingList?.salesOrderInvoice || null;
    const isInvoiced = Boolean(
      invoice ||
      lo.packagingList?.stage === PACKAGING_LIST_STAGES.INVOICED ||
      (totalItems > 0 && products.every((p: any) => p.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED))
    );

    const baseAmounts = calcs.loadingOrder.total > 0 ? calcs.loadingOrder : calcs.final;
    const serviceTotal = decimal.decimalSum((lo.tradeServices || []).map((e: any) => Number(e.total) || 0));
    const serviceTax = decimal.decimalSum((lo.tradeServices || []).map((e: any) => Number(e.taxAmount) || 0));
    lo.serviceTotal = serviceTotal;
    lo.serviceTax = serviceTax;
    lo.amounts = {
      ...baseAmounts,
      serviceCharges: serviceTotal,
      serviceTax,
      totalWithServices: decimal.decimalSum([baseAmounts.total, serviceTotal, serviceTax]),
    };
    lo.quantities = calcs.quantities;
    lo.isInvoiced = isInvoiced;
    lo.invoice = invoice;
    lo.itemStats = {
      totalItems,
      pickedItems,
      invoicedItems,
      slabCount,
      nonSlabCount,
      deliveryAssignedCount,
      deliveredCount,
    };

    return lo;
  }) as any;

  return result;
};

export const getLoadingOrderSummary = async (clientId?: number) => {
  const records = await loadingOrderRepository.getLoadingOrdersForSummary(clientId);
  const todayStr = new Date().toISOString().split("T")[0];

  const summary = {
    total: records.length,
    active: 0,
    pendingInvoice: 0,
    invoiced: 0,
    canceled: 0,
    deliveryAssignedOrders: 0,
    overdueCount: 0,
    totalItems: 0,
    pickedItems: 0,
    invoicedItems: 0,
    slabCount: 0,
    nonSlabCount: 0,
    totalSqFt: 0,
  };

  for (const record of records) {
    const lo: any = record.get({ plain: true });
    const isCanceled = lo.status === "canceled";

    if (isCanceled) {
      summary.canceled += 1;
      continue;
    }

    summary.active += 1;
    const products = lo.salesOrderProducts || [];
    const isInvoiced = Boolean(
      lo.salesOrderInvoice ||
      lo.packagingList?.salesOrderInvoice ||
      lo.packagingList?.stage === PACKAGING_LIST_STAGES.INVOICED ||
      (products.length > 0 && products.every((p: any) => p.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED))
    );

    if (isInvoiced) {
      summary.invoiced += 1;
    } else {
      summary.pendingInvoice += 1;
    }

    const expDate = lo.packagingList?.expDeliveryDate || lo.salesOrder?.expDeliveryDate;
    if (!isInvoiced && expDate && String(expDate) < todayStr) {
      summary.overdueCount += 1;
    }

    let hasActiveDelivery = false;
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
        const area = Number(p.loSqrFt) || Number(p.plSqrFt) || Number(p.receivingAreaSqFt) || 0;
        summary.totalSqFt = decimal.decimalAddDP(summary.totalSqFt, area, 2);
      } else {
        summary.nonSlabCount += 1;
      }

      if (
        !hasActiveDelivery &&
        (p.deliveryItems || []).some(
          (di: any) => di.delivery && ["pending", "approved", "started", "completed"].includes(di.delivery.status)
        )
      ) {
        hasActiveDelivery = true;
      }
    }

    if (hasActiveDelivery) {
      summary.deliveryAssignedOrders += 1;
    }
  }

  return summary;
};

// Get loading order by Id
export const getLoadingOrderById = async (id: number) => {
  const loadingOrder = await loadingOrderRepository.getLoadingOrderById(id);

  if (!loadingOrder) {
    throw new AppError("Invalid Id", 400);
  }

  loadingOrder.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(loadingOrder.salesOrderProducts, loadingOrder.salesOrder?.discountPercentage);

  // Resolve tax percentage from snapshotted product tax, SO tax, or customer salesTax
  const resolvedTaxPercentage =
    Number(
      loadingOrder.salesOrderProducts?.[0]?.taxPercentage ??
      loadingOrder.salesOrder?.tax?.value ??
      loadingOrder.packagingList?.salesOrder?.tax?.value ??
      loadingOrder.salesOrder?.customer?.salesTax?.value ??
      loadingOrder.packagingList?.salesOrder?.customer?.salesTax?.value ??
      0
    ) || 0;

  loadingOrder.taxPercentage = resolvedTaxPercentage;

  // Calculations for loading order.
  loadingOrder.calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(
    loadingOrder.salesOrderProducts,
    loadingOrder.salesOrder?.discountPercentage,
    resolvedTaxPercentage
  );

  // get payment terms constant data.
  if (loadingOrder.packagingList) {
    loadingOrder.packagingList.paymentTerms = PAYMENT_TERMS.find((e) => e.id == loadingOrder.packagingList.paymentTerms);
    if (loadingOrder.packagingList.salesOrder?.customer) {
      const cust = loadingOrder.packagingList.salesOrder.customer;
      if (!cust.salesTax && cust.salesTaxId) {
        cust.salesTax = SALES_TAX.find((e) => e.id == cust.salesTaxId);
      }
    }
  }

  if (loadingOrder.salesOrder?.customer) {
    const cust = loadingOrder.salesOrder.customer;
    if (!cust.salesTax && cust.salesTaxId) {
      cust.salesTax = SALES_TAX.find((e) => e.id == cust.salesTaxId);
    }
  }

  delete loadingOrder.salesOrderProducts;

  return loadingOrder;
};


// Get loading order by PL id
export const getLoadingOrdersBySalesOrderId = async (loadingOrderId: number) => {
  return await loadingOrderRepository.getLoadingOrdersBySalesOrderId(loadingOrderId);
};

// Update loading order
export const updateLoadingOrder = async (id: number, data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.LOADING_ORDER_UPDATE, async ({ transaction }) => {
    return await loadingOrderRepository.updateLoadingOrder(id, data, transaction);
  });
};

// Get new LO number
export const getPLNumber = async (clientId: number, salesOrderId?: number) => {
  return await loadingOrderRepository.getPlNumber(clientId, salesOrderId);
};

export const invoiceLoadingOrder = async (id: number, clientId: number, locationId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.LOADING_ORDER_INVOICE, async ({ transaction }) => {
    const loadingOrder: any = await getLoadingOrderById(Number(id));

    if (!loadingOrder) {
      throw new AppError(`Loading order does not exist with given id: ${id}`, 400);
    }

    const existingLoInvoice = await scoped(models.SalesOrderInvoice).findOne({
      where: { loadingOrderId: Number(id) },
      attributes: ["id"],
      transaction,
    });
    if (existingLoInvoice) {
      throw new AppError("Cannot invoice Loading Order as it is already invoiced.", 400);
    }

    if (!loadingOrder.products?.length) {
      throw new AppError(`Loading order with id: ${id} does not have any product added. So it can't be invoiced`, 400);
    }

    const invoiceAmountObj = loadingOrder.calculations.loadingOrder;
    let serviceTotals = 0;
    let serviceTax = 0;
    if (loadingOrder.tradeServices?.length) {
      serviceTotals = decimal.decimalSum(loadingOrder.tradeServices.map((e: any) => e.total));
      serviceTax = decimal.decimalSum(loadingOrder.tradeServices.map((e: any) => e.taxAmount || 0));
    }

    const totalTaxable = decimal.decimalAdd(invoiceAmountObj.taxable, serviceTotals);
    const totalTax = decimal.decimalAdd(invoiceAmountObj.tax, serviceTax);

    const actualSalesOrder = loadingOrder.packagingList?.salesOrder || loadingOrder.salesOrder;
    if (isSalesOrderDraft(actualSalesOrder)) {
      throw new AppError("Cannot invoice a Loading Order for an unconfirmed Sales Order.", 400);
    }

    // Fetch terms and conditions
    const termsRecord: any = await termsConditionRepository.getTermsConditionByFilter({ clientId }, transaction);
    if (!termsRecord || !termsRecord.details) {
      throw new AppError("Please set Commercial Terms & Conditions first.", 400);
    }

    // create invoice
    const invoice: any = await soInvoiceRepository.createInvoice(
      {
        clientId: clientId,
        customerId: actualSalesOrder.customerId,
        loadingOrderId: loadingOrder.id,
        amount: invoiceAmountObj.subTotal - (invoiceAmountObj.inlineDiscountAmount || 0),
        taxableAmount: totalTaxable,
        taxValue: totalTax,
        totalServiceCharges: serviceTotals,
        salesOrderId: loadingOrder.salesOrderId,
        discountPercentage: actualSalesOrder.discountPercentage,
        discountAmount: invoiceAmountObj.discountAmount,
        termsAndConditions: termsRecord.details,
        deliveryNotes: loadingOrder.deliveryNotes || loadingOrder.packagingList?.deliveryNotes || null,
        internalNotes: loadingOrder.internalNotes || null,
      },
      transaction
    );

    if (loadingOrder.tradeServices?.length) {
      await salesOrderInvoiceServiceRepository.bulkCreateInvoiceServices(
        loadingOrder.tradeServices.map((ts: any) => {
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
            sourceReferenceType: INVOICE_SERVICE_SOURCE_TYPES.LOADING_ORDER,
            sourceReferenceId: loadingOrder.id,
            sourceCode: loadingOrder.code || `LO #${loadingOrder.id}`,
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
      referenceId: actualSalesOrder.customerId,
      referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER,
    });

    const ledgerAccountForGoodsSold: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.GOODS_SOLD,
      clientId,
    });

    const customerTax = actualSalesOrder?.tax || (actualSalesOrder?.taxId ? SALES_TAX.find((e: any) => e.id === actualSalesOrder.taxId) : null) || 0;

    // Journal Entry for with tax (Goods total + service tax).
    await journalEntryRepository.create(
      {
        amount: decimal.decimalAdd(invoiceAmountObj.total, serviceTax),
        ledgerId: ledgerAccount.id,
        type: JOURNAL_ENTRY_TYPE.DR,

        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
        referenceId: invoice.id,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER,
        entryForId: loadingOrder.id,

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

        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
        referenceId: invoice.id,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER,
        entryForId: loadingOrder.id,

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

          referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
          referenceId: invoice.id,

          entryFor: JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER,
          entryForId: loadingOrder.id,

          processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
          locationId,
          partyLedgerAccountId: ledgerAccount.id,
        },
        transaction
      );
    }

    const ledgerAccountForStateTax: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.STATE_TAX,
      clientId,
    });

    const ledgerAccountForCountyTax: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.COUNTY_TAX,
      clientId,
    });

    const stateTaxRate = customerTax?.stateTax || 0;
    const stateTaxAmount = getPercentageValue(totalTaxable, stateTaxRate);
    const countyTaxAmount = decimal.decimalSubtract(totalTax, stateTaxAmount);

    await journalEntryRepository.create(
      {
        amount: stateTaxAmount,
        ledgerId: ledgerAccountForStateTax.id,
        type: JOURNAL_ENTRY_TYPE.CR,

        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
        referenceId: invoice.id,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER,
        entryForId: loadingOrder.id,

        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
        locationId,
        partyLedgerAccountId: ledgerAccount.id,
      },
      transaction
    );

    await journalEntryRepository.create(
      {
        amount: countyTaxAmount,
        ledgerId: ledgerAccountForCountyTax.id,
        type: JOURNAL_ENTRY_TYPE.CR,

        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
        referenceId: invoice.id,

        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,

        entryFor: JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER,
        entryForId: loadingOrder.id,
        locationId,
        partyLedgerAccountId: ledgerAccount.id,
      },
      transaction
    );

    const ledgerAccountForFinishedGoods: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.FINISHED_GOODS,
      clientId,
    });

    const ledgerAccountForCogs: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.COGS,
      clientId,
    });

    // Mark corresponding products as SOLD
    const rawProducts = await salesOrderProductRepository.getSalesOrderProductsBySalesOrderId(loadingOrder.salesOrderId);
    const loProducts = rawProducts.filter((p: any) => p.loadingOrderId === loadingOrder.id);

    for (const salesOrderProduct of loProducts) {
      await inventoryProductRepository.updateInventoryProductStatusById(
        salesOrderProduct.inventoryProductId,
        INVENTORY_ITEM_STATUS.SOLD,
        transaction
      );

      await salesOrderProductRepository.updateSalesOrderProduct(
        salesOrderProduct.id,
        {
          salesOrderInvoiceId: invoice.id,
          stage: SALE_ORDER_PRODUCT_STAGES.INVOICED,
          picked: true,
          soDiscountPercentage: Number((salesOrderProduct as any).soDiscountPercentage ?? actualSalesOrder?.discountPercentage) || 0,
        },
        transaction
      );

      if (salesOrderProduct?.inventoryProduct?.isSlabType) {
        await journalEntryRepository.create(
          {
            amount: salesOrderProduct.inventoryProduct.assetValue,
            ledgerId: ledgerAccountForFinishedGoods.id,
            type: JOURNAL_ENTRY_TYPE.CR,
            subReferenceType: JOURNAL_ENTRY_SUB_REFERENCE_TYPES.SLAB,
            subReferenceId: salesOrderProduct.inventoryProduct.slab.id,
            referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
            referenceId: invoice.id,
            processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
            entryFor: JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER,
            entryForId: loadingOrder.id,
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
            referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
            referenceId: invoice.id,
            processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
            entryFor: JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER,
            entryForId: loadingOrder.id,
            locationId,
            partyLedgerAccountId: ledgerAccountForFinishedGoods.id,
          },
          transaction
        );
      }
    }

    await loadingOrderRepository.updateLoadingOrder(
      loadingOrder.id,
      { invoiced: true },
      transaction
    );

    if (serviceTotals > 0) {
      await journalEntryService.createJournalEntriesForTradeServicesOfLoadingOrder(loadingOrder, locationId, transaction);
    }

    await activityService.logActivity(
      {
        clientId: clientId,
        activityType: ACTIVITY_TYPE.SALES_INVOICE_CREATION,
        referenceId: invoice.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_INVOICE,
        title: "Sales Invoice Created",
        description: `Sales Invoice #${invoice.invoiceCode || invoice.id} was created for Loading Order #${loadingOrder.code}.`,
        locationId,
      },
      transaction
    );

    const autoSettlements = await packagingListService.autoSettleAdvancedDeposits(
      loadingOrder.salesOrderId,
      invoice.id,
      Number(invoice.finalAmount),
      transaction
    );

    return { loadingOrder, invoice, autoSettlements };
  });
};



export const getInvoicePreview = async (loadingOrderId: number) => {
  const loadingOrder: any = await getLoadingOrderById(Number(loadingOrderId));

  if (!loadingOrder) {
    throw new AppError(`Loading Order not found with id: ${loadingOrderId}`, 400);
  }

  const existingPreviewInvoice = await scoped(models.SalesOrderInvoice).findOne({
    where: { loadingOrderId: Number(loadingOrderId) },
    attributes: ["id"],
  });
  if (existingPreviewInvoice) {
    throw new AppError('Loading Order is already invoiced.', 400);
  }

  const invoiceAmountObj = loadingOrder.calculations.loadingOrder;
  let serviceTotals = 0;
  let serviceTax = 0;
  if (loadingOrder.tradeServices?.length) {
    serviceTotals = decimal.decimalSum(loadingOrder.tradeServices.map((e: any) => e.total));
    serviceTax = decimal.decimalSum(loadingOrder.tradeServices.map((e: any) => e.taxAmount || 0));
  }

  const actualSalesOrder = loadingOrder.packagingList?.salesOrder || loadingOrder.salesOrder;
  const totalTax = decimal.decimalAdd(invoiceAmountObj.tax, serviceTax);
  const invoiceTotal = decimal.decimalSum([invoiceAmountObj.total, serviceTotals, serviceTax]);

  const salesOrderId = actualSalesOrder.id;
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

  for (const dep of deposits) {
    if (remainingInvoiceBalance.lte(0)) break;

    const depAmount = new Decimal(dep.amount);
    let settledSoFar = new Decimal(0);
    if (dep.settlements && dep.settlements.length > 0) {
      settledSoFar = dep.settlements.reduce(
        (sum: Decimal, s: any) => sum.plus(new Decimal(s.amount)),
        new Decimal(0)
      );
    }
    const available = depAmount.minus(settledSoFar);

    if (available.gt(0)) {
      let settlementAmount = new Decimal(0);
      if (available.gte(remainingInvoiceBalance)) {
        settlementAmount = remainingInvoiceBalance;
        remainingInvoiceBalance = new Decimal(0);
      } else {
        settlementAmount = available;
        remainingInvoiceBalance = remainingInvoiceBalance.minus(available);
      }

      depositPreviews.push({
        depositId: dep.id as number,
        depositCode: dep.code,
        depositAmount: depAmount.toNumber(),
        alreadySettled: settledSoFar.toNumber(),
        availableBalance: available.toNumber(),
        willBeSettled: settlementAmount.toNumber(),
      });
    }
  }

  const totalWillBeSettled = depositPreviews.reduce((sum, d) => sum + d.willBeSettled, 0);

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
    remainingDueAfterSettlement: remainingInvoiceBalance.toNumber(),
    products: loadingOrder.products || [],
  };
};
