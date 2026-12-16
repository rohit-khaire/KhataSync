import { Router, type Request } from 'express';
import type { Deps } from '../deps';
import { h, bad } from '../http';
import { actorId } from '../auth';
import { analytics, resolvePeriod } from '../services/analytics';
import { toCsv, toPdf, toXlsx } from '../services/exports';
import { merchantOf } from '../services/customers';

const q = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function analyticsRoutes(deps: Deps) {
  const r = Router();
  const load = (req: Request) => {
    const merchantId = actorId(req);
    const period = resolvePeriod({ period: q(req.query.period), from: q(req.query.from), to: q(req.query.to) }, deps.now());
    return { merchantId, a: analytics(deps, merchantId, period) };
  };

  r.get('/', h((req) => load(req).a));

  r.get('/export', h(async (req, res) => {
    const format = q(req.query.format);
    if (!format || !['xlsx', 'pdf', 'csv'].includes(format)) throw bad('format must be xlsx, pdf or csv');
    const { merchantId, a } = load(req);
    const shop = merchantOf(deps.db, merchantId).name;
    const stamp = `${new Date(a.range.from + 19_800_000).toISOString().slice(0, 10)}_to_${new Date(a.range.to - 1 + 19_800_000).toISOString().slice(0, 10)}`;
    const name = `${shop.replace(/[^\w]+/g, '-')}_${stamp}.${format}`;
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    if (format === 'xlsx') res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(await toXlsx(deps, merchantId, shop, a));
    else if (format === 'pdf') res.type('application/pdf').send(await toPdf(shop, a));
    else res.type('text/csv; charset=utf-8').send(toCsv(a));
  }));
  return r;
}
