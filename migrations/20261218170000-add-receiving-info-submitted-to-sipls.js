'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const siplTable = await queryInterface.describeTable('sipls');
    if (!siplTable.receivingInfoSubmitted) {
      await queryInterface.addColumn('sipls', 'receivingInfoSubmitted', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });

      // Backfill existing SIPLs whose inventory has already been received
      await queryInterface.sequelize.query(
        'UPDATE sipls SET receivingInfoSubmitted = true WHERE inventoryReceived = true'
      );
    }
  },

  down: async (queryInterface) => {
    const siplTable = await queryInterface.describeTable('sipls');
    if (siplTable.receivingInfoSubmitted) {
      await queryInterface.removeColumn('sipls', 'receivingInfoSubmitted');
    }
  },
};
