import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';

/**
 * Phase 16: request correlation + structured logging.
 *
 * Every request receives a cryptographically random server-generated
 * `x-request-id`. Incoming values are never trusted: even when a reverse
 * proxy is configured, an arbitrary client can still send this header unless
 * the proxy actively strips and replaces it. The server-generated ID flows
 * into the response and logs without exposing request payloads.
 */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  export namespace Express {
    export interface Request {
      requestId?: string;
    }
  }
}

export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Do not reflect a client-controlled header into logs. Express proxy trust
  // governs client-IP derivation, but does not authenticate X-Request-Id.
  const requestId = crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

/** Structured single-line log: safe for log shippers. Never log bodies. */
export function logRequest(req: Request, res: Response, durationMs: number): void {
  const entry = {
    ts: new Date().toISOString(),
    level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    type: 'http',
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    status: res.statusCode,
    durationMs,
  };
  console.log(JSON.stringify(entry));
}

/** Application-level structured log helper (startup, migrations, etc.). */
export function logStructured(level: 'info' | 'warn' | 'error', type: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, type, ...fields }));
}
