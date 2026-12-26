import { Router } from "express";
import { authenticateUser } from "../middleware/authMiddleware";
import { validateRequest } from "../middleware/validationMiddleware";
import {
  batchReadStatusSchema,
  markReadSchema,
} from "../validators/readStatus.validator";
import {
  getBatchReadStatusController,
  getTabUnreadSummaryController,
  markRecordAsReadController,
} from "../controllers/readStatus.controller";

const router = Router();

router.use(authenticateUser);

// Mark a single record as read for the authenticated account
router.post(
  "/mark",
  validateRequest(markReadSchema),
  markRecordAsReadController
);

// Fetch read statuses for a batch of record IDs of a given entity type
router.post(
  "/batch",
  validateRequest(batchReadStatusSchema),
  getBatchReadStatusController
);

// Fetch per-tab unread indicators for a tabbed list entity
router.get("/tab-summary/:entityType", getTabUnreadSummaryController);

export default router;
