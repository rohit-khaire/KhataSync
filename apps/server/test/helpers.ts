import request from 'supertest';
import { Db } from '../src/db/client';
import { seed, SEED_NOW } from '../src/seed';
import { createApp } from '../src/app';
import { makeDeps, type Deps } from '../src/deps';

export function setup(overrides: Partial<Deps> = {}) {
  const db = new Db(':memory:');
  seed(db, SEED_NOW);
  const deps = makeDeps(db, { now: () => SEED_NOW, ...overrides });
  const app = createApp(deps);
  return { db, deps, app };
}

export async function loginAs(app: Parameters<typeof request>[0], phone: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ phone, otp: '1234' });
  if (res.status !== 200) throw new Error(`login failed ${res.status}`);
  return agent;
}

export const SHARMA = '9000000001'; // demo merchant
export const GUPTA = '9000000002';
export const PATEL_WHITEFIELD = '9000000009'; // outside 5 km
export const BALAJI = '9100000001'; // supplier
