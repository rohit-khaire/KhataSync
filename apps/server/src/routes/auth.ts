import { Router } from 'express';
import { loginSchema } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse, HttpError } from '../http';
import { COOKIE, signSession, type Actor } from '../auth';
import { env } from '../env';
import type { MerchantRow, SupplierRow } from '../db/types';

export function authRoutes({ db }: Deps) {
  const r = Router();

  const findByPhone = (phone: string): (Actor & { name: string }) | null => {
    const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE phone = ?', phone);
    if (m) return { role: 'merchant', id: m.id, name: m.name };
    const s = db.get<SupplierRow>('SELECT * FROM suppliers WHERE phone = ?', phone);
    if (s) return { role: 'supplier', id: s.id, name: s.name };
    return null;
  };

  r.post('/login', h(async (req, res) => {
    const { phone, otp } = parse(loginSchema, req.body);
    const who = findByPhone(phone.replace(/\D/g, '').slice(-10));
    if (!who || otp !== env.demoOtp) throw new HttpError(401, 'Wrong phone number or OTP');
    const token = await signSession(who);
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 86_400_000 });
    return who;
  }));

  /** One-tap demo login link (demo OTP is public anyway). Only redirects to local paths. */
  r.get('/demo/:phone', h(async (req, res) => {
    const who = findByPhone(String(req.params.phone));
    if (!who) throw new HttpError(404, 'No demo account with that phone');
    res.cookie(COOKIE, await signSession(who), { httpOnly: true, sameSite: 'lax', maxAge: 30 * 86_400_000 });
    const next = String(req.query.next ?? '');
    const home = who.role === 'merchant' ? '/m' : '/s';
    const safe = /^\/[a-z]/i.test(next) && !next.startsWith('//') ? next : home;
    res.redirect(302, safe);
  }));

  r.post('/logout', h((_req, res) => {
    res.clearCookie(COOKIE);
    return { ok: true };
  }));

  r.get('/me', h((req) => {
    if (!req.actor) throw new HttpError(401, 'Please log in');
    if (req.actor.role === 'merchant') {
      const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', req.actor.id);
      if (!m) throw new HttpError(401, 'Please log in');
      return { role: 'merchant', id: m.id, name: m.name, ownerName: m.ownerName, address: m.address,
        upiId: m.upiId, scoreThreshold: m.scoreThreshold, lat: m.lat, lng: m.lng, telegramLinked: !!m.telegramChatId,
        phone: m.phone, contactPhone: m.contactPhone };
    }
    const s = db.get<SupplierRow>('SELECT * FROM suppliers WHERE id = ?', req.actor.id);
    if (!s) throw new HttpError(401, 'Please log in');
    return { role: 'supplier', id: s.id, name: s.name, address: s.address };
  }));

  r.get('/demo-accounts', h(() => [
    ...db.all<MerchantRow>('SELECT * FROM merchants ORDER BY phone').map((m) => ({
      role: 'merchant', phone: m.phone, name: m.name, subtitle: m.address })),
    ...db.all<SupplierRow>('SELECT * FROM suppliers ORDER BY phone').map((s) => ({
      role: 'supplier', phone: s.phone, name: s.name, subtitle: s.address })),
  ]));

  return r;
}
