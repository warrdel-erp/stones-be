"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn("sales_orders", "shippingAddressId", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: {
        model: "customer_addresses",
        key: "id",
      },
    });

    await queryInterface.changeColumn("packaging_lists", "shippingAddressId", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: {
        model: "customer_addresses",
        key: "id",
      },
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn("sales_orders", "shippingAddressId", {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: {
        model: "customer_addresses",
        key: "id",
      },
    });

    await queryInterface.changeColumn("packaging_lists", "shippingAddressId", {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: {
        model: "customer_addresses",
        key: "id",
      },
    });
  },
};
