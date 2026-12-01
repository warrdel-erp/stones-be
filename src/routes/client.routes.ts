import { Router } from "express";
import * as clientController from "../controllers/client.controller";
import { authenticateUser } from "../middleware/authMiddleware";
import { validateRequest } from "../middleware/validationMiddleware";
import { uploadCSV } from "../middleware/uploadMiddleware";
import { deleteClientAccountSchema, registerClientSchema } from "../validators";

const router = Router();

// Route to register a new client
router.post("/register", validateRequest(registerClientSchema), clientController.registerClientHandler);

// Public route to get default ledger accounts template
router.get("/default-ledger-accounts", clientController.getDefaultLedgerAccountsTemplateHandler);

// Public route to parse Excel or CSV file during registration
router.post("/parse-ledger-upload", uploadCSV.single("file"), clientController.parseLedgerUploadHandler);

// Get all clients with pagination and optional search filtering
router.get("/", clientController.getClients);

// Organization Profile routes
router.get("/company", authenticateUser, clientController.getCompanyProfileHandler);
router.put("/company", authenticateUser, clientController.updateCompanyProfileHandler);

// Get current client's QR code info
router.get("/myQrCode", authenticateUser, clientController.getMyQrCodeHandler);

// Update Sales & Pricing defaults
router.get("/sales-settings", authenticateUser, clientController.getSalesSettingsHandler);
router.put("/sales-settings", authenticateUser, clientController.updateSalesSettingsHandler);

// Get client by ID
router.get("/:id", authenticateUser, clientController.getClientById);

// Update an existing client by ID
router.put("/:id", clientController.updateClient);

// Public route: permanently delete a client account (requires email + password for confirmation)
router.delete("/deleteAccount", validateRequest(deleteClientAccountSchema), clientController.deleteClientAccountHandler);

export default router;
