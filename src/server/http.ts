// The small part of a web framework that this service needs.
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export class HttpError extends Error {
  override name = "HttpError";
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface ApiResponse {
  status: number;
  body: Record<string, unknown>;
}
export const ok = (body: Record<string, unknown>): ApiResponse => ({ status: 200, body });

export interface ApiRequest {
  /** Parts of the path that a route names with `:`. */
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  idempotencyKey?: string;
}

export interface Route {
  method: "GET" | "POST";
  /** For example `/pieces/:id/retry`. */
  path: string;
  handle: (request: ApiRequest) => ApiResponse | Promise<ApiResponse>;
}

/** The values of a path that fits a pattern, or null. */
export function matchPath(pattern: string, pathname: string): Record<string, string> | null {
  const wanted = pattern.split("/");
  const given = pathname.split("/");
  if (wanted.length !== given.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of wanted.entries()) {
    const value = given[index]!;
    if (part.startsWith(":")) {
      try {
        params[part.slice(1)] = decodeURIComponent(value);
      } catch {
        throw new HttpError(400, "the address is not encoded correctly");
      }
    } else if (part !== value) return null;
  }
  return params;
}

/** Compares hashes, so that neither the time taken nor the length says anything about the secret. */
export function secretMatches(given: unknown, secret: string): boolean {
  if (typeof given !== "string") return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(given), hash(secret));
}

const MAX_BODY_BYTES = 64 * 1024;

export async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "the request is larger than 64 KiB");
    chunks.push(chunk);
  }
  if (size === 0) return {};
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "the request is not valid JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "the request must be a JSON object");
  return body as Record<string, unknown>;
}

export function sendJson(res: ServerResponse, { status, body }: ApiResponse, headers: Record<string, string> = {}): void {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}
