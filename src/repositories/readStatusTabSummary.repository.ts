import { Op, Sequelize } from "sequelize";
import { sequelize } from "../config/database";
import * as models from "../models";
import { scoped } from "../utils/scoped";
import { ReadEntityType, READ_ENTITY_TYPE } from "../constants/readStatus";
import {
  CUSTOMER_STATUS,
  CUSTOMER_TYPE,
  PACKAGING_LIST_STAGES,
  PO_STATUS,
  SALES_ORDER_STATUS,
  STOCK_TRANSFER_STATUS,
  VENDOR_TYPES,
} from "../constants/tableTypes";
import { RETURN_STATUS } from "../models/return.model";

const buildUnreadNotExists = (
  modelAlias: string,
  clientId: number,
  accountId: number,
  entityType: ReadEntityType
) =>
  Sequelize.literal(
    `NOT EXISTS (SELECT 1 FROM user_read_status urs WHERE urs.clientId = ${Number(
      clientId
    )} AND urs.accountId = ${Number(
      accountId
    )} AND urs.entityType = ${sequelize.escape(
      entityType
    )} AND urs.entityId = \`${modelAlias}\`.\`id\`)`
  );

const findDistinctUnreadFieldValues = async (
  model: any,
  field: string,
  clientId: number,
  accountId: number,
  entityType: ReadEntityType,
  extraWhere: Record<string, any> = {}
): Promise<any[]> => {
  const rows: Array<{ val: any }> = await scoped(model).findAll({
    attributes: [
      [Sequelize.fn("DISTINCT", Sequelize.col(`${model.name}.${field}`)), "val"],
    ],
    where: {
      ...extraWhere,
      [Op.and]: [buildUnreadNotExists(model.name, clientId, accountId, entityType)],
    },
    raw: true,
  });

  return rows.map((r) => r.val);
};

const hasAnyUnread = async (
  model: any,
  clientId: number,
  accountId: number,
  entityType: ReadEntityType,
  options: {
    where?: Record<string, any>;
    andConditions?: any[];
    include?: any[];
    group?: string[];
    having?: any;
    subQuery?: boolean;
  } = {}
): Promise<boolean> => {
  const andConditions = [
    ...(options.andConditions || []),
    buildUnreadNotExists(model.name, clientId, accountId, entityType),
  ];

  const row = await scoped(model).findOne({
    attributes: ["id"],
    where: {
      ...(options.where || {}),
      [Op.and]: andConditions,
    },
    include: options.include,
    group: options.group,
    having: options.having,
    subQuery: options.subQuery,
    raw: true,
  });

  return Boolean(row);
};

export const getPurchaseOrderTabUnread = async (
  clientId: number,
  accountId: number
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.PURCHASE_ORDER;

  const [distinctStatuses, hasInTransit, hasPaymentPending] = await Promise.all([
    findDistinctUnreadFieldValues(
      models.PurchaseOrder,
      "status",
      clientId,
      accountId,
      entityType
    ),
    hasAnyUnread(models.PurchaseOrder, clientId, accountId, entityType, {
      include: [
        {
          model: models.SIPL,
          as: "sipls",
          where: { inventoryReceived: false },
          required: true,
          attributes: [],
        },
      ],
    }),
    hasAnyUnread(models.PurchaseOrder, clientId, accountId, entityType, {
      include: [
        {
          model: models.SIPL,
          as: "sipls",
          attributes: [],
          include: [
            {
              model: models.SIPLProduct,
              as: "siplProducts",
              attributes: [],
            },
            {
              model: models.PaymentBill,
              as: "paymentBills",
              attributes: [],
            },
          ],
        },
      ],
      group: ["PurchaseOrder.id"],
      having: Sequelize.literal(
        "COALESCE(SUM(`sipls->siplProducts`.`quantity` * `sipls->siplProducts`.`unitPrice`), 0) > COALESCE(SUM(`sipls->paymentBills`.`amount`), 0)"
      ),
      subQuery: false,
    }),
  ]);

  const statusSet = new Set(distinctStatuses.map((s) => String(s).toLowerCase()));

  return {
    "": statusSet.size > 0,
    OPEN: statusSet.has(PO_STATUS.OPEN),
    IN_TRANSIT: hasInTransit,
    PAYMENT_PENDING: hasPaymentPending,
    CANCELLED: statusSet.has(PO_STATUS.CANCELED),
    CLOSE: statusSet.has(PO_STATUS.CLOSED),
  };
};

