"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const indexes = await queryInterface.showIndex("product_base_colors");

    // Remove any existing single-column unique index on name (e.g. "name" or "unique_base_color_name")
    const nameUniqueIndexes = indexes.filter(
      (idx) =>
        idx.unique &&
        !idx.primary &&
        idx.fields.length === 1 &&
        (idx.fields[0].attribute === "name" ||
          idx.fields[0].column === "name" ||
          idx.fields[0].name === "name")
    );

    for (const idx of nameUniqueIndexes) {
      await queryInterface.removeIndex("product_base_colors", idx.name);
    }

    // Add composite unique constraint (name + clientId) if not already present
    const hasCompositeUnique = indexes.some(
      (idx) =>
        idx.unique &&
        idx.fields.length === 2 &&
        idx.fields.some((f) => (f.attribute || f.column || f.name) === "name") &&
        idx.fields.some((f) => (f.attribute || f.column || f.name) === "clientId")
    );

    if (!hasCompositeUnique) {
      await queryInterface.addConstraint("product_base_colors", {
        fields: ["name", "clientId"],
        type: "unique",
        name: "unique_name_clientId_product_base_colors",
      });
    }
  },

  down: async (queryInterface, Sequelize) => {
    const indexes = await queryInterface.showIndex("product_base_colors");

    const hasComposite = indexes.some(
      (idx) => idx.name === "unique_name_clientId_product_base_colors"
    );

    if (hasComposite) {
      await queryInterface.removeIndex(
        "product_base_colors",
        "unique_name_clientId_product_base_colors"
      );
    }

    const hasNameUnique = indexes.some(
      (idx) =>
        idx.unique &&
        !idx.primary &&
        idx.fields.length === 1 &&
        (idx.fields[0].attribute === "name" ||
          idx.fields[0].column === "name" ||
          idx.fields[0].name === "name")
    );

    if (!hasNameUnique) {
      await queryInterface.addConstraint("product_base_colors", {
        fields: ["name"],
        type: "unique",
        name: "name",
      });
    }
  },
};
