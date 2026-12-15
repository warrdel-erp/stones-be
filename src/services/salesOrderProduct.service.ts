import * as salesOrderProductRepository from "../repositories/salesOrderProduct.repository";
import * as slabRepository from "../repositories/slab.repository";
import * as salesOrderRepository from '../repositories/salesOrder.repository'
import * as soProductSwapHistoryRepository from "../repositories/soProductSwapHistory.repository";
import * as holdRepository from "../repositories/hold.repository";
import { AppError } from "../helper/appError";
import { sequelize } from "../config/database";
import { INVENTORY_ITEM_STATUS, SALES_TAX } from "../constants";
import * as inventoryProductRepository from "../repositories/inventoryProduct.repository";
import { Transaction } from "sequelize";
import { SALE_ORDER_PRODUCT_STAGES, SALES_ORDER_STATUS } from "../constants/tableTypes";
import * as models from "../models";
import { scoped } from "../utils/scoped";
import { withAuditEvent } from "./audit.service";
import { AUDIT_EVENTS } from "../constants/auditEvents";

// Create multiple SalesOrderProduct entries
export const createSalesOrderProducts = async (products: any[], salesOrderId: number, transaction?: Transaction) => {
  const executeCreate = async (tx: Transaction) => {
    const createdProducts = [];
    for (const product of products) {
      const inventoryProduct: any = await inventoryProductRepository.findInventoryProductById(product.inventoryProductId, tx);

      // Validate unitPrice is greater than 0
      const priceNum = Number(product.unitPrice);
      if (product.unitPrice === undefined || product.unitPrice === null || isNaN(priceNum) || priceNum <= 0) {
        throw new AppError("Selling price must be greater than 0", 400);
      }

      // can't add to SO if it is in hold (check inventoryProduct hold)
      const hold = await holdRepository.findHoldByInventoryProductId(product.inventoryProductId, tx);
      if (hold) {
        const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(salesOrderId, tx);
        if (!salesOrder?.holdId || salesOrder.holdId !== hold.holdId) {
          const itemCode = inventoryProduct?.combinedNumber || `ID: ${product.inventoryProductId}`;
          throw new AppError(`Inventory product ${itemCode} is on hold`, 400);
        }
      }

      if (inventoryProduct.status !== INVENTORY_ITEM_STATUS.IN_INVENTORY) {
        const itemCode = inventoryProduct?.combinedNumber || `ID: ${product.inventoryProductId}`;
        throw new AppError(`Inventory product ${itemCode} is not in inventory. Status is ${inventoryProduct.status}`, 400);
      }

      // Calculate receivingAreaSqFt if it's a slab type
      let receivingAreaSqFt = null;
      if (inventoryProduct.isSlabType) {
        const slab: any = await slabRepository.getSlabByInventoryProductId(product.inventoryProductId, tx);
        if (slab) {
          receivingAreaSqFt = slab.receivedSqrFt;
        }
      }

      const salesOrder: any = await salesOrderRepository.getSimpleSalesOrder(salesOrderId, tx);

      // Create new sales order product entry
      const newProduct = await salesOrderProductRepository.createSalesOrderProduct(
        {
          ...product,
          salesOrderId,
          isSlabType: inventoryProduct.isSlabType,
          taxPercentage: SALES_TAX.find((e) => e.id == salesOrder?.taxId)?.value || 0,
          soDiscountPercentage: Number(salesOrder?.discountPercentage) || 0,
          receivingAreaSqFt,
        },
        tx
      );

      // Update inventory product status to ALLOCATED
      await inventoryProductRepository.updateInventoryProductStatusById(
        product.inventoryProductId,
        INVENTORY_ITEM_STATUS.ALLOCATED,
        tx
      );

      createdProducts.push(newProduct);
    }
    return createdProducts;
  };

  if (transaction) {
    return await executeCreate(transaction);
  }
  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_PRODUCT_ADD, async ({ transaction: tx }) => {
    return await executeCreate(tx);
  });
};

