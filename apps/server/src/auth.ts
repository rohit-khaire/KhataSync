import { SignJWT, jwtVerify } from 'jose';
import type { Request, Response, NextFunction } from 'express';
import { env } from './env';
import { HttpError } from './http';

export type Role = 'merchant' | 'supplier';
export interface Actor { role: Role; id: string }

declare module 'express-serve-static-core' {
  interface Request { actor?: Actor }
}

export const COOKIE = 'udhaar_session';
const key = new TextEncoder().encode(env.jwtSecret);

export async function signSession(actor: Actor): Promise<string> {
  return new SignJWT({ role: actor.role }).setProtectedHeader({ alg: 'HS256' }).setSubject(actor.id)
    .setIssuedAt().setExpirationTime('30d').sign(key);
}

export async function readSession(token: string | undefined): Promise<Actor | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key);
    const role = payload.role;
    if ((role !== 'merchant' && role !== 'supplier') || !payload.sub) return null;
    return { role, id: payload.sub };
  } catch {
    return null;
  }
}

export async function attachActor(req: Request, _res: Response, next: NextFunction) {
  req.actor = (await readSession(req.cookies?.[COOKIE])) ?? undefined;
  next();
}

export const requireRole = (role: Role) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.actor) return next(new HttpError(401, 'Please log in'));
  if (req.actor.role !== role) return next(new HttpError(403, `Only a ${role} can do this`));
  next();
};

/** The logged-in actor's id; call only behind requireRole. */
export const actorId = (req: Request) => req.actor!.id;
