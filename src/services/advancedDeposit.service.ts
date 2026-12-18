import { sequelize } from "../config/database";
import AdvancedDeposit from "../models/advancedDeposit.model";
import SalesOrder from "../models/salesOrder.model";
import Payment from "../models/payment.model";
import PaymentBill from "../models/paymentBills.model";
import * as journalEntryRepository from '../repositories/journalEntry.repository'
import * as ledgerAccountRepository from '../repositories/ledgerAccount.repository'
import * as ledgerAccountService from './ledgerAccount.service'
import { PAYMENT_BILL_REFERENCE_TYPES, PAYMENT_TYPE, PAYEE_TYPE, JOURNAL_ENTRY_TYPE, JOURNAL_ENTRY_PROCESS_TYPE, JOURNAL_ENTRY_REFERENCE_TYPES, JOURNAL_ENTRY_FOR_TYPES, LEDGER_ACCOUNT_REFERENCE_TYPES, SALE_ORDER_PRODUCT_STAGES } from "../constants/tableTypes";
import * as advancedDepositRepository from '../repositories/advancedDeposit.repository'
import * as paymentBillsRepository from '../repositories/paymentBills.repository'
import * as salesOrderProductRepository from '../repositories/salesOrderProduct.repository'
import * as models from '../models'
import { AppError } from "../helper/appError";
import { sumDecimal } from "../helper";
import Decimal from "decimal.js";
import { scoped } from "../utils/scoped";
import { Op } from "sequelize";
import { isSalesOrderClosed, isSalesOrderDraft } from "../utils/salesOrder.util";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";
interface CreateAdvancedDepositDTO {
    amount: number;
    salesOrderId: number;
    paymentMethod: string;
    referenceNo?: string;
    accountId: number
}

/**
 * Calculate the total value (including tax) of SO products that are NOT yet invoiced.
 * Stages excluded: invoiced, closed, canceled.
 */
export const getUninvoicedSOTotal = async (salesOrderId: number): Promise<number> => {
    const uninvoicedProducts = await scoped(models.SalesOrderProduct).findAll({
        where: {
            salesOrderId,
            stage: {
                [Op.notIn]: [
                    SALE_ORDER_PRODUCT_STAGES.INVOICED,
                    SALE_ORDER_PRODUCT_STAGES.CLOSED,
                    SALE_ORDER_PRODUCT_STAGES.CANCELED,
                ]
            }
        },
        include: [
            {
                association: "inventoryProduct",
            }
        ]
    });

    const salesOrder = await scoped(models.SalesOrder).findByPk(salesOrderId);

    const plainProducts = uninvoicedProducts.map((p: any) => p.get({ plain: true }));
    const calcs = salesOrderProductRepository.getTotalsOfSalesOrderProducts(plainProducts, salesOrder?.discountPercentage, salesOrder?.tax?.value || plainProducts[0]?.taxPercentage || 0);
    // soReceiving.total = subTotal + taxAmount (includes tax)
    return calcs.soReceiving.total;
};

/**
 * Get the maximum allowed advanced deposit amount for a given SO.
 * = uninvoiced product total (with tax) - sum of existing advanced deposits
 */
export const getMaxDepositAmountForSO = async (salesOrderId: number): Promise<number> => {
    const uninvoicedTotal = await getUninvoicedSOTotal(salesOrderId);

    const existingDeposits: any[] = await scoped(AdvancedDeposit).findAll({
        where: { salesOrderId },
        attributes: ['amount'],
    });

    const existingTotal = sumDecimal(existingDeposits, 'amount');
    const maxAllowed = new Decimal(uninvoicedTotal).minus(new Decimal(existingTotal));
    return maxAllowed.isNegative() ? 0 : maxAllowed.toNumber();
};

/**
 * Creates a new advanced deposit with associated payment and payment bill records
 */
