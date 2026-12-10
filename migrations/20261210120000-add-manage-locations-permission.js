'use strict';

const MANAGE_LOCATIONS_PERMISSION = 'perm_4l8c2n6m';

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    // 1. Grant MANAGE_LOCATIONS to all system ADMIN roles in role_permissions
    const [adminRoles] = await queryInterface.sequelize.query(
      "SELECT id FROM roles WHERE systemRoleKey = 'ADMIN'"
    );

    if (adminRoles && adminRoles.length > 0) {
      const [existingRolePerms] = await queryInterface.sequelize.query(
        `SELECT roleId FROM role_permissions WHERE permission = '${MANAGE_LOCATIONS_PERMISSION}'`
      );
      const existingRoleIds = new Set(existingRolePerms.map((p) => p.roleId));

      const rolePermData = adminRoles
        .filter((role) => !existingRoleIds.has(role.id))
        .map((role) => ({
          roleId: role.id,
          permission: MANAGE_LOCATIONS_PERMISSION,
          createdAt: now,
          updatedAt: now,
        }));

      if (rolePermData.length > 0) {
        await queryInterface.bulkInsert('role_permissions', rolePermData, {});
      }
    }

    // 2. Grant MANAGE_LOCATIONS to existing accounts in legacy account_permissions
    const [accounts] = await queryInterface.sequelize.query(
      'SELECT id FROM accounts'
    );

    if (accounts && accounts.length > 0) {
      const [existingAccountPerms] = await queryInterface.sequelize.query(
        `SELECT accountId FROM account_permissions WHERE permission = '${MANAGE_LOCATIONS_PERMISSION}'`
      );
      const existingAccountIds = new Set(existingAccountPerms.map((p) => p.accountId));

      const accountPermData = accounts
        .filter((account) => !existingAccountIds.has(account.id))
        .map((account) => ({
          permission: MANAGE_LOCATIONS_PERMISSION,
          accountId: account.id,
          createdAt: now,
          updatedAt: now,
        }));

      if (accountPermData.length > 0) {
        await queryInterface.bulkInsert('account_permissions', accountPermData, {});
      }
    }
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('role_permissions', {
      permission: MANAGE_LOCATIONS_PERMISSION,
    });
    await queryInterface.bulkDelete('account_permissions', {
      permission: MANAGE_LOCATIONS_PERMISSION,
    });
  },
};
