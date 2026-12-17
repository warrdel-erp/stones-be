"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const indexes = await queryInterface.showIndex("product_finishes");

    // Remove any existing single-column unique index on name (e.g. "name" or "unique_group_name")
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
      await queryInterface.removeIndex("product_finishes", idx.name);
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
      await queryInterface.addConstraint("product_finishes", {
        fields: ["name", "clientId"],
        type: "unique",
        name: "unique_name_clientId_product_finishes",
      });
    }
  },

  down: async (queryInterface, Sequelize) => {
    const indexes = await queryInterface.showIndex("product_finishes");

    const hasComposite = indexes.some(
      (idx) => idx.name === "unique_name_clientId_product_finishes"
    );

    if (hasComposite) {
      await queryInterface.removeIndex(
        "product_finishes",
        "unique_name_clientId_product_finishes"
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
      await queryInterface.addConstraint("product_finishes", {
        fields: ["name"],
        type: "unique",
        name: "name",
      });
    }
  },
};
