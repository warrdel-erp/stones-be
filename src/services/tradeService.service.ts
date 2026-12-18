import { SALES_TAX, UNITS_OF_MEASUREMENT } from "../constants";
import * as tradeServiceRepository from "../repositories/tradeService.repository";
import { AppError } from "../helper/appError";
import { TRADE_SERVICE_REFERENCE_TYPES } from "../models/tradeService.model";
import { PACKAGING_LIST_STAGES } from "../constants/tableTypes";
import * as packagingListRepository from "../repositories/packagingList.repository";
import { Transaction } from "sequelize";
import { ensureServicesBelongToCategory } from "../services/service.service";
import { sumDecimal } from "../helper";
import * as returnRepository from "../repositories/return.repository";
import * as loadingOrderRepository from "../repositories/loadingOrder.repository";
import * as salesOrderRepository from "../repositories/salesOrder.repository";
import { RETURN_STATUS } from "../models/return.model";
import * as models from "../models";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import { scoped } from "../utils/scoped";
import { getServiceRateUnit } from "../utils/tradeService.util";

export async function createTradeService(data: any, transaction?: Transaction) {
    const execute = async (tx: Transaction) => {
        if (data.referenceType === TRADE_SERVICE_REFERENCE_TYPES.SIPL) {
            throw new AppError("Services are not supported on SIPL.", 400);
        }

        if (data.referenceType === TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST) {
            const packagingListInstance = await packagingListRepository.getPackagingListByIdSimple(data.referenceId, tx);

            const packagingList = packagingListInstance?.get({ plain: true });

            if (!packagingList) {
                throw new AppError("Packaging List not found", 404);
            }
            if (packagingList.stage === PACKAGING_LIST_STAGES.INVOICED) {
                throw new AppError("Cannot create Trade Service for an invoiced Packaging List", 400);
            }

            if (data.taxPercentage === undefined || data.taxPercentage === null) {
                if (packagingList.salesOrderId) {
                    const salesOrder: any = await models.SalesOrder.findByPk(packagingList.salesOrderId, { attributes: ["taxId"], transaction: tx });
                    data.taxPercentage = salesOrder?.taxId ? (SALES_TAX.find((e) => e.id == salesOrder.taxId)?.value || 0) : 0;
                } else {
                    data.taxPercentage = 0;
                }
            }
        }

        if (data.referenceType === TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER) {
            const loadingOrderInstance = await loadingOrderRepository.getLoadingOrderByIdSimple(data.referenceId, tx);

            const loadingOrder = loadingOrderInstance?.get({ plain: true });

            if (!loadingOrder) {
                throw new AppError("Loading Order not found", 404);
            }
            const existingLoInvoice = await scoped(models.SalesOrderInvoice).findOne({
                where: { loadingOrderId: data.referenceId },
                attributes: ["id"],
                transaction: tx,
            });
            const invoicedLoProduct = await scoped(models.SalesOrderProduct).findOne({
                where: { loadingOrderId: data.referenceId, stage: "invoiced" },
                attributes: ["id"],
                transaction: tx,
            });
            if (existingLoInvoice || invoicedLoProduct) {
                throw new AppError("Cannot create Trade Service for an invoiced Loading Order", 400);
            }

            if (data.taxPercentage === undefined || data.taxPercentage === null) {
                if (loadingOrder.salesOrderId) {
                    const salesOrder: any = await models.SalesOrder.findByPk(loadingOrder.salesOrderId, { attributes: ["taxId"], transaction: tx });
                    data.taxPercentage = salesOrder?.taxId ? (SALES_TAX.find((e) => e.id == salesOrder.taxId)?.value || 0) : 0;
                } else {
                    data.taxPercentage = 0;
                }
            }
        }

        if (data.referenceType === TRADE_SERVICE_REFERENCE_TYPES.RETURN) {
            const returnRecord = await returnRepository.getReturnById(data.referenceId, tx);

            if (!returnRecord) {
                throw new AppError("Return not found", 404);
            }

            const returnData = returnRecord.get({ plain: true });

            if (returnData.status !== RETURN_STATUS.INITIATED) {
                throw new AppError("Cannot create Trade Service for a return that is not in initiated status", 400);
            }
        }

        if (data.referenceType === TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER) {
            const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(data.referenceId, tx);

            if (!salesOrder) {
                throw new AppError("Sales Order not found", 404);
            }

            if (data.taxPercentage === undefined || data.taxPercentage === null) {
                data.taxPercentage = salesOrder.taxId ? (SALES_TAX.find((e) => e.id == salesOrder.taxId)?.value || 0) : 0;
            }
        }

        if (data.chargeType === "fixed") {
            data.rateUnit = null;
        } else if (!data.rateUnit && data.serviceId) {
            const serviceRecord: any = await scoped(models.Service).findOne({
                where: { id: data.serviceId },
                transaction: tx,
            });
            if (serviceRecord) {
                const plainService = serviceRecord.get ? serviceRecord.get({ plain: true }) : serviceRecord;
                data.rateUnit = getServiceRateUnit(plainService);
            }
        }

        return tradeServiceRepository.createTradeService(data, tx);
    };

    if (transaction) {
        return await execute(transaction);
    }
    return await withAuditEvent(AUDIT_EVENTS.TRADE_SERVICE_CREATE, async ({ transaction: tx }) => {
        return await execute(tx);
    });
}

