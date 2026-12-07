import { Op, Transaction } from "sequelize";
import { LoadingOrder, PackagingList, Return, ReturnProduct, SalesOrderInvoice, SalesOrderProduct } from "../models";
import { RETURN_STATUS } from "../models/return.model";
import { scoped } from "../utils/scoped";

export const createReturn = async (data: any, transaction: Transaction) => {
    return await scoped(Return).create(data, { transaction, hooks: true });
};

export const createReturnProducts = async (data: any[], transaction: Transaction) => {
    return await scoped(ReturnProduct).bulkCreate(data, { transaction, individualHooks: true });
};

export const getInvoiceWithProducts = async (invoiceId: number, transaction: Transaction) => {
    return await scoped(SalesOrderInvoice).findOne({
        where: { id: invoiceId },
        include: [
            {
                model: PackagingList,
                as: "packagingList",
                include: [
                    {
                        model: SalesOrderProduct,
                        as: "salesOrderProducts",
                    },
                ],
            },
            {
                model: LoadingOrder,
                as: "loadingOrder",
                include: [
                    {
                        model: SalesOrderProduct,
                        as: "salesOrderProducts",
                    },
                ],
            },
        ],
        transaction,
    });
};

export const updateReturn = async (id: number, data: any, transaction: Transaction) => {
    return await scoped(Return).update(data, {
        where: { id },
        transaction,
        individualHooks: true
    });
};

export const getReturnWithProducts = async (returnId: number, transaction?: Transaction) => {
    return await scoped(Return).findOne({
        where: { id: returnId },
        transaction,
        include: [
            {
                association: 'returnProducts',
                include: [
                    {
                        association: 'salesOrderProduct',
                        include: [
                            {
                                association: 'inventoryProduct',
                                include: [
                                    {
                                        association: 'slab'
                                    }
                                ]
                            }
                        ]
                    }
                ]
            },
            {
                association: 'soInvoice',
                include: [
                    {
                        association: 'packagingList',
                        include: [
                            {
                                association: 'loadingOrders'
                            },
                            {
                                association: 'salesOrder',
                                include: [
                                    {
                                        association: 'customer'
                                    }
                                ]
                            }
                        ]
                    },
                    {
                        association: 'loadingOrder',
                        include: [
                            {
                                association: 'salesOrder',
                                include: [
                                    {
                                        association: 'customer'
                                    }
                                ]
                            }
                        ]
                    }
                ]
            },
            {
                association: 'creditDebitNote',
            }
        ]
    });
};

export const checkExistingActiveReturns = async (salesOrderProductId: number) => {
    return await scoped(ReturnProduct).findOne({
        where: {
            salesOrderProductId
        },
        include: [
            {
                association: 'return',
                required: true,
                where: {
                    status: {
                        [Op.ne]: RETURN_STATUS.CANCELLED
                    }
                }
            }
        ]
    });
};

export const getReturnById = async (returnId: number, transaction?: Transaction) => {
    return await Return.findByPk(returnId, { transaction });
};

export const getAllReturnsPaginated = async (page: number, limit: number, clientId: number, filter?: any, search?: string) => {
    const offset = (page - 1) * limit;
    const whereClause = { ...filter };

    if (search) {
        whereClause[Op.or] = [
            { code: { [Op.like]: `%${search}%` } },
            { "$soInvoice.customer.name$": { [Op.like]: `%${search}%` } }
        ];
    }

    return await scoped(Return).findAndCountAll({
        where: whereClause,
        include: [
            {
                association: 'soInvoice',
                where: { clientId },
                include: [
                    {
                        association: 'packagingList',
                        attributes: ['id', 'code'],
                        include: [
                            {
                                association: 'loadingOrders',
                                attributes: ['id', 'code'],
                            }
                        ]
                    },
                    {
                        association: 'loadingOrder',
                        attributes: ['id', 'code'],
                    },
                    {
                        association: "customer",
                        attributes: ["id", "name", "primaryPhoneNumber", "secondaryPhoneNumber"],
                        include: [
                            {
                                association: "addresses",
                                attributes: ['address', 'addressType'],
                            },
                        ],
                    },
                ]
            },
            {
                association: 'returnProducts',
                include: [
                    {
                        association: 'salesOrderProduct',
                        attributes: ['id'],
                        include: [
                            {
                                association: "inventoryProduct",
                                attributes: ['id', 'combinedNumber'],
                                include: [
                                    {
                                        association: 'slab',
                                        attributes: ['id']
                                    }
                                ]
                            }

                        ]
                    },
                ]
            }
        ],
        offset,
        limit,
        order: [['createdAt', 'DESC']],
    });
};

export const deleteReturnProductsByReturnId = async (returnId: number, transaction: Transaction) => {
    return await scoped(ReturnProduct).destroy({ where: { returnId }, transaction, individualHooks: true });
}; 