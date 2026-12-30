import _ from "lodash";
import { Op } from "sequelize";
import { AppError } from "../helper/appError";
import * as salesOrderProductRepository from "../repositories/salesOrderProduct.repository";
import * as salesOrderInvoiceRepository from "../repositories/soInvoice.repository";
import * as packagingListService from '../services/packagingList.service';
import * as paymentBillRepository from "../repositories/paymentBills.repository";
import * as ledgerAccountRepository from "../repositories/ledgerAccount.repository";
import * as journalEntryRepository from "../repositories/journalEntry.repository";
import * as salesOrderRepository from "../repositories/salesOrder.repository";
import * as termsConditionRepository from "../repositories/termsCondition.repository";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import * as packagingListRepository from "../repositories/packagingList.repository";
import * as loadingOrderRepository from "../repositories/loadingOrder.repository";
import * as salesOrderInvoiceServiceRepository from "../repositories/salesOrderInvoiceService.repository";
import { TRADE_SERVICE_REFERENCE_TYPES } from "../models/tradeService.model";
import { INVOICE_SERVICE_SOURCE_TYPES } from "../models/salesOrderInvoiceService.model";
import * as ledgerAccountService from "./ledgerAccount.service";
import * as activityService from "./activity.service";
import { sequelize } from "../config/database";
import * as decimal from "../helper/decimal";
import * as models from "../models";
import { scoped } from "../utils/scoped";
import { isSalesOrderDraft } from "../utils/salesOrder.util";
import { calculateVariableServiceQuantity, getServiceRateUnit } from "../utils/tradeService.util";
import { getPercentageValue } from "../helper";
import { DEFAULT_LEDGER_ACCOUNT_KEYS } from "../constants/coa";
import { INVENTORY_ITEM_STATUS, SALES_TAX, PAYMENT_TERMS } from "../constants";
import {
  ACTIVITY_REFERENCE_TYPE,
  ACTIVITY_TYPE,
  JOURNAL_ENTRY_FOR_TYPES,
  JOURNAL_ENTRY_PROCESS_TYPE,
  JOURNAL_ENTRY_REFERENCE_TYPES,
  JOURNAL_ENTRY_SUB_REFERENCE_TYPES,
  JOURNAL_ENTRY_TYPE,
  LEDGER_ACCOUNT_REFERENCE_TYPES,
  PACKAGING_LIST_STAGES,
  PAYMENT_BILL_REFERENCE_TYPES,
  SALE_ORDER_PRODUCT_STAGES,
} from "../constants/tableTypes";
import { withAuditEvent } from "./audit.service";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import { isPickupDeliveryType, isSalesOrderPickup } from "../utils/salesOrder.util";

export const fetchTotalAmountFromLastNDays = async (fromDate: string, toDate: string, clientId: number) => {
  return await salesOrderInvoiceRepository.getTotalAmountFromLastNDays(fromDate, toDate, clientId);
};

export const getTotalAmountForClient = async (clientId: number) => {
  return await salesOrderInvoiceRepository.getTotalAmountForClient(clientId);
};

export const assignTruck = async (id: number, truckId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_INVOICE_ASSIGN_TRUCK, async ({ transaction }) => {
    const soInvoice: any = (await salesOrderInvoiceRepository.getInvoiceById(id, transaction))?.get({ plain: true });

    if (!soInvoice) {
      throw new AppError("Invoice does not exists.", 400);
    }

    if (soInvoice.salesOrderId) {
      const salesOrder: any = await scoped(models.SalesOrder).findByPk(soInvoice.salesOrderId, {
        attributes: ["id", "deliveryType"],
        transaction,
      });
      if (isSalesOrderPickup(salesOrder)) {
        throw new AppError("Cannot assign a truck to a Pickup Sales Order.", 400);
      }
    }

    if (soInvoice.packagingListId) {
      const pl: any = await scoped(models.PackagingList).findByPk(soInvoice.packagingListId, {
        attributes: ["id", "deliveryType"],
        transaction,
      });
      if (isPickupDeliveryType(pl?.deliveryType)) {
        throw new AppError("Cannot assign a truck to a Pickup Pick List.", 400);
      }
    }

    return await salesOrderInvoiceRepository.assignTruck(id, truckId, transaction);
  });
};

