import _ from "lodash";
import * as billRepository from "../repositories/bill.repository";
import * as billItemRepository from "../repositories/billItems.repository";
import * as journalEntryRepository from "../repositories/journalEntry.repository";
import * as journalEntryService from "./journalEntry.service";
import * as ledgerAccountRepository from "../repositories/ledgerAccount.repository";
import * as siplRepository from "../repositories/sipl.repository";
import * as siplService from "./sipl.service";
import {
  BILL_REFERENCE_TYPES,
  JOURNAL_ENTRY_REFERENCE_TYPES,
  LEDGER_ACCOUNT_REFERENCE_TYPES,
} from "../constants/tableTypes";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import { AppError } from "../helper/appError";
import { isSIPLLocked } from "../helper";
import { decimalSum } from "../helper/decimal";

export const createBill = async (billData: any, locationId: number) => {
  if (!billData.items || !Array.isArray(billData.items)) {
    throw new Error("Bill items are required.");
  }

  const billItems: any[] = [];

  const totalAmount = _.sumBy(billData.items, (item: any) => {
    if (!item.amount) {
      throw new Error("Bill item amount is required.");
    }
    return Number(item.amount);
  });

  return await withAuditEvent(AUDIT_EVENTS.BILL_CREATE, async ({ transaction }) => {
    if (billData.referenceType === BILL_REFERENCE_TYPES.SIPL) {
      const sipl = await siplRepository.findSIPLByIdScoped(Number(billData.referenceId), transaction);
      if (!sipl) {
        throw new AppError("Associated SIPL not found.", 404);
      }
      if (sipl.get("inventoryReceived")) {
        throw new AppError("Cannot create a freight bill after inventory has been received.", 400);
      }
      if (isSIPLLocked(sipl)) {
        throw new AppError("Cannot create a freight bill for a canceled SIPL.", 400);
      }
    }

    const bill: any = await billRepository.createBill({ ...billData, amount: totalAmount }, transaction);

    // Get SIPL calculations.
    const siplCalculations = await siplService.getSiplCalculations(billData.referenceId, transaction);

    const ledgerAccount: any = await ledgerAccountRepository.getLedgerAccountByFilter({
      referenceId: billData.vendorId,
      referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.VENDOR
    });

    await journalEntryService.createJournalEntryForBill(bill, transaction, locationId, ledgerAccount.id);

    for (const item of billData.items) {
      const billItem: any = await billItemRepository.createBillItem(
        {
          ...item,
          billId: bill.id,
        },
        transaction
      );

      // Create journal entry for freight bill item.
      await journalEntryService.createJournalEntryForFreightBillItem(
        { ...item, id: billItem.id },
        { ...billData, id: bill.id },
        siplCalculations,
        transaction,
        locationId,
        ledgerAccount.id
      );

      billItems.push(billItem);
    }

    return { bill, billItems };
  });
};

// get one bill by id
export const getOneBill = async (id: number) => {
  const bill = await billRepository.getBillByPk(id);
  if (!bill) {
    throw new Error("Bill not found");
  }
  return bill;
};

// get all bills with pagination and filters
export const getAllBills = async (page: number, limit: number, clientId: number, filters?: { [key: string]: any }) => {
  let { count, rows } = await billRepository.getAllBills(page, limit, clientId, filters);

  rows = rows.map((bill: any) => {
    bill = bill.get({ plain: true });
    bill.total = bill.billItems.reduce((total: number, billItem: any) => total + Number(billItem.amount), 0);

    return {
      ...bill,
    };
  }) as any;

  return {
    total: count,
    page,
    limit,
    data: rows,
  };
};

// Get new bill number
export const getBillNumber = async (clientId: number) => {
  return await billRepository.getBillNumber(clientId);
};

export async function billForVendor(vendorId: number) {
  let bills = await billRepository.getAllBillsForVendor({ vendorId });

  bills = bills.map((bill: any) => {
    bill = bill.get({ plain: true });
    bill.total = bill.billItems.reduce((total: number, billItem: any) => total + Number(billItem.amount), 0);

    return {
      ...bill,
    };
  }) as any;
  return bills;
}

export const getTotalBillValueByClientId = async (clientId: number) => {
  return await billRepository.getTotalBillValueByClient(clientId)
}

export const getLastBillAsPerSIPL = (siplId: number) => {
  return billRepository.getLastBillAsPerSIPL(siplId);
};

