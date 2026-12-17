import {
  EmailSendResult,
  IEmailService,
  IEmailTemplate,
  IEmailTransporter,
} from "./email.interfaces";

/**
 * Functional email dispatch coordinator.
 * Depends solely on IEmailTransporter and IEmailTemplate abstractions (DIP + OCP).
 */
export const createEmailService = (transporter: IEmailTransporter): IEmailService => ({
  sendTemplatedEmail: async <TPayload>(
    to: string,
    template: IEmailTemplate<TPayload>,
    payload: TPayload
  ): Promise<EmailSendResult> => {
    const { subject, html, text } = template.render(payload);
    return transporter.send({
      to,
      subject,
      html,
      text,
    });
  },
});
