import { Router } from 'express';
import { copilotRequestSchema, emptyDraft } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse } from '../http';
import { actorId } from '../auth';
import { runCopilot } from '../copilot';
import { listReminders } from '../services/reminders';

export function copilotRoutes(deps: Deps) {
  const r = Router();

  r.get('/session', h((req) => {
    const merchantId = actorId(req);
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    const session = deps.copilotMemory.getOrCreate(merchantId, sessionId);
    return {
      sessionId: session.sessionId,
      lang: session.lang,
      draft: session.draft,
      activeCustomer: session.activeCustomerId && session.activeCustomerName
        ? { id: session.activeCustomerId, name: session.activeCustomerName }
        : null,
      history: session.messages,
      reminders: listReminders(deps, merchantId, 'pending', session.sessionId),
    };
  }));

  r.post('/message', h((req) => {
    const body = parse(copilotRequestSchema, req.body);
    return runCopilot({ deps, merchantId: actorId(req) }, body);
  }));

  r.post('/draft', h((req) => {
    const merchantId = actorId(req);
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    const session = deps.copilotMemory.getOrCreate(merchantId, sessionId);
    session.draft = req.body?.draft ?? emptyDraft();
    return { sessionId: session.sessionId, draft: session.draft };
  }));

  r.post('/clear', h((req) => {
    const merchantId = actorId(req);
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const session = deps.copilotMemory.clear(merchantId, sessionId);
    return {
      sessionId: session.sessionId,
      lang: session.lang,
      draft: session.draft,
      activeCustomer: null,
      history: [],
      reminders: listReminders(deps, merchantId, 'pending'),
    };
  }));

  return r;
}
