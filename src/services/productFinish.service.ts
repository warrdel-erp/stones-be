import * as productFinishRepository from "../repositories/productFinish.repository";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const create = async (data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_FINISH_CREATE, async ({ transaction }) => {
        return await productFinishRepository.create(data, transaction);
    });
};

export const getAll = async (clientId: number) => {
    return await productFinishRepository.findAll(clientId);
};

export const getById = async (id: string, clientId: number) => {
    return await productFinishRepository.findById(id, clientId);
};

export const update = async (id: string, data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_FINISH_UPDATE, async ({ transaction }) => {
        return await productFinishRepository.update(id, data, transaction);
    });
};

export const remove = async (id: string, clientId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_FINISH_DELETE, async ({ transaction }) => {
        return await productFinishRepository.removeById(id, clientId, transaction);
    });
};