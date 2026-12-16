import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { setup, loginAs, SHARMA, BALAJI } from './helpers';

describe('auth', () => {
  it('rejects a wrong OTP', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth/login').send({ phone: SHARMA, otp: '0000' });
    expect(res.status).toBe(401);
  });

  it('logs a seeded merchant in with the demo OTP and sets a cookie', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth/login').send({ phone: SHARMA, otp: '1234' });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']?.[0]).toMatch(/udhaar_session=/);
    expect(res.body.role).toBe('merchant');
  });

  it('/me returns the role and display name', async () => {
    const { app } = setup();
    const agent = await loginAs(app, BALAJI);
    const me = await agent.get('/api/auth/me');
    expect(me.body).toMatchObject({ role: 'supplier', name: 'Shree Balaji Distributors' });
  });

  it('forbids a supplier from merchant routes', async () => {
    const { app } = setup();
    const agent = await loginAs(app, BALAJI);
    const res = await agent.get('/api/products');
    expect(res.status).toBe(403);
  });

  it('lists demo accounts for quick login', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/auth/demo-accounts');
    expect(res.body.find((a: { phone: string }) => a.phone === SHARMA)).toMatchObject({ role: 'merchant', name: 'Sharma Kirana Store' });
  });

  it('demo link logs in and redirects to a safe local path', async () => {
    const { app } = setup();
    const res = await request(app).get(`/api/auth/demo/${SHARMA}?next=/m/bill`);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/m/bill');
    expect(res.headers['set-cookie']?.[0]).toMatch(/udhaar_session=/);
    const evil = await request(app).get(`/api/auth/demo/${SHARMA}?next=//evil.com`);
    expect(evil.headers.location).toBe('/m');
  });
});