export const getInvoiceById = async (id: number) => {
  const soInvoiceInstance: any = await salesOrderInvoiceRepository.getInvoiceDetailsById(id);

  if (!soInvoiceInstance) {
    throw new AppError("Invoice does not exists.", 400);
  }

  const finalAmount = soInvoiceInstance.finalAmount;
  const soInvoice = soInvoiceInstance.get({ plain: true });
  soInvoice.finalAmount = finalAmount;

  let relevantProducts = [];

  if (soInvoice.salesOrderProducts && soInvoice.salesOrderProducts.length > 0) {
    relevantProducts = soInvoice.salesOrderProducts;
  } else if (soInvoice.loadingOrderId) {
    // It's a Loading Order Invoice
    relevantProducts = soInvoice.loadingOrder?.salesOrderProducts || [];
  } else if (soInvoice.packagingListId) {
    // It's a Packaging List Invoice
    // Filter to only products that are NOT assigned to an LO
    relevantProducts = (soInvoice.packagingList?.salesOrderProducts || []).filter((p: any) => p.loadingOrderId === null);
  }

  const effectiveInvoiceDiscount =
    soInvoice.discountPercentage !== null && soInvoice.discountPercentage !== undefined
      ? Number(soInvoice.discountPercentage)
      : Number(soInvoice.salesOrder?.discountPercentage || 0);

  soInvoice.products = packagingListService.getNestedSalesOrderProductAccordingToIdAndUnitPrice(relevantProducts, effectiveInvoiceDiscount);

  const calculations = salesOrderProductRepository.getTotalsOfSalesOrderProducts(relevantProducts, effectiveInvoiceDiscount, relevantProducts[0]?.salesOrder?.tax?.value || relevantProducts[0]?.taxPercentage || 0);

  const settlementBreakdown = await paymentBillRepository.getInvoiceSettlementBreakdown(
    soInvoice.id,
    finalAmount
  );

  return {
    ...soInvoice,
    calculations,
    paidAmount: settlementBreakdown.totalSettled,
    dueAmount: settlementBreakdown.dueAmount,
    balanceAmount: settlementBreakdown.dueAmount,
    status: settlementBreakdown.status,
    settlementSummary: settlementBreakdown.settlementSummary,
    settlementBreakdown,
  };
};

export const getAllSoInvoiceList = async (clientId: number, filter: any, page: number, limit: number) => {
  const data: any = await salesOrderInvoiceRepository.getAllInvoicesList(clientId, filter, page, limit);

  data.rows = await Promise.all(
    data.rows.map(async (invoice: any) => {
      const finalAmount = invoice.finalAmount;
      invoice = invoice.get({ plain: true });

      let relevantProducts = [];
      if (invoice.salesOrderProducts && invoice.salesOrderProducts.length > 0) {
        relevantProducts = invoice.salesOrderProducts;
      } else if (invoice.loadingOrderId) {
        relevantProducts = invoice.loadingOrder?.salesOrderProducts || [];
      } else if (invoice.packagingListId) {
        relevantProducts = (invoice.packagingList?.salesOrderProducts || []).filter((p: any) => p.loadingOrderId === null);
      }

      invoice.totalQuantity = _.sumBy(
        relevantProducts,
        (item: any) => item.isSlabType ? item.finalSqrFt : 1
      );

      invoice.totalSlabs = relevantProducts.filter((salesOrderProduct: any) => salesOrderProduct.isSlabType).length;
      invoice.totalGenericProducts = relevantProducts.length - invoice.totalSlabs;
      invoice.finalAmount = finalAmount;

      // Compute dynamic due date from base date + payment terms
      const baseDateRaw = invoice.packagingList?.plDate || invoice.createdAt;
      if (baseDateRaw) {
        const computedDueDate = new Date(baseDateRaw);
        const paymentTermId = invoice.packagingList?.paymentTermId || invoice.salesOrder?.paymentTermId;
        if (paymentTermId) {
          const term = PAYMENT_TERMS.find((t) => Number(t.id) === Number(paymentTermId));
          if (term && term.value !== "COD") {
            const days = parseInt(term.value, 10);
            if (!isNaN(days)) {
              computedDueDate.setDate(computedDueDate.getDate() + days);
            }
          }
        }
        invoice.dueDate = computedDueDate.toISOString();
      } else {
        invoice.dueDate = null;
      }

      // Compute source codes (LO / PL) for display in Billing & Invoices lists
      const sourceLoCodes = new Set<string>();
      const sourcePlCodes = new Set<string>();
      if (invoice.loadingOrder?.code) sourceLoCodes.add(invoice.loadingOrder.code);
      if (invoice.packagingList?.code) sourcePlCodes.add(invoice.packagingList.code);
      for (const p of relevantProducts) {
        if (p.loadingOrder?.code) sourceLoCodes.add(p.loadingOrder.code);
        if (p.packagingList?.code) sourcePlCodes.add(p.packagingList.code);
      }
      invoice.sourceCodes = sourceLoCodes.size > 0
        ? Array.from(sourceLoCodes)
        : Array.from(sourcePlCodes);

      const settlementBreakdown = await paymentBillRepository.getInvoiceSettlementBreakdown(
        invoice.id,
        finalAmount
      );

      invoice.paidAmount = settlementBreakdown.totalSettled;
      invoice.dueAmount = settlementBreakdown.dueAmount;
      invoice.balanceAmount = settlementBreakdown.dueAmount;
      invoice.status = settlementBreakdown.status;
      invoice.settlementSummary = settlementBreakdown.settlementSummary;
      invoice.settlementBreakdown = settlementBreakdown;

      return { ...invoice };
    })
  );

  return data;
};