// Update multiple SalesOrderProduct entries
export const updateSalesOrderProducts = async (products: any[], transaction?: Transaction) => {
  const executeUpdate = async (tx: Transaction) => {
    const updatedProducts = [];
    for (const product of products) {
      if (!product.id) {
        throw new AppError("Product id is required for update", 400);
      }

      if (product.discountPercentage !== undefined && (Number(product.discountPercentage) > 100 || Number(product.discountPercentage) < 0)) {
        throw new AppError("Discount percentage must be between 0 and 100", 400);
      }

      // Fetch existing product with SOid because update should happen when product belongs to given SO
      const existingProduct = await salesOrderProductRepository.findByIdSimple(
        product.id,
        tx
      );

      if (!existingProduct) {
        throw new AppError(`Invalid Id '${product.id}' or so product does not exists`, 400);
      }

      if (existingProduct.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED) {
        throw new AppError(`Cannot modify product ${product.id} because it is already invoiced.`, 400);
      }

      // Prevent updating `inventoryProductId` & `salesOrderId`
      await salesOrderProductRepository.updateSalesOrderProduct(product.id, product, tx);

      updatedProducts.push({ id: product.id, ...product });
    }
    return updatedProducts;
  };

  if (transaction) {
    return await executeUpdate(transaction);
  }
  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_PRODUCT_UPDATE, async ({ transaction: tx }) => {
    return await executeUpdate(tx);
  });
};

// Fetch all SalesOrderProducts linked to a SalesOrder
export const getSalesOrderProducts = async (salesOrderId: number) => {
  return await salesOrderProductRepository.getSalesOrderProductsBySalesOrderId(salesOrderId);
};

// Validate that all sales order product IDs exist and belong to the same sales order
export const validateSalesOrderProducts = async (soProducts: any[]) => {
  if (!soProducts || soProducts.length === 0) {
    throw new AppError("Sales order products are required", 400);
  }

  // Extract IDs from the objects
  const soProductIds = soProducts.map(product => product.id).filter(id => id);

  // Check if all products have IDs
  const productsWithoutId = soProducts.filter(product => !product.id);
  if (productsWithoutId.length > 0) {
    throw new AppError("All sales order products must have an id", 400);
  }

  // Fetch all products by IDs
  const fetchedProducts = await Promise.all(
    soProductIds.map(id => salesOrderProductRepository.findByIdSimple(id))
  );

  // Check if all products exist
  const notFoundIds = soProductIds.filter((_, index) => !fetchedProducts[index]);
  if (notFoundIds.length > 0) {
    throw new AppError(`Sales order products not found: ${notFoundIds.join(", ")}`, 404);
  }

  // Extract salesOrderIds from all products
  const salesOrderIds = fetchedProducts.map((product: any) => product.salesOrderId);
  const uniqueSalesOrderIds = [...new Set(salesOrderIds)];

  // Check if all products belong to the same sales order
  if (uniqueSalesOrderIds.length > 1) {
    throw new AppError(
      `Sales order products belong to different sales orders: ${uniqueSalesOrderIds.join(", ")}`,
      400
    );
  }

  const salesOrderId = uniqueSalesOrderIds[0];

  return {
    salesOrderId
  };
};

export const updatePickedStatus = async (soProductId: number, picked: boolean) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_PRODUCT_PICK, async ({ transaction }) => {
    const soProduct = await salesOrderProductRepository.getSOproductWithSOAndLO(soProductId);

    if (!soProduct) {
      throw new AppError("Sales Order Product not found.", 400);
    }

    // If sales order is not in PENDING status, it can't be picked.
    if (soProduct.salesOrder.status !== SALES_ORDER_STATUS.OPEN) {
      throw new AppError(`Packaging List is in ${soProduct.saleOrder.status}. So product can't be picked.`, 400);
    }

    // If sales order is not in PENDING status, it can't be picked.
    if (soProduct.stage.status === SALE_ORDER_PRODUCT_STAGES.INVOICED) {
      throw new AppError(`Product is already invoiced. So product can't be picked`, 400);
    }

    return await salesOrderProductRepository.updatePickedStatus(soProductId, picked, transaction);
  });
};