export const getSalesOrderTabUnread = async (
  clientId: number,
  accountId: number
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.SALES_ORDER;

  const [distinctStatuses, hasPackagingList, hasLoadingOrder] = await Promise.all([
    findDistinctUnreadFieldValues(
      models.SalesOrder,
      "status",
      clientId,
      accountId,
      entityType
    ),
    hasAnyUnread(models.SalesOrder, clientId, accountId, entityType, {
      andConditions: [
        Sequelize.literal(
          "EXISTS (SELECT 1 FROM packaging_lists pl WHERE pl.salesOrderId = `SalesOrder`.`id`)"
        ),
      ],
    }),
    hasAnyUnread(models.SalesOrder, clientId, accountId, entityType, {
      andConditions: [
        Sequelize.literal(
          "EXISTS (SELECT 1 FROM packaging_lists pl INNER JOIN loading_orders lo ON lo.packagingListId = pl.id WHERE pl.salesOrderId = `SalesOrder`.`id`)"
        ),
      ],
    }),
  ]);

  const statusSet = new Set(distinctStatuses.map((s) => String(s).toLowerCase()));
  const anyUnread = statusSet.size > 0;

  return {
    "": anyUnread,
    DRAFT: statusSet.has(SALES_ORDER_STATUS.DRAFT),
    LOADING_ORDER: hasLoadingOrder,
    PACKAGING_LIST: hasPackagingList,
    PENDING_PAYMENT: anyUnread,
    OPEN: statusSet.has(SALES_ORDER_STATUS.OPEN),
    CLOSED: statusSet.has(SALES_ORDER_STATUS.CLOSED),
    CANCELLED: statusSet.has(SALES_ORDER_STATUS.CANCELLED),
  };
};

export const getStockTransferTabUnread = async (
  clientId: number,
  accountId: number,
  locationId?: number,
  locationScope?: "location" | "company"
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.STOCK_TRANSFER;
  const restrictedLocationId =
    locationScope !== "company" && locationId ? Number(locationId) : undefined;
  const activeLocId = locationId ? Number(locationId) : restrictedLocationId;

  const baseAnd: any[] = [];
  if (restrictedLocationId) {
    baseAnd.push({
      [Op.or]: [
        { fromLocationId: restrictedLocationId },
        { toLocationId: restrictedLocationId },
      ],
    });
  }

  const [hasAll, hasOutgoing, hasIncoming, hasDrafts] = await Promise.all([
    hasAnyUnread(models.StockTransfer, clientId, accountId, entityType, {
      andConditions: baseAnd,
    }),
    activeLocId
      ? hasAnyUnread(models.StockTransfer, clientId, accountId, entityType, {
          andConditions: [...baseAnd, { fromLocationId: activeLocId }],
        })
      : Promise.resolve(false),
    activeLocId
      ? hasAnyUnread(models.StockTransfer, clientId, accountId, entityType, {
          andConditions: [...baseAnd, { toLocationId: activeLocId }],
        })
      : Promise.resolve(false),
    hasAnyUnread(models.StockTransfer, clientId, accountId, entityType, {
      where: { status: STOCK_TRANSFER_STATUS.DRAFT },
      andConditions: baseAnd,
    }),
  ]);

  return {
    all: hasAll,
    outgoing: hasOutgoing,
    incoming: hasIncoming,
    drafts: hasDrafts,
  };
};

export const getReturnTabUnread = async (
  clientId: number,
  accountId: number
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.RETURN;
  const distinctStatuses = await findDistinctUnreadFieldValues(
    models.Return,
    "status",
    clientId,
    accountId,
    entityType
  );
  const statusSet = new Set(distinctStatuses.map((s) => String(s).toLowerCase()));

  return {
    all: false, // "All Invoices" tab displays invoices to initiate returns, not Return records
    initiated: statusSet.has(RETURN_STATUS.INITIATED),
    complete: statusSet.has(RETURN_STATUS.COMPLETE),
    canceled: statusSet.has(RETURN_STATUS.CANCELLED),
  };
};

export const getPackagingListTabUnread = async (
  clientId: number,
  accountId: number
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.PACKAGING_LIST;
  const distinctStages = await findDistinctUnreadFieldValues(
    models.PackagingList,
    "stage",
    clientId,
    accountId,
    entityType
  );
  const stageSet = new Set(distinctStages.map((s) => String(s)));

  return {
    all: stageSet.size > 0,
    initiated: stageSet.has(PACKAGING_LIST_STAGES.INITIATED),
    inLoading:
      stageSet.has(PACKAGING_LIST_STAGES.LOADING_ORDER) ||
      stageSet.has(PACKAGING_LIST_STAGES.PARTIAL_LOADING_ORDER),
    invoiced: stageSet.has(PACKAGING_LIST_STAGES.INVOICED),
    canceled: stageSet.has(PACKAGING_LIST_STAGES.CANCELED),
  };
};