export const getAllSoInvoiceListWithTruckOnly = async (clientId: number, filter: any, page: number, limit: number) => {
  const data: any = await salesOrderInvoiceRepository.getAllInvoicesList(clientId, filter, page, limit, true);

  data.rows = data.rows.map((invoice: any) => {
    const finalAmount = invoice.finalAmount;
    invoice = invoice.get({ plain: true });

    if (invoice.packagingList.loadingOrder) {
      invoice.totalQuantity = _.sumBy(
        invoice.packagingList.salesOrderProducts,
        (item: any) => item.loRemeasureLength * item.loRemeasureWidth
      );
    } else {
      invoice.totalQuantity = _.sumBy(
        invoice.packagingList.salesOrderProducts,
        (item: any) => item.plRemeasureLength * item.plRemeasureWidth
      );
    }

    invoice.totalSlabs = invoice.packagingList.salesOrderProducts.length;
    invoice.finalAmount = finalAmount;

    return { ...invoice };
  });

  return data;
};

/**
 * Get sales order products without returns for a specific invoice
 */
export const getSalesOrderProductsWithoutReturns = async (soInvoiceId: number) => {
  const soInvoice = await salesOrderInvoiceRepository.getInvoiceById(soInvoiceId);

  if (!soInvoice) {
    throw new AppError("Invoice does not exist.", 404);
  }

  const products = await salesOrderInvoiceRepository.getSalesOrderProductsWithoutReturns(soInvoiceId);
  return products;
};

export const getOverdueInvoices = async (clientId: number, customerId?: number) => {
  const invoices = await salesOrderInvoiceRepository.getOverdueInvoicesRaw(clientId, customerId);

  const overdueUnpaidInvoices = [];
  const today = new Date();

  for (const invoice of invoices) {
    const plainInvoice = invoice.get({ plain: true });

    // Dynamic Due Date Calculation: PL Date (or Invoice Created Date) + payment terms
    const baseDate = plainInvoice.packagingList?.plDate || plainInvoice.createdAt;
    if (!baseDate) continue;
    const dueDate = new Date(baseDate);
    const paymentTermId =
      plainInvoice.packagingList?.paymentTermId ||
      plainInvoice.packagingList?.salesOrder?.paymentTermId ||
      plainInvoice.salesOrder?.paymentTermId;

    if (paymentTermId) {
      const term = PAYMENT_TERMS.find(t => Number(t.id) === Number(paymentTermId));
      if (term && term.value !== "COD") {
        const days = parseInt(term.value, 10);
        if (!isNaN(days)) {
          dueDate.setDate(dueDate.getDate() + days);
        }
      }
    }

    if (dueDate < today) {
      const settlementBreakdown = await paymentBillRepository.getInvoiceSettlementBreakdown(
        plainInvoice.id,
        plainInvoice.finalAmount
      );
      const paidAmount = settlementBreakdown.totalSettled;

      if (paidAmount < plainInvoice.finalAmount) {
        overdueUnpaidInvoices.push({
          ...plainInvoice,
          dueDate,
          paidAmount,
          balanceAmount: Number((plainInvoice.finalAmount - paidAmount).toFixed(2)),
          status: settlementBreakdown.status,
          settlementSummary: settlementBreakdown.settlementSummary,
          settlementBreakdown,
        });
      }
    }
  }

  return overdueUnpaidInvoices;
};

/**
 * Customer Write-Off (Direct Write-Off Method):
 * Writes off an uncollectible balance on a Sales Order Invoice by debiting Bad Debt Expense (DR)
 * and crediting the Customer's Accounts Receivable ledger (CR).
 */
