'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('sales_order_invoice_services', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
      },
      salesOrderInvoiceId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'sales_order_invoices',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      serviceId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'services',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      sourceTradeServiceId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'trade_services',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      sourceReferenceType: {
        type: Sequelize.ENUM('packagingList', 'loadingOrder', 'salesOrder'),
        allowNull: true,
      },
      sourceReferenceId: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      sourceCode: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      quantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      price: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      chargeType: {
        type: Sequelize.ENUM('fixed', 'variable'),
        allowNull: false,
        defaultValue: 'variable',
      },
      taxPercentage: {
        type: Sequelize.FLOAT,
        allowNull: true,
        defaultValue: 0,
      },
      rateUnit: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      applyToCustomer: {
        type: Sequelize.BOOLEAN,
        allowNull: true,
        defaultValue: false,
      },
      total: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      taxAmount: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      clientId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'clients',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      createdAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updatedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
      },
    });

    await queryInterface.addIndex('sales_order_invoice_services', ['salesOrderInvoiceId'], {
      name: 'idx_so_invoice_services_invoice_id',
    });
    await queryInterface.addIndex('sales_order_invoice_services', ['sourceTradeServiceId'], {
      name: 'idx_so_invoice_services_source_ts_id',
    });
    await queryInterface.addIndex('sales_order_invoice_services', ['clientId'], {
      name: 'idx_so_invoice_services_client_id',
    });

    // Backfill existing Loading Order invoices
    try {
      await queryInterface.sequelize.query(`
        INSERT INTO sales_order_invoice_services (
          salesOrderInvoiceId,
          serviceId,
          sourceTradeServiceId,
          sourceReferenceType,
          sourceReferenceId,
          sourceCode,
          quantity,
          price,
          chargeType,
          taxPercentage,
          rateUnit,
          applyToCustomer,
          total,
          taxAmount,
          clientId,
          createdAt,
          updatedAt
        )
        SELECT
          soi.id,
          ts.serviceId,
          ts.id,
          'loadingOrder',
          ts.referenceId,
          lo.code,
          COALESCE(ts.quantity, 1),
          ts.price,
          ts.chargeType,
          COALESCE(ts.taxPercentage, 0),
          ts.rateUnit,
          COALESCE(ts.applyToCustomer, 0),
          ROUND(CASE WHEN ts.chargeType = 'fixed' THEN ts.price ELSE COALESCE(ts.quantity, 1) * ts.price END, 2),
          ROUND((CASE WHEN ts.chargeType = 'fixed' THEN ts.price ELSE COALESCE(ts.quantity, 1) * ts.price END) * COALESCE(ts.taxPercentage, 0) / 100, 2),
          soi.clientId,
          soi.createdAt,
          soi.updatedAt
        FROM sales_order_invoices soi
        JOIN trade_services ts
          ON ts.referenceType = 'loadingOrder'
          AND ts.referenceId = soi.loadingOrderId
          AND ts.clientId = soi.clientId
        LEFT JOIN loading_orders lo ON lo.id = soi.loadingOrderId
        WHERE soi.loadingOrderId IS NOT NULL
          AND soi.totalServiceCharges > 0;
      `);
    } catch (e) {
      console.warn('Backfill for loading order invoice services skipped/failed:', e.message);
    }

    // Backfill existing Packaging List invoices (not tied to an LO)
    try {
      await queryInterface.sequelize.query(`
        INSERT INTO sales_order_invoice_services (
          salesOrderInvoiceId,
          serviceId,
          sourceTradeServiceId,
          sourceReferenceType,
          sourceReferenceId,
          sourceCode,
          quantity,
          price,
          chargeType,
          taxPercentage,
          rateUnit,
          applyToCustomer,
          total,
          taxAmount,
          clientId,
          createdAt,
          updatedAt
        )
        SELECT
          soi.id,
          ts.serviceId,
          ts.id,
          'packagingList',
          ts.referenceId,
          pl.code,
          COALESCE(ts.quantity, 1),
          ts.price,
          ts.chargeType,
          COALESCE(ts.taxPercentage, 0),
          ts.rateUnit,
          COALESCE(ts.applyToCustomer, 0),
          ROUND(CASE WHEN ts.chargeType = 'fixed' THEN ts.price ELSE COALESCE(ts.quantity, 1) * ts.price END, 2),
          ROUND((CASE WHEN ts.chargeType = 'fixed' THEN ts.price ELSE COALESCE(ts.quantity, 1) * ts.price END) * COALESCE(ts.taxPercentage, 0) / 100, 2),
          soi.clientId,
          soi.createdAt,
          soi.updatedAt
        FROM sales_order_invoices soi
        JOIN trade_services ts
          ON ts.referenceType = 'packagingList'
          AND ts.referenceId = soi.packagingListId
          AND ts.clientId = soi.clientId
        LEFT JOIN packaging_lists pl ON pl.id = soi.packagingListId
        WHERE soi.packagingListId IS NOT NULL
          AND soi.loadingOrderId IS NULL
          AND soi.totalServiceCharges > 0;
      `);
    } catch (e) {
      console.warn('Backfill for packaging list invoice services skipped/failed:', e.message);
    }
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('sales_order_invoice_services');
  },
};
