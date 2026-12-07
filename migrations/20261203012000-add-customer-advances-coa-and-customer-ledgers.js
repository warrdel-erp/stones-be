'use strict';

const SUB_HEADER_ENUM_UP = Array.from({ length: 110 }, (_, i) => `'${i + 1}'`).join(', ');
const SUB_HEADER_ENUM_DOWN = Array.from({ length: 109 }, (_, i) => `'${i + 1}'`).join(', ');

const CUSTOMER_ADVANCES_SUBHEADER_ID = '110';
const CUSTOMER_ADVANCES_SUBHEADER_CODE = 251000;
const OLD_CUSTOMER_ADVANCES_SUBHEADER_ID = '38';

module.exports = {
  up: async (queryInterface) => {
    // 1. Expand ledger_accounts.subHeaderId ENUM to include 110 (2.5.1 Customer Advances)
    await queryInterface.sequelize.query(
      `ALTER TABLE ledger_accounts MODIFY COLUMN subHeaderId ENUM(${SUB_HEADER_ENUM_UP}) NOT NULL`
    );

    // 2. Expand ledger_accounts.referenceType ENUM to include CUSTOMER_ADVANCE
    await queryInterface.sequelize.query(
      `ALTER TABLE ledger_accounts MODIFY COLUMN referenceType ENUM('CUSTOMER', 'CUSTOMER_ADVANCE', 'VENDOR') NULL`
    );

    // 3. Migrate parent Customer Advances ledger and create per-customer child ledgers per client
    const [clients] = await queryInterface.sequelize.query('SELECT id FROM clients');
    const now = new Date();

    for (const client of clients) {
      const clientId = client.id;

      // 3a. Find or create the parent Customer Advances ledger account
      const [existingParents] = await queryInterface.sequelize.query(
        `SELECT id, code, subHeaderId FROM ledger_accounts
         WHERE clientId = :clientId
           AND parentId IS NULL
           AND (\`key\` = 'customer_advances' OR LOWER(name) = 'customer advances')
         LIMIT 1`,
        { replacements: { clientId } }
      );

      let parentId;
      let nextCode = CUSTOMER_ADVANCES_SUBHEADER_CODE + 1;

      if (existingParents.length > 0) {
        parentId = existingParents[0].id;

        const [maxCodeRows] = await queryInterface.sequelize.query(
          `SELECT MAX(code) AS maxCode FROM ledger_accounts
           WHERE clientId = :clientId AND subHeaderId = :subHeaderId`,
          { replacements: { clientId, subHeaderId: CUSTOMER_ADVANCES_SUBHEADER_ID } }
        );

        const parentCode =
          String(existingParents[0].subHeaderId) === CUSTOMER_ADVANCES_SUBHEADER_ID && existingParents[0].code
            ? Number(existingParents[0].code)
            : (maxCodeRows[0]?.maxCode ? Number(maxCodeRows[0].maxCode) + 1 : CUSTOMER_ADVANCES_SUBHEADER_CODE + 1);

        await queryInterface.sequelize.query(
          `UPDATE ledger_accounts
           SET subHeaderId = :subHeaderId,
               \`key\` = 'customer_advances',
               type = 'cr',
               code = :code
           WHERE id = :parentId`,
          {
            replacements: {
              subHeaderId: CUSTOMER_ADVANCES_SUBHEADER_ID,
              code: parentCode,
              parentId,
            },
          }
        );

        nextCode = Math.max(parentCode, Number(maxCodeRows[0]?.maxCode || CUSTOMER_ADVANCES_SUBHEADER_CODE)) + 1;
      } else {
        const [maxCodeRows] = await queryInterface.sequelize.query(
          `SELECT MAX(code) AS maxCode FROM ledger_accounts
           WHERE clientId = :clientId AND subHeaderId = :subHeaderId`,
          { replacements: { clientId, subHeaderId: CUSTOMER_ADVANCES_SUBHEADER_ID } }
        );

        const parentCode = maxCodeRows[0]?.maxCode
          ? Number(maxCodeRows[0].maxCode) + 1
          : CUSTOMER_ADVANCES_SUBHEADER_CODE + 1;

        const [insertResult] = await queryInterface.sequelize.query(
          `INSERT INTO ledger_accounts (name, \`key\`, type, openingBalance, openingDate, subHeaderId, code, clientId, parentId)
           VALUES ('Customer Advances', 'customer_advances', 'cr', 0.00, :now, :subHeaderId, :code, :clientId, NULL)`,
          {
            replacements: {
              now,
              subHeaderId: CUSTOMER_ADVANCES_SUBHEADER_ID,
              code: parentCode,
              clientId,
            },
          }
        );

        parentId = insertResult;
        nextCode = parentCode + 1;
      }

      // 3b. Ensure each customer of this client has a child Customer Advances ledger account
      const [customers] = await queryInterface.sequelize.query(
        'SELECT id, name FROM customers WHERE clientId = :clientId ORDER BY id ASC',
        { replacements: { clientId } }
      );

      const customerAdvanceLedgerMap = new Map();

      for (const customer of customers) {
        const [existingChild] = await queryInterface.sequelize.query(
          `SELECT id FROM ledger_accounts
           WHERE clientId = :clientId
             AND referenceType = 'CUSTOMER_ADVANCE'
             AND referenceId = :customerId
           LIMIT 1`,
          { replacements: { clientId, customerId: customer.id } }
        );

        if (existingChild.length > 0) {
          customerAdvanceLedgerMap.set(customer.id, existingChild[0].id);
          await queryInterface.sequelize.query(
            `UPDATE ledger_accounts
             SET parentId = :parentId, subHeaderId = :subHeaderId
             WHERE id = :id`,
            {
              replacements: {
                parentId,
                subHeaderId: CUSTOMER_ADVANCES_SUBHEADER_ID,
                id: existingChild[0].id,
              },
            }
          );
        } else {
          const [insertedChildId] = await queryInterface.sequelize.query(
            `INSERT INTO ledger_accounts (name, type, openingBalance, openingDate, subHeaderId, code, referenceType, referenceId, parentId, clientId)
             VALUES (:name, 'cr', 0.00, :now, :subHeaderId, :code, 'CUSTOMER_ADVANCE', :customerId, :parentId, :clientId)`,
            {
              replacements: {
                name: customer.name,
                now,
                subHeaderId: CUSTOMER_ADVANCES_SUBHEADER_ID,
                code: nextCode,
                customerId: customer.id,
                parentId,
                clientId,
              },
            }
          );
          customerAdvanceLedgerMap.set(customer.id, insertedChildId);
          nextCode += 1;
        }
      }

      // 3c. Re-point existing ADVANCE_DEPOSIT journal entries from the parent ledger to each customer's child advance ledger
      const [advanceDeposits] = await queryInterface.sequelize.query(
        `SELECT ad.id AS depositId, so.customerId AS customerId
         FROM advanced_deposits ad
         INNER JOIN sales_orders so ON so.id = ad.salesOrderId
         WHERE so.clientId = :clientId`,
        { replacements: { clientId } }
      );

      for (const row of advanceDeposits) {
        const childLedgerId = customerAdvanceLedgerMap.get(row.customerId);
        if (!childLedgerId) continue;

        await queryInterface.sequelize.query(
          `UPDATE journal_entries
           SET ledgerId = :childLedgerId
           WHERE clientId = :clientId
             AND referenceType = 'ADVANCE_DEPOSIT'
             AND referenceId = :depositId
             AND ledgerId = :parentId`,
          {
            replacements: {
              childLedgerId,
              clientId,
              depositId: row.depositId,
              parentId,
            },
          }
        );

        await queryInterface.sequelize.query(
          `UPDATE journal_entries
           SET partyLedgerAccountId = :childLedgerId
           WHERE clientId = :clientId
             AND referenceType = 'ADVANCE_DEPOSIT'
             AND referenceId = :depositId
             AND partyLedgerAccountId = :parentId`,
          {
            replacements: {
              childLedgerId,
              clientId,
              depositId: row.depositId,
              parentId,
            },
          }
        );
      }
    }
  },

  down: async (queryInterface) => {
    const [clients] = await queryInterface.sequelize.query('SELECT id FROM clients');

    for (const client of clients) {
      const clientId = client.id;

      const [parents] = await queryInterface.sequelize.query(
        `SELECT id FROM ledger_accounts
         WHERE clientId = :clientId AND \`key\` = 'customer_advances'
         LIMIT 1`,
        { replacements: { clientId } }
      );

      if (parents.length > 0) {
        const parentId = parents[0].id;

        const [children] = await queryInterface.sequelize.query(
          `SELECT id FROM ledger_accounts
           WHERE clientId = :clientId AND referenceType = 'CUSTOMER_ADVANCE'`,
          { replacements: { clientId } }
        );

        if (children.length > 0) {
          const childIds = children.map((c) => c.id);

          await queryInterface.sequelize.query(
            `UPDATE journal_entries
             SET ledgerId = :parentId
             WHERE clientId = :clientId AND ledgerId IN (:childIds)`,
            { replacements: { parentId, clientId, childIds } }
          );

          await queryInterface.sequelize.query(
            `UPDATE journal_entries
             SET partyLedgerAccountId = :parentId
             WHERE clientId = :clientId AND partyLedgerAccountId IN (:childIds)`,
            { replacements: { parentId, clientId, childIds } }
          );

          await queryInterface.sequelize.query(
            `DELETE FROM ledger_accounts WHERE id IN (:childIds)`,
            { replacements: { childIds } }
          );
        }

        await queryInterface.sequelize.query(
          `UPDATE ledger_accounts
           SET subHeaderId = :oldSubHeaderId
           WHERE id = :parentId`,
          { replacements: { oldSubHeaderId: OLD_CUSTOMER_ADVANCES_SUBHEADER_ID, parentId } }
        );
      }
    }

    await queryInterface.sequelize.query(
      `ALTER TABLE ledger_accounts MODIFY COLUMN referenceType ENUM('CUSTOMER', 'VENDOR') NULL`
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE ledger_accounts MODIFY COLUMN subHeaderId ENUM(${SUB_HEADER_ENUM_DOWN}) NOT NULL`
    );
  },
};
