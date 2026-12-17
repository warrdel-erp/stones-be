import { Router } from "express";
import * as authController from "../controllers/auth.controller";
import * as accountController from "../controllers/account.controller";
import * as passwordResetController from "../controllers/passwordReset.controller";
import { authenticateUser } from "../middleware/authMiddleware";
import { validateRequest } from "../middleware/validationMiddleware";
import { forgotPasswordLimiter, resetPasswordLimiter } from "../middleware/rateLimiter";
import {
    changePasswordSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
    verifyResetTokenSchema,
} from "../validators/auth.validator";

const router = Router();

// Login route for both users and clients
router.post("/login", authController.login);

// Forgot / Reset password flow (public, rate-limited, JWT + DB tracked)
router.post(
    "/forgot-password",
    forgotPasswordLimiter,
    validateRequest(forgotPasswordSchema),
    passwordResetController.forgotPassword
);
router.post(
    "/verify-reset-token",
    resetPasswordLimiter,
    validateRequest(verifyResetTokenSchema),
    passwordResetController.verifyResetToken
);
router.post(
    "/reset-password",
    resetPasswordLimiter,
    validateRequest(resetPasswordSchema),
    passwordResetController.resetPassword
);

// User profile route (protected)
router.get("/userProfile", authenticateUser, authController.getUserProfile);

router.get("/me", authenticateUser, authController.getMyDetails);

// Change password route (protected)
router.put("/changePassword", authenticateUser, validateRequest(changePasswordSchema), authController.changePassword);

// Check if email exists in any account
router.get("/checkEmailExists", accountController.checkEmailExists);

// Check if phone exists in any account
router.get("/checkPhoneExists", accountController.checkPhoneExists);

export default router;