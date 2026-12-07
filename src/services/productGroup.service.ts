import * as productGroupRepository from "../repositories/productGroup.repository";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const create = async (data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_GROUP_CREATE, async ({ transaction }) => {
        return await productGroupRepository.create(data, transaction);
    });
};

export const getAll = async (clientId: number) => {
    return await productGroupRepository.findAll(clientId);
};

export const getById = async (id: string, clientId: number) => {
    return await productGroupRepository.findById(id, clientId);
};

export const update = async (id: string, data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_GROUP_UPDATE, async ({ transaction }) => {
        return await productGroupRepository.update(id, data, transaction);
    });
};

export const remove = async (id: string, clientId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_GROUP_DELETE, async ({ transaction }) => {
        return await productGroupRepository.removeById(id, clientId, transaction);
    });
};