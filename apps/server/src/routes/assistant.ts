import { Router } from 'express';
import { assistantRequestSchema } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse } from '../http';
import { actorId } from '../auth';
import { runAssistant } from '../assistant';

export function assistantRoutes(deps: Deps) {
  const r = Router();
  r.post('/', h((req) => runAssistant({ deps, merchantId: actorId(req) }, parse(assistantRequestSchema, req.body))));
  return r;
}
