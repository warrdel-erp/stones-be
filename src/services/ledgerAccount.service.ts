import { Op, Transaction } from "sequelize";
import { COA_HEADERS, COA_SUB_HEADERS, COA_TYPES, DEFAULT_LEDGER_ACCOUNT_KEYS, LEDGER_ACCOUNT_TYPES } from "../constants/coa";
import { LEDGER_ACCOUNT_REFERENCE_TYPES } from "../constants/tableTypes";
import * as ledgerAccountRepository from "../repositories/ledgerAccount.repository";
import * as journalEntriesRepository from "../repositories/journalEntry.repository";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const createLedgerAccount = async (data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.LEDGER_ACCOUNT_CREATE, async ({ transaction }) => {
    return await ledgerAccountRepository.createLedgerAccount(data, transaction);
  });
};

const getBalanceForLedgerGeneral = async (ledgerId: number): Promise<number> => {
  const children = await ledgerAccountRepository.getLedgerAccountsWithoutPagination({ parentId: ledgerId });
  if (children && children.length > 0) {
    let total = 0;
    for (const child of children) {
      const childPlain = child.get({ plain: true });
      const finalJournalAmount = await journalEntriesRepository.getFinalAmountForLedger(childPlain.id);
      total += Number(childPlain.openingBalance) + finalJournalAmount;
    }
    return total;
  }

  const ledger = await ledgerAccountRepository.getLedgerAccountById(ledgerId);
  if (!ledger) return 0;
  const ledgerPlain = ledger.get({ plain: true });
  const finalJournalAmount = await journalEntriesRepository.getFinalAmountForLedger(ledgerId);
  return Number(ledgerPlain.openingBalance) + finalJournalAmount;
};

export const getLedgerAccounts = async (page = 1, limit = 10, clientId: number, filters: any) => {
  const data: any = await ledgerAccountRepository.getLedgerAccounts(page, limit, clientId, filters);

  data.rows = await Promise.all(data.rows.map(async (e: any) => {
    e = e.get({ plain: true });

    e.subHeader = COA_SUB_HEADERS.find((k) => k.id == e.subHeaderId);
    e.header = COA_HEADERS.find((k) => k.id == e.subHeader.parent_id);
    e.parentType = COA_TYPES.find((k) => k.id == e.header.parent_id);

    const children = await ledgerAccountRepository.getLedgerAccountsWithoutPagination({ parentId: e.id });
    const isParent = children && children.length > 0;

    const finalAmount = await getBalanceForLedgerGeneral(e.id);

    return { ...e, finalAmount, isParent };
  }));

  return data;
};

export const getLedgerAccountsWithoutPagination = async (filters: any) => {
  let data: any = await ledgerAccountRepository.getLedgerAccountsWithoutPagination(filters);

  data = await Promise.all(data.map(async (e: any) => {
    e = e.get({ plain: true });

    e.subHeader = COA_SUB_HEADERS.find((k) => k.id == e.subHeaderId);
    e.header = COA_HEADERS.find((k) => k.id == e.subHeader.parent_id);
    e.type = COA_TYPES.find((k) => k.id == e.header.parent_id);

    const children = await ledgerAccountRepository.getLedgerAccountsWithoutPagination({ parentId: e.id });
    const isParent = children && children.length > 0;

    const finalAmount = await getBalanceForLedgerGeneral(e.id);
    e.finalAmount = finalAmount;
    e.isParent = isParent;

    return e;
  }));

  return data;
};

