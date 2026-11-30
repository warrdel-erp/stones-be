import _ from "lodash";
import { sequelize } from "../config/database";
import * as billRepository from "../repositories/bill.repository";
import * as billItemRepository from "../repositories/billItems.repository";
import * as journalEntryService from "./journalEntry.service";
import * as ledgerAccountRepository from "../repositories/ledgerAccount.repository"

import * as siplService from "./sipl.service";
import { LEDGER_ACCOUNT_REFERENCE_TYPES } from "../constants/tableTypes";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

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
}