export const createAdvancedDeposit = async (data: CreateAdvancedDepositDTO, locationId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.ADVANCED_DEPOSIT_CREATE, async ({ transaction }) => {
        // Validate sales order exists and get client info
        const salesOrder: any = await SalesOrder.findByPk(data.salesOrderId, {
            transaction,
            attributes: ['id', 'clientId', 'status'],
            include: [
                {
                    association: 'customer',
                    include: [
                        {
                            association: 'ledgerAccount',
                        }
                    ]
                }
            ]
        });

        if (!salesOrder) {
            throw new Error("Sales order not found");
        }

        if (!salesOrder.clientId) {
            throw new Error("Sales order must be associated with a client");
        }

        if (isSalesOrderDraft(salesOrder)) {
            throw new AppError("Cannot add advance deposit to an unconfirmed Sales Order. Please confirm the Sales Order first.", 400);
        }

        if (isSalesOrderClosed(salesOrder)) {
            throw new AppError("Cannot add advance deposit to a closed or cancelled Sales Order.", 400);
        }

        // Validate that the deposit amount does not exceed the uninvoiced SO product total (including tax)
        const maxAllowed = await getMaxDepositAmountForSO(data.salesOrderId);
        const requestedAmount = new Decimal(data.amount);
        if (requestedAmount.gt(new Decimal(maxAllowed))) {
            throw new AppError(
                `Advanced deposit amount ($${requestedAmount.toFixed(2)}) exceeds the maximum allowed ($${new Decimal(maxAllowed).toFixed(2)}). ` +
                `Only un-invoiced SO product value (including tax) minus existing deposits is allowed.`,
                400
            );
        }

        // Create advanced deposit
        const advancedDeposit: any = await scoped(AdvancedDeposit).create(
            {
                amount: data.amount,
                salesOrderId: data.salesOrderId,
                accountId: data.accountId
            },
            { transaction }
        );

        // Create payment record
        const payment: any = await scoped(Payment).create(
            {
                paymentType: PAYMENT_TYPE.INCOMING,
                payeeId: salesOrder.customer.id,
                payeeType: PAYEE_TYPE.CUSTOMER,
                amount: data.amount,
                paymentMethod: data.paymentMethod,
                referenceNo: advancedDeposit.id,
                status: "completed",
                clientId: salesOrder.clientId,
                accountId: data.accountId,
                paymentFor: 'ADVANCED_DEPOSIT',
                paymentForId: advancedDeposit.id
            },
            { transaction }
        );

        // Create payment bill record
        await scoped(PaymentBill).create(
            {
                paymentId: payment.id,
                referenceId: advancedDeposit.id,
                referenceType: PAYMENT_BILL_REFERENCE_TYPES.ADVANCED_DEPOSIT,
                amount: data.amount,
                description: `Advanced deposit for Sales Order #${data.salesOrderId}`,
            },
            { transaction }
        );

        const ledgerAccountForCustomerAdvances: any =
            await ledgerAccountService.getOrCreateCustomerAdvanceLedgerAccount(
                {
                    id: salesOrder.customer.id,
                    name: salesOrder.customer.name,
                },
                salesOrder.clientId,
                transaction
            );

        const customerJournalEntry = await journalEntryRepository.create(
            {
                amount: data.amount,
                ledgerId: data.accountId,
                type: JOURNAL_ENTRY_TYPE.DR,
                // reference is the BILL.
                referenceId: advancedDeposit.id,
                referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.ADVANCE_DEPOSIT,

                locationId,
                partyLedgerAccountId: ledgerAccountForCustomerAdvances.id,

                processType: JOURNAL_ENTRY_PROCESS_TYPE.ADVANCE_DEPOSIT,
            },
            transaction
        );

        const accountJournalEntry = await journalEntryRepository.create(
            {
                amount: data.amount,
                ledgerId: ledgerAccountForCustomerAdvances.id,
                type: JOURNAL_ENTRY_TYPE.CR,

                referenceId: advancedDeposit.id,
                referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.ADVANCE_DEPOSIT,

                locationId,
                partyLedgerAccountId: data.accountId,

                processType: JOURNAL_ENTRY_PROCESS_TYPE.ADVANCE_DEPOSIT,
            },
            transaction
        );

        return { advancedDeposit, customerJournalEntry, accountJournalEntry };
    });
};

