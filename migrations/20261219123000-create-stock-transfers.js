'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('stock_transfers', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
      },
      clientId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'clients',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      clientTransferNumber: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      code: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      fromLocationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'locations',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      toLocationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'locations',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      transferDate: {
        type: Sequelize.DATEONLY,
        allowNull: false,
      },
      expectedArrivalDate: {
        type: Sequelize.DATEONLY,
        allowNull: true,
      },
      reason: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      remarks: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      status: {
        type: Sequelize.ENUM('DRAFT', 'PENDING', 'CONFIRMED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      createdById: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'accounts',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      submittedById: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'accounts',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      submittedAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      confirmedById: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'accounts',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      confirmedAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      cancelledById: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'accounts',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      cancelledAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      cancellationReason: {
        type: Sequelize.TEXT,
        allowNull: true,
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

    await queryInterface.addIndex('stock_transfers', ['clientId', 'clientTransferNumber'], {
      unique: true,
      name: 'uniq_stock_transfers_client_number',
    });
    await queryInterface.addIndex('stock_transfers', ['clientId', 'code'], {
      unique: true,
      name: 'uniq_stock_transfers_client_code',
    });
    await queryInterface.addIndex('stock_transfers', ['clientId', 'status'], {
      name: 'idx_stock_transfers_client_status',
    });
    await queryInterface.addIndex('stock_transfers', ['clientId', 'fromLocationId'], {
      name: 'idx_stock_transfers_from_location',
    });
    await queryInterface.addIndex('stock_transfers', ['clientId', 'toLocationId'], {
      name: 'idx_stock_transfers_to_location',
    });

    await queryInterface.createTable('stock_transfer_items', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
      },
      clientId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'clients',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      stockTransferId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'stock_transfers',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      inventoryProductId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'inventory_products',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      productId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'products',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      fromLocationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'locations',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      toLocationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'locations',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      fromBinId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'bins',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      toBinId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'bins',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      status: {
        type: Sequelize.ENUM('DRAFT', 'PENDING', 'TRANSFERRED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      transferredAt: {
        type: Sequelize.DATE,
        allowNull: true,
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

    await queryInterface.addIndex('stock_transfer_items', ['stockTransferId', 'inventoryProductId'], {
      unique: true,
      name: 'uniq_stock_transfer_items_transfer_inv',
    });
    await queryInterface.addIndex('stock_transfer_items', ['clientId', 'inventoryProductId', 'status'], {
      name: 'idx_stock_transfer_items_client_inv_status',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('stock_transfer_items');
    await queryInterface.dropTable('stock_transfers');
  },
};
