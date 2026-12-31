'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // 1. Create sipl_files table if it does not exist
    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) => (typeof t === 'string' ? t : t.tableName || Object.values(t)[0]));

    if (!normalizedTables.includes('sipl_files')) {
      await queryInterface.createTable('sipl_files', {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        siplId: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'sipls', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        s3FileId: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 's3_files', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        fileType: {
          type: Sequelize.ENUM('sipl_document', 'packaging_data', 'vendor_bill'),
          allowNull: false,
          defaultValue: 'sipl_document',
        },
        billId: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'bills', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        clientId: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'clients', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        uploadedById: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'accounts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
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

      await queryInterface.addIndex('sipl_files', ['siplId']);
      await queryInterface.addIndex('sipl_files', ['clientId']);
      await queryInterface.addIndex('sipl_files', ['billId']);

      // Backfill existing legacy single SIPL PDFs as 'sipl_document'
      await queryInterface.sequelize.query(`
        INSERT INTO sipl_files (siplId, s3FileId, fileType, billId, clientId, uploadedById, createdAt, updatedAt)
        SELECT s.id, s.s3FileId, 'sipl_document', NULL, s.clientId, f.uploadedById, COALESCE(f.createdAt, s.createdAt), COALESCE(f.updatedAt, s.updatedAt)
        FROM sipls s
        INNER JOIN s3_files f ON f.id = s.s3FileId AND f.deletedAt IS NULL
        WHERE s.s3FileId IS NOT NULL
      `);
    }

    // 2. Add siplFileId column to temp_ai_extracted_sipl_items
    const tempTableInfo = await queryInterface.describeTable('temp_ai_extracted_sipl_items');
    if (!tempTableInfo.siplFileId) {
      await queryInterface.addColumn('temp_ai_extracted_sipl_items', 'siplFileId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'sipl_files', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      });
    }
  },

  down: async (queryInterface) => {
    const tempTableInfo = await queryInterface.describeTable('temp_ai_extracted_sipl_items');
    if (tempTableInfo.siplFileId) {
      await queryInterface.removeColumn('temp_ai_extracted_sipl_items', 'siplFileId');
    }

    const tables = await queryInterface.showAllTables();
    const normalizedTables = tables.map((t) => (typeof t === 'string' ? t : t.tableName || Object.values(t)[0]));
    if (normalizedTables.includes('sipl_files')) {
      await queryInterface.dropTable('sipl_files');
    }
  },
};