/**
 * Get advanced deposit by ID with its associations
 */
export const getAdvancedDepositById = async (id: number) => {
    return await AdvancedDeposit.findByPk(id, {
        include: [
            {
                association: 'salesOrder',
                attributes: ['id', 'clientSoNumber', 'clientId'],
                include: [
                    { association: 'createdBy', attributes: { exclude: ['password'] } }
                ]
            },
            {
                association: 'settlements',
                include: [
                    {
                        association: 'soInvoice',
                        attributes: ['id', 'invoiceCode', 'amount']
                    }
                ]
            }
        ]
    });
};

/**
 * Get all advanced deposits for a sales order
 */
export const getAdvancedDepositsBySalesOrderId = async (salesOrderId: number) => {
    return await scoped(AdvancedDeposit).findAll({
        where: { salesOrderId },
        include: [
            {
                model: SalesOrder,
                attributes: ['id', 'orderNumber', 'clientId']
            }
        ]
    });
};


export const getAdvancedDepositWithoutPagination = (filters: Record<string, string>) => {
    return advancedDepositRepository.getAdvancedDepositWithoutPagination(filters);
}

/**
 * Settle an advanced deposit against multiple invoices
 * @param advancedDepositId - Advanced Deposit ID
 * @param settlements - Array of { invoiceId, amount }
 */
