import { IEmailTemplate, RenderedEmailContent } from "../email.interfaces";

export interface PasswordResetEmailPayload {
  recipientName: string;
  resetUrl: string;
  expiresInMinutes: number;
  requestedIpAddress?: string | null;
  requestedAt: Date;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Functional Single Responsibility template for rendering the password reset email.
 */
export const createPasswordResetEmailTemplate =
  (): IEmailTemplate<PasswordResetEmailPayload> => ({
    render: (payload: PasswordResetEmailPayload): RenderedEmailContent => {
      const safeName = escapeHtml(payload.recipientName || "User");
      const safeUrl = escapeHtml(payload.resetUrl);
      const expiryLabel = `${payload.expiresInMinutes} minute${payload.expiresInMinutes === 1 ? "" : "s"}`;
      const requestedAtUtc = payload.requestedAt.toUTCString();
      const safeIp = payload.requestedIpAddress
        ? escapeHtml(payload.requestedIpAddress)
        : "Unknown";

      const subject = "Reset Your Password — Slab Flare";

      const text = [
        `Hello ${payload.recipientName || "User"},`,
        "",
        "We received a request to reset your Slab Flare account password.",
        `Click the link below to set a new password (valid for ${expiryLabel}):`,
        "",
        payload.resetUrl,
        "",
        `Request details: ${requestedAtUtc} | IP: ${payload.requestedIpAddress || "Unknown"}`,
        "",
        "For your security, this link can only be used once and any previously issued reset links have been invalidated.",
        "If you did not request a password reset, you can safely ignore this email—your password will remain unchanged.",
      ].join("\n");

      const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);padding:28px 32px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:0.5px;">Slab Flare</h1>
              <p style="margin:6px 0 0;color:#ffa257;font-size:12px;letter-spacing:2px;text-transform:uppercase;">Password Reset Request</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#0f172a;">
                Hello <strong>${safeName}</strong>,
              </p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#475569;">
                We received a request to reset the password for your account. Click the button below to choose a new password. This link will expire in <strong>${expiryLabel}</strong> and can only be used once.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0;">
                <tr>
                  <td align="center">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;background-color:#1976d2;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;border-radius:10px;">
                      Reset Password
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 8px;font-size:13px;color:#64748b;">
                If the button above doesn&apos;t work, copy and paste this link into your browser:
              </p>
              <p style="margin:0 0 24px;font-size:12px;word-break:break-all;background-color:#f8fafc;padding:12px;border-radius:8px;border:1px solid #e2e8f0;color:#334155;">
                ${safeUrl}
              </p>
              <div style="border-top:1px solid #e2e8f0;padding-top:16px;font-size:12px;line-height:1.6;color:#64748b;">
                <p style="margin:0 0 6px;"><strong>Security Notice:</strong> Any previous password reset links for your account have been revoked.</p>
                <p style="margin:0 0 6px;">Requested on ${escapeHtml(requestedAtUtc)} from IP <code>${safeIp}</code>.</p>
                <p style="margin:0;">If you didn&apos;t request this reset, you can safely ignore this email—your password has not been changed.</p>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

      return { subject, html, text };
    },
  });
