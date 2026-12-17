import nodemailer, { Transporter } from "nodemailer";
import { AppError } from "../../helper/appError";
import { EmailMessage, EmailSendResult, IEmailTransporter } from "./email.interfaces";

export interface NodemailerConfig {
  user?: string;
  pass?: string;
  host?: string;
  port?: number;
  secure?: boolean;
  from?: string;
}

/**
 * Functional IEmailTransporter backed by Nodemailer SMTP.
 * Uses EMAIL_USER and EMAIL_PASS env vars, defaulting to Gmail SMTP
 * while allowing EMAIL_HOST / EMAIL_PORT / EMAIL_SECURE / EMAIL_FROM overrides.
 */
export const createNodemailerEmailTransporter = (
  config: NodemailerConfig = {}
): IEmailTransporter => {
  let transporter: Transporter | null = null;

  const resolveConfig = () => {
    const user = config.user ?? process.env.EMAIL_USER;
    const pass = config.pass ?? process.env.EMAIL_PASS;
    const host = config.host ?? process.env.EMAIL_HOST ?? "smtp.gmail.com";
    const port =
      config.port ??
      (process.env.EMAIL_PORT ? Number(process.env.EMAIL_PORT) : 587);
    const secure =
      config.secure ??
      (process.env.EMAIL_SECURE !== undefined
        ? process.env.EMAIL_SECURE === "true"
        : port === 465);
    const from =
      config.from ??
      process.env.EMAIL_FROM ??
      (user ? `"Slab Flare" <${user}>` : undefined);

    return { user, pass, host, port, secure, from };
  };

  const getTransporter = (): Transporter => {
    if (transporter) {
      return transporter;
    }

    const { user, pass, host, port, secure } = resolveConfig();

    if (!user || !pass) {
      throw new AppError(
        "Email service is not configured. Missing EMAIL_USER or EMAIL_PASS environment variables.",
        500
      );
    }

    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });

    return transporter;
  };

  const getProviderInfo = (): { host: string; port: number; secure: boolean } => {
    const { host, port, secure } = resolveConfig();
    return { host, port, secure };
  };

  const send = async (message: EmailMessage): Promise<EmailSendResult> => {
    const { from, host } = resolveConfig();
    const activeTransporter = getTransporter();

    const info = await activeTransporter.sendMail({
      from: message.from ?? from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });

    return {
      messageId: info.messageId || "",
      accepted: Array.isArray(info.accepted) ? info.accepted.map(String) : [],
      rejected: Array.isArray(info.rejected) ? info.rejected.map(String) : [],
      providerHost: host,
    };
  };

  return {
    send,
    getProviderInfo,
  };
};
