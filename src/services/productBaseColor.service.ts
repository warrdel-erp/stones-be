import * as productBaseColorRepository from "../repositories/productBaseColor.repository";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const create = async (data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_BASE_COLOR_CREATE, async ({ transaction }) => {
        return await productBaseColorRepository.create(data, transaction);
    });
};

export const getAll = async (clientId: number) => {
    return await productBaseColorRepository.findAll(clientId);
};

export const getById = async (id: number, clientId: number) => {
    return await productBaseColorRepository.findById(id, clientId);
};

export const update = async (id: number, data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_BASE_COLOR_UPDATE, async ({ transaction }) => {
        return await productBaseColorRepository.update(id, data, transaction);
    });
};

export const remove = async (id: number, clientId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_BASE_COLOR_DELETE, async ({ transaction }) => {
        return await productBaseColorRepository.remove(id, clientId, transaction);
    });
};
