'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('trade_services', 'quantity', {
      type: Sequelize.DECIMAL(12, 2),
      allowNull: true,
      defaultValue: 1,
    });

    await queryInterface.changeColumn('sales_order_invoice_services', 'quantity', {
      type: Sequelize.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 1,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('trade_services', 'quantity', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });

    await queryInterface.changeColumn('sales_order_invoice_services', 'quantity', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    });
  },
};
