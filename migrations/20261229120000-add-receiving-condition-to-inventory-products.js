'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tableInfo = await queryInterface.describeTable('inventory_products');
    if (!tableInfo.receivingCondition) {
      await queryInterface.addColumn('inventory_products', 'receivingCondition', {
        type: Sequelize.ENUM('good', 'broken', 'requires_inspection'),
        allowNull: false,
        defaultValue: 'good',
      });

      // Backfill existing broken inventory products
      await queryInterface.sequelize.query(
        "UPDATE inventory_products SET receivingCondition = 'broken' WHERE status = 'BROKEN'"
      );
    }
  },

  down: async (queryInterface) => {
    const tableInfo = await queryInterface.describeTable('inventory_products');
    if (tableInfo.receivingCondition) {
      await queryInterface.removeColumn('inventory_products', 'receivingCondition');
    }
  },
};
