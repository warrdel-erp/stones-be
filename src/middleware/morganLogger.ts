import { Application, Request } from "express";
import morgan from "morgan";
import { createStream, type GeneratorArguments } from "rotating-file-stream";
import { logDirectory } from "../services/requestLogger.service";

const pad = (num: number): string => (num > 9 ? "" : "0") + num;

const generator = (args: GeneratorArguments | null): string => {
  if (!args) return "access.log";
  const d = args.time;
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const suffix = args.index === 1 ? "" : `-${args.index}`;
  return `access-${year}-${month}-${day}${suffix}.log`;
};

// Daily rotating write stream: rotates every day, retains 14 days of access logs
export const accessLogStream = createStream(generator, {
  interval: "1d",
  intervalBoundary: true,
  immutable: true,
  path: logDirectory,
  maxFiles: 14,
});

(accessLogStream as NodeJS.WritableStream).on("error", (err) => {
  console.error("accessLogStream error:", err);
});

// Console logger: colored 'dev' format in development, 'combined' in production
export const consoleLogger = morgan(
  process.env.NODE_ENV === "production" ? "combined" : "dev",
  {
    skip: (req) => ((req as Request).originalUrl || req.url || "").startsWith("/api/logs"),
  }
);

// File logger: standard Apache 'combined' format written to daily rotating file stream
export const fileLogger = morgan("combined", {
  stream: accessLogStream,
  skip: (req) => ((req as Request).originalUrl || req.url || "").startsWith("/api/logs"),
});

/**
 * Mounts both console and file Morgan loggers on the Express application.
 */
export const setupLogging = (app: Application): void => {
  app.use(consoleLogger);
  app.use(fileLogger);
};

export default setupLogging;