export const getLedgerAccountById = async (id: number) => {
  let data: any = await ledgerAccountRepository.getLedgerAccountById(id);

  data = data.get({ plain: true });

  // populate parent data.
  data.subHeader = COA_SUB_HEADERS.find((k) => k.id == data.subHeaderId);
  data.header = COA_HEADERS.find((k) => k.id == data.subHeader.parent_id);
  data.parentType = COA_TYPES.find((k) => k.id == data.header.parent_id);

  data.finalAmount = await getBalanceForLedgerGeneral(id);

  // Fetch children
  const childAccounts = await ledgerAccountRepository.getLedgerAccountsWithoutPagination({ parentId: id });
  data.children = await Promise.all(childAccounts.map(async (child: any) => {
    const childPlain = child.get({ plain: true });
    const finalJournalAmount = await journalEntriesRepository.getFinalAmountForLedger(childPlain.id);
    childPlain.finalAmount = Number(childPlain.openingBalance) + finalJournalAmount;

    childPlain.subHeader = COA_SUB_HEADERS.find((k) => k.id == childPlain.subHeaderId);
    childPlain.header = COA_HEADERS.find((k) => k.id == childPlain.subHeader.parent_id);
    childPlain.parentType = COA_TYPES.find((k) => k.id == childPlain.header.parent_id);
    return childPlain;
  }));

  return data;
};

export const getLedgerAccountsForFreightItems = async (clientId: number) => {
  return await ledgerAccountRepository.getLedgerAccountsForFreightItems(clientId);
};

export const getDefaultLedgerAccountsForProduct = async (clientId: number) => {
  const finishedGoodsAccount = await ledgerAccountRepository.getLedgerAccountByFilter({
    key: DEFAULT_LEDGER_ACCOUNT_KEYS.FINISHED_GOODS,
    clientId,
  });

  const cogsAccount = await ledgerAccountRepository.getLedgerAccountByFilter({
    key: DEFAULT_LEDGER_ACCOUNT_KEYS.COGS,
    clientId,
  });

  const goodsSoldAccount = await ledgerAccountRepository.getLedgerAccountByFilter({
    key: DEFAULT_LEDGER_ACCOUNT_KEYS.GOODS_SOLD,
    clientId,
  });

  return {
    finishedGoodsAccount,
    cogsAccount,
    goodsSoldAccount
  };
};

export const getSalesDiscountsLedgerAccount = async (clientId: number, transaction?: Transaction) => {
return await ledgerAccountRepository.getLedgerAccountByFilter(
  {
    clientId,
    [Op.or]: [
      { key: DEFAULT_LEDGER_ACCOUNT_KEYS.SALES_DISCOUNTS },
      { name: "Sales Discounts" },
    ],
  },
  transaction
);
};

export const createSalesDiscountsLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "variable_consideration")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Sales Discounts",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.SALES_DISCOUNTS,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.DEBIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getSalesReturnsAndAllowancesLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      [Op.or]: [
        { key: DEFAULT_LEDGER_ACCOUNT_KEYS.SALES_RETURNS_AND_ALLOWANCES },
        { name: "Sales Returns & Allowances" },
      ],
    },
    transaction
  );
};

export const createSalesReturnsAndAllowancesLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "variable_consideration")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Sales Returns & Allowances",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.SALES_RETURNS_AND_ALLOWANCES,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.DEBIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getCustomerAdvancesLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      parentId: null,
      [Op.or]: [
        { key: DEFAULT_LEDGER_ACCOUNT_KEYS.CUSTOMER_ADVANCES },
        { name: "Customer Advances" },
      ],
    },
    transaction
  );
};

export const createCustomerAdvancesLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "customer_advances")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Customer Advances",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.CUSTOMER_ADVANCES,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.CREDIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getOrCreateCustomerAdvancesLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  let parentLedger: any = await getCustomerAdvancesLedgerAccount(clientId, transaction);
  if (!parentLedger) {
    parentLedger = await createCustomerAdvancesLedgerAccount(clientId, transaction);
  }
  return parentLedger;
};

export const getCustomerAdvanceLedgerAccount = async (
  customerId: number,
  clientId: number,
  transaction?: Transaction
) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      referenceId: customerId,
      referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER_ADVANCE,
    },
    transaction
  );
};

