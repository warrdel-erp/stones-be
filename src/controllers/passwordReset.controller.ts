import { Request, Response } from "express";
import catchAsync from "../helper/asyncCatch";
import { SuccessResponse } from "../helper/response";
import { passwordResetService, RequestForensics } from "../services/passwordReset";

const extractRequestForensics = (req: Request): RequestForensics => {
  const forwardedForHeader = req.headers["x-forwarded-for"];
  const forwardedFor = Array.isArray(forwardedForHeader)
    ? forwardedForHeader.join(", ")
    : forwardedForHeader || null;

  const clientIp =
    (forwardedFor ? forwardedFor.split(",")[0]?.trim() : null) ||
    req.ip ||
    req.socket?.remoteAddress ||
    null;

  return {
    ipAddress: clientIp,
    forwardedFor,
    userAgent: req.get("user-agent") || null,
    origin: req.get("origin") || null,
    referer: req.get("referer") || null,
    acceptLanguage: req.get("accept-language") || null,
    requestId: (req.headers["x-request-id"] as string) || null,
  };
};

export const forgotPassword = catchAsync(async (req: Request, res: Response) => {
  const { email } = req.body;
  const forensics = extractRequestForensics(req);

  const result = await passwordResetService.requestPasswordReset(email, forensics);

  SuccessResponse(res, 200, result.message, result);
});

export const verifyResetToken = catchAsync(async (req: Request, res: Response) => {
  const { token } = req.body;
  const forensics = extractRequestForensics(req);

  const result = await passwordResetService.verifyResetToken(token, forensics);

  SuccessResponse(res, 200, "Password reset token is valid", result);
});

export const resetPassword = catchAsync(async (req: Request, res: Response) => {
  const { token, newPassword } = req.body;
  const forensics = extractRequestForensics(req);

  const result = await passwordResetService.resetPassword(token, newPassword, forensics);

  SuccessResponse(res, 200, result.message, result);
});
