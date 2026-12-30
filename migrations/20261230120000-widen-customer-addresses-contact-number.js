'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('customer_addresses', 'contactNumber', {
      type: Sequelize.STRING(25),
      allowNull: true,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('customer_addresses', 'contactNumber', {
      type: Sequelize.STRING(15),
      allowNull: true,
    });
  },
};
