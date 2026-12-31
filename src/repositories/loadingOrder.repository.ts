import { Op, Transaction } from "sequelize";
import * as models from "../models";
import { scoped } from "../utils/scoped";
import { PACKAGING_LIST_STAGES } from "../constants/tableTypes";
import { getPreviewSequenceNumber } from "../services/sequence.service";
import { GLOBAL_SCOPE_KEY, SEQUENCE_MODEL } from "../constants/sequenceTypes";
import { getOrInitConfig, previewDocumentCode } from "../services/documentNumbering.service";
import { DOCUMENT_NUMBERING_TYPE, SEQUENCE_RESET_FREQUENCY } from "../models/documentNumberingConfig.model";

// Create new LO
export const createLoadingOrder = async (data: any, transaction?: Transaction) => {
  return await scoped(models.LoadingOrder).create(data, { transaction });
};

// Get all LO with pagination, search & filters
export const getAllLoadingOrders = async (page: number = 1, limit: number = 20, clientId?: number, filters: any = {}) => {
  const offset = (page - 1) * limit;
  const whereClause: any = {};
  const andConditions: any[] = [];

  if (clientId) {
    whereClause.clientId = clientId;
  }

  if (filters.salesOrderId) {
    whereClause.salesOrderId = Number(filters.salesOrderId);
  }

  if (filters.packagingListId) {
    whereClause.packagingListId = Number(filters.packagingListId);
  }

  // Handle status / lifecycle tab filter: 'active', 'invoiced', 'pendingInvoice', 'canceled'
  if (filters.status && filters.status !== "all") {
    if (filters.status === "canceled") {
      whereClause.status = "canceled";
    } else if (filters.status === "active") {
      whereClause.status = { [Op.ne]: "canceled" };
    } else if (filters.status === "invoiced" || filters.status === "pendingInvoice") {
      whereClause.status = { [Op.ne]: "canceled" };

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

      if (filters.status === "invoiced") {
        const invoicedOr: any[] = [];
        if (invoicedLoIds.length > 0) invoicedOr.push({ id: { [Op.in]: invoicedLoIds } });
        if (invoicedPlIds.length > 0) invoicedOr.push({ packagingListId: { [Op.in]: invoicedPlIds } });

        if (invoicedOr.length === 0) {
          return { data: [], total: 0, page, limit };
        }
        andConditions.push({ [Op.or]: invoicedOr });
      } else {
        // pendingInvoice: neither directly invoiced nor linked to an invoiced pick list
        if (invoicedLoIds.length > 0) {
          andConditions.push({ id: { [Op.notIn]: invoicedLoIds } });
        }
        if (invoicedPlIds.length > 0) {
          andConditions.push({
            [Op.or]: [
              { packagingListId: { [Op.is]: null } },
              { packagingListId: { [Op.notIn]: invoicedPlIds } },
            ],
          });
        }
      }
    }
  }

  if (filters.deliveryType && filters.deliveryType !== "all") {
    const matchingPls: any[] = await scoped(models.PackagingList).findAll({
      attributes: ["id"],
      where: { deliveryType: filters.deliveryType },
      raw: true,
    });
    const plIds = matchingPls.map((pl: any) => pl.id);
    if (plIds.length === 0) {
      return { data: [], total: 0, page, limit };
    }
    andConditions.push({ packagingListId: { [Op.in]: plIds } });
  }

  if (filters.search && String(filters.search).trim()) {
    const searchTerm = String(filters.search).trim();
    const likePattern = `%${searchTerm}%`;

    const [matchingCustomers, matchingPls] = await Promise.all([
      scoped(models.Customer).findAll({
        attributes: ["id"],
        where: { name: { [Op.like]: likePattern } },
        raw: true,
      }),
      scoped(models.PackagingList).findAll({
        attributes: ["id"],
        where: { code: { [Op.like]: likePattern } },
        raw: true,
      }),
    ]);

    const customerIds = matchingCustomers.map((c: any) => c.id);
    const matchingPlIds = matchingPls.map((pl: any) => pl.id);

    const soOrConditions: any[] = [{ code: { [Op.like]: likePattern } }];
    if (customerIds.length > 0) {
      soOrConditions.push({ customerId: { [Op.in]: customerIds } });
    }

    const matchingSalesOrders: any[] = await scoped(models.SalesOrder).findAll({
      attributes: ["id"],
      where: { [Op.or]: soOrConditions },
      raw: true,
    });
    const matchingSoIds = matchingSalesOrders.map((so: any) => so.id);

    const loOrConditions: any[] = [{ code: { [Op.like]: likePattern } }];
    if (matchingSoIds.length > 0) {
      loOrConditions.push({ salesOrderId: { [Op.in]: matchingSoIds } });
    }
    if (matchingPlIds.length > 0) {
      loOrConditions.push({ packagingListId: { [Op.in]: matchingPlIds } });
    }

    andConditions.push({ [Op.or]: loOrConditions });
  }

  if (andConditions.length > 0) {
    whereClause[Op.and] = andConditions;
  }

  const { rows: data, count: total } = await scoped(models.LoadingOrder).findAndCountAll({
    distinct: true,
    where: whereClause,
    include: [
      {
        model: models.SalesOrder,
        as: "salesOrder",
        include: [
          { model: models.Customer, as: "customer" },
          { model: models.Location, as: "soLocation" },
          { association: "shippingAddress" },
        ],
      },
      {
        model: models.PackagingList,
        as: "packagingList",
        include: [
          { association: "shippingAddress" },
          { association: "salesOrderInvoice", attributes: ["id", "invoiceCode"] },
        ],
      },
      {
        association: "createdBy",
        attributes: ["id", "email"],
        include: [
          { association: "user", attributes: ["id", "username", "phone"] },
          { association: "client", attributes: ["id", "firstName", "lastName", "phone"] },
        ],
      },
      {
        association: "salesOrderInvoice",
        attributes: ["id", "invoiceCode"],
      },
      {
        association: "tradeServices",
      },
      {
        association: "salesOrderProducts",
        required: false,
        include: [
          { association: "deliveryItems", include: [{ association: "delivery" }] },
          {
            association: "inventoryProduct",
            include: [
              { association: "product", attributes: ["id", "name", "isSlabType"] },
              { association: "slab" },
            ],
          },
        ],
      },
    ],
    limit,
    offset,
    order: [["createdAt", "DESC"]],
  });

  return { data, total, page, limit };
};

