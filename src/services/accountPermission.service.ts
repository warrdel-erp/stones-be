import { sequelize } from "../config/database";
import * as accountPermissionRepository from "../repositories/accountPermission.repository";
import * as userRepository from "../repositories/user.repository";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

// Get Permissions by Account ID (resolves permissions via user's assigned Role)
export const getPermissionsByAccountId = async (accountId: number) => {
  // 1. Check if user has an assigned Role with permissions
  const user: any = await userRepository.findUserByAccountId(accountId);
  if (user?.userRole?.permissions && user.userRole.permissions.length > 0) {
    return user.userRole.permissions.map((p: any) => p.permission);
  }

  // 2. Fallback for legacy accounts
  const permissions = await accountPermissionRepository.getAccountPermissions(accountId);
  return permissions.map((p: any) => p.permission);
};

// Update Account Permissions by Account ID
export const updateAccountPermissions = async (
  accountId: number,
  permissions: string[]
) => {
  return await withAuditEvent(AUDIT_EVENTS.PERMISSION_UPDATE, async ({ transaction }) => {
    // Clear existing direct permissions
    await accountPermissionRepository.clearAccountPermissions(accountId, transaction);

    // Create new permissions (backward compatibility)
    if (permissions && permissions.length > 0) {
      const permissionData = permissions.map((perm) => ({
        accountId,
        permission: perm,
      }));
      await accountPermissionRepository.createAccountPermissions(permissionData, transaction);
    }

    return await getPermissionsByAccountId(accountId);
  });
};