export const getLoadingOrderTabUnread = async (
  clientId: number,
  accountId: number
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.LOADING_ORDER;

  const [directInvoices, invoicedPls] = await Promise.all([
    scoped(models.SalesOrderInvoice).findAll({
      attributes: ["loadingOrderId"],
      where: { loadingOrderId: { [Op.ne]: null } },
      raw: true,
    }),
    scoped(models.PackagingList).findAll({
      attributes: ["id"],
      where: { stage: PACKAGING_LIST_STAGES.INVOICED },
      raw: true,
    }),
  ]);

  const invoicedLoIds = directInvoices
    .map((inv: any) => inv.loadingOrderId)
    .filter((id: any) => id != null);
  const invoicedPlIds = invoicedPls.map((pl: any) => pl.id);

  const invoicedOr: any[] = [];
  if (invoicedLoIds.length > 0) invoicedOr.push({ id: { [Op.in]: invoicedLoIds } });
  if (invoicedPlIds.length > 0) invoicedOr.push({ packagingListId: { [Op.in]: invoicedPlIds } });

  const pendingAnd: any[] = [];
  if (invoicedLoIds.length > 0) {
    pendingAnd.push({ id: { [Op.notIn]: invoicedLoIds } });
  }
  if (invoicedPlIds.length > 0) {
    pendingAnd.push({
      [Op.or]: [
        { packagingListId: { [Op.is]: null } },
        { packagingListId: { [Op.notIn]: invoicedPlIds } },
      ],
    });
  }

  const [hasCanceled, hasInvoiced, hasPendingInvoice] = await Promise.all([
    hasAnyUnread(models.LoadingOrder, clientId, accountId, entityType, {
      where: { status: "canceled" },
    }),
    invoicedOr.length > 0
      ? hasAnyUnread(models.LoadingOrder, clientId, accountId, entityType, {
          where: { status: { [Op.ne]: "canceled" } },
          andConditions: [{ [Op.or]: invoicedOr }],
        })
      : Promise.resolve(false),
    hasAnyUnread(models.LoadingOrder, clientId, accountId, entityType, {
      where: { status: { [Op.ne]: "canceled" } },
      andConditions: pendingAnd,
    }),
  ]);

  return {
    all: hasCanceled || hasInvoiced || hasPendingInvoice,
    pendingInvoice: hasPendingInvoice,
    invoiced: hasInvoiced,
    canceled: hasCanceled,
  };
};

export const getSiplTabUnread = async (
  clientId: number,
  accountId: number
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.SIPL;
  const distinctFlags = await findDistinctUnreadFieldValues(
    models.SIPL,
    "receivingInfoSubmitted",
    clientId,
    accountId,
    entityType
  );

  const hasSubmitted = distinctFlags.some((v) => v === true || v === 1);
  const hasPending = distinctFlags.some((v) => v === false || v === 0 || v === null);

  return {
    all: hasSubmitted || hasPending,
    pending: hasPending,
    submitted: hasSubmitted,
  };
};

export const getProductTabUnread = async (
  clientId: number,
  accountId: number
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.PRODUCT;
  const distinctStatuses = await findDistinctUnreadFieldValues(
    models.Product,
    "status",
    clientId,
    accountId,
    entityType
  );
  const statusSet = new Set(distinctStatuses.map((s) => String(s).toLowerCase()));

  return {
    "": statusSet.size > 0,
    active: statusSet.has("active"),
    inActive: statusSet.has("inactive"),
  };
};

export const getCustomerTabUnread = async (
  clientId: number,
  accountId: number,
  scope?: string
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.CUSTOMER;
  const customerType =
    scope === "fabricator" ? CUSTOMER_TYPE.FABRICATOR : CUSTOMER_TYPE.CUSTOMER;

  const distinctStatuses = await findDistinctUnreadFieldValues(
    models.Customer,
    "status",
    clientId,
    accountId,
    entityType,
    { type: customerType }
  );
  const statusSet = new Set(distinctStatuses.map((s) => String(s).toLowerCase()));

  return {
    "": statusSet.size > 0,
    active: statusSet.has(CUSTOMER_STATUS.ACTIVE),
    inActive: statusSet.has(CUSTOMER_STATUS.INACTIVE),
  };
};

export const getVendorTabUnread = async (
  clientId: number,
  accountId: number,
  scope?: string
): Promise<Record<string, boolean>> => {
  const entityType = READ_ENTITY_TYPE.VENDOR;
  const extraWhere: Record<string, any> = {};
  if (scope === "supplier") {
    extraWhere.type = VENDOR_TYPES.SUPPLIER;
  }

  const distinctStatuses = await findDistinctUnreadFieldValues(
    models.Vendor,
    "status",
    clientId,
    accountId,
    entityType,
    extraWhere
  );
  const statusSet = new Set(distinctStatuses.map((s) => String(s).toLowerCase()));

  return {
    "": statusSet.size > 0,
    active: statusSet.has("active"),
    inActive: statusSet.has("inactive"),
  };
};
