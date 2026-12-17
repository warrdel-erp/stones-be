import { Op, Transaction } from "sequelize";
import * as models from "../models";

export const getAllRoles = async (clientId?: number) => {
  const whereClause: any = clientId
    ? {
        [Op.or]: [{ clientId: null }, { clientId }],
      }
    : {};

  return await models.Role.findAll({
    where: whereClause,
    include: [
      {
        model: models.RolePermission,
        as: "permissions",
        attributes: ["permission"],
      },
    ],
    order: [
      ["isSystem", "DESC"],
      ["name", "ASC"],
    ],
  });
};

export const getRoleById = async (id: number, transaction?: Transaction) => {
  return await models.Role.findByPk(id, {
    include: [
      {
        model: models.RolePermission,
        as: "permissions",
        attributes: ["permission"],
      },
    ],
    transaction,
  });
};

export const getRoleByName = async (name: string, clientId?: number) => {
  const whereClause: any = { name };
  if (clientId) {
    whereClause[Op.or] = [{ clientId: null }, { clientId }];
  }
  return await models.Role.findOne({ where: whereClause });
};

export const createRole = async (
  data: {
    name: string;
    description?: string;
    isSystem?: boolean;
    systemRoleKey?: string;
    clientId?: number;
  },
  transaction?: Transaction
) => {
  return await models.Role.create(data, { transaction, hooks: true });
};

export const updateRole = async (
  id: number,
  data: { name?: string; description?: string },
  transaction?: Transaction
) => {
  await models.Role.update(data, {
    where: { id },
    transaction,
    individualHooks: true,
  });
  return await getRoleById(id, transaction);
};

export const deleteRole = async (id: number, transaction?: Transaction) => {
  return await models.Role.destroy({
    where: { id },
    transaction,
    individualHooks: true,
  });
};

export const setRolePermissions = async (
  roleId: number,
  permissions: string[],
  transaction?: Transaction
) => {
  await models.RolePermission.destroy({
    where: { roleId },
    transaction,
    individualHooks: true,
  });

  if (permissions && permissions.length > 0) {
    const rows = permissions.map((permission) => ({
      roleId,
      permission,
    }));
    await models.RolePermission.bulkCreate(rows, { transaction, individualHooks: true });
  }
};

export const countUsersByRoleId = async (roleId: number) => {
  return await models.User.count({
    where: { roleId },
  });
};
