"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const rows = await queryInterface.sequelize.query(
        `
        SELECT
          sop.id AS sopId,
          sop.salesOrderId,
          ip.productId,
          sop.unitPrice,
          sop.lineDiscountPercentage,
          COALESCE(sop.clientId, so.clientId) AS clientId,
          COALESCE(sop.locationId, so.locationId) AS locationId
        FROM sales_order_products sop
        INNER JOIN inventory_products ip ON ip.id = sop.inventoryProductId
        INNER JOIN sales_orders so ON so.id = sop.salesOrderId
        WHERE sop.requirement_line_id IS NULL
          AND ip.productId IS NOT NULL
        ORDER BY sop.salesOrderId ASC, sop.id ASC
        `,
        {
          type: Sequelize.QueryTypes.SELECT,
          transaction,
        }
      );

      if (!rows || rows.length === 0) {
        return;
      }

      const groups = new Map();
      for (const row of rows) {
        const unitPrice = Number(row.unitPrice || 0);
        const lineDiscount = Number(row.lineDiscountPercentage || 0);
        const key = `${row.salesOrderId}:${row.productId}:${unitPrice.toFixed(2)}:${lineDiscount.toFixed(2)}`;
        if (!groups.has(key)) {
          groups.set(key, {
            salesOrderId: row.salesOrderId,
            productId: row.productId,
            unitPrice,
            lineDiscountPercentage: lineDiscount,
            clientId: row.clientId,
            locationId: row.locationId,
            sopIds: [],
          });
        }
        groups.get(key).sopIds.push(row.sopId);
      }

      for (const group of groups.values()) {
        const count = group.sopIds.length;
        const [insertId] = await queryInterface.sequelize.query(
          `
          INSERT INTO sales_order_requirement_lines (
            sales_order_id,
            product_id,
            unit_type,
            required_count,
            allocated_count,
            unit_price,
            line_discount_percentage,
            status,
            client_id,
            location_id,
            created_at,
            updated_at
          ) VALUES (
            :salesOrderId,
            :productId,
            'slabs',
            :count,
            :count,
            :unitPrice,
            :lineDiscountPercentage,
            'COMPLETE',
            :clientId,
            :locationId,
            NOW(),
            NOW()
          )
          `,
          {
            type: Sequelize.QueryTypes.INSERT,
            replacements: {
              salesOrderId: group.salesOrderId,
              productId: group.productId,
              count,
              unitPrice: group.unitPrice,
              lineDiscountPercentage: group.lineDiscountPercentage,
              clientId: group.clientId,
              locationId: group.locationId,
            },
            transaction,
          }
        );

        await queryInterface.sequelize.query(
          `
          UPDATE sales_order_products
          SET requirement_line_id = :reqLineId
          WHERE id IN (:sopIds) AND requirement_line_id IS NULL
          `,
          {
            type: Sequelize.QueryTypes.UPDATE,
            replacements: {
              reqLineId: insertId,
              sopIds: group.sopIds,
            },
            transaction,
          }
        );
      }
    });
  },

  down: async () => {
    // Data backfill migration: no destructive rollback
  },
};