export const settleAdvancedDeposit = async (
    advancedDepositId: number,
    settlements: Array<{ invoiceId: number; amount: number }>
) => {
    return await withAuditEvent(AUDIT_EVENTS.ADVANCED_DEPOSIT_SETTLE, async ({ transaction }) => {
        // Get the advanced deposit
        const advancedDeposit: any = await AdvancedDeposit.findByPk(advancedDepositId, { transaction });

        if (!advancedDeposit) {
            throw new AppError("Advanced deposit not found", 400);
        }

        const advancedDepositAmount = new Decimal(advancedDeposit.amount);

        // Get all existing settlements for this advanced deposit
        const existingSettlements = await scoped(models.AdvancedDepositSettlement).findAll({
            where: { advancedDepositId },
            transaction,
        });

        // Calculate total settled amount for this advanced deposit
        const totalSettledAmount = sumDecimal(existingSettlements, "amount");
        const totalSettledAmountDecimal = new Decimal(totalSettledAmount);

        // Calculate total new settlement amount
        const totalNewSettlementAmount = sumDecimal(settlements, "amount");
        const totalNewSettlementAmountDecimal = new Decimal(totalNewSettlementAmount);

        // Validate that total settled + new amounts don't exceed advanced deposit amount
        const totalSettledWithNew = totalSettledAmountDecimal.plus(totalNewSettlementAmountDecimal);

        if (totalSettledWithNew.gt(advancedDepositAmount)) {
            const available = advancedDepositAmount.minus(totalSettledAmountDecimal);
            throw new AppError(
                `Total settlement amount exceeds available advanced deposit. Available: ${available.toNumber()}, Requested: ${totalNewSettlementAmountDecimal.toNumber()}`
                , 400
            );
        }

        // Validate each invoice and check total amounts
        const createdSettlements = [];
        const invoiceTotals = new Map<number, Decimal>();

        for (const settlement of settlements) {
            const invoiceId = Number(settlement.invoiceId);
            const settlementAmount = new Decimal(settlement.amount);

            // Get the invoice
            const soInvoice: any = await models.SalesOrderInvoice.findByPk(invoiceId, { transaction });

            if (!soInvoice) {
                throw new AppError(`Invoice with ID ${invoiceId} does not exist.`, 400);
            }

            const invoiceAmount = new Decimal(soInvoice.finalAmount);

            // Get total paid amount from PaymentBills (this already includes existing AdvancedDepositSettlements)
            const totalPaidAmount = await paymentBillsRepository.getTotalPaidAmountOfBill(
                invoiceId,
                PAYMENT_BILL_REFERENCE_TYPES.SO_INVOICE
            );

            // Track total settlements for this invoice (including new ones in this batch)
            const existingTotalForInvoice = invoiceTotals.get(invoiceId) || new Decimal(0);
            const newTotalForInvoice = existingTotalForInvoice.plus(settlementAmount);
            invoiceTotals.set(invoiceId, newTotalForInvoice);

            // Validate that total payments + all settlements (existing + new in batch) <= invoice amount
            const totalPaidAmountDecimal = new Decimal(totalPaidAmount);
            const totalAmount = totalPaidAmountDecimal.plus(newTotalForInvoice);

            if (totalAmount.gt(invoiceAmount)) {
                const available = invoiceAmount.minus(totalPaidAmountDecimal);
                throw new AppError(
                    `Cannot settle invoice ${invoiceId}. The total settlement amount (${newTotalForInvoice.toNumber()}) exceeds the invoice total (${available.toNumber()}). Invoice total: ${invoiceAmount.toNumber()}, Already paid: ${totalPaidAmountDecimal.toNumber()}`
                    , 400);
            }

            // Create the settlement
            const createdSettlement = await scoped(models.AdvancedDepositSettlement).create(
                {
                    amount: settlementAmount.toNumber(),
                    soInvoiceId: invoiceId,
                    advancedDepositId: advancedDepositId,
                },
                { transaction }
            );

            // Reclassify settled advance from Customer Advances (Liability) to Customer Receivable (AR)
            const customerLedgerAccount: any =
                await ledgerAccountRepository.getLedgerAccountByFilter(
                    {
                        referenceId: soInvoice.customerId,
                        referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER,
                    },
                    transaction
                );

            const customerRecord: any = await scoped(models.Customer).findByPk(soInvoice.customerId, {
                attributes: ['id', 'name'],
                transaction,
            });

            const ledgerAccountForCustomerAdvances: any =
                await ledgerAccountService.getOrCreateCustomerAdvanceLedgerAccount(
                    {
                        id: soInvoice.customerId,
                        name: customerRecord?.name || customerLedgerAccount?.name || `Customer #${soInvoice.customerId}`,
                    },
                    advancedDeposit.clientId,
                    transaction
                );

            if (customerLedgerAccount && ledgerAccountForCustomerAdvances) {
                await journalEntryRepository.create(
                    {
                        amount: settlementAmount.toNumber(),
                        ledgerId: ledgerAccountForCustomerAdvances.id,
                        type: JOURNAL_ENTRY_TYPE.DR,
                        referenceId: advancedDepositId,
                        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.ADVANCE_DEPOSIT,
                        locationId: advancedDeposit.locationId || soInvoice.locationId,
                        partyLedgerAccountId: customerLedgerAccount.id,
                        processType: JOURNAL_ENTRY_PROCESS_TYPE.ADVANCE_DEPOSIT,
                    },
                    transaction
                );

                await journalEntryRepository.create(
                    {
                        amount: settlementAmount.toNumber(),
                        ledgerId: customerLedgerAccount.id,
                        type: JOURNAL_ENTRY_TYPE.CR,
                        referenceId: advancedDepositId,
                        referenceType: JOURNAL_ENTRY_REFERENCE_TYPES.ADVANCE_DEPOSIT,
                        locationId: advancedDeposit.locationId || soInvoice.locationId,
                        partyLedgerAccountId: ledgerAccountForCustomerAdvances.id,
                        processType: JOURNAL_ENTRY_PROCESS_TYPE.ADVANCE_DEPOSIT,
                    },
                    transaction
                );
            }

            createdSettlements.push(createdSettlement);
        }

        return createdSettlements;
    });
};