// Get lightweight Loading Orders for KPI summary aggregation
export const getLoadingOrdersForSummary = async (clientId?: number) => {
  const whereClause: any = {};
  if (clientId) {
    whereClause.clientId = clientId;
  }

  return await scoped(models.LoadingOrder).findAll({
    where: whereClause,
    attributes: ["id", "status", "packagingListId", "salesOrderId"],
    include: [
      { association: "salesOrderInvoice", attributes: ["id"] },
      {
        association: "packagingList",
        attributes: ["id", "stage", "deliveryType", "expDeliveryDate"],
        include: [{ association: "salesOrderInvoice", attributes: ["id"] }],
      },
      {
        association: "salesOrder",
        attributes: ["id", "expDeliveryDate"],
      },
      {
        association: "salesOrderProducts",
        required: false,
        attributes: [
          "id",
          "picked",
          "isSlabType",
          "stage",
          "salesOrderInvoiceId",
          "loRemeasureLength",
          "loRemeasureWidth",
          "plRemeasureLength",
          "plRemeasureWidth",
          "receivingAreaSqFt",
        ],
        include: [
          {
            association: "deliveryItems",
            required: false,
            attributes: ["id"],
            include: [{ association: "delivery", attributes: ["id", "status"] }],
          },
        ],
      },
    ],
  });
};

