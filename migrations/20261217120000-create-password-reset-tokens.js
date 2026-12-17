'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('password_reset_tokens', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
      },
      jti: {
        type: Sequelize.STRING(64),
        allowNull: false,
        unique: true,
      },
      tokenHash: {
        type: Sequelize.STRING(128),
        allowNull: false,
        unique: true,
      },
      accountId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'accounts',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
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
      email: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('ACTIVE', 'USED', 'REVOKED', 'EXPIRED'),
        allowNull: false,
        defaultValue: 'ACTIVE',
      },
      expiresAt: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      usedAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      revokedAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      revokedReason: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      requestedIpAddress: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      requestedUserAgent: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      usedIpAddress: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      usedUserAgent: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      emailDeliveryStatus: {
        type: Sequelize.ENUM('PENDING', 'SENT', 'FAILED'),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      emailMessageId: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      emailError: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      attemptCount: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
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

    await queryInterface.addIndex('password_reset_tokens', ['accountId', 'status'], {
      name: 'idx_password_reset_tokens_account_status',
    });
    await queryInterface.addIndex('password_reset_tokens', ['clientId'], {
      name: 'idx_password_reset_tokens_client_id',
    });
    await queryInterface.addIndex('password_reset_tokens', ['expiresAt'], {
      name: 'idx_password_reset_tokens_expires_at',
    });
    await queryInterface.addIndex('password_reset_tokens', ['email'], {
      name: 'idx_password_reset_tokens_email',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('password_reset_tokens');
  },
};