export const swapSalesOrderProduct = async (salesOrderProductId: number, data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_PRODUCT_SWAP, async ({ transaction }) => {
    const { id, ...salesOrderProduct } = await salesOrderProductRepository.findByIdSimple(salesOrderProductId, transaction);

    if (!salesOrderProduct) {
      throw new Error("Sales Order Product not found.");
    }

    if (salesOrderProduct.picked) {
      throw new Error("Product cannot be swapped as it is already picked.");
    }

    if (salesOrderProduct.stage === SALE_ORDER_PRODUCT_STAGES.INVOICED) {
      throw new Error("Product cannot be swapped as it is already invoiced.");
    }

    // Store Swap History
    await soProductSwapHistoryRepository.createSoProductSwapHistory(
      {
        ...salesOrderProduct,
        salesProductId: salesOrderProductId,
      },
      transaction
    );

    // Update Sales Order Product
    await salesOrderProductRepository.updateSalesOrderProduct(salesOrderProductId, { ...data, inventoryProductId: data.newInventoryProductId }, transaction);

    // set new inventory product status as ALLOCATED
    await inventoryProductRepository.updateInventoryProductStatusById(
      data.newInventoryProductId,
      INVENTORY_ITEM_STATUS.ALLOCATED,
      transaction
    );

    // reset old inventory product status as IN_INVENTORY
    await inventoryProductRepository.updateInventoryProductStatusById(
      salesOrderProduct.inventoryProductId,
      INVENTORY_ITEM_STATUS.IN_INVENTORY,
      transaction
    );

    return { message: "Sales Order Product swapped successfully" };
  });
};

export const getSwapHistory = async (salesOrderProductId: number) => {
  // Verify that the sales order product exists
  const salesOrderProduct = await salesOrderProductRepository.findByIdSimple(salesOrderProductId);

  if (!salesOrderProduct) {
    throw new AppError("Sales Order Product not found", 404);
  }

  // Get swap history
  const swapHistory = await soProductSwapHistoryRepository.getSwapHistoryBySalesProductId(salesOrderProductId);

  return swapHistory;
};

export const deleteSalesOrderProduct = async (soProductId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.SALES_ORDER_PRODUCT_DELETE, async ({ transaction }) => {
    // Find the sales order product
    const salesOrderProduct = await salesOrderProductRepository.findByIdSimple(soProductId, transaction);

    if (!salesOrderProduct) {
      throw new AppError("Sales Order Product not found", 404);
    }

    // Only allow deletion if stage is "saleOrder" and not in a packaging list
    if (salesOrderProduct.stage !== SALE_ORDER_PRODUCT_STAGES.SALES_ORDER || salesOrderProduct.packagingListId) {
      throw new AppError(
        `Cannot delete sales order product. Product is currently in stage "${salesOrderProduct.stage}" or has been added to a Packaging List.`,
        400
      );
    }

    // Revert inventory product status back to IN_INVENTORY
    await inventoryProductRepository.updateInventoryProductStatusById(
      salesOrderProduct.inventoryProductId,
      INVENTORY_ITEM_STATUS.IN_INVENTORY,
      transaction
    );

    // Delete the sales order product
    await salesOrderProductRepository.deleteSalesOrderProduct(soProductId, transaction);

    // If linked to a requirement line, update allocatedCount and status
    if (salesOrderProduct.requirementLineId) {
      const reqLine: any = await scoped(models.SalesOrderRequirementLine).findByPk(
        salesOrderProduct.requirementLineId,
        { transaction }
      );

      if (reqLine) {
        let remainingAllocated = 0;
        if (reqLine.unitType === "sqft") {
          const remainingProducts = await scoped(models.SalesOrderProduct).findAll({
            where: { requirementLineId: salesOrderProduct.requirementLineId },
            attributes: ["receivingAreaSqFt"],
            transaction,
          });
          remainingAllocated = Math.round(
            remainingProducts.reduce((sum: number, p: any) => sum + (Number(p.receivingAreaSqFt) || 0), 0) * 100
          ) / 100;
        } else {
          remainingAllocated = await scoped(models.SalesOrderProduct).count({
            where: {
              requirementLineId: salesOrderProduct.requirementLineId,
            },
            transaction,
          });
        }

        const required = Number(reqLine.requiredCount || 0);
        let status = "PENDING";
        if (remainingAllocated >= required && required > 0) {
          status = "COMPLETE";
        } else if (remainingAllocated > 0) {
          status = "PARTIAL";
        }
        await scoped(models.SalesOrderRequirementLine).update(
          { allocatedCount: remainingAllocated, status },
          { where: { id: reqLine.id }, transaction, individualHooks: true }
        );
      }
    }

    return { message: "Sales Order Product deleted successfully" };
  });
};
