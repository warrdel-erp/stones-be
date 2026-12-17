"use strict";

const crypto = require("crypto");

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // 1. Backfill missing accountId on Advanced Deposit payments from advanced_deposits
    await queryInterface.sequelize.query(`
      UPDATE payments p
      INNER JOIN advanced_deposits ad
        ON p.paymentFor = 'ADVANCED_DEPOSIT' AND p.paymentForId = ad.id
      SET p.accountId = ad.accountId
      WHERE p.accountId IS NULL AND ad.accountId IS NOT NULL
    `);

    // 2. Collect existing transactionCodes per clientId to guarantee uniqueness
    const [existingRows] = await queryInterface.sequelize.query(`
      SELECT clientId, transactionCode
      FROM payments
      WHERE transactionCode IS NOT NULL AND TRIM(transactionCode) <> ''
    `);

    const usedCodesByClient = new Map();
    for (const row of existingRows) {
      const key = String(row.clientId ?? "null");
      if (!usedCodesByClient.has(key)) {
        usedCodesByClient.set(key, new Set());
      }
      usedCodesByClient.get(key).add(row.transactionCode);
    }

    // 3. Backfill missing/blank transactionCodes with unique random strings
    const [missingRows] = await queryInterface.sequelize.query(`
      SELECT id, clientId
      FROM payments
      WHERE transactionCode IS NULL OR TRIM(transactionCode) = ''
    `);

    for (const row of missingRows) {
      const key = String(row.clientId ?? "null");
      if (!usedCodesByClient.has(key)) {
        usedCodesByClient.set(key, new Set());
      }
      const usedSet = usedCodesByClient.get(key);

      let code;
      do {
        code = `TXN-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      } while (usedSet.has(code));

      usedSet.add(code);

      await queryInterface.sequelize.query(
        `UPDATE payments SET transactionCode = :code WHERE id = :id`,
        {
          replacements: { code, id: row.id },
        }
      );
    }

    // 4. Enforce NOT NULL constraint on payments.transactionCode
    await queryInterface.changeColumn("payments", "transactionCode", {
      type: Sequelize.STRING,
      allowNull: false,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn("payments", "transactionCode", {
      type: Sequelize.STRING,
      allowNull: true,
    });
  },
};
