import { Transaction } from "sequelize";
import * as models from "../models";
import { CUSTOMER_ADDRESS_TYPES } from "../constants/tableTypes";
import { scoped } from "../utils/scoped";

export const createCustomerAddress = async (data: any, transaction?: Transaction) => {
  return await scoped(models.CustomerAddress).create(data, { transaction });
};

// Create multiple addresses
export const createBulkCustomerAddress = async (data: any, transaction?: Transaction) => {
  return await scoped(models.CustomerAddress).bulkCreate(data, { transaction });
};

// Bulk create addresses for bulk upload - uses models directly with explicit clientId in data (no scoped)
export const bulkCreateCustomerAddressesForBulkUpload = async (data: any[], transaction?: Transaction) => {
  return models.CustomerAddress.bulkCreate(data, { transaction, validate: true });
};

export const getAddressesByCustomerId = async (
  customerId: number,
  addressType?: (typeof CUSTOMER_ADDRESS_TYPES)[keyof typeof CUSTOMER_ADDRESS_TYPES]
) => {
  const whereCondition: any = { customerId };

  if (addressType) {
    whereCondition.addressType = addressType; // Filter by addressType if provided
  }

  return await scoped(models.CustomerAddress).findAll({
    where: whereCondition,
  });
};

// Get customer address options for dropdowns/selects
export const getCustomerAddressOptions = async (
  customerId: number,
  addressType?: (typeof CUSTOMER_ADDRESS_TYPES)[keyof typeof CUSTOMER_ADDRESS_TYPES]
) => {
  const whereCondition: any = { customerId };

  if (addressType) {
    whereCondition.addressType = addressType;
  }

  return scoped(models.CustomerAddress).findAll({
    attributes: [
      ["address", "label"],
      ["id", "value"],
    ],
    where: whereCondition,
    order: [
      ["isPrimary", "DESC"],
      ["address", "ASC"],
    ],
  });
};

// Get customer address by id
export const getCustomerAddressById = async (id: number) => {
  return await models.CustomerAddress.findByPk(id, {
    include: [
      {
        association: "customer",
        attributes: ["id", "name", "clientId"],
      },
    ],
  });
};

export const updateCustomerAddress = async (id: number, data: any, transaction?: Transaction) => {
  return await scoped(models.CustomerAddress).update(data, {
    where: { id },
    transaction,
    individualHooks: true,
  });
};

export const deleteCustomerAddress = async (id: number, transaction?: Transaction) => {
  return await scoped(models.CustomerAddress).destroy({
    where: { id },
    transaction,
    individualHooks: true,
  });
};

export const clearPrimaryStatus = async (
  customerId: number,
  addressType: string,
  excludeAddressId?: number,
  transaction?: Transaction
) => {
  const { Op } = require("sequelize");
  const where: any = {
    customerId,
    addressType,
  };
  if (excludeAddressId) {
    where.id = { [Op.ne]: excludeAddressId };
  }
  return await scoped(models.CustomerAddress).update(
    { isPrimary: false },
    { where, transaction }
  );
};
