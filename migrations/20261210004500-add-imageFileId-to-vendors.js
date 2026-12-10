"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tableDesc = await queryInterface.describeTable("vendors");
    if (!tableDesc.imageFileId) {
      await queryInterface.addColumn("vendors", "imageFileId", {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: "s3_files",
          key: "id",
        },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        comment: "Reference to the s3_files record for the vendor/supplier profile/logo image",
      });
    }
  },

  async down(queryInterface) {
    const tableDesc = await queryInterface.describeTable("vendors");
    if (tableDesc.imageFileId) {
      await queryInterface.removeColumn("vendors", "imageFileId");
    }
  },
};