export async function listTradeServices(filters: any = {}) {
    const data: any = await tradeServiceRepository.findTradeServices(filters);

    const serviceTotal = sumDecimal(data.map((e: any) => e.applyToCustomer ? -e.total : e.total));
    const serviceTax = sumDecimal(data.map((e: any) => e.applyToCustomer ? -(e.taxAmount || 0) : (e.taxAmount || 0)));
    const serviceTotalWithTax = sumDecimal([serviceTotal, serviceTax]);

    return { data, serviceTotal, serviceTax, serviceTotalWithTax };
}

export async function deleteTradeService(id: number) {
    return await withAuditEvent(AUDIT_EVENTS.TRADE_SERVICE_DELETE, async ({ transaction }) => {
        const existingTradeService = await tradeServiceRepository.getTradeServiceById(id, transaction);
        if (!existingTradeService) {
            throw new AppError("Trade Service not found", 404);
        }

        const existingData = existingTradeService.get({ plain: true });
        const { referenceType, referenceId } = existingData;

        if (referenceType === TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST) {
            const packagingListInstance = await packagingListRepository.getPackagingListByIdSimple(referenceId, transaction);
            const packagingList = packagingListInstance?.get({ plain: true });
            if (packagingList?.stage === PACKAGING_LIST_STAGES.INVOICED) {
                throw new AppError("Cannot delete Trade Service for an invoiced Packaging List", 400);
            }
        }

        if (referenceType === TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER) {
            const existingLoInvoice = await scoped(models.SalesOrderInvoice).findOne({
                where: { loadingOrderId: referenceId },
                attributes: ["id"],
                transaction,
            });
            const invoicedLoProduct = await scoped(models.SalesOrderProduct).findOne({
                where: { loadingOrderId: referenceId, stage: "invoiced" },
                attributes: ["id"],
                transaction,
            });
            if (existingLoInvoice || invoicedLoProduct) {
                throw new AppError("Cannot delete Trade Service for an invoiced Loading Order", 400);
            }
        }

        if (referenceType === TRADE_SERVICE_REFERENCE_TYPES.RETURN) {
            const returnRecord = await returnRepository.getReturnById(referenceId, transaction);
            const returnData = returnRecord?.get({ plain: true });
            if (returnData && returnData.status !== RETURN_STATUS.INITIATED) {
                throw new AppError("Cannot delete Trade Service for a return that is not in initiated status", 400);
            }
        }

        return await tradeServiceRepository.deleteTradeServiceById(id, transaction);
    });
}