// Get loading order by Id
export const getLoadingOrderById = async (id: number) => {
  return (
    await models.LoadingOrder.findByPk(id, {
      include: [
        {
          association: "salesOrder",
          include: [
            { association: "createdBy", attributes: { exclude: ["password"] }, include: ["user"] },
            {
              association: "customer",
              attributes: ["id", "name", "salesTaxId", "salesTax"],
              include: [
                {
                  association: "addresses",
                },
              ],
            },
            {
              association: "shippingAddress",
            },
            {
              association: "soLocation",
              attributes: ["id", "locationName", "lat", "long", "address"],
            },
          ]
        },
        {
          association: "packagingList",
          include: [
            {
              association: "shippingAddress",
            },
            {
              association: "salesOrder",
              include: [
                {
                  association: "customer",
                  attributes: ["id", "name", "salesTaxId", "salesTax"],
                  include: [
                    {
                      association: "addresses",
                    },
                  ],
                },
                {
                  association: "shippingAddress",
                },
                {
                  association: "soLocation",
                  attributes: ["id", "locationName", "lat", "long", "address"],
                },
              ],
            },
          ],
        },
        {
          association: "salesOrderProducts",
          required: false,
          include: [
            { association: 'deliveryItems', include: [{ association: 'delivery' }] },
            {
              association: "inventoryProduct",

              include: [
                {
                  association: "product",
                },
                {
                  association: "bin",
                  attributes: ["id", "name"],
                },
                {
                  association: "slab",

                },
                {
                  association: "genericProduct",
                },

              ],
            },
            {
              association: "swapHistories",
              attributes: ['id']
            },
          ],
        },
        {
          association: 'tradeServices',
          include: [
            {
              association: 'service',
              attributes: ['id', 'name', 'ledgerAccountId'],
            }
          ]
        },
      ],
    })
  )?.get({ plain: true });
};

// Get loading order by Id
export const getLoadingOrderByIdSimple = async (id: number, transaction?: Transaction) => {
  return await models.LoadingOrder.findByPk(id, { transaction });
};

// Get loading order by SO id
export const getLoadingOrdersBySalesOrderId = async (salesOrderId: number) => {
  return await scoped(models.LoadingOrder).findAll({
    where: { salesOrderId },
    include: [
      { model: models.SalesOrder, as: "salesOrder" },
    ],
  });
};

// Update Packaging List
export const updateLoadingOrder = async (id: number, data: any, transaction?: Transaction) => {
  const loadingOrder = await models.LoadingOrder.findByPk(id, { transaction });
  if (!loadingOrder) return null;

  await loadingOrder.update(data, { transaction });
  return loadingOrder;
};

// Get latest LO number
export const getPlNumber = async (clientId: number, salesOrderId?: number) => {
  const currentYear = new Date().getFullYear();
  const config = await getOrInitConfig(clientId, DOCUMENT_NUMBERING_TYPE.LOADING_ORDER);
  const scopeKey =
    config.sequenceReset === SEQUENCE_RESET_FREQUENCY.YEARLY
      ? String(currentYear)
      : GLOBAL_SCOPE_KEY;

  const clientLoNumber = await getPreviewSequenceNumber({
    clientId,
    modelName: SEQUENCE_MODEL.LOADING_ORDER,
    scopeKey,
  });

  const code = await previewDocumentCode({
    clientId,
    documentType: DOCUMENT_NUMBERING_TYPE.LOADING_ORDER,
    nextNumber: clientLoNumber,
  });

  if (salesOrderId) {
    const soLoadingOrderNumber = await getPreviewSequenceNumber({
      clientId,
      modelName: SEQUENCE_MODEL.SO_LOADING_ORDER,
      scopeKey: String(salesOrderId),
    });

    return {
      clientLoNumber,
      code,
      soLoadingOrderNumber,
    };
  }

  return { clientLoNumber, code };
};

