import { z } from "zod";

export const changePasswordSchema = z.object({
    oldPassword: z.string({
        required_error: "Old password is required",
        invalid_type_error: "Old password must be a string",
    }).min(1, "Old password is required"),
    newPassword: z.string({
        required_error: "New password is required",
        invalid_type_error: "New password must be a string",
    }).min(6, "New password must be at least 6 characters long"),
}).refine((data) => data.oldPassword !== data.newPassword, {
    message: "New password must be different from old password",
    path: ["newPassword"],
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const deleteClientAccountSchema = z.object({
    email: z.string({
        required_error: "Email is required",
        invalid_type_error: "Email must be a string",
    }).email("Please provide a valid email address"),
    password: z.string({
        required_error: "Password is required",
        invalid_type_error: "Password must be a string",
    }).min(1, "Password is required"),
});

export type DeleteClientAccountInput = z.infer<typeof deleteClientAccountSchema>;

export const forgotPasswordSchema = z.object({
    email: z.string({
        required_error: "Email is required",
        invalid_type_error: "Email must be a string",
    }).trim().email("Please provide a valid email address"),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const verifyResetTokenSchema = z.object({
    token: z.string({
        required_error: "Reset token is required",
        invalid_type_error: "Reset token must be a string",
    }).trim().min(10, "Invalid reset token"),
});

export type VerifyResetTokenInput = z.infer<typeof verifyResetTokenSchema>;

export const resetPasswordSchema = z.object({
    token: z.string({
        required_error: "Reset token is required",
        invalid_type_error: "Reset token must be a string",
    }).trim().min(10, "Invalid reset token"),
    newPassword: z.string({
        required_error: "New password is required",
        invalid_type_error: "New password must be a string",
    })
        .min(8, "Password must be at least 8 characters long")
        .max(128, "Password must not exceed 128 characters")
        .regex(/[a-z]/, "Password must contain at least one lowercase letter")
        .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
        .regex(/[0-9]/, "Password must contain at least one number"),
    confirmPassword: z.string({
        required_error: "Confirm password is required",
        invalid_type_error: "Confirm password must be a string",
    }).min(1, "Please confirm your new password"),
}).refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
