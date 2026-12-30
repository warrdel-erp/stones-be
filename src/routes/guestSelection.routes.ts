import express from "express";
import { authenticateUser } from "../middleware/authMiddleware";
import { validateRequest } from "../middleware/validationMiddleware";
import * as guestSelectionController from "../controllers/guestSelection.controller";
import {
  convertGuestSelectionToQuotationSchema,
  convertGuestSelectionToSalesOrderSchema,
} from "../validators/guestSelection.validator";

const router = express.Router();

// Public routes (for Guest User on Mobile / Web)
router.get("/public/client/:qrCode", guestSelectionController.getClientByQrHandler);
router.get("/public/inventory-product/:qrCode", guestSelectionController.getInventoryProductByQrHandler);
router.get("/public/product/:productId", guestSelectionController.getProductByQrHandler);
router.post("/public/submit", guestSelectionController.submitGuestSelectionHandler);

// Authenticated CRM routes (for Client users in CRM)
router.get("/", authenticateUser, guestSelectionController.getGuestSelectionsHandler);
router.get("/:id", authenticateUser, guestSelectionController.getGuestSelectionByIdHandler);
router.delete("/:id", authenticateUser, guestSelectionController.deleteGuestSelectionHandler);
router.put("/:id/status", authenticateUser, guestSelectionController.updateGuestSelectionStatusHandler);
router.post(
  "/:id/create-sales-order",
  authenticateUser,
  validateRequest(convertGuestSelectionToSalesOrderSchema),
  guestSelectionController.convertToSalesOrderHandler
);
router.post(
  "/:id/create-quotation",
  authenticateUser,
  validateRequest(convertGuestSelectionToQuotationSchema),
  guestSelectionController.convertToQuotationHandler
);

export default router;
