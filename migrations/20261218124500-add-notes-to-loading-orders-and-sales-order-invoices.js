'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const loTable = await queryInterface.describeTable('loading_orders');
    if (!loTable.deliveryNotes) {
      await queryInterface.addColumn('loading_orders', 'deliveryNotes', {
        type: Sequelize.TEXT,
        allowNull: true,
      });
    }
    if (!loTable.internalNotes) {
      await queryInterface.addColumn('loading_orders', 'internalNotes', {
        type: Sequelize.TEXT,
        allowNull: true,
      });
    }

    const invTable = await queryInterface.describeTable('sales_order_invoices');
    if (!invTable.deliveryNotes) {
      await queryInterface.addColumn('sales_order_invoices', 'deliveryNotes', {
        type: Sequelize.TEXT,
        allowNull: true,
      });
    }
    if (!invTable.internalNotes) {
      await queryInterface.addColumn('sales_order_invoices', 'internalNotes', {
        type: Sequelize.TEXT,
        allowNull: true,
      });
    }
  },

  down: async (queryInterface) => {
    const loTable = await queryInterface.describeTable('loading_orders');
    if (loTable.deliveryNotes) {
      await queryInterface.removeColumn('loading_orders', 'deliveryNotes');
    }
    if (loTable.internalNotes) {
      await queryInterface.removeColumn('loading_orders', 'internalNotes');
    }

    const invTable = await queryInterface.describeTable('sales_order_invoices');
    if (invTable.deliveryNotes) {
      await queryInterface.removeColumn('sales_order_invoices', 'deliveryNotes');
    }
    if (invTable.internalNotes) {
      await queryInterface.removeColumn('sales_order_invoices', 'internalNotes');
    }
  },
};