export const getOrCreateCustomerAdvanceLedgerAccount = async (
  customer: { id: number; name: string },
  clientId: number,
  transaction?: Transaction
) => {
  const existing = await getCustomerAdvanceLedgerAccount(customer.id, clientId, transaction);
  if (existing) {
    return existing;
  }

  const parentLedger: any = await getOrCreateCustomerAdvancesLedgerAccount(clientId, transaction);
  const subHeaderId =
    Number(parentLedger.subHeaderId) ||
    COA_SUB_HEADERS.find((e) => e.key === "customer_advances")?.id!;

  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: customer.name,
      subHeaderId,
      clientId,
      type: LEDGER_ACCOUNT_TYPES.CREDIT,
      referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER_ADVANCE,
      referenceId: customer.id,
      parentId: parentLedger.id,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getCustomerRefundPayableLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      [Op.or]: [
        { key: DEFAULT_LEDGER_ACCOUNT_KEYS.CUSTOMER_REFUND_PAYABLE },
        { name: "Customer Refund Payable" },
      ],
    },
    transaction
  );
};

export const createCustomerRefundPayableLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "deferred_income_refund_liabilities")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Customer Refund Payable",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.CUSTOMER_REFUND_PAYABLE,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.CREDIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getOrCreateCustomerRefundPayableLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  let account = await getCustomerRefundPayableLedgerAccount(clientId, transaction);
  if (!account) {
    account = await createCustomerRefundPayableLedgerAccount(clientId, transaction);
  }
  return account;
};

export const getBadDebtExpenseLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      [Op.or]: [
        { key: DEFAULT_LEDGER_ACCOUNT_KEYS.BAD_DEBT_EXPENSE },
        { name: "Bad Debt Expense" },
      ],
    },
    transaction
  );
};

export const createBadDebtExpenseLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "uncollectible_accounts_expense_reversal")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Bad Debt Expense",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.BAD_DEBT_EXPENSE,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.DEBIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getAccountsPayableWriteOffIncomeLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      [Op.or]: [
        { key: DEFAULT_LEDGER_ACCOUNT_KEYS.ACCOUNTS_PAYABLE_WRITE_OFF_INCOME },
        { name: "Accounts Payable Write-off Income" },
      ],
    },
    transaction
  );
};

export const createAccountsPayableWriteOffIncomeLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "other_revenue")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Accounts Payable Write-off Income",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.ACCOUNTS_PAYABLE_WRITE_OFF_INCOME,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.CREDIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getInventoryAdjustmentGainLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      [Op.or]: [
        { key: DEFAULT_LEDGER_ACCOUNT_KEYS.INVENTORY_ADJUSTMENT_GAIN },
        { name: "Inventory Adjustment Gain" },
      ],
    },
    transaction
  );
};

export const createInventoryAdjustmentGainLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "inventory_gain_and_loss")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Inventory Adjustment Gain",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.INVENTORY_ADJUSTMENT_GAIN,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.CREDIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

export const getInventoryAdjustmentLossLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  return await ledgerAccountRepository.getLedgerAccountByFilter(
    {
      clientId,
      [Op.or]: [
        { key: DEFAULT_LEDGER_ACCOUNT_KEYS.INVENTORY_ADJUSTMENT_LOSS },
        { name: "Inventory Adjustment Loss" },
      ],
    },
    transaction
  );
};

export const createInventoryAdjustmentLossLedgerAccount = async (clientId: number, transaction?: Transaction) => {
  const subHeaderId = COA_SUB_HEADERS.find((e) => e.key === "inventory_gain_and_loss")?.id!;
  return await ledgerAccountRepository.createLedgerAccount(
    {
      name: "Inventory Adjustment Loss",
      clientId,
      key: DEFAULT_LEDGER_ACCOUNT_KEYS.INVENTORY_ADJUSTMENT_LOSS,
      subHeaderId,
      type: LEDGER_ACCOUNT_TYPES.DEBIT,
      openingBalance: 0,
      openingDate: new Date(),
    },
    transaction
  );
};

// export const updateLedgerAccount = async (id: number, data: any) => {
//   return ledgerAccountRepository.updateLedgerAccount(id, data);
// };

// export const deleteLedgerAccount = async (id: number) => {
//   return ledgerAccountRepository.deleteLedgerAccount(id);
// };
