export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  from?: string;
}

export interface EmailSendResult {
  messageId: string;
  accepted: string[];
  rejected: string[];
  providerHost: string;
}

export interface RenderedEmailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Dependency Inversion / Open-Closed abstraction for outbound email delivery.
 * Any SMTP or API mail provider (Nodemailer, SES, SendGrid, etc.) can implement this.
 */
export interface IEmailTransporter {
  send(message: EmailMessage): Promise<EmailSendResult>;
  getProviderInfo(): { host: string; port: number; secure: boolean };
}

/**
 * Single Responsibility abstraction for rendering typed email templates.
 */
export interface IEmailTemplate<TPayload> {
  render(payload: TPayload): RenderedEmailContent;
}

/**
 * High-level email dispatch contract consumed by domain services.
 */
export interface IEmailService {
  sendTemplatedEmail<TPayload>(
    to: string,
    template: IEmailTemplate<TPayload>,
    payload: TPayload
  ): Promise<EmailSendResult>;
}
