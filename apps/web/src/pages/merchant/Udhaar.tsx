import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, Search, Send, Users, ReceiptText } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { Band, CustomerSummary, ReminderDraft } from '../../lib/types';
import { rupees, phoneText, ago } from '../../lib/format';
import { Score, Skeleton, Empty, SectionHead } from '../../components/bits';
import { useToast } from '../../components/Toast';
import { TransactionList } from '../../components/ledger';
import { ReminderApprovalCard } from '../../components/ReminderApprovalCard';

type Filter = 'all' | Band;

export function UdhaarPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ['customers'], queryFn: () => api.get<CustomerSummary[]>('/customers') });
  const { data: pendingReminders } = useQuery({ queryKey: ['reminders'], queryFn: () => api.get<ReminderDraft[]>('/reminders?status=pending') });
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [tab, setTab] = useState<'customers' | 'transactions'>('customers');

  const add = useMutation({
    mutationFn: () => api.post<{ id: string }>('/customers', { name, phone: phone.trim() || undefined, address: address.trim() || undefined }),
    onSuccess: (c) => { qc.invalidateQueries({ queryKey: ['customers'] }); toast(`${name} added`); nav(`/m/udhaar/${c.id}`); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not add customer', 'error'),
  });
  const remind = useMutation({
    mutationFn: () => api.post<{ count: number }>('/notifications/run/dues'),
    onSuccess: (r) => toast(r.count ? `Sent ${r.count} reminders on Telegram` : 'Everyone was already reminded today'),
  });
  const prepareAll = useMutation({
    mutationFn: () => api.post<ReminderDraft[]>('/reminders/prepare', { filter: 'due', lang: 'hinglish' }),
    onSuccess: (list) => {
      qc.invalidateQueries({ queryKey: ['reminders'] });
      toast(list.length ? `Prepared ${list.length} reminder draft${list.length === 1 ? '' : 's'} for review` : 'No customers due right now');
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not prepare reminders', 'error'),
  });

  const counts = useMemo(() => {
    const c = { all: 0, good: 0, watch: 0, risky: 0 } as Record<Filter, number>;
    for (const x of data ?? []) { c.all++; c[x.credit.band]++; }
    return c;
  }, [data]);
  const list = (data ?? []).filter((c) => (filter === 'all' || c.credit.band === filter) && (c.name.toLowerCase().includes(q.toLowerCase()) || (c.phone ?? '').includes(q.replace(/\s/g, ''))));
  const outstanding = (data ?? []).reduce((s, c) => s + c.totalDue, 0);
  const interest = (data ?? []).reduce((s, c) => s + c.interestDue, 0);

  return (
    <main className="page">
      <section className="plate haldi" aria-label="Total udhaar outstanding">
        <div className="plate-label">Udhaar outstanding</div>
        <span className="plate-num">{rupees(outstanding)}</span>
        <div className="plate-sub">across {counts.all} customers, {counts.risky} past your risk line{interest > 0 ? `, incl. ${rupees(interest)} interest` : ''}</div>
      </section>

      <div className="split" style={{ flexWrap: 'wrap' }}>
        <button className="btn secondary small" onClick={() => setAdding((v) => !v)}><UserPlus />Add customer</button>
        <div className="composer-row">
          <button className={`btn secondary small ${prepareAll.isPending ? 'loading' : ''}`} disabled={prepareAll.isPending} onClick={() => prepareAll.mutate()}>
            Prepare reminders
          </button>
          <button className={`btn ghost small ${remind.isPending ? 'loading' : ''}`} onClick={() => remind.mutate()}><Send />Remind everyone due</button>
        </div>
      </div>

      {pendingReminders && pendingReminders.length > 0 && (
        <section className="section" aria-label="Prepared reminders awaiting approval">
          <SectionHead title={`Reminders to approve (${pendingReminders.length})`} aside="Review before sending" />
          <div className="stack" style={{ gap: 10 }}>
            {pendingReminders.map((r) => <ReminderApprovalCard key={r.id} reminder={r} />)}
          </div>
        </section>
      )}

      {adding && (
        <form className="sheet-card" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <h3>New customer</h3>
          <div className="form-grid">
            <div className="field"><label htmlFor="cn">Name</label><input id="cn" className="input" value={name} onChange={(e) => setName(e.target.value)} required /></div>
            <div className="field"><label htmlFor="cp">Mobile</label><input id="cp" className="input" inputMode="tel" placeholder="10 digits" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            <div className="field span"><label htmlFor="ca">Address</label><input id="ca" className="input" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
          </div>
          <p className="hint">Starts with a ₹5,000 credit limit and no interest. You can change both later.</p>
          <button className="btn primary" disabled={!name || add.isPending}>Add customer</button>
        </form>
      )}

      <div className="segmented" role="group" aria-label="Show">
        <button aria-pressed={tab === 'customers'} onClick={() => setTab('customers')}><Users />Customers</button>
        <button aria-pressed={tab === 'transactions'} onClick={() => setTab('transactions')}><ReceiptText />Transactions</button>
      </div>

      {tab === 'transactions' ? <TransactionList /> : <>
      <div className="field">
        <div style={{ position: 'relative' }}>
          <Search size={18} style={{ position: 'absolute', left: 14, top: 15, color: 'var(--ink-3)' }} />
          <input className="input" style={{ paddingLeft: 40 }} placeholder="Search by name or mobile" aria-label="Search customers" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="chip-row" role="group" aria-label="Filter by credit band">
        {(['all', 'risky', 'watch', 'good'] as Filter[]).map((f) => (
          <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : f === 'risky' ? 'Risky' : f === 'watch' ? 'Watch' : 'Good'} <span className="count">{counts[f]}</span>
          </button>
        ))}
      </div>

      {isLoading ? <Skeleton h={64} n={5} /> : list.length === 0 ? (
        <Empty icon={<Search size={28} />}>No customers match. Clear the search or add a new customer.</Empty>
      ) : (
        <div className="panel">
          <ul className="rows">
            {list.map((c) => (
              <li key={c.id}>
                <Link to={`/m/udhaar/${c.id}`} className="row">
                  <span className="main">
                    <span className="title">{c.name}</span>
                    <span className={`meta ${c.credit.band === 'good' ? '' : c.credit.band}`}>{c.credit.reasons[0]}</span>
                    <span className="meta">{[c.phone ? phoneText(c.phone) : 'No phone', c.lastActivityAt ? `last seen ${ago(c.lastActivityAt)}` : null, c.interestRateBps ? `${c.interestRateBps / 100}% interest` : null].filter(Boolean).join(', ')}</span>
                  </span>
                  <span className="end">
                    <span className="amount">{c.totalDue ? rupees(c.totalDue) : 'Clear'}</span>
                    <Score score={c.credit.score} band={c.credit.band} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      </>}
    </main>
  );
}
