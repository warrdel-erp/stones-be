import { Transaction } from "sequelize";
import { AppError } from "../helper/appError";
import * as roleRepository from "../repositories/role.repository";
import { withAuditEvent } from "./audit.service";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const listRoles = async (clientId?: number) => {
  const roles = await roleRepository.getAllRoles(clientId);
  return roles.map((role: any) => ({
    id: role.id,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    systemRoleKey: role.systemRoleKey,
    clientId: role.clientId,
    permissions: role.permissions?.map((p: any) => p.permission) || [],
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  }));
};

export const getRole = async (id: number, transaction?: Transaction) => {
  const role: any = await roleRepository.getRoleById(id, transaction);
  if (!role) {
    throw new AppError("Role not found", 404);
  }
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    systemRoleKey: role.systemRoleKey,
    clientId: role.clientId,
    permissions: role.permissions?.map((p: any) => p.permission) || [],
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  };
};

export const createRole = async (
  data: {
    name: string;
    description?: string;
    permissions?: string[];
  },
  clientId?: number
) => {
  const existingRole = await roleRepository.getRoleByName(data.name, clientId);
  if (existingRole) {
    throw new AppError("A role with this name already exists", 400);
  }

  return await withAuditEvent(AUDIT_EVENTS.ROLE_CREATE, async ({ transaction }) => {
    const role: any = await roleRepository.createRole(
      {
        name: data.name,
        description: data.description,
        isSystem: false,
        clientId,
      },
      transaction
    );

    if (data.permissions && data.permissions.length > 0) {
      await roleRepository.setRolePermissions(
        role.id,
        data.permissions,
        transaction
      );
    }

    return await getRole(role.id, transaction);
  });
};

export const updateRole = async (
  id: number,
  data: {
    name?: string;
    description?: string;
    permissions?: string[];
  }
) => {
  const role: any = await roleRepository.getRoleById(id);
  if (!role) {
    throw new AppError("Role not found", 404);
  }

  if (role.isSystem) {
    throw new AppError("System roles cannot be modified", 403);
  }

  return await withAuditEvent(AUDIT_EVENTS.ROLE_UPDATE, async ({ transaction }) => {
    await roleRepository.updateRole(
      id,
      {
        name: data.name,
        description: data.description,
      },
      transaction
    );

    if (Array.isArray(data.permissions)) {
      await roleRepository.setRolePermissions(
        id,
        data.permissions,
        transaction
      );
    }

    return await getRole(id, transaction);
  });
};

export const deleteRole = async (id: number) => {
  const role: any = await roleRepository.getRoleById(id);
  if (!role) {
    throw new AppError("Role not found", 404);
  }

  if (role.isSystem) {
    throw new AppError("System roles cannot be deleted", 403);
  }

  const userCount = await roleRepository.countUsersByRoleId(id);
  if (userCount > 0) {
    throw new AppError(
      `Cannot delete role because it is currently assigned to ${userCount} user(s)`,
      400
    );
  }

  return await withAuditEvent(AUDIT_EVENTS.ROLE_DELETE, async ({ transaction }) => {
    await roleRepository.setRolePermissions(id, [], transaction);
    await roleRepository.deleteRole(id, transaction);
    return true;
  });
};