export const updateLoadingOrderByPackagingListId = async (
  packagingListId: number,
  data: any,
  transaction?: Transaction
) => {
  return await scoped(models.LoadingOrder).update(data, {
    where: { packagingListId },
    transaction,
    individualHooks: true
  });
};

export const getLoadingOrdersBySalesOrderIdSimple = async (
  salesOrderId: number,
  transaction?: Transaction
) => {
  return await scoped(models.LoadingOrder).findAll({
    where: { salesOrderId },
    attributes: ["id", "status"],
    transaction,
  });
};

export const cancelNonCanceledLoadingOrdersBySalesOrderId = async (
  salesOrderId: number,
  transaction?: Transaction
) => {
  return await scoped(models.LoadingOrder).update(
    { status: "canceled" },
    {
      where: {
        salesOrderId,
        status: { [Op.ne]: "canceled" },
      },
      transaction,
      individualHooks: true,
    }
  );
};

export const getAllLoadingOrdersForDelivery = async (page: number, limit: number, clientId: number, filters: any = {}) => {
  const offset = (page - 1) * limit;
  const { sequelize } = require('../config/database');
  const { Op } = require('sequelize');
  const whereClause: any = {};
  if (clientId) whereClause.clientId = clientId;

  if (filters.createdById) {
    whereClause.createdById = Number(filters.createdById);
  }

  if (filters.search && String(filters.search).trim()) {
    const searchTerm = String(filters.search).trim();
    const likePattern = `%${searchTerm}%`;

    const [matchingCustomers, matchingPls, matchingUsers, matchingClients, matchingAccounts]: [any[], any[], any[], any[], any[]] = await Promise.all([
      scoped(models.Customer).findAll({
        attributes: ["id"],
        where: { name: { [Op.like]: likePattern } },
        raw: true,
      }),
      scoped(models.PackagingList).findAll({
        attributes: ["id"],
        where: { code: { [Op.like]: likePattern } },
        raw: true,
      }),
      scoped(models.User).findAll({
        attributes: ["accountId"],
        where: {
          [Op.or]: [
            { username: { [Op.like]: likePattern } },
            { userid: { [Op.like]: likePattern } },
          ],
        },
        raw: true,
      }),
      scoped(models.Client).findAll({
        attributes: ["accountId"],
        where: {
          ...(clientId ? { id: clientId } : {}),
          [Op.or]: [
            { firstName: { [Op.like]: likePattern } },
            { lastName: { [Op.like]: likePattern } },
          ],
        },
        raw: true,
      }),
      scoped(models.Account).findAll({
        attributes: ["id"],
        where: {
          email: { [Op.like]: likePattern },
        },
        raw: true,
      }),
    ]);

    const customerIds = matchingCustomers.map((c: any) => c.id);
    const matchingPlIds = matchingPls.map((pl: any) => pl.id);
    const matchingCreatorAccountIds = Array.from(
      new Set([
        ...matchingUsers.map((u: any) => u.accountId),
        ...matchingClients.map((cl: any) => cl.accountId),
        ...matchingAccounts.map((a: any) => a.id),
      ].filter(Boolean))
    );

    const soOrConditions: any[] = [{ code: { [Op.like]: likePattern } }];
    if (customerIds.length > 0) {
      soOrConditions.push({ customerId: { [Op.in]: customerIds } });
    }

    const matchingSalesOrders: any[] = await scoped(models.SalesOrder).findAll({
      attributes: ["id"],
      where: { [Op.or]: soOrConditions },
      raw: true,
    });
    const matchingSoIds = matchingSalesOrders.map((so: any) => so.id);

    const loOrConditions: any[] = [{ code: { [Op.like]: likePattern } }];
    if (matchingSoIds.length > 0) {
      loOrConditions.push({ salesOrderId: { [Op.in]: matchingSoIds } });
    }
    if (matchingPlIds.length > 0) {
      loOrConditions.push({ packagingListId: { [Op.in]: matchingPlIds } });
    }
    if (matchingCreatorAccountIds.length > 0) {
      loOrConditions.push({ createdById: { [Op.in]: matchingCreatorAccountIds } });
    }

    whereClause[Op.or] = loOrConditions;
  }

  if (filters?.deliveryStatus) {
    if (filters.deliveryStatus === 'pending') {
      whereClause.id = {
        [Op.in]: sequelize.literal(`(
          SELECT sop.loadingOrderId FROM sales_order_products sop
          JOIN sales_orders so ON sop.salesOrderId = so.id
          LEFT JOIN packaging_lists pl ON sop.packagingListId = pl.id
          WHERE sop.loadingOrderId IS NOT NULL
          AND COALESCE(so.deliveryType, 'delivery') != 'pickup'
          AND COALESCE(pl.deliveryType, 'delivery') != 'pickup'
          AND sop.id NOT IN (
            SELECT di.salesOrderProductId FROM delivery_items di
            JOIN deliveries d ON di.deliveryId = d.id
            WHERE d.status IN ('pending', 'approved', 'started', 'completed')
          )
        )`)
      };
    } else if (filters.deliveryStatus === 'assigned') {
      whereClause.id = {
        [Op.in]: sequelize.literal(`(
          SELECT sop.loadingOrderId FROM sales_order_products sop
          WHERE sop.loadingOrderId IS NOT NULL
          AND sop.id IN (
            SELECT di.salesOrderProductId FROM delivery_items di
            JOIN deliveries d ON di.deliveryId = d.id
            WHERE d.status IN ('pending', 'approved', 'started', 'completed')
          )
        )`)
      };
    }
  }

  const sortOrder = String(filters.sortOrder || "DESC").toUpperCase() === "ASC" ? "ASC" : "DESC";
  const orderClause: any[] =
    filters.sortBy === "customerName"
      ? [
          [
            sequelize.literal(
              "(SELECT COALESCE(c.name, '') FROM sales_orders so LEFT JOIN customers c ON c.id = so.customerId WHERE so.id = `LoadingOrder`.salesOrderId LIMIT 1)"
            ),
            sortOrder,
          ],
          ["createdAt", "DESC"],
        ]
      : filters.sortBy === "createdBy"
        ? [
            [
              sequelize.literal(
                "(SELECT COALESCE(u.username, NULLIF(TRIM(CONCAT_WS(' ', cl.firstName, cl.lastName)), ''), a.email, '') FROM accounts a LEFT JOIN users u ON u.accountId = a.id LEFT JOIN clients cl ON cl.accountId = a.id WHERE a.id = `LoadingOrder`.createdById LIMIT 1)"
              ),
              sortOrder,
            ],
            ["createdAt", "DESC"],
          ]
        : [["createdAt", sortOrder]];

  const { rows: data, count: total } = await scoped(models.LoadingOrder).findAndCountAll({
    distinct: true,
    where: whereClause,
    include: [
      {
        model: models.SalesOrder,
        as: 'salesOrder',
        include: [
          { model: models.Customer, as: 'customer' },
          { model: models.Location, as: 'soLocation' },
        ],
      },
      {
        association: 'createdBy',
        attributes: ['id', 'email'],
        include: [
          { association: 'user', attributes: ['id', 'username', 'phone'] },
          { association: 'client', attributes: ['id', 'firstName', 'lastName', 'phone'] },
        ],
      },
      { model: models.PackagingList, as: 'packagingList', include: [{ association: 'shippingAddress' }] },
      {
        association: 'salesOrderProducts',
        required: false,
        include: [
          { association: 'deliveryItems', include: [{ association: 'delivery' }] },
          { association: 'inventoryProduct', include: [{ association: 'product', attributes: ['id', 'name', 'isSlabType'] }, { association: 'slab' }] },
        ],
      }
    ],
    limit,
    offset,
    order: orderClause,
  });

  return {
    data,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit)
  };
};