export async function updateTradeService(id: number, data: any, transaction?: Transaction) {
    const execute = async (tx: Transaction) => {
        // Get existing trade service to check reference type
        const existingTradeService = await tradeServiceRepository.getTradeServiceById(id, tx);

        if (!existingTradeService) {
            throw new AppError("Trade Service not found", 404);
        }

        const existingData = existingTradeService.get({ plain: true });
        const referenceType = existingData.referenceType;
        const referenceId = existingData.referenceId;

        // Validate based on reference type (similar to create)
        if (referenceType === TRADE_SERVICE_REFERENCE_TYPES.PACKAGING_LIST) {
            const packagingListInstance = await packagingListRepository.getPackagingListByIdSimple(referenceId, tx);
            const packagingList = packagingListInstance?.get({ plain: true });

            if (!packagingList) {
                throw new AppError("Packaging List not found", 404);
            }
            if (packagingList.stage === PACKAGING_LIST_STAGES.INVOICED) {
                throw new AppError("Cannot update Trade Service for an invoiced Packaging List", 400);
            }
        }

        if (referenceType === TRADE_SERVICE_REFERENCE_TYPES.LOADING_ORDER) {
            const loadingOrderInstance = await loadingOrderRepository.getLoadingOrderByIdSimple(referenceId, tx);
            const loadingOrder = loadingOrderInstance?.get({ plain: true });

            if (!loadingOrder) {
                throw new AppError("Loading Order not found", 404);
            }
            const existingLoInvoice = await scoped(models.SalesOrderInvoice).findOne({
                where: { loadingOrderId: referenceId },
                attributes: ["id"],
                transaction: tx,
            });
            const invoicedLoProduct = await scoped(models.SalesOrderProduct).findOne({
                where: { loadingOrderId: referenceId, stage: "invoiced" },
                attributes: ["id"],
                transaction: tx,
            });
            if (existingLoInvoice || invoicedLoProduct) {
                throw new AppError("Cannot update Trade Service for an invoiced Loading Order", 400);
            }
        }

        if (referenceType === TRADE_SERVICE_REFERENCE_TYPES.RETURN) {
            const returnRecord = await returnRepository.getReturnById(referenceId, tx);

            if (!returnRecord) {
                throw new AppError("Return not found", 404);
            }

            const returnData = returnRecord.get({ plain: true });

            if (returnData.status !== RETURN_STATUS.INITIATED) {
                throw new AppError("Cannot update Trade Service for a return that is not in initiated status", 400);
            }
        }

        if (referenceType === TRADE_SERVICE_REFERENCE_TYPES.SALES_ORDER) {
            const salesOrder = await salesOrderRepository.getSimpleSalesOrder(referenceId, tx);

            if (!salesOrder) {
                throw new AppError("Sales Order not found", 404);
            }
        }

        const resolvedChargeType = data.chargeType ?? existingData.chargeType;
        if (resolvedChargeType === "fixed") {
            data.rateUnit = null;
        } else if (data.rateUnit === undefined && (data.serviceId || data.chargeType === "variable")) {
            const targetServiceId = data.serviceId ?? existingData.serviceId;
            if (targetServiceId) {
                const serviceRecord: any = await scoped(models.Service).findOne({
                    where: { id: targetServiceId },
                    transaction: tx,
                });
                if (serviceRecord) {
                    const plainService = serviceRecord.get ? serviceRecord.get({ plain: true }) : serviceRecord;
                    data.rateUnit = getServiceRateUnit(plainService);
                }
            }
        }

        return tradeServiceRepository.updateTradeService(id, data, tx);
    };

    if (transaction) {
        return await execute(transaction);
    }
    return await withAuditEvent(AUDIT_EVENTS.TRADE_SERVICE_UPDATE, async ({ transaction: tx }) => {
        return await execute(tx);
    });
}

export async function createMultipleTradeServices(
    services: any[],
    referenceType: string,
    referenceId: number,
    clientId: number,
    categoryType: "purchase" | "sale",
    transaction?: Transaction
) {
    if (!Array.isArray(services) || services.length === 0) {
        return [];
    }

    // Validate that all services belong to the specified category type
    await ensureServicesBelongToCategory(services, clientId, categoryType);

    const servicePayloads = services.map((service: any) => ({
        ...service,
        referenceType,
        referenceId,
        clientId,
    }));

    const promises: Promise<any>[] = [];
    for (const servicePayload of servicePayloads) {
        promises.push(createTradeService(servicePayload, transaction));
    }
    return await Promise.all(promises);
}
