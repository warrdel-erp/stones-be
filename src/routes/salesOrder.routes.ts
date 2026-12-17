import { Router } from "express";
import * as salesOrderController from "../controllers/salesOrder.controller";
import * as packagingListController from "../controllers/packagingList.controller";
import * as salesOrderProductController from "../controllers/salesOrderProduct.controller";
import { authenticateUser } from "../middleware/authMiddleware";

import { validateRequest } from "../middleware/validationMiddleware";
import { createSalesOrderSchema, updateSalesOrderDiscountSchema, updateSalesOrderSchema } from "../validators/salesOrder.validator";

const router = Router();

// Create a new SO
router.post("/", authenticateUser, validateRequest(createSalesOrderSchema), salesOrderController.createSalesOrder);

// Get All SO
router.get("/", authenticateUser, salesOrderController.getAllSalesOrders);

// Get packaging list by SO id
router.get("/:salesOrderId/loadingOrder", authenticateUser, packagingListController.getPackagingListsBySalesOrderId);

// Update requested sales order product
router.put("/salesOrderProducts/bulk", authenticateUser, salesOrderProductController.updateSalesOrderProducts);

// Get new SO number
router.get("/newSoNumber", authenticateUser, salesOrderController.getNewSoNumber);

// Get Paid Amount for a SO
router.get("/paidAmount/:id", authenticateUser, salesOrderController.getPaidAmountForSO)

// Get SO Summary
router.get("/:id/summary", authenticateUser, salesOrderController.getSalesOrderSummary);

// Get SO by Id for Create LO
router.get("/:id/forCreateLO", authenticateUser, salesOrderController.getSalesOrderByIdForCreateLO);
router.get("/:id/forCreateActualLO", authenticateUser, salesOrderController.getSalesOrderByIdForCreateActualLO);
router.get("/:id/forCreateInvoice", authenticateUser, salesOrderController.getSalesOrderByIdForCreateInvoice);

// Update Sales Order Tax
router.put("/:id/tax", authenticateUser, salesOrderController.updateSalesOrderTax);

// Update Sales Order Discount
router.put(
  "/:id/discount",
  authenticateUser,
  validateRequest(updateSalesOrderDiscountSchema),
  salesOrderController.updateSalesOrderDiscount
);

// Publish Sales Order
router.put("/:id/publish", authenticateUser, salesOrderController.publishSalesOrder);

// Cancel Sales Order
router.put("/:id/cancel", authenticateUser, salesOrderController.cancelSalesOrder);

// Update Sales Order
router.put(
  "/:id",
  authenticateUser,
  validateRequest(updateSalesOrderSchema),
  salesOrderController.updateSalesOrder
);

// Get SO by Id
router.get("/:id", authenticateUser, salesOrderController.getSalesOrderById);

export default router;
