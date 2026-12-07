import { Transaction } from "sequelize";
import * as models from "../models";
import { scoped } from "../utils/scoped";

export const createServiceCategory = async (payload: any, transaction?: Transaction) => {
    return await scoped(models.ServiceCategory).create(payload, { transaction, hooks: true });
};

export const getAllServiceCategories = async (clientId: number) => {
    return await scoped(models.ServiceCategory).findAll({ where: { clientId } });
};

export const getServiceCategoryById = async (id: number, clientId: number) => {
    return await scoped(models.ServiceCategory).findOne({ where: { id, clientId } });
};

export const updateServiceCategory = async (id: number, data: any, transaction?: Transaction) => {
    return await scoped(models.ServiceCategory).update(data, { where: { id }, transaction, individualHooks: true });
};

export const deleteServiceCategory = async (id: number, clientId: number, transaction?: Transaction) => {
    return await scoped(models.ServiceCategory).destroy({ where: { id, clientId }, transaction, individualHooks: true });
}; 