import { Op, Transaction, WhereOptions } from "sequelize";
import * as models from "../models";
import { DELIVERY_STATUS, PACKAGING_LIST_STAGES, SALE_ORDER_PRODUCT_STAGES } from "../constants/tableTypes";
import { RETURN_STATUS } from "../models/return.model";
import { scoped } from "../utils/scoped";
import { sequelize } from "../config/database";
import { getPreviewSequenceNumber } from "../services/sequence.service";
import { GLOBAL_SCOPE_KEY, SEQUENCE_MODEL } from "../constants/sequenceTypes";
import { getOrInitConfig, previewDocumentCode } from "../services/documentNumbering.service";
import { DOCUMENT_NUMBERING_TYPE, SEQUENCE_RESET_FREQUENCY } from "../models/documentNumberingConfig.model";

// Create new LO
export const createPackagingList = async (data: any, transaction?: Transaction) => {
  return await scoped(models.PackagingList).create(data, { transaction });
};

// Get all PL (Pick Lists)
export const getAllPackagingLists = async (page: number, limit: number, clientId: number, filters: any = {}) => {
  const offset = (page - 1) * limit;

  const whereClause: any = {};

  // Copy explicit safe filters (avoid passing empty strings or special filter keys directly to WHERE)
  if (filters.salesOrderId) {
    whereClause.salesOrderId = Number(filters.salesOrderId);
  }

  // Add clientId filter if provided
  if (clientId) {
    whereClause.clientId = clientId;
  }

  if (filters.notInvoicedOnly === "true") {
    whereClause.stage = {
      [Op.ne]: PACKAGING_LIST_STAGES.INVOICED,
    };
  }

  if (filters.stage && filters.stage !== "all") {
    if (filters.stage === "inLoading") {
      whereClause.stage = {
        [Op.in]: [PACKAGING_LIST_STAGES.LOADING_ORDER, PACKAGING_LIST_STAGES.PARTIAL_LOADING_ORDER],
      };
    } else if (typeof filters.stage === "string" && filters.stage.includes(",")) {
      whereClause.stage = {
        [Op.in]: filters.stage.split(",").map((s: string) => s.trim()).filter(Boolean),
      };
    } else {
      whereClause.stage = filters.stage;
    }
  }

  if (filters.deliveryType && filters.deliveryType !== "all") {
    whereClause.deliveryType = filters.deliveryType;
  }

  if (filters.createdById) {
    whereClause.createdById = Number(filters.createdById);
  }

  if (filters.search && String(filters.search).trim()) {
    const searchTerm = String(filters.search).trim();
    const likePattern = `%${searchTerm}%`;

    const [matchingCustomers, matchingUsers, matchingClients, matchingAccounts]: [any[], any[], any[], any[]] = await Promise.all([
      scoped(models.Customer).findAll({
        attributes: ["id"],
        where: {
          name: { [Op.like]: likePattern },
        },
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

    const plOrConditions: any[] = [{ code: { [Op.like]: likePattern } }];
    if (matchingSoIds.length > 0) {
      plOrConditions.push({ salesOrderId: { [Op.in]: matchingSoIds } });
    }
    if (matchingCreatorAccountIds.length > 0) {
      plOrConditions.push({ createdById: { [Op.in]: matchingCreatorAccountIds } });
    }

    whereClause[Op.or] = plOrConditions;
  }

  if (filters.deliveryStatus) {
    if (filters.deliveryStatus === 'pending') {
      whereClause.deliveryType = { [Op.ne]: 'pickup' };
      whereClause.id = {
        [Op.in]: sequelize.literal(`(
          SELECT sop.packagingListId FROM sales_order_products sop
          JOIN sales_orders so ON sop.salesOrderId = so.id
          WHERE sop.packagingListId IS NOT NULL
          AND COALESCE(so.deliveryType, 'delivery') != 'pickup'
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
          SELECT sop.packagingListId FROM sales_order_products sop
          WHERE sop.packagingListId IS NOT NULL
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
              "(SELECT COALESCE(c.name, '') FROM sales_orders so LEFT JOIN customers c ON c.id = so.customerId WHERE so.id = `PackagingList`.salesOrderId LIMIT 1)"
            ),
            sortOrder,
          ],
          ["createdAt", "DESC"],
        ]
      : filters.sortBy === "createdBy"
        ? [
            [
              sequelize.literal(
                "(SELECT COALESCE(u.username, NULLIF(TRIM(CONCAT_WS(' ', cl.firstName, cl.lastName)), ''), a.email, '') FROM accounts a LEFT JOIN users u ON u.accountId = a.id LEFT JOIN clients cl ON cl.accountId = a.id WHERE a.id = `PackagingList`.createdById LIMIT 1)"
              ),
              sortOrder,
            ],
            ["createdAt", "DESC"],
          ]
        : [["createdAt", sortOrder]];

  const { rows: data, count: total } = await scoped(models.PackagingList).findAndCountAll({
    distinct: true,
    where: {
      ...whereClause,
    },
    include: [
      {
        model: models.SalesOrder,
        as: "salesOrder",
        include: [
          { model: models.Customer, as: "customer" },
          { model: models.Location, as: "soLocation" },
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
      { model: models.LoadingOrder, as: "loadingOrders", attributes: ["id", "code", "status"] },
      { association: "salesOrderInvoice", attributes: ["id", "invoiceCode"] },
      { association: "tradeServices" },
      {
        association: "salesOrderProducts",
        include: [
          { association: 'deliveryItems', include: [{ association: 'delivery' }] },
          {
            association: 'inventoryProduct',
            include: [
              { association: 'product' },
              { association: 'slab' }
            ]
          }
        ]
      },
      { association: 'shippingAddress' },
      {
        association: 'deliveryAddresses',
        required: false,
        separate: true,
        include: [
          { association: 'deliveryItems', include: [{ association: 'delivery' }] },
          {
            association: 'delivery',
            where: {
              status: {
                [Op.notIn]: [DELIVERY_STATUS.REJECTED]
              }
            },
            required: true
          }
        ]
      }
    ],
    limit,
    offset,
    order: orderClause,
  });

  return { data, total, page, limit };
};

// Get raw Packaging Lists with lightweight product fields for summary calculations
export const getPackagingListsForSummary = async (clientId: number) => {
  const whereClause: any = {};
  if (clientId) {
    whereClause.clientId = clientId;
  }

  return await scoped(models.PackagingList).findAll({
    where: whereClause,
    attributes: ["id", "stage", "deliveryType", "expDeliveryDate"],
    include: [
      {
        association: "salesOrderProducts",
        required: false,
        attributes: ["id", "picked", "stage", "salesOrderInvoiceId", "isSlabType", "plRemeasureLength", "plRemeasureWidth", "loRemeasureLength", "loRemeasureWidth", "receivingAreaSqFt"],
      },
    ],
  });
};

// Get all PL without pagination
export const getAllPackagingListsWithoutPagination = async (filters: WhereOptions) => {
  const loadingOrders = await scoped(models.PackagingList).findAll({
    where: filters,
    include: [
      {
        association: "salesOrder",
        include: [
          {
            association: 'customer'
          }
        ]
      },
      {
        association: "salesOrderProducts"
      },
      {
        association: "loadingOrders"
      },
      {
        association: "salesOrderInvoice"
      },
    ],
  });

  return loadingOrders;
};

// Get packaging list by Id
export const getPackagingListById = async (id: number) => {
  const packagingList = await models.PackagingList.findByPk(id, {
    include: [
      {
        association: "salesOrder",
        include: [
          { association: "createdBy", attributes: { exclude: ["password"] }, include: ["user"] },
          {
            association: "customer",
            include: [
              {
                association: "addresses"
              }
            ],
          },
          {
            association: "shippingAddress",
          },
          {
            association: "salesOrderProducts",
            attributes: ["id", "unitPrice"],
            include: [
              { association: 'deliveryItems', include: [{ association: 'delivery' }] },
              {
                association: "inventoryProduct",
                attributes: ["id", "landedUnitCost"],
                include: [
                  {
                    association: "product",
                    attributes: ["id", "isSlabType"],
                  },
                ],
              },
            ],
          },
          {
            association: "soLocation",
            attributes: ["id", "locationName", 'lat', 'long', 'address'],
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
                attributes: ["id", 'name', "isSlabType"],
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
                include: [
                  {
                    association: "product",
                  },
                ],
              },
            ],
          },
          {
            association: "loadingOrder",
            attributes: ["id", "code"],
          },
          {
            association: "packagingList",
            attributes: ["id", "code"],
          },
          {
            association: 'returnProducts',
            attributes: ['id'],
            required: false,
            include: [
              {
                association: 'return',
                attributes: ['id', 'status'],
                required: false,
                where: {
                  status: {
                    [Op.in]: [RETURN_STATUS.COMPLETE, RETURN_STATUS.INITIATED]
                  }
                }
              }
            ]
          },
          {
            association: 'swapHistories',
            attributes: ['id']
          }
        ],
      },
      {
        association: "loadingOrders",
        include: [
          {
            association: "salesOrderProducts"
          }
        ],
      },
      {
        association: "shippingAddress",
      },
      {
        association: "salesOrderInvoice",
      },
      {
        association: 'tradeServices',
        // attributes: ['id', 'total'],
        include: [
          {
            association: 'service',
            attributes: ['id', 'name', 'ledgerAccountId'],
          }
        ]
      }
    ],
  });

  return packagingList?.get({ plain: true });
};

// Get packaging list / loading order document for initiating a return
export const getDocForInitiateReturn = async (
  targetId: number,
  isLo: boolean = false
) => {
  const modelToQuery = isLo ? models.LoadingOrder : models.PackagingList;
  const includeConfig: any[] = [
    {
      association: "salesOrder",
      include: [
        {
          association: "customer",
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
    {
      association: "salesOrderProducts",
      include: [
        {
          association: "inventoryProduct",
          include: [
            {
              association: "product",
              attributes: ["id", "name", "isSlabType"],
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
              include: [
                {
                  association: "product",
                },
              ],
            },
          ],
        },
        {
          association: "loadingOrder",
          attributes: ["id", "code"],
        },
        {
          association: "packagingList",
          attributes: ["id", "code"],
        },
        {
          association: "returnProducts",
          attributes: ["id"],
          required: false,
          include: [
            {
              association: "return",
              attributes: ["id", "status"],
              required: false,
              where: {
                status: {
                  [Op.in]: [RETURN_STATUS.COMPLETE, RETURN_STATUS.INITIATED],
                },
              },
            },
          ],
        },
        {
          association: "swapHistories",
          attributes: ["id"],
        },
      ],
    },
    {
      association: "salesOrderInvoice",
    },
  ];

  if (!isLo) {
    includeConfig.push({
      association: "tradeServices",
      include: [
        {
          association: "service",
          attributes: ["id", "name", "ledgerAccountId"],
        },
      ],
    });
  }

  const doc = await modelToQuery.findByPk(targetId, {
    include: includeConfig,
  });

  return doc?.get({ plain: true });
};

// Get packaging list by Id
export const getPackagingListAsPerReturn = async (id: number, returnId: number, isLo: boolean = false) => {
  const modelToQuery = isLo ? models.LoadingOrder : models.PackagingList;
  const associationProducts = "salesOrderProducts";

  const includeConfig: any[] = [
    {
      association: "salesOrder",
      include: [
        {
          association: "customer",
          include: [
            {
              association: "addresses"
            }
          ],
        },
        {
          association: "shippingAddress",
        },
        {
          association: "salesOrderProducts",
          attributes: ["id", "unitPrice"],
          include: [
            { association: 'deliveryItems', include: [{ association: 'delivery' }] },
            {
              association: "inventoryProduct",
              attributes: ["id", "landedUnitCost", 'productId'],
              include: [
                {
                  association: "product",
                  attributes: ["id",],
                },
                {
                  association: "slab",
                  attributes: ["id", "receivingLength", "receivingWidth"]
                },
                {
                  association: "genericProduct",
                },
              ],
            },
          ],
        },
        {
          association: "soLocation",
          attributes: ["id", "locationName"],
        },
      ],
    },
    {
      association: associationProducts,
      include: [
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
          association: 'returnProducts',
          attributes: ['id', 'returnId'],
          where: { returnId },
          required: true
        }
      ],
    },
    {
      association: "salesOrderInvoice",
    },
  ];

  if (!isLo) {
    includeConfig.push({
      association: "loadingOrders",
      include: [
        {
          association: "salesOrderProducts"
        }
      ],
    });
    includeConfig.push({
      association: "shippingAddress",
    });
  }

  const result = await modelToQuery.findByPk(id, {
    include: includeConfig,
  });

  return result?.get({ plain: true });
};

// Get packaging list by Id
export const getPackagingListByIdSimple = async (id: number, transaction?: Transaction) => {
  return await models.PackagingList.findByPk(id, { transaction });
};

// Get packaging list by SO id
export const getPackagingListsBySalesOrderId = async (salesOrderId: number) => {
  return await scoped(models.PackagingList).findAll({
    where: { salesOrderId },
    include: [
      { model: models.SalesOrder, as: "salesOrder" },
      { model: models.PackagingListProduct, as: "packagingListProducts" },
    ],
  });
};

// Update Packaging List
export const updatePackagingList = async (id: number, data: any, transaction?: Transaction) => {
  const packagingList = await scoped(models.PackagingList).update(data, { where: { id }, transaction, individualHooks: true });
  return packagingList;
};

export const getPackagingListsBySalesOrderIdSimple = async (
  salesOrderId: number,
  transaction?: Transaction
) => {
  return await scoped(models.PackagingList).findAll({
    where: { salesOrderId },
    attributes: ["id", "stage"],
    transaction,
  });
};

export const cancelNonCanceledPackagingListsBySalesOrderId = async (
  salesOrderId: number,
  transaction?: Transaction
) => {
  return await scoped(models.PackagingList).update(
    { stage: PACKAGING_LIST_STAGES.CANCELED },
    {
      where: {
        salesOrderId,
        stage: { [Op.ne]: PACKAGING_LIST_STAGES.CANCELED },
      },
      transaction,
      individualHooks: true,
    }
  );
};

// Get latest PL number
export const getPlNumber = async (clientId: number, salesOrderId?: number) => {
  const currentYear = new Date().getFullYear();
  const config = await getOrInitConfig(clientId, DOCUMENT_NUMBERING_TYPE.PACKAGING_LIST);
  const scopeKey =
    config.sequenceReset === SEQUENCE_RESET_FREQUENCY.YEARLY
      ? String(currentYear)
      : GLOBAL_SCOPE_KEY;

  const clientPlNumber = await getPreviewSequenceNumber({
    clientId,
    modelName: SEQUENCE_MODEL.PACKAGING_LIST,
    scopeKey,
  });

  const code = await previewDocumentCode({
    clientId,
    documentType: DOCUMENT_NUMBERING_TYPE.PACKAGING_LIST,
    nextNumber: clientPlNumber,
  });

  if (salesOrderId) {
    const soPackagingListNumber = await getPreviewSequenceNumber({
      clientId,
      modelName: SEQUENCE_MODEL.SO_PACKAGING_LIST,
      scopeKey: String(salesOrderId),
    });

    return {
      clientPlNumber,
      code,
      soPackagingListNumber,
    };
  }

  return { clientPlNumber, code };
};