export const writeOffCustomerInvoice = async (
  invoiceId: number,
  clientId: number,
  locationId: number,
  amount?: number
) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_INVOICE_WRITE_OFF, async ({ transaction }) => {
    const soInvoiceInstance: any = await salesOrderInvoiceRepository.getInvoiceById(invoiceId, transaction);
    if (!soInvoiceInstance) {
      throw new AppError("Invoice does not exist.", 404);
    }

    const finalAmount = Number(soInvoiceInstance.finalAmount || 0);
    const soInvoice = soInvoiceInstance.get({ plain: true });

    const alreadyPaid =
      (await paymentBillRepository.getTotalPaidAmountOfBill(
        invoiceId,
        PAYMENT_BILL_REFERENCE_TYPES.SO_INVOICE
      )) || 0;

    const remainingBalance = decimal.decimalSubtract(finalAmount, alreadyPaid);
    if (remainingBalance <= 0) {
      throw new AppError("Invoice has no remaining unpaid balance to write off.", 400);
    }

    const writeOffAmount = amount !== undefined ? Number(amount) : remainingBalance;
    if (writeOffAmount <= 0 || decimal.decimalGreaterThan(writeOffAmount, remainingBalance)) {
      throw new AppError(
        `Invalid write-off amount (${writeOffAmount.toFixed(2)}). Remaining unpaid balance is ${remainingBalance.toFixed(2)}.`,
        400
      );
    }

    const customerLedgerAccount: any = await ledgerAccountRepository.getLedgerAccountByFilter(
      {
        referenceId: soInvoice.customerId,
        referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER,
      },
      transaction
    );

    if (!customerLedgerAccount) {
      throw new AppError("Customer ledger account not found.", 404);
    }

    let badDebtLedgerAccount: any = await ledgerAccountService.getBadDebtExpenseLedgerAccount(
      clientId,
      transaction
    );

    if (!badDebtLedgerAccount) {
      badDebtLedgerAccount = await ledgerAccountService.createBadDebtExpenseLedgerAccount(
        clientId,
        transaction
      );
    }

    const isLoadingOrderInvoice = Boolean(soInvoice.loadingOrderId);
    const referenceType = isLoadingOrderInvoice
      ? JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE
      : JOURNAL_ENTRY_REFERENCE_TYPES.PACKAGING_LIST_INVOICE;
    const entryFor = isLoadingOrderInvoice
      ? JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER
      : JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST;
    const entryForId = isLoadingOrderInvoice
      ? soInvoice.loadingOrderId
      : soInvoice.packagingListId;

    // 1. DR Bad Debt Expense (Credit Loss Expense)
    await journalEntryRepository.create(
      {
        amount: writeOffAmount,
        ledgerId: badDebtLedgerAccount.id,
        type: JOURNAL_ENTRY_TYPE.DR,
        referenceType,
        referenceId: soInvoice.id,
        entryFor,
        entryForId,
        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICE_PAYMENT,
        locationId,
        partyLedgerAccountId: customerLedgerAccount.id,
      },
      transaction
    );

    // 2. CR Customer Account (Accounts Receivable)
    await journalEntryRepository.create(
      {
        amount: writeOffAmount,
        ledgerId: customerLedgerAccount.id,
        type: JOURNAL_ENTRY_TYPE.CR,
        referenceType,
        referenceId: soInvoice.id,
        entryFor,
        entryForId,
        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICE_PAYMENT,
        locationId,
        partyLedgerAccountId: badDebtLedgerAccount.id,
      },
      transaction
    );

    return {
      invoiceId: soInvoice.id,
      writtenOffAmount: writeOffAmount,
      remainingBalance: decimal.decimalSubtract(remainingBalance, writeOffAmount),
    };
  });
};