export const updateBill = async (id: number, billData: any, locationId: number) => {
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError("Invalid bill ID.", 400);
  }

  if (!billData.items || !Array.isArray(billData.items) || billData.items.length === 0) {
    throw new AppError("At least one bill item is required.", 400);
  }

  const itemAmounts = billData.items.map((item: any) => {
    const amount = Number(item.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new AppError("Each bill item must have a valid amount greater than 0.", 400);
    }
    if (!item.ledgerAccountId || !Number.isInteger(Number(item.ledgerAccountId))) {
      throw new AppError("Each bill item must have a valid ledger account.", 400);
    }
    if (!item.service || !String(item.service).trim()) {
      throw new AppError("Each bill item must have a service name.", 400);
    }
    return amount;
  });

  const totalAmount = decimalSum(itemAmounts);

  return await withAuditEvent(AUDIT_EVENTS.BILL_UPDATE, async ({ transaction }) => {
    const existingBill: any = await billRepository.findBillByIdScoped(id, transaction);
    if (!existingBill) {
      throw new AppError("Bill not found.", 404);
    }

    if (existingBill.referenceType === BILL_REFERENCE_TYPES.SIPL) {
      const sipl = await siplRepository.findSIPLByIdScoped(existingBill.referenceId, transaction);
      if (!sipl) {
        throw new AppError("Associated SIPL not found.", 404);
      }
      if (sipl.get("inventoryReceived")) {
        throw new AppError("Cannot edit a freight bill after inventory has been received.", 400);
      }
      if (isSIPLLocked(sipl)) {
        throw new AppError("Cannot edit a freight bill for a canceled SIPL.", 400);
      }
    }

    const hasPayments = await billRepository.hasBillPayments(id, transaction);
    if (hasPayments) {
      throw new AppError("Cannot edit a bill that already has payments recorded against it.", 400);
    }

    const resolvedVendorId = Number(billData.vendorId ?? existingBill.vendorId);
    const ledgerAccount: any = await ledgerAccountRepository.getLedgerAccountByFilter(
      {
        referenceId: resolvedVendorId,
        referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.VENDOR,
      },
      transaction
    );

    if (!ledgerAccount) {
      throw new AppError("Vendor ledger account not found.", 404);
    }

    // Remove existing journal entries and bill items before recreating them
    await journalEntryRepository.deleteByReference(JOURNAL_ENTRY_REFERENCE_TYPES.BILL, id, transaction);
    await billItemRepository.deleteBillItemsByBillId(id, transaction);

    const updatePayload: Record<string, any> = {
      vendorId: resolvedVendorId,
      billDate: billData.billDate ?? existingBill.billDate,
      invoice: billData.invoice ?? existingBill.invoice,
      invoiceDate: billData.invoiceDate ?? existingBill.invoiceDate,
      dueDate: billData.dueDate ?? existingBill.dueDate,
      paymentTermId: billData.paymentTermId ?? existingBill.paymentTermId,
      amount: totalAmount,
    };

    const updatedBill: any = await billRepository.updateBill(id, updatePayload, transaction);
    const effectiveLocationId = Number(locationId || existingBill.locationId);

    await journalEntryService.createJournalEntryForBill(
      updatedBill,
      transaction,
      effectiveLocationId,
      ledgerAccount.id
    );

    const siplCalculations =
      existingBill.referenceType === BILL_REFERENCE_TYPES.SIPL
        ? await siplService.getSiplCalculations(existingBill.referenceId, transaction)
        : null;

    const billItems: any[] = [];
    for (const item of billData.items) {
      const sanitizedItem = {
        ledgerAccountId: Number(item.ledgerAccountId),
        service: String(item.service).trim(),
        description: item.description ?? null,
        amount: Number(item.amount),
        billId: id,
      };

      const billItem: any = await billItemRepository.createBillItem(sanitizedItem, transaction);

      if (existingBill.referenceType === BILL_REFERENCE_TYPES.SIPL && siplCalculations) {
        await journalEntryService.createJournalEntryForFreightBillItem(
          { ...sanitizedItem, id: billItem.id },
          {
            id,
            referenceId: existingBill.referenceId,
            referenceType: existingBill.referenceType,
            vendorId: resolvedVendorId,
            amount: totalAmount,
          },
          siplCalculations,
          transaction,
          effectiveLocationId,
          ledgerAccount.id
        );
      }

      billItems.push(billItem);
    }

    return { bill: updatedBill, billItems };
  });
};

export const deleteBill = async (id: number) => {
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError("Invalid bill ID.", 400);
  }

  return await withAuditEvent(AUDIT_EVENTS.BILL_DELETE, async ({ transaction }) => {
    const existingBill: any = await billRepository.findBillByIdScoped(id, transaction);
    if (!existingBill) {
      throw new AppError("Bill not found.", 404);
    }

    if (existingBill.referenceType === BILL_REFERENCE_TYPES.SIPL) {
      const sipl = await siplRepository.findSIPLByIdScoped(existingBill.referenceId, transaction);
      if (!sipl) {
        throw new AppError("Associated SIPL not found.", 404);
      }
      if (sipl.get("inventoryReceived")) {
        throw new AppError("Cannot delete a freight bill after inventory has been received.", 400);
      }
      if (isSIPLLocked(sipl)) {
        throw new AppError("Cannot delete a freight bill for a canceled SIPL.", 400);
      }
    }

    const hasPayments = await billRepository.hasBillPayments(id, transaction);
    if (hasPayments) {
      throw new AppError("Cannot delete a bill that already has payments recorded against it.", 400);
    }

    await journalEntryRepository.deleteByReference(JOURNAL_ENTRY_REFERENCE_TYPES.BILL, id, transaction);
    await billItemRepository.deleteBillItemsByBillId(id, transaction);
    await billRepository.deleteBill(id, transaction);

    return { id };
  });
};