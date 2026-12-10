'use strict';

const DELIVERIES_PERMISSION = 'perm_0d8e1f3g';
const MY_DELIVERIES_PERMISSION = 'perm_6m8y2d4l';

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    // 1. Find all system DRIVER roles
    const [driverRoles] = await queryInterface.sequelize.query(
      "SELECT id FROM roles WHERE systemRoleKey = 'DRIVER'"
    );

    if (driverRoles && driverRoles.length > 0) {
      const driverRoleIds = driverRoles.map((role) => role.id);

      // Grant MY_DELIVERIES to all system DRIVER roles in role_permissions
      const [existingRolePerms] = await queryInterface.sequelize.query(
        `SELECT roleId FROM role_permissions WHERE permission = '${MY_DELIVERIES_PERMISSION}'`
      );
      const existingRoleIds = new Set(existingRolePerms.map((p) => p.roleId));

      const rolePermData = driverRoles
        .filter((role) => !existingRoleIds.has(role.id))
        .map((role) => ({
          roleId: role.id,
          permission: MY_DELIVERIES_PERMISSION,
          createdAt: now,
          updatedAt: now,
        }));

      if (rolePermData.length > 0) {
        await queryInterface.bulkInsert('role_permissions', rolePermData, {});
      }

      // Remove admin DELIVERIES permission from system DRIVER roles
      await queryInterface.bulkDelete('role_permissions', {
        roleId: driverRoleIds,
        permission: DELIVERIES_PERMISSION,
      });
    }
  },

  down: async (queryInterface) => {
    const now = new Date();

    const [driverRoles] = await queryInterface.sequelize.query(
      "SELECT id FROM roles WHERE systemRoleKey = 'DRIVER'"
    );

    if (driverRoles && driverRoles.length > 0) {
      const [existingDeliveriesPerms] = await queryInterface.sequelize.query(
        `SELECT roleId FROM role_permissions WHERE permission = '${DELIVERIES_PERMISSION}'`
      );
      const existingRoleIds = new Set(existingDeliveriesPerms.map((p) => p.roleId));

      const restoreData = driverRoles
        .filter((role) => !existingRoleIds.has(role.id))
        .map((role) => ({
          roleId: role.id,
          permission: DELIVERIES_PERMISSION,
          createdAt: now,
          updatedAt: now,
        }));

      if (restoreData.length > 0) {
        await queryInterface.bulkInsert('role_permissions', restoreData, {});
      }
    }

    await queryInterface.bulkDelete('role_permissions', {
      permission: MY_DELIVERIES_PERMISSION,
    });
  },
};
