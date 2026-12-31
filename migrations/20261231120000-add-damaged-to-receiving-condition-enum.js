'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tableInfo = await queryInterface.describeTable('inventory_products');
    if (tableInfo.receivingCondition) {
      await queryInterface.changeColumn('inventory_products', 'receivingCondition', {
        type: Sequelize.ENUM('good', 'damaged', 'broken', 'requires_inspection'),
        allowNull: false,
        defaultValue: 'good',
      });
    }
  },

  down: async (queryInterface, Sequelize) => {
    const tableInfo = await queryInterface.describeTable('inventory_products');
    if (tableInfo.receivingCondition) {
      await queryInterface.sequelize.query(
        "UPDATE inventory_products SET receivingCondition = 'good' WHERE receivingCondition = 'damaged'"
      );
      await queryInterface.changeColumn('inventory_products', 'receivingCondition', {
        type: Sequelize.ENUM('good', 'broken', 'requires_inspection'),
        allowNull: false,
        defaultValue: 'good',
      });
    }
  },
};
