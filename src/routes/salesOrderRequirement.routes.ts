import { Router } from "express";
import * as controller from "../controllers/salesOrderRequirement.controller";
import { authenticateUser } from "../middleware/authMiddleware";
import { validateRequest } from "../middleware/validationMiddleware";
import {
  addRequirementLineSchema,
  previewRequirementLineSchema,
  updateAllocationsSchema,
  updateLineDiscountSchema,
} from "../validators/salesOrderRequirement.validator";

const router = Router();

router.get("/:salesOrderId/requirements", authenticateUser, controller.getRequirements);
router.post(
  "/:salesOrderId/requirements/preview",
  authenticateUser,
  validateRequest(previewRequirementLineSchema),
  controller.previewRequirementAllocation
);
router.post("/:salesOrderId/requirements", authenticateUser, validateRequest(addRequirementLineSchema), controller.addRequirementLine);
router.put("/:salesOrderId/requirements/:reqId/allocations", authenticateUser, validateRequest(updateAllocationsSchema), controller.updateAllocations);
router.put("/:salesOrderId/requirements/:reqId/discount", authenticateUser, validateRequest(updateLineDiscountSchema), controller.updateLineDiscount);
router.delete("/:salesOrderId/requirements/:reqId", authenticateUser, controller.deleteRequirementLine);

export default router;
