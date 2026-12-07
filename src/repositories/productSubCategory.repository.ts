import * as models from "../models";
import { scoped } from "../utils/scoped";
import { Op, Transaction } from "sequelize";

export const createProductSubCategory = async (payload: any, transaction?: Transaction) => {
  const existing = await scoped(models.ProductSubCategory).findOne({
    where: {
      name: payload.name,
      clientId: payload.clientId,
    },
    transaction,
  });

  if (existing) {
    throw new Error("Subcategory already exists for this client");
  }

  return await scoped(models.ProductSubCategory).create(payload, { transaction });
};

export const getAllProductSubCategories = async (clientId: number) => {
  return await scoped(models.ProductSubCategory).findAll({
    where: { clientId }
  });
};

export const getProductSubCategoryById = async (id: number, clientId: number, transaction?: Transaction) => {
  return await scoped(models.ProductSubCategory).findOne({
    where: { id, clientId },
    transaction,
  });
};

export const updateProductSubCategory = async (id: number, data: any, transaction?: Transaction) => {
  const existing = await scoped(models.ProductSubCategory).findOne({
    where: {
      name: data.name,
      clientId: data.clientId,
      id: { [Op.ne]: id },
    },
    transaction,
  });

  if (existing) {
    throw new Error("Subcategory already exists for this client");
  }

  return await scoped(models.ProductSubCategory).update(data, {
    where: { id },
    transaction,
    individualHooks: true,
  });
};

// This function deletes a product subcategory by its ID and checks if it belongs to the specified client
export const deleteProductSubCategory = async (id: number, clientId: number, transaction?: Transaction) => {
  const subCategory = await scoped(models.ProductSubCategory).findOne({
    where: { id, clientId },
    transaction,
  });

  if (subCategory) {
    return await scoped(models.ProductSubCategory).destroy({ where: { id }, transaction, individualHooks: true });
  }

  return 0; // No rows deleted
};
