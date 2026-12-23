import express from "express";
import * as stockTransferController from "../controllers/stockTransfer.controller";
import { authenticateUser } from "../middleware/authMiddleware";
import { validateRequest } from "../middleware/validationMiddleware";
import {
  cancelStockTransferSchema,
  createStockTransferSchema,
  updateStockTransferSchema,
} from "../validators/stockTransfer.validator";

const router = express.Router();

// Inventory product transfer history (placed before /:id)
router.get(
  "/inventory-product/:inventoryProductId/history",
  authenticateUser,
  stockTransferController.getInventoryProductTransferHistory
);

// List stock transfers
router.get("/", authenticateUser, stockTransferController.listStockTransfers);

// Get stock transfer details
router.get("/:id", authenticateUser, stockTransferController.getStockTransferById);

// Create stock transfer (DRAFT or PENDING)
router.post(
  "/",
  authenticateUser,
  validateRequest(createStockTransferSchema),
  stockTransferController.createStockTransfer
);

// Update DRAFT stock transfer
router.put(
  "/:id",
  authenticateUser,
  validateRequest(updateStockTransferSchema),
  stockTransferController.updateStockTransfer
);

// Submit DRAFT -> PENDING (soft-locks inventory items)
router.post("/:id/submit", authenticateUser, stockTransferController.submitStockTransfer);

// Confirm PENDING -> CONFIRMED (relocates items & clears binId)
router.post("/:id/confirm", authenticateUser, stockTransferController.confirmStockTransfer);

// Cancel DRAFT or PENDING -> CANCELLED (releases soft-locks)
router.post(
  "/:id/cancel",
  authenticateUser,
  validateRequest(cancelStockTransferSchema),
  stockTransferController.cancelStockTransfer
);

export default router;