export const createSalesOrderInvoice = async (
  data: any,
  clientId: number,
  locationId: number,
  createdById?: number
) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_INVOICE_CREATE, async ({ transaction }) => {
    if (!data?.salesOrderId) {
      throw new AppError("Sales Order ID is required.", 400);
    }

    if (!data?.soProducts || !Array.isArray(data.soProducts) || data.soProducts.length === 0) {
      throw new AppError("At least one product must be selected to create an invoice.", 400);
    }

    const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(Number(data.salesOrderId), transaction);
    if (!salesOrder) {
      throw new AppError("Sales Order not found", 404);
    }

    if (isSalesOrderDraft(salesOrder)) {
      throw new AppError("Cannot invoice an unconfirmed Sales Order. Please confirm the Sales Order first.", 400);
    }

    // Extract product IDs
    const productIds: number[] = data.soProducts.map((p: any) => (typeof p === "object" ? Number(p.id) : Number(p)));

    // Fetch the actual sales order product instances
    const selectedProducts: any[] = await scoped(models.SalesOrderProduct).findAll({
      where: {
        id: { [Op.in]: productIds },
        salesOrderId: salesOrder.id,
      },
      include: [
        {
          association: "inventoryProduct",
          include: [
            { association: "product" },
            { association: "slab" },
            { association: "genericProduct" },
          ],
        },
        { association: "packagingList" },
        { association: "loadingOrder" },
      ],
      transaction,
    });

    if (selectedProducts.length !== productIds.length) {
      throw new AppError("Some selected products were not found or do not belong to this Sales Order.", 400);
    }

    // Validate that none of the products are already invoiced, and that all have PL or LO assigned
    const affectedPlIds = new Set<number>();
    const affectedLoIds = new Set<number>();
    const plCodeMap = new Map<number, string>();
    const loCodeMap = new Map<number, string>();
    const plSelectedProductsMap = new Map<number, any[]>();
    const loSelectedProductsMap = new Map<number, any[]>();

    for (const prod of selectedProducts) {
      const plainProd = prod.get ? prod.get({ plain: true }) : prod;
      if (prod.salesOrderInvoiceId || prod.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED) {
        throw new AppError(`Product ${prod.id} is already invoiced.`, 400);
      }
      if (!prod.packagingListId && !prod.loadingOrderId) {
        throw new AppError(`Product ${prod.id} is not assigned to any Pick List or Loading Order.`, 400);
      }
      if (prod.packagingListId) {
        affectedPlIds.add(prod.packagingListId);
        plCodeMap.set(prod.packagingListId, prod.packagingList?.code || `PL #${prod.packagingListId}`);
        const list = plSelectedProductsMap.get(prod.packagingListId) || [];
        list.push(plainProd);
        plSelectedProductsMap.set(prod.packagingListId, list);
      }
      if (prod.loadingOrderId) {
        affectedLoIds.add(prod.loadingOrderId);
        loCodeMap.set(prod.loadingOrderId, prod.loadingOrder?.code || `LO #${prod.loadingOrderId}`);
        const list = loSelectedProductsMap.get(prod.loadingOrderId) || [];
        list.push(plainProd);
        loSelectedProductsMap.set(prod.loadingOrderId, list);
      }
    }

    // Calculate totals using getTotalsOfSalesOrderProducts
    const effectiveDiscount =
      salesOrder.discountPercentage !== null && salesOrder.discountPercentage !== undefined
        ? Number(salesOrder.discountPercentage)
        : 0;

    const taxRate =
      salesOrder.tax?.value ||
      (salesOrder.taxId ? SALES_TAX.find((e: any) => e.id === salesOrder.taxId)?.value : null) ||
      selectedProducts[0]?.taxPercentage ||
      0;

    const calcs = salesOrderProductRepository.getTotalsOfSalesOrderProducts(
      selectedProducts,
      effectiveDiscount,
      Number(taxRate)
    );

    const invoiceAmountObj = calcs.final;

    // Resolve and normalize services to snapshot onto this invoice
    const normalizedServices: Array<{
      serviceId: number;
      sourceTradeServiceId: number | null;
      sourceReferenceType: "packagingList" | "loadingOrder" | "salesOrder" | null;
      sourceReferenceId: number | null;
      sourceCode: string | null;
      quantity: number;
      price: number;
      chargeType: "fixed" | "variable";
      taxPercentage: number;
      rateUnit: string | null;
      applyToCustomer: boolean;
      total: number;
      taxAmount: number;
    }> = [];

    const validSourceTypes = new Set<string>(Object.values(INVOICE_SERVICE_SOURCE_TYPES));

    if (Array.isArray(data.services)) {
      for (const s of data.services) {
        if (!s?.serviceId) continue;
        const chargeType: "fixed" | "variable" = s.chargeType === "fixed" ? "fixed" : "variable";
        const quantity = chargeType === "fixed" ? 1 : Number(s.quantity || 0);
        if (chargeType === "variable" && quantity <= 0) {
          continue;
        }
        const price = Number(s.price || 0);
        const itemTotal = chargeType === "fixed"
          ? decimal.decimalAdd(price, 0)
          : decimal.decimalMultiply(price, quantity);
        const itemTaxPercentage =
          s.taxPercentage !== undefined && s.taxPercentage !== null
            ? Number(s.taxPercentage)
            : Number(taxRate || 0);
        const itemTaxAmount =
          s.taxAmount !== undefined && s.taxAmount !== null
            ? decimal.decimalAdd(Number(s.taxAmount), 0)
            : decimal.decimalValueByPercentage(itemTotal, itemTaxPercentage);

        const sourceReferenceType =
          s.sourceReferenceType && validSourceTypes.has(s.sourceReferenceType)
            ? (s.sourceReferenceType as "packagingList" | "loadingOrder" | "salesOrder")
            : null;
        const sourceReferenceId = s.sourceReferenceId ? Number(s.sourceReferenceId) : null;
        let sourceCode: string | null = s.sourceCode || null;
        if (!sourceCode && sourceReferenceType && sourceReferenceId) {
          if (sourceReferenceType === INVOICE_SERVICE_SOURCE_TYPES.PACKAGING_LIST) {
            sourceCode = plCodeMap.get(sourceReferenceId) || `PL #${sourceReferenceId}`;
          } else if (sourceReferenceType === INVOICE_SERVICE_SOURCE_TYPES.LOADING_ORDER) {
            sourceCode = loCodeMap.get(sourceReferenceId) || `LO #${sourceReferenceId}`;
          } else if (sourceReferenceType === INVOICE_SERVICE_SOURCE_TYPES.SALES_ORDER) {
            sourceCode = salesOrder.code || `SO #${salesOrder.id}`;
          }
        }

        normalizedServices.push({
          serviceId: Number(s.serviceId),
          sourceTradeServiceId: s.sourceTradeServiceId ? Number(s.sourceTradeServiceId) : null,
          sourceReferenceType,
          sourceReferenceId,
          sourceCode,
          quantity,
          price,
          chargeType,
          taxPercentage: itemTaxPercentage,
          rateUnit: s.rateUnit || null,
          applyToCustomer: Boolean(s.applyToCustomer),
          total: itemTotal,
          taxAmount: itemTaxAmount,
        });
      }
    } else if (data.services === undefined) {
      // Fallback for callers that omit data.services: automatically copy unbilled services from affected PLs/LOs & SO
      const orConditions: any[] = [
        {
          referenceType: TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER,
          referenceId: salesOrder.id,
          appliedTo: "salesOrder",
        },
      ];
      if (affectedPlIds.size > 0) {
        orConditions.push({
          referenceType: TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST,
          referenceId: { [Op.in]: Array.from(affectedPlIds) },
        });
      }
      if (affectedLoIds.size > 0) {
        orConditions.push({
          referenceType: TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER,
          referenceId: { [Op.in]: Array.from(affectedLoIds) },
        });
      }

      const [sourceServices, alreadyBilled] = await Promise.all([
        scoped(models.TradeService).findAll({
          where: { [Op.or]: orConditions },
          include: [{ association: "service" }],
          order: [["id", "ASC"]],
          transaction,
        }),
        salesOrderInvoiceServiceRepository.getBilledSourceServicesBySalesOrderId(salesOrder.id, transaction),
      ]);

      const plainSelectedProducts = selectedProducts.map((p: any) => (p.get ? p.get({ plain: true }) : p));

      const billedSourceIds = new Set<number>(
        (alreadyBilled as any[])
          .map((b) => (b.get ? b.get("sourceTradeServiceId") : b.sourceTradeServiceId))
          .filter(Boolean)
      );

      for (const tsInstance of sourceServices as any[]) {
        const ts = tsInstance.get ? tsInstance.get({ plain: true }) : tsInstance;
        const chargeType: "fixed" | "variable" = ts.chargeType === "fixed" ? "fixed" : "variable";
        if (chargeType === "fixed" && billedSourceIds.has(ts.id)) {
          continue;
        }

        let quantity = 1;
        let sourceCode = salesOrder.code || `SO #${salesOrder.id}`;
        let matchingProducts = plainSelectedProducts;
        if (ts.referenceType === TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST) {
          matchingProducts = plSelectedProductsMap.get(ts.referenceId) || [];
          sourceCode = plCodeMap.get(ts.referenceId) || `PL #${ts.referenceId}`;
        } else if (ts.referenceType === TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER) {
          matchingProducts = loSelectedProductsMap.get(ts.referenceId) || [];
          sourceCode = loCodeMap.get(ts.referenceId) || `LO #${ts.referenceId}`;
        }

        if (chargeType === "variable") {
          quantity = calculateVariableServiceQuantity(ts, matchingProducts, "final");
          if (quantity <= 0) {
            continue;
          }
        }

        const price = Number(ts.price || 0);
        const itemTotal = chargeType === "fixed"
          ? decimal.decimalAdd(price, 0)
          : decimal.decimalMultiply(price, quantity);
        const itemTaxPercentage =
          ts.taxPercentage !== undefined && ts.taxPercentage !== null
            ? Number(ts.taxPercentage)
            : Number(taxRate || 0);
        const itemTaxAmount = decimal.decimalValueByPercentage(itemTotal, itemTaxPercentage);

        normalizedServices.push({
          serviceId: Number(ts.serviceId),
          sourceTradeServiceId: ts.id,
          sourceReferenceType: ts.referenceType as "packagingList" | "loadingOrder" | "salesOrder",
          sourceReferenceId: ts.referenceId,
          sourceCode,
          quantity,
          price,
          chargeType,
          taxPercentage: itemTaxPercentage,
          rateUnit: getServiceRateUnit(ts),
          applyToCustomer: Boolean(ts.applyToCustomer),
          total: itemTotal,
          taxAmount: itemTaxAmount,
        });
      }
    }

    const serviceTotals = decimal.decimalSum(normalizedServices.map((e) => e.total));
    const serviceTax = decimal.decimalSum(normalizedServices.map((e) => e.taxAmount));

    const totalTaxable = decimal.decimalAdd(invoiceAmountObj.taxable, serviceTotals);
    const totalTax = decimal.decimalAdd(invoiceAmountObj.tax, serviceTax);

    // Fetch Commercial Terms & Conditions
    const termsRecord: any = await termsConditionRepository.getTermsConditionByFilter({ clientId }, transaction);
    if (!termsRecord || !termsRecord.details) {
      throw new AppError("Please set Commercial Terms & Conditions first.", 400);
    }

    const finalLocationId = locationId || salesOrder.locationId;

    // Create the Invoice
    const invoice: any = await salesOrderInvoiceRepository.createInvoice(
      {
        clientId,
        locationId: finalLocationId,
        customerId: salesOrder.customerId,
        salesOrderId: salesOrder.id,
        loadingOrderId: affectedLoIds.size === 1 ? Array.from(affectedLoIds)[0] : undefined,
        packagingListId: affectedPlIds.size === 1 ? Array.from(affectedPlIds)[0] : undefined,
        amount: invoiceAmountObj.subTotal - (invoiceAmountObj.inlineDiscountAmount || 0),
        taxableAmount: totalTaxable,
        taxValue: totalTax,
        totalServiceCharges: serviceTotals,
        discountPercentage: effectiveDiscount,
        discountAmount: invoiceAmountObj.discountAmount,
        termsAndConditions: termsRecord.details,
        deliveryNotes: data.deliveryNotes ?? null,
        internalNotes: data.internalNotes ?? data.internalNote ?? null,
      },
      transaction
    );

    // Persist immutable snapshot of services on this invoice
    if (normalizedServices.length > 0) {
      await salesOrderInvoiceServiceRepository.bulkCreateInvoiceServices(
        normalizedServices.map((s) => ({
          ...s,
          salesOrderInvoiceId: invoice.id,
          clientId,
        })),
        transaction
      );
    }

    // Customer Ledger Account
    const ledgerAccount: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      referenceId: salesOrder.customerId,
      referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER,
    }, transaction);

    const ledgerAccountForGoodsSold: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.GOODS_SOLD,
      clientId,
    }, transaction);

    // Determine entryFor and entryForId for journal entries
    const entryFor = affectedLoIds.size > 0 ? JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER : JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST;
    const entryForId = affectedLoIds.size > 0 ? Array.from(affectedLoIds)[0] : (Array.from(affectedPlIds)[0] || 0);

    // 1. DR Customer Account (Invoice Total with tax + service tax)
    await journalEntryRepository.create(
      {
        amount: decimal.decimalAdd(invoiceAmountObj.total, serviceTax),
        ledgerId: ledgerAccount.id,
        type: JOURNAL_ENTRY_TYPE.DR,
        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
        referenceId: invoice.id,
        entryFor,
        entryForId,
        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
        locationId: finalLocationId,
        partyLedgerAccountId: ledgerAccountForGoodsSold.id,
      },
      transaction
    );

    // 2. CR Goods Sold (Gross Revenue before discounts)
    await journalEntryRepository.create(
      {
        amount: invoiceAmountObj.subTotal,
        ledgerId: ledgerAccountForGoodsSold.id,
        type: JOURNAL_ENTRY_TYPE.CR,
        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
        referenceId: invoice.id,
        entryFor,
        entryForId,
        processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
        locationId: finalLocationId,
        partyLedgerAccountId: ledgerAccount.id,
      },
      transaction
    );

    // 3. DR Sales Discounts (if any)
    const totalDiscountAmount = decimal.decimalAddDP(
      invoiceAmountObj.inlineDiscountAmount || 0,
      invoiceAmountObj.discountAmount || 0,
      2
    );

    if (totalDiscountAmount > 0) {
      let ledgerAccountForSalesDiscounts: any =
        await ledgerAccountService.getSalesDiscountsLedgerAccount(clientId, transaction);

      if (!ledgerAccountForSalesDiscounts) {
        ledgerAccountForSalesDiscounts =
          await ledgerAccountService.createSalesDiscountsLedgerAccount(clientId, transaction);
      }

      await journalEntryRepository.create(
        {
          amount: totalDiscountAmount,
          ledgerId: ledgerAccountForSalesDiscounts.id,
          type: JOURNAL_ENTRY_TYPE.DR,
          referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
          referenceId: invoice.id,
          entryFor,
          entryForId,
          processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
          locationId: finalLocationId,
          partyLedgerAccountId: ledgerAccount.id,
        },
        transaction
      );
    }

    // 4. CR Taxes (State & County)
    const customerTax =
      salesOrder.tax ||
      (salesOrder.taxId ? SALES_TAX.find((e: any) => e.id === salesOrder.taxId) : null) ||
      0;

    const ledgerAccountForStateTax: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.STATE_TAX,
      clientId,
    }, transaction);

    const ledgerAccountForCountyTax: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.COUNTY_TAX,
      clientId,
    }, transaction);

    const stateTaxRate = customerTax?.stateTax || 0;
    const stateTaxAmount = getPercentageValue(totalTaxable, stateTaxRate);
    const countyTaxAmount = decimal.decimalSubtract(totalTax, stateTaxAmount);

    if (stateTaxAmount > 0 && ledgerAccountForStateTax) {
      await journalEntryRepository.create(
        {
          amount: stateTaxAmount,
          ledgerId: ledgerAccountForStateTax.id,
          type: JOURNAL_ENTRY_TYPE.CR,
          referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
          referenceId: invoice.id,
          entryFor,
          entryForId,
          processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
          locationId: finalLocationId,
          partyLedgerAccountId: ledgerAccount.id,
        },
        transaction
      );
    }

    if (countyTaxAmount > 0 && ledgerAccountForCountyTax) {
      await journalEntryRepository.create(
        {
          amount: countyTaxAmount,
          ledgerId: ledgerAccountForCountyTax.id,
          type: JOURNAL_ENTRY_TYPE.CR,
          referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
          referenceId: invoice.id,
          entryFor,
          entryForId,
          processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
          locationId: finalLocationId,
          partyLedgerAccountId: ledgerAccount.id,
        },
        transaction
      );
    }

    // 5. CR Finished Goods & DR COGS for Slabs
    const ledgerAccountForFinishedGoods: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.FINISHED_GOODS,
      clientId,
    }, transaction);

    const ledgerAccountForCogs: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.COGS,
      clientId,
    }, transaction);

    for (const salesOrderProduct of selectedProducts) {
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
          soDiscountPercentage: Number((salesOrderProduct as any).soDiscountPercentage ?? salesOrder.discountPercentage) || 0,
        },
        transaction
      );

      if (salesOrderProduct?.inventoryProduct?.isSlabType && salesOrderProduct.inventoryProduct?.slab && ledgerAccountForFinishedGoods && ledgerAccountForCogs) {
        const prodEntryFor = salesOrderProduct.loadingOrderId ? JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER : JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST;
        const prodEntryForId = salesOrderProduct.loadingOrderId || salesOrderProduct.packagingListId || entryForId;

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
            entryFor: prodEntryFor,
            entryForId: prodEntryForId,
            locationId: finalLocationId,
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
            entryFor: prodEntryFor,
            entryForId: prodEntryForId,
            locationId: finalLocationId,
            partyLedgerAccountId: ledgerAccountForFinishedGoods.id,
          },
          transaction
        );
      }
    }

    // 6. Check and update status of affected PLs and LOs
    for (const plId of affectedPlIds) {
      const remainingUninvoicedInPl = await scoped(models.SalesOrderProduct).count({
        where: {
          packagingListId: plId,
          salesOrderInvoiceId: null,
          stage: { [Op.ne]: SALE_ORDER_PRODUCT_STAGES.INVOICED },
        },
        transaction,
      });
      if (remainingUninvoicedInPl === 0) {
        await packagingListRepository.updatePackagingList(plId, { stage: PACKAGING_LIST_STAGES.INVOICED }, transaction);
      }
    }

    for (const loId of affectedLoIds) {
      const remainingUninvoicedInLo = await scoped(models.SalesOrderProduct).count({
        where: {
          loadingOrderId: loId,
          salesOrderInvoiceId: null,
          stage: { [Op.ne]: SALE_ORDER_PRODUCT_STAGES.INVOICED },
        },
        transaction,
      });
      if (remainingUninvoicedInLo === 0) {
        await loadingOrderRepository.updateLoadingOrder(loId, { invoiced: true }, transaction);
      }
    }

    // 7. Create Journal Entries for Invoice Services
    if (normalizedServices.length > 0) {
      for (const serviceItem of normalizedServices) {
        const serviceRecord: any = await scoped(models.Service).findOne({
          where: { id: serviceItem.serviceId },
          transaction,
        });
        const serviceAmount = serviceItem.total;

        if (serviceRecord?.ledgerAccountId && serviceAmount > 0) {
          const svcEntryFor =
            serviceItem.sourceReferenceType === INVOICE_SERVICE_SOURCE_TYPES.LOADING_ORDER
              ? JOURNAL_ENTRY_FOR_TYPES.LOADING_ORDER
              : serviceItem.sourceReferenceType === INVOICE_SERVICE_SOURCE_TYPES.PACKAGING_LIST
                ? JOURNAL_ENTRY_FOR_TYPES.PACKAGING_LIST
                : entryFor;
          const svcEntryForId =
            (serviceItem.sourceReferenceType === INVOICE_SERVICE_SOURCE_TYPES.LOADING_ORDER ||
              serviceItem.sourceReferenceType === INVOICE_SERVICE_SOURCE_TYPES.PACKAGING_LIST) &&
            serviceItem.sourceReferenceId
              ? serviceItem.sourceReferenceId
              : entryForId;

          // CR Service Revenue Account
          await journalEntryRepository.create(
            {
              amount: serviceAmount,
              ledgerId: serviceRecord.ledgerAccountId,
              type: JOURNAL_ENTRY_TYPE.CR,
              processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
              referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
              referenceId: invoice.id,
              entryFor: svcEntryFor,
              entryForId: svcEntryForId,
              locationId: finalLocationId,
              partyLedgerAccountId: ledgerAccount.id,
            },
            transaction
          );

          // DR Customer Account
          await journalEntryRepository.create(
            {
              amount: serviceAmount,
              ledgerId: ledgerAccount.id,
              type: JOURNAL_ENTRY_TYPE.DR,
              processType: JOURNAL_ENTRY_PROCESS_TYPE.SO_INVOICING,
              referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.LOADING_ORDER_INVOICE,
              referenceId: invoice.id,
              entryFor: svcEntryFor,
              entryForId: svcEntryForId,
              locationId: finalLocationId,
              partyLedgerAccountId: serviceRecord.ledgerAccountId,
            },
            transaction
          );
        }
      }
    }

    // 8. Log activity
    await activityService.logActivity(
      {
        clientId,
        activityType: ACTIVITY_TYPE.SALES_INVOICE_CREATION,
        referenceId: invoice.id,
        referenceType: ACTIVITY_REFERENCE_TYPE.SALES_INVOICE,
        title: "Sales Invoice Created",
        description: `Sales Invoice #${invoice.invoiceCode || invoice.id} was created directly from Sales Order #${salesOrder.code || salesOrder.id}.`,
        locationId: finalLocationId,
      },
      transaction
    );

    // 9. Auto-settle advanced deposits
    const autoSettlements = await packagingListService.autoSettleAdvancedDeposits(
      salesOrder.id,
      invoice.id,
      Number(invoice.finalAmount),
      transaction
    );

    return { invoice, autoSettlements };
  });
};