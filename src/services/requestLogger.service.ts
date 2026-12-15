import fs from "fs";
import readline from "readline";
import path from "path";
import { createStream, type GeneratorArguments } from "rotating-file-stream";

export const logDirectory = process.env.LOG_DIR
  ? path.resolve(process.env.LOG_DIR)
  : path.resolve(__dirname, "..", "..", "logs");

if (!fs.existsSync(logDirectory)) {
  fs.mkdirSync(logDirectory, { recursive: true });
}

const pad = (num: number): string => (num > 9 ? "" : "0") + num;

const generator = (args: GeneratorArguments | null): string => {
  if (!args) return "requests.log";
  const d = args.time;
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const suffix = args.index === 1 ? "" : `-${args.index}`;
  return `requests-${year}-${month}-${day}${suffix}.log`;
};

// Daily rotating file stream for structured JSONL logs with full req & res
export const requestsLogStream = createStream(generator, {
  interval: "1d",
  intervalBoundary: true,
  immutable: true,
  path: logDirectory,
  maxFiles: 14,
});

(requestsLogStream as NodeJS.WritableStream).on("error", (err) => {
  console.error("requestsLogStream error:", err);
});

export interface RequestLogUser {
  userId?: number | string;
  clientId?: number | string;
  accountId?: number | string;
  accountType?: string;
  email?: string;
  role?: string;
}

export interface RequestLogEntry {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  path: string;
  statusCode: number;
  statusMessage?: string;
  durationMs: number;
  ip: string;
  tokenBody: Record<string, any> | null;
  user: RequestLogUser | null;
  req: {
    headers: Record<string, any>;
    query: Record<string, any>;
    params: Record<string, any>;
    body: any;
  };
  res: {
    statusCode: number;
    headers: Record<string, any>;
    body: any;
  };
}

export interface RequestLogSummary {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  path: string;
  statusCode: number;
  statusMessage?: string;
  durationMs: number;
  ip: string;
  tokenBody: Record<string, any> | null;
  user: RequestLogUser | null;
  hasReqBody: boolean;
  hasResBody: boolean;
}

export interface GetLogsFilters {
  date?: string;
  method?: string;
  status?: string;
  userId?: string;
  clientId?: string;
  accountId?: string;
  email?: string;
  endpoint?: string;
  minDuration?: string | number;
  maxDuration?: string | number;
  ip?: string;
  isAuth?: string | boolean;
  page?: string | number;
  limit?: string | number;
}

// In-memory circular buffer for fast dashboard queries (keeps latest 1000 requests)
const MAX_BUFFER_SIZE = 1000;
const memoryLogs: RequestLogEntry[] = [];

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Adds a log entry to in-memory buffer and appends to daily rotating file
 */
export const addLog = (entry: RequestLogEntry): void => {
  memoryLogs.unshift(entry);
  if (memoryLogs.length > MAX_BUFFER_SIZE) {
    memoryLogs.pop();
  }

  try {
    requestsLogStream.write(JSON.stringify(entry) + "\n");
  } catch (err) {
    console.error("Failed to write to requestsLogStream:", err);
  }
};

/**
 * Returns available log dates from disk files
 */
export const getAvailableLogDates = async (): Promise<string[]> => {
  try {
    if (!fs.existsSync(logDirectory)) return [];
    const files = await fs.promises.readdir(logDirectory);
    const datePattern = /^requests-(\d{4}-\d{2}-\d{2})\.log$/;
    const dates: string[] = [];
    for (const file of files) {
      const match = file.match(datePattern);
      if (match) {
        dates.push(match[1]);
      }
    }
    dates.sort((a, b) => b.localeCompare(a));
    return dates;
  } catch (err) {
    console.error("Error reading log dates:", err);
    return [];
  }
};

/**
 * Reads and parses all logs from a specific date's disk log file
 */
