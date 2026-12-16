import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError, type ZodType } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export const bad = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const notFound = (what = 'Not found') => new HttpError(404, what);
export const conflict = (msg: string, details?: unknown) => new HttpError(409, msg, details);

export function parse<T>(schema: ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw bad('Invalid request', r.error.issues);
  return r.data;
}

/** Express 5 forwards rejected promises, but we wrap to keep handlers typed. */
export const h = (fn: (req: Request, res: Response) => unknown): RequestHandler =>
  async (req, res, next) => {
    try {
      const out = await fn(req, res);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (e) {
      next(e);
    }
  };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: 'Invalid request', details: err.issues });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
}
