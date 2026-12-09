import { Op, Transaction } from "sequelize";
import * as models from "../models";
import { LEDGER_ACCOUNT_REFERENCE_TYPES } from "../constants/tableTypes";
import { scoped } from "../utils/scoped";

// Create a new customer in the database.
export const createCustomer = async (customerData: any, transaction?: Transaction) => {
  return await scoped(models.Customer).create(customerData, { transaction });
};

// Update Customer
export const updateCustomerById = async (id: number, data: any, transaction?: Transaction) => {
  const [updatedCount] = await scoped(models.Customer).update(data, {
    where: { id },
    transaction,
    individualHooks: true,
  });

  if (updatedCount === 0) return null;

  // If using MySQL, manually fetch updated data
  const updatedCustomer = await models.Customer.findByPk(id, { transaction });
  return updatedCustomer;
};

// Update Customer imageFileId (used upon S3 upload confirmation)
export const updateCustomerImageFileId = async (
  customerId: number,
  imageFileId: number,
  transaction?: Transaction
) => {
  return await scoped(models.Customer).update(
    { imageFileId },
    {
      where: { id: customerId },
      transaction,
      individualHooks: true,
    }
  );
};

// Get all customers.
export const getAllCustomers = async (page: number, limit: number, clientId: number, search?: string, filter?: any) => {
  const offset = (page - 1) * limit;
  const whereClause: any = { ...filter, clientId };

  if (search) {
    whereClause[Op.or] = [
      { name: { [Op.like]: `%${search}%` } },
      { customerCode: { [Op.like]: `%${search}%` } }
    ];
  }

  const { rows: customers, count: total } = await scoped(models.Customer).findAndCountAll({
    where: whereClause,
    include: [
      {
        model: models.CustomerAddress,
        as: "addresses",
      },
      {
        model: models.User,
        as: "primarySalesPerson",
      },
      {
        association: 'image',
        attributes: ['id', 'url', 's3Bucket', 's3Key']
      }
    ],
    limit,
    offset,
    order: [["createdAt", "DESC"]], // Sort by latest customers
  });
  return { customers, total, page, limit };
};

// Get customer by Id.
export const getCustomerById = async (id: number) => {
  const data = await models.Customer.findByPk(id, {
    include: [
      {
        association: "addresses",
      },
      {
        association: "ledgerAccount",
        where: { referenceType: LEDGER_ACCOUNT_REFERENCE_TYPES.CUSTOMER }
      },
      {
        association: 'image',
        attributes: ['id', 'url', 's3Bucket', 's3Key']
      }
    ],
  });

  return data?.get({ plain: true });
};

// Get customer by id simple.
export const getCustomerByIdSimple = async (id: number, transaction?: Transaction) => {
  const data = await models.Customer.findByPk(id, { transaction });

  return data?.get({ plain: true });
};

// Get customer options for dropdowns/selects
export const getCustomerOptions = async (clientId: number, status?: string, filters: any = {}) => {
  return scoped(models.Customer).findAll({
    attributes: [
      ["name", "label"],
      ["id", "value"],
      "type"
    ],
    where: {
      clientId,
      ...(status ? { status } : {}),
      ...filters
    },
    order: [["name", "ASC"]],
  });
};

// Get customer minimal data (less detailed)
export const getCustomerMinimal = async (id: number, clientId: number) => {
  const data = await scoped(models.Customer).findOne({
    where: { id, clientId },
  });

  return data?.get({ plain: true });
};

// Find existing customers by primary phone numbers (for bulk upload validation)
// Uses models directly with explicit clientId - no scoped (avoids AsyncLocalStorage)
export const findCustomersByPrimaryPhoneNumbers = async (clientId: number, phoneNumbers: string[]) => {
  const uniquePhones = [...new Set(phoneNumbers)].filter(Boolean);
  if (uniquePhones.length === 0) return [];
  return models.Customer.findAll({
    where: { clientId, primaryPhoneNumber: uniquePhones },
    attributes: ["primaryPhoneNumber"],
  });
};

// Find existing customers by customer codes
export const findCustomersByCodes = async (clientId: number, customerCodes: string[]) => {
  const uniqueCodes = [...new Set(customerCodes)].filter(Boolean);
  if (uniqueCodes.length === 0) return [];
  return models.Customer.findAll({
    where: { clientId, customerCode: uniqueCodes },
    attributes: ["id", "customerCode"],
  });
};

// Bulk create customers for bulk upload - uses models directly with explicit clientId in data (no scoped)
export const bulkCreateCustomers = async (customersData: any[], transaction?: Transaction) => {
  return models.Customer.bulkCreate(customersData, { transaction, validate: true, individualHooks: true });
};
