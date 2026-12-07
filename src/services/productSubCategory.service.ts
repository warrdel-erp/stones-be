import * as productSubCategoryRepository from "../repositories/productSubCategory.repository";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const create = async (data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_SUB_CATEGORY_CREATE, async ({ transaction }) => {
        return await productSubCategoryRepository.createProductSubCategory(data, transaction);
    });
};

export const getAll = async (clientId: number) => {
    return await productSubCategoryRepository.getAllProductSubCategories(clientId);
};

export const getOne = async (id: number, clientId: number) => {
    return await productSubCategoryRepository.getProductSubCategoryById(id, clientId);
};

export const update = async (id: number, data: any) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_SUB_CATEGORY_UPDATE, async ({ transaction }) => {
        return await productSubCategoryRepository.updateProductSubCategory(id, data, transaction);
    });
};

export const remove = async (id: number, clientId: number) => {
    return await withAuditEvent(AUDIT_EVENTS.PRODUCT_SUB_CATEGORY_DELETE, async ({ transaction }) => {
        return await productSubCategoryRepository.deleteProductSubCategory(id, clientId, transaction);
    });
};