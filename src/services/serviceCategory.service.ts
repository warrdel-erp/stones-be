import * as serviceCategoryRepository from "../repositories/serviceCategory.repository";
import { withAuditEvent } from "./audit.service";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const create = async (data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.SERVICE_CATEGORY_CREATE, async ({ transaction }) => {
        return await serviceCategoryRepository.createServiceCategory({ ...data, type: data.type || "sale" }, transaction);
    });
};

export const getAll = async (clientId: number) => {
    return await serviceCategoryRepository.getAllServiceCategories(clientId);
};

export const getOne = async (id: number, clientId: number) => {
    return await serviceCategoryRepository.getServiceCategoryById(id, clientId);
};

export const update = async (id: number, data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.SERVICE_CATEGORY_UPDATE, async ({ transaction }) => {
        return await serviceCategoryRepository.updateServiceCategory(id, data, transaction);
    });
};

export const remove = async (id: number, clientId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.SERVICE_CATEGORY_DELETE, async ({ transaction }) => {
        return await serviceCategoryRepository.deleteServiceCategory(id, clientId, transaction);
    });
}; 