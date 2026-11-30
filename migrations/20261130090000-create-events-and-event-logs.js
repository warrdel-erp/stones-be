'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // 1. Create `events` table
    await queryInterface.createTable('events', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      eventType: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('PENDING', 'SUCCESS', 'FAILED'),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      userId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'users',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      clientId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'clients',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      companyId: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      metadata: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      errorMessage: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      startedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      completedAt: {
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

    try {
      await queryInterface.addIndex('events', ['eventType'], { name: 'events_eventType_idx' });
      await queryInterface.addIndex('events', ['status'], { name: 'events_status_idx' });
      await queryInterface.addIndex('events', ['userId'], { name: 'events_userId_idx' });
      await queryInterface.addIndex('events', ['clientId'], { name: 'events_clientId_idx' });
      await queryInterface.addIndex('events', ['createdAt'], { name: 'events_createdAt_idx' });
    } catch (e) {
      console.warn('Index creation on events table skipped or already exists:', e.message);
    }

    // 2. Create `event_logs` table
    await queryInterface.createTable('event_logs', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      eventId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'events',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      action: {
        type: Sequelize.ENUM('CREATE', 'UPDATE', 'DELETE'),
        allowNull: false,
      },
      entity: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      entityId: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      oldData: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      newData: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      diff: {
        type: Sequelize.JSON,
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

    try {
      await queryInterface.addIndex('event_logs', ['eventId'], { name: 'event_logs_eventId_idx' });
      await queryInterface.addIndex('event_logs', ['entity', 'entityId'], { name: 'event_logs_entity_entityId_idx' });
      await queryInterface.addIndex('event_logs', ['createdAt'], { name: 'event_logs_createdAt_idx' });
    } catch (e) {
      console.warn('Index creation on event_logs table skipped or already exists:', e.message);
    }
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.dropTable('event_logs');
    await queryInterface.dropTable('events');
  },
};
