import { Router } from 'express';
import { reminderBatchApproveSchema, reminderPrepareSchema, reminderUpdateSchema } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse } from '../http';
import { actorId } from '../auth';
import { approveReminder, approveRemindersBatch, listReminders, prepareReminders, rejectReminder, updateReminder } from '../services/reminders';

export function reminderRoutes(deps: Deps) {
  const r = Router();

  r.get('/', h((req) => {
    const raw = String(req.query.status ?? 'pending');
    const status = raw === 'approved' || raw === 'rejected' || raw === 'all' ? raw : 'pending';
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    return listReminders(deps, actorId(req), status, sessionId);
  }));

  r.post('/prepare', h((req) => {
    const body = parse(reminderPrepareSchema, req.body ?? {});
    return prepareReminders(deps, actorId(req), body);
  }));

  r.patch('/:id', h((req) => {
    const body = parse(reminderUpdateSchema, req.body);
    return updateReminder(deps, actorId(req), String(req.params.id), body.message);
  }));

  r.post('/:id/approve', h((req) => approveReminder(deps, actorId(req), String(req.params.id))));

  r.post('/approve', h((req) => {
    const body = parse(reminderBatchApproveSchema, req.body);
    return approveRemindersBatch(deps, actorId(req), body.ids);
  }));

  r.post('/:id/reject', h((req) => rejectReminder(deps, actorId(req), String(req.params.id))));

  return r;
}
