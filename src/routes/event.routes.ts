import { Router } from "express";
import { authenticateUser } from "../middleware/authMiddleware";
import {
  getAllEvents,
  getEventById,
  getEventLogs,
} from "../controllers/event.controller";

const router = Router();

router.use(authenticateUser);

/**
 * GET /api/events
 * List all audit events (paginated).
 *
 * Query params:
 *   page       - page number (default: 1)
 *   limit      - items per page (default: 20, max: 100)
 *   status     - filter by status: PENDING | SUCCESS | FAILED
 *   eventType  - partial match on event type string
 *   userId     - filter by userId
 *   clientId   - filter by clientId
 *   fromDate   - ISO date string (startedAt >=)
 *   toDate     - ISO date string (startedAt <=)
 */
router.get("/", getAllEvents);

/**
 * GET /api/events/:id
 * Get a single audit event by its ID.
 */
router.get("/:id", getEventById);

/**
 * GET /api/events/:id/logs
 * Get all event_log rows that belong to a given event.
 *
 * Query params:
 *   page   - page number (default: 1)
 *   limit  - items per page (default: 50, max: 100)
 *   action - filter by action: CREATE | UPDATE | DELETE
 *   entity - partial match on entity model name
 */
router.get("/:id/logs", getEventLogs);

export default router;
