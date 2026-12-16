import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Copy, ExternalLink, Send, CircleCheck, Pencil, Percent, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { CustomerDetail, ReminderDraft } from '../../lib/types';
import { rupees, shortDate, longDate, dueLabel, rateText, ago } from '../../lib/format';
import { Qr, SectionHead, Skeleton, bandLabel } from '../../components/bits';
import { ContactLinks, TransactionList } from '../../components/ledger';
import { ReminderApprovalCard } from '../../components/ReminderApprovalCard';
import { useToast } from '../../components/Toast';

const RATES = [0, 50, 100, 150, 200, 250, 300];

export function CustomerPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: c, isLoading } = useQuery({ queryKey: ['customer', id], queryFn: () => api.get<CustomerDetail>(`/customers/${id}`), refetchInterval: 8000 });
  const { data: allPendingReminders } = useQuery({ queryKey: ['reminders'], queryFn: () => api.get<ReminderDraft[]>('/reminders?status=pending') });
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'cash' | 'upi'>('upi');
  const [editing, setEditing] = useState(false);

  const refresh = () => { for (const k of ['customer', 'customers', 'home', 'notifications', 'transactions', 'reminders']) qc.invalidateQueries({ queryKey: [k] }); };
  const fail = (fallback: string) => (e: unknown) => toast(e instanceof ApiError ? e.message : fallback, 'error');
  const pay = useMutation({
    mutationFn: () => api.post('/payments/confirm', { customerId: id, amount: Math.round(Number(amount) * 100), mode }),
    onSuccess: () => { toast(`${rupees(Math.round(Number(amount) * 100))} recorded, receipt sent`); setAmount(''); refresh(); },
    onError: fail('Could not record payment'),
  });
  const setRate = useMutation({
    mutationFn: (interestRateBps: number) => api.patch(`/customers/${id}`, { interestRateBps }),
    onSuccess: (_d, bps) => { toast(bps ? `Interest set to ${rateText(bps)}` : 'Interest turned off'); refresh(); },
    onError: fail('Could not change the rate'),
  });
  const claim = useMutation({
    mutationFn: ({ claimId, ok }: { claimId: string; ok: boolean }) => api.post(`/claims/${claimId}/${ok ? 'confirm' : 'reject'}`),
    onSuccess: (_d, v) => { toast(v.ok ? 'Payment recorded, receipt sent' : 'Marked as not received; customer told'); refresh(); },
    onError: fail('Could not update the payment'),
  });
  const remind = useMutation({
    mutationFn: () => api.post<{ count: number }>('/notifications/run/dues', { customerId: id }),
    onSuccess: (r) => toast(r.count ? 'Reminder sent on Telegram' : 'Nothing due in the next 3 days, or already reminded today'),
  });
  const prepareRemind = useMutation({
    mutationFn: () => api.post<ReminderDraft[]>('/reminders/prepare', { customerId: id, lang: 'hinglish' }),
    onSuccess: () => { toast('Reminder draft prepared below for your approval'); refresh(); },
    onError: fail('Could not prepare reminder'),
  });

  if (isLoading || !c) return <main className="page"><Skeleton h={160} /><Skeleton h={90} n={3} /></main>;
  const customerReminders = (allPendingReminders ?? []).filter((r) => r.customerId === id);

  const util = c.creditLimit ? Math.min(1, c.outstanding / c.creditLimit) : 0;
  const amountPaise = Math.round(Number(amount) * 100);
  const payInvalid = !(amountPaise > 0) || amountPaise > c.totalDue;
  const sug = c.interest.suggestion;

  return (
    <main className="page">
      <Link to="/m/udhaar" className="back"><ChevronLeft size={18} />All customers</Link>

      <section className={`plate ${c.credit.band}`} aria-label="Credit score">
        <div className="plate-row">
          <div>
            <div className="plate-label">{c.name}, credit score</div>
            <span className="plate-num">{c.credit.score}</span>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="plate-label">{bandLabel(c.credit.band)}</div>
            <div style={{ font: '600 30px/1 var(--font-plate)', paddingTop: 6 }}>{rupees(c.totalDue)}</div>
            <div className="plate-sub">{c.interest.due > 0 ? `owed, incl. ${rupees(c.interest.due)} interest` : 'owed'}</div>
          </div>
        </div>
        <ul style={{ margin: '10px 0 0', paddingLeft: 18, color: 'var(--plate-label)', fontSize: 15 }}>
          {c.credit.reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      </section>

      {c.claims.length > 0 && (
        <section className="notice indigo" aria-label="Payments to confirm">
          <div className="stack" style={{ gap: 8, flex: 1 }}>
            {c.claims.map((cl) => (
              <div key={cl.id} className="split" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span><strong>{c.name.split(' ')[0]} says they paid {rupees(cl.amount)} by UPI</strong>Sent on Telegram {ago(cl.createdAt)}. Check your UPI app first.</span>
                <span className="composer-row">
                  <button className="btn primary small" disabled={claim.isPending} onClick={() => claim.mutate({ claimId: cl.id, ok: true })}><CircleCheck />Received</button>
                  <button className="btn ghost small" disabled={claim.isPending} onClick={() => claim.mutate({ claimId: cl.id, ok: false })}><X />Not received</button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {editing ? <EditCustomer c={c} onDone={() => { setEditing(false); refresh(); }} /> : (
        <section className="sheet-card" aria-labelledby="details">
          <div className="split">
            <h3 id="details">Details</h3>
            <button className="btn ghost small" onClick={() => setEditing(true)}><Pencil />Edit</button>
          </div>
          <ContactLinks phone={c.phone} name={c.name} />
          <dl className="kv">
            <dt>Address</dt><dd>{c.address || <span className="muted">Not added</span>}</dd>
            <dt>Customer since</dt><dd>{longDate(c.createdAt)}</dd>
            <dt>Total bought</dt><dd>{rupees(c.stats.lifetimeSpend)} in {c.stats.billCount} bills</dd>
            <dt>Udhaar taken</dt><dd>{rupees(c.stats.udhaarTaken)}</dd>
            <dt>Paid back</dt><dd>{rupees(c.stats.repaid)}</dd>
            <dt>Last payment</dt><dd>{c.stats.lastPaymentAt ? shortDate(c.stats.lastPaymentAt) : 'Never'}</dd>
            <dt>Telegram</dt><dd>{c.telegramLinked ? 'Linked' : 'Not linked'}</dd>
          </dl>
          <div>
            <div className="split small"><span className="strong">Credit limit {rupees(c.creditLimit)}</span><span className="muted">{Math.round((c.creditLimit ? c.outstanding / c.creditLimit : 0) * 100)}% used</span></div>
            <div className={`meter ${util > 0.8 ? 'risky' : util > 0.5 ? 'watch' : ''}`} role="meter" aria-valuenow={Math.round(util * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Credit used">
              <span style={{ width: `${util * 100}%` }} />
            </div>
          </div>
        </section>
      )}

      <section className="sheet-card" aria-labelledby="interest">
        <div className="split">
          <h3 id="interest">Interest: {rateText(c.interest.rateBps)}</h3>
          {c.interest.due > 0 && <span className="status watch">{rupees(c.interest.due)} due</span>}
        </div>
        <p className="small muted">Charged only on udhaar past its due date, as simple interest. A new rate applies from today; it never re-prices the past.</p>
        {sug.rateBps !== c.interest.rateBps && (
          <div className="suggest">
            <Percent size={18} />
            <span className="small"><strong>Suggested {rateText(sug.rateBps).toLowerCase()}</strong>{sug.reason}</span>
            <button className="btn secondary small" disabled={setRate.isPending} onClick={() => setRate.mutate(sug.rateBps)}>Use {sug.rateBps / 100}%</button>
          </div>
        )}
        <div className="chip-row" role="group" aria-label="Monthly interest rate" style={{ flexWrap: 'wrap' }}>
          {RATES.map((r) => (
            <button key={r} className="chip" aria-pressed={c.interest.rateBps === r} disabled={setRate.isPending} onClick={() => setRate.mutate(r)}>
              {r === 0 ? '0%' : `${r / 100}%`}
            </button>
          ))}
        </div>
      </section>

      {c.totalDue > 0 && (
        <form className="sheet-card" onSubmit={(e) => { e.preventDefault(); pay.mutate(); }} aria-labelledby="pay">
          <h3 id="pay">Record a payment</h3>
          <div className="composer-row">
            <input className="input" inputMode="decimal" placeholder="Amount in ₹" aria-label="Amount in rupees" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="segmented" role="group" aria-label="Paid by" style={{ flex: 'none' }}>
              <button type="button" aria-pressed={mode === 'upi'} onClick={() => setMode('upi')}>UPI</button>
              <button type="button" aria-pressed={mode === 'cash'} onClick={() => setMode('cash')}>Cash</button>
            </div>
          </div>
          {amount && amountPaise > c.totalDue && <p className="error-text">{c.name} only owes {rupees(c.totalDue)}.</p>}
          <span className="hint">Any amount works. Interest is settled first, then the oldest udhaar. A receipt goes to {c.name.split(' ')[0]} on Telegram.</span>
          <div className="split">
            <button type="button" className="btn ghost small" onClick={() => setAmount(String(c.totalDue / 100))}>Full amount {rupees(c.totalDue)}</button>
            <button className="btn primary" disabled={payInvalid || pay.isPending}><CircleCheck />Record</button>
          </div>
        </form>
      )}

      {customerReminders.length > 0 && (
        <section className="section" aria-label="Prepared reminders awaiting approval">
          <SectionHead title="Reminder draft for approval" aside="Review &amp; edit before sending" />
          <div className="stack" style={{ gap: 10 }}>
            {customerReminders.map((r) => <ReminderApprovalCard key={r.id} reminder={r} onChanged={refresh} />)}
          </div>
        </section>
      )}

      <section className="sheet-card" aria-labelledby="tg">
        <h3 id="tg">{c.telegramLinked ? 'Telegram is on' : 'Connect on Telegram'}</h3>
        {c.telegramLinked ? (
          <>
            <p className="small muted">{c.name.split(' ')[0]} gets an invoice for every bill, a receipt for every payment, and due-date reminders where they can choose how much to pay.</p>
            <div className="split" style={{ flexWrap: 'wrap' }}>
              <span className="status good"><CircleCheck size={14} />Linked</span>
              <div className="composer-row">
                {c.totalDue > 0 && (
                  <button className={`btn primary small ${prepareRemind.isPending ? 'loading' : ''}`} disabled={prepareRemind.isPending} onClick={() => prepareRemind.mutate()}>
                    Prepare reminder
                  </button>
                )}
                <button className={`btn secondary small ${remind.isPending ? 'loading' : ''}`} onClick={() => remind.mutate()}><Send />Send dues reminder now</button>
              </div>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <Qr value={c.telegramLink} label={`Telegram link for ${c.name}`} />
            <div className="stack" style={{ flex: 1, minWidth: 160 }}>
              <p className="small">Ask {c.name.split(' ')[0]} to scan this, or send the link. They get invoices, receipts and due-date reminders, and can pay any amount by UPI.</p>
              <button className="btn secondary small" onClick={() => { navigator.clipboard.writeText(c.telegramLink); toast('Link copied'); }}><Copy />Copy link</button>
              <a className="btn ghost small" href={c.telegramLink} target="_blank" rel="noreferrer"><ExternalLink />Open in Telegram</a>
              {c.totalDue > 0 && (
                <button className={`btn primary small ${prepareRemind.isPending ? 'loading' : ''}`} disabled={prepareRemind.isPending} onClick={() => prepareRemind.mutate()}>
                  Prepare reminder (WhatsApp / review)
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="ledger">
        <SectionHead title="Udhaar ledger" aside={`${c.entries.length} entries`} />
        <div className="panel">
          <ul className="rows">
            {c.entries.map((e) => {
              const d = dueLabel(e);
              const left = e.remaining && e.remaining < e.amount ? `, ${rupees(e.remaining)} left` : '';
              return (
                <li key={e.id}>
                  <div className="row">
                    <span className="main">
                      <span className="title">{rupees(e.amount)}</span>
                      <span className="meta">Taken {shortDate(e.takenAt)}{left}{e.interestDue > 0 ? `, ${rupees(e.interestDue)} interest` : ''}</span>
                    </span>
                    <span className={`status ${d.tone}`}>{d.text}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="hist">
        <SectionHead title="Invoices and receipts" />
        <TransactionList customerId={c.id} />
      </section>
    </main>
  );
}

function EditCustomer({ c, onDone }: { c: CustomerDetail; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: c.name, phone: c.phone ?? '', address: c.address ?? '', limit: String(c.creditLimit / 100) });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = useMutation({
    mutationFn: () => api.patch(`/customers/${c.id}`, { name: f.name, phone: f.phone.trim(), address: f.address.trim(), creditLimit: Math.round(Number(f.limit) * 100) }),
    onSuccess: () => { toast('Details saved'); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save', 'error'),
  });
  return (
    <form className="sheet-card" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-labelledby="edit">
      <h3 id="edit">Edit details</h3>
      <div className="form-grid">
        <div className="field span"><label htmlFor="en">Name</label><input id="en" className="input" value={f.name} onChange={set('name')} required /></div>
        <div className="field"><label htmlFor="ep">Mobile</label><input id="ep" className="input" inputMode="tel" placeholder="10 digits" value={f.phone} onChange={set('phone')} /></div>
        <div className="field"><label htmlFor="el">Credit limit ₹</label><input id="el" className="input" inputMode="numeric" value={f.limit} onChange={set('limit')} /></div>
        <div className="field span"><label htmlFor="ea">Address</label><input id="ea" className="input" value={f.address} onChange={set('address')} /></div>
      </div>
      <span className="hint">Leave mobile or address empty to remove it.</span>
      <div className="split">
        <button type="button" className="btn ghost small" onClick={onDone}>Cancel</button>
        <button className="btn primary" disabled={!f.name || !(Number(f.limit) > 0) || save.isPending}>Save details</button>
      </div>
    </form>
  );
}
