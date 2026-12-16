import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Store, Truck, LoaderCircle } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { DemoAccount, Me } from '../lib/types';

export function Login() {
  const qc = useQueryClient();
  const { data: accounts } = useQuery({ queryKey: ['demo-accounts'], queryFn: () => api.get<DemoAccount[]>('/auth/demo-accounts') });
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function login(p: string, o: string) {
    setBusy(p); setError(null);
    try {
      const me = await api.post<Me>('/auth/login', { phone: p, otp: o });
      qc.setQueryData(['me'], null);
      await qc.invalidateQueries({ queryKey: ['me'] });
      window.location.assign(me.role === 'merchant' ? '/m' : '/s');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not log in. Check the server is running.');
      setBusy(null);
    }
  }

  const merchants = accounts?.filter((a) => a.role === 'merchant') ?? [];
  const suppliers = accounts?.filter((a) => a.role === 'supplier') ?? [];

  return (
    <div className="shell login">
      <div className="login-sign">
        <div className="board">KhataSync<small style={{ display: 'block', font: "700 20px/1.4 var(--font-ui)", color: '#e9dfc4', textShadow: 'none' }}>खातासिंक</small></div>
        <p>Your shop's AI partner. Bill by voice, know who to trust with udhaar, and buy stock together with shops nearby.</p>
      </div>
      <div className="login-body">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); login(phone, otp); }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="phone">Phone number</label>
              <input id="phone" className="input" inputMode="tel" autoComplete="tel" placeholder="9000000001" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="otp">OTP</label>
              <input id="otp" className="input" inputMode="numeric" autoComplete="one-time-code" placeholder="1234" value={otp} onChange={(e) => setOtp(e.target.value)} />
            </div>
          </div>
          <p className="hint">This is a demo: every account uses OTP 1234 and no SMS is sent.</p>
          {error && <p className="error-text" role="alert">{error}</p>}
          <button className="btn primary block" disabled={!phone || !otp || !!busy}>Log in</button>
        </form>

        <section className="section" aria-labelledby="shops">
          <div className="section-head"><h2 id="shops">Try a demo shop</h2></div>
          <div className="panel">
            <ul className="rows">
              {merchants.map((a) => (
                <li key={a.phone}>
                  <button className="row" onClick={() => login(a.phone, '1234')} disabled={!!busy}>
                    <span className="lead-icon quiet"><Store size={20} /></span>
                    <span className="main"><span className="title">{a.name}</span><span className="meta">{a.subtitle}</span></span>
                    {busy === a.phone && <LoaderCircle className="spin" size={20} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="section" aria-labelledby="sups">
          <div className="section-head"><h2 id="sups">Or a supplier</h2></div>
          <div className="panel">
            <ul className="rows">
              {suppliers.map((a) => (
                <li key={a.phone}>
                  <button className="row" onClick={() => login(a.phone, '1234')} disabled={!!busy}>
                    <span className="lead-icon indigo"><Truck size={20} /></span>
                    <span className="main"><span className="title">{a.name}</span><span className="meta">{a.subtitle}</span></span>
                    {busy === a.phone && <LoaderCircle className="spin" size={20} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
