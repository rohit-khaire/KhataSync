import cron from 'node-cron';
import type { Deps } from '../deps';
import { runDuesReminders, runSummary } from '../notify/jobs';
import { closeDuePools } from '../services/pools';

const TZ = { timezone: 'Asia/Kolkata' };
const run = (label: string, fn: () => unknown) => async () => {
  try { console.log(`[cron] ${label}:`, await fn()); } catch (e) { console.error(`[cron] ${label} failed`, e); }
};

export function startScheduler(deps: Deps) {
  cron.schedule('0 10 * * *', run('dues reminders', () => runDuesReminders(deps)), TZ);
  cron.schedule('0 9 * * 1', run('weekly summary', () => runSummary(deps, 'weekly')), TZ);
  cron.schedule('0 9 1 * *', run('monthly summary', () => runSummary(deps, 'monthly')), TZ);
  cron.schedule('*/5 * * * *', run('close due pools', () => closeDuePools(deps)), TZ);
  console.log('[cron] scheduler started (Asia/Kolkata)');
}