export const readLogsFromFile = async (date: string): Promise<RequestLogEntry[]> => {
  if (!DATE_REGEX.test(date)) {
    return [];
  }

  const filePath = path.join(logDirectory, `requests-${date}.log`);
  if (!fs.existsSync(filePath)) {
    return [];
  }

  const logs: RequestLogEntry[] = [];
  const fileStream = fs.createReadStream(filePath);
  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (line.trim()) {
      try {
        logs.unshift(JSON.parse(line) as RequestLogEntry);
      } catch {
        // Skip malformed line
      }
    }
  }

  return logs;
};

/**
 * Returns filtered and paginated logs along with aggregate stats.
 * Supports querying live memory buffer or any historical log file by date.
 */
export const getLogs = async ({
  date = "live",
  method = "",
  status = "",
  userId = "",
  clientId = "",
  accountId = "",
  email = "",
  endpoint = "",
  minDuration,
  maxDuration,
  ip = "",
  isAuth,
  page = 1,
  limit = 50,
}: GetLogsFilters = {}) => {
  let sourceLogs: RequestLogEntry[];

  if (date && date !== "live") {
    sourceLogs = await readLogsFromFile(date);
  } else {
    sourceLogs = memoryLogs;
  }

  let filtered = sourceLogs;

  // 1. HTTP Method filter
  if (method && method.toUpperCase() !== "ALL") {
    const targetMethod = method.toUpperCase();
    filtered = filtered.filter((log) => log.method === targetMethod);
  }

  // 2. Status code filter (e.g. 2xx, 4xx, 5xx, or exact code 401, 500)
  if (status && status.toUpperCase() !== "ALL") {
    if (status.endsWith("xx")) {
      const codePrefix = status[0];
      filtered = filtered.filter((log) => String(log.statusCode).startsWith(codePrefix));
    } else {
      const targetStatus = Number(status);
      filtered = filtered.filter((log) => log.statusCode === targetStatus);
    }
  }

  // 3. User ID filter
  if (userId && String(userId).trim()) {
    const targetId = String(userId).trim();
    filtered = filtered.filter((log) => {
      const id = String(
        log.tokenBody?.userId ??
          log.tokenBody?.id ??
          log.tokenBody?.userid ??
          log.user?.userId ??
          log.req?.query?.userId ??
          ""
      );
      return id === targetId;
    });
  }

  // 4. Client / Company ID filter
  if (clientId && String(clientId).trim()) {
    const targetClientId = String(clientId).trim();
    filtered = filtered.filter((log) => {
      const cId = String(
        log.tokenBody?.clientId ??
          log.tokenBody?.companyId ??
          log.user?.clientId ??
          log.req?.query?.clientId ??
          log.req?.body?.clientId ??
          log.req?.headers?.["x-client-id"] ??
          ""
      );
      return cId === targetClientId;
    });
  }

  // 5. Account ID filter
  if (accountId && String(accountId).trim()) {
    const targetAccountId = String(accountId).trim();
    filtered = filtered.filter((log) => {
      const accId = String(
        log.tokenBody?.accountId ??
          log.user?.accountId ??
          log.req?.query?.accountId ??
          log.req?.body?.accountId ??
          ""
      );
      return accId === targetAccountId;
    });
  }

  // 6. User Email filter
  if (email && email.trim()) {
    const targetEmail = email.trim().toLowerCase();
    filtered = filtered.filter((log) => {
      const logEmail = String(log.tokenBody?.email || log.user?.email || "").toLowerCase();
      return logEmail.includes(targetEmail);
    });
  }

  // 7. Endpoint / Path filter
  if (endpoint && endpoint.trim()) {
    const targetPath = endpoint.trim().toLowerCase();
    filtered = filtered.filter((log) => {
      const p = (log.path || "").toLowerCase();
      const u = (log.url || "").toLowerCase();
      return p.includes(targetPath) || u.includes(targetPath);
    });
  }

  // 8. Latency range filter
  if (minDuration !== undefined && minDuration !== "") {
    const minMs = Number(minDuration);
    if (!Number.isNaN(minMs)) {
      filtered = filtered.filter((log) => (log.durationMs || 0) >= minMs);
    }
  }
  if (maxDuration !== undefined && maxDuration !== "") {
    const maxMs = Number(maxDuration);
    if (!Number.isNaN(maxMs)) {
      filtered = filtered.filter((log) => (log.durationMs || 0) <= maxMs);
    }
  }

  // 9. Client IP filter
  if (ip && ip.trim()) {
    const targetIp = ip.trim();
    filtered = filtered.filter((log) => (log.ip || "").includes(targetIp));
  }

  // 10. Authenticated vs Public traffic filter
  if (isAuth !== undefined && isAuth !== "" && isAuth !== "ALL") {
    const requireAuth = isAuth === "true" || isAuth === true;
    filtered = filtered.filter((log) => {
      const hasAuth = Boolean(log.tokenBody || log.user);
      return requireAuth ? hasAuth : !hasAuth;
    });
  }

  // Calculate statistics across current filtered set
  const stats = {
    total: filtered.length,
    unfilteredTotal: sourceLogs.length,
    filteredTotal: filtered.length,
    count2xx: filtered.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length,
    count3xx: filtered.filter((l) => l.statusCode >= 300 && l.statusCode < 400).length,
    count4xx: filtered.filter((l) => l.statusCode >= 400 && l.statusCode < 500).length,
    count5xx: filtered.filter((l) => l.statusCode >= 500).length,
    slowRequests: filtered.filter((l) => (l.durationMs || 0) >= 500).length,
    avgDuration:
      filtered.length > 0
        ? Math.round(
            (filtered.reduce((acc, l) => acc + (l.durationMs || 0), 0) / filtered.length) * 10
          ) / 10
        : 0,
  };

  const parsedPage = Math.max(1, parseInt(String(page), 10) || 1);
  const parsedLimit = Math.min(1000, Math.max(1, parseInt(String(limit), 10) || 50));
  const startIndex = (parsedPage - 1) * parsedLimit;
  const paginatedLogs = filtered.slice(startIndex, startIndex + parsedLimit);

  // Return only summary metadata for table view to minimize payload size and backend load
  const summarizedLogs: RequestLogSummary[] = paginatedLogs.map((log) => ({
    id: log.id,
    timestamp: log.timestamp,
    method: log.method,
    url: log.url,
    path: log.path,
    statusCode: log.statusCode,
    statusMessage: log.statusMessage,
    durationMs: log.durationMs,
    ip: log.ip,
    tokenBody: log.tokenBody || null,
    user: log.user,
    hasReqBody: Boolean(
      log.req?.body &&
        (typeof log.req.body === "object" ? Object.keys(log.req.body).length > 0 : true)
    ),
    hasResBody: Boolean(log.res?.body),
  }));

  return {
    source: date && date !== "live" ? `file:${date}` : "memory",
    date: date || "live",
    stats,
    page: parsedPage,
    limit: parsedLimit,
    totalRecords: filtered.length,
    logs: summarizedLogs,
  };
};

/**
 * Returns a specific log entry by ID with full req and res details.
 * Searches memory first, then disk archives if needed.
 */
export const getLogById = async (
  id: string,
  date = "live"
): Promise<RequestLogEntry | null> => {
  // 1. Search memory buffer first
  const memoryLog = memoryLogs.find((l) => l.id === id);
  if (memoryLog) return memoryLog;

  // 2. If looking at a specific historical date file
  if (date && date !== "live") {
    const fileLogs = await readLogsFromFile(date);
    const found = fileLogs.find((l) => l.id === id);
    if (found) return found;
  }

  // 3. Fallback: search available date files on disk
  const dates = await getAvailableLogDates();
  for (const d of dates) {
    if (d === date) continue;
    const fileLogs = await readLogsFromFile(d);
    const found = fileLogs.find((l) => l.id === id);
    if (found) return found;
  }

  return null;
};

/**
 * Clears the in-memory buffer
 */
export const clearLogs = () => {
  memoryLogs.length = 0;
  return { cleared: true };
};
