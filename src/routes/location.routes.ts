import { Router } from "express";
import { authenticateUser, requirePermission } from "../middleware/authMiddleware";
import { validateRequest } from "../middleware/validationMiddleware";
import { createLocationSchema, updateLocationSchema } from "../validators";
import { PERMISSIONS } from "../constants/permissions";
import * as locationController from "../controllers/location.controller";

const router = Router();

router.use(authenticateUser);

// Create location
router.post(
  "/",
  requirePermission(PERMISSIONS.MANAGE_LOCATIONS.value),
  validateRequest(createLocationSchema),
  locationController.createLocation
);

// Get location by id
router.get("/:id", locationController.getLocationById);

// Update location
router.put(
  "/:id",
  requirePermission(PERMISSIONS.MANAGE_LOCATIONS.value),
  validateRequest(updateLocationSchema),
  locationController.updateLocation
);

export default router;


