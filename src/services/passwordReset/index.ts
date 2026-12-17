import { createPasswordResetTokenRepository } from "../../repositories/passwordResetToken.repository";
import { createEmailService } from "../email/email.service";
import { createNodemailerEmailTransporter } from "../email/nodemailer.transporter";
import { createPasswordResetEmailTemplate } from "../email/templates/passwordResetEmail.template";
import { createAccountLookupAdapter } from "./accountLookup.adapter";
import { createBcryptPasswordHasher } from "./bcryptPasswordHasher";
import { createJwtPasswordResetTokenProvider } from "./jwtPasswordResetToken.provider";
import { createPasswordResetService } from "./passwordReset.service";
import { createPasswordResetAuditLogger } from "./passwordResetAudit.logger";

/**
 * Composition root wiring functional SOLID implementations for passwordResetService.
 */
const emailTransporter = createNodemailerEmailTransporter();
const emailService = createEmailService(emailTransporter);
const emailTemplate = createPasswordResetEmailTemplate();

const accountRepository = createAccountLookupAdapter();
const tokenRepository = createPasswordResetTokenRepository();
const tokenProvider = createJwtPasswordResetTokenProvider();
const passwordHasher = createBcryptPasswordHasher();
const auditLogger = createPasswordResetAuditLogger();

export const passwordResetService = createPasswordResetService({
  accountRepository,
  tokenRepository,
  tokenProvider,
  passwordHasher,
  emailService,
  emailTemplate,
  auditLogger,
});

export { createPasswordResetService };
export * from "./passwordReset.interfaces";
