import { Router } from "express";
import {
    getDriverDeliveries,
    getDriverCurrentDeliveries,
    getDriverCompletedDeliveries,
    driverStartDelivery,
    driverCompleteDelivery
} from "../controllers/driverDelivery.controller";
import { authenticateUser, requirePermission } from "../middleware/authMiddleware";
import { PERMISSIONS } from "../constants/permissions";

const router = Router();

router.use(authenticateUser, requirePermission(PERMISSIONS.MY_DELIVERIES.value));

router.get("/", getDriverDeliveries);
router.get("/current", getDriverCurrentDeliveries);
router.get("/completed", getDriverCompletedDeliveries);
router.put("/:deliveryId/start", driverStartDelivery);
router.put("/:deliveryId/complete", driverCompleteDelivery);

export default router;
