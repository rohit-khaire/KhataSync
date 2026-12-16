import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Volume2,
  Square,
  Trash2,
  LoaderCircle,
  Banknote,
  Smartphone,
  NotebookPen,
  TriangleAlert,
  CircleCheck,
  Minus,
  Plus,
  Send,
  UserRound,
  X,
} from 'lucide-react';
import { emptyDraft } from '@khatasync/shared';
import { api, ApiError, browserSpeak, speechUrl, type Lang } from '../../lib/api';
import type { CustomerSummary, Draft, ReminderDraft } from '../../lib/types';
import { rupees } from '../../lib/format';
import { Score, bandLabel } from '../../components/bits';
import { useToast } from '../../components/Toast';
import { ReminderApprovalCard } from '../../components/ReminderApprovalCard';
import { VOICE_LANGS, VoiceComposer } from '../../components/VoiceComposer';

type ReplyMode = 'text' | 'voice' | 'both';

interface CopilotTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  lang: Lang;
  timestamp: number;
  toolsUsed?: string[];
  outOfScope?: boolean;
}

interface DisplayMsg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  heard?: string;
  sttProvider?: string;
  outOfScope?: boolean;
  toolsUsed?: string[];
  audio?: string | null;
  showText?: boolean;
}

interface SessionSnapshot {
  sessionId: string;
  lang: Lang;
  draft: Draft;
  activeCustomer: { id: string; name: string } | null;
  history: CopilotTurn[];
  reminders: ReminderDraft[];
}

const SUGGEST: Record<Lang, string[]> = {
  hinglish: [
    'do kilo chawal, ek Parle-G, Ramesh ke udhaar mein',
    'Naya customer Rahul add karo, phone 9876543210',
    'Parle-G ka stock 50 pack kar do',
    'Ramesh ko payment reminder prepare karo',
    'Aaj ki sale aur kam stock batao',
  ],
  en: [
    'Add 2 kg rice and 1 sunflower oil to a cash bill',
    'Add a new customer Rahul with phone 9876543210',
    'How were sales this week vs last week?',
    'Prepare payment reminders for all overdue customers',
    'Show low stock and open pools nearby',
  ],
  hi: [
    'दो किलो चावल और एक तेल रमेश के उधार में लिखो',
    'नया ग्राहक राहुल जोड़ो, मोबाइल 9876543210',
    'इस हफ़्ते की बिक्री और उधार का हाल बताओ',
    'रमेश को पेमेंट रिमाइंडर तैयार करो',
  ],
  mr: [
    'दोन किलो तांदूळ आणि एक तेल रमेशच्या उधारीत लिहा',
    'नवीन ग्राहक राहुल जोडा, मोबाईल 9876543210',
    'या आठवड्याची विक्री आणि उधारी सांगा',
    'रमेशसाठी पेमेंट रिमाइंडर तयार करा',
  ],
};

const PLACEHOLDER: Record<Lang, string> = {
  hinglish: 'Boliye ya likhiye: bill, customer, stock, pool, sale ya reminder…',
  en: 'Speak or type: billing, customers, stock, pools, stats, or reminders…',
  hi: 'बोलें या लिखें: बिल, ग्राहक, स्टॉक, पूल, बिक्री या रिमाइंडर…',
  mr: 'बोला किंवा लिहा: बिल, ग्राहक, स्टॉक, पूल, विक्री किंवा रिमाइंडर…',
};

const SESSION_KEY = 'khatasync.copilot.sessionId';
const PREF_LANG_KEY = 'khatasync.copilot.lang';
const PREF_REPLY_KEY = 'khatasync.copilot.reply';
const ALL_MERCHANT_KEYS = [
  'home',
  'customers',
  'customer',
  'products',
  'pools',
  'nearby',
  'notifications',
  'me',
  'telegram',
  'transactions',
  'reminders',
  'analytics',
] as const;

const draftTotal = (d: Draft) => d.lines.reduce((s, l) => s + Math.round(l.qty * l.unitPrice), 0);

function toDisplayMsgs(turns: CopilotTurn[]): DisplayMsg[] {
  return turns.map((t) => ({
    id: t.id,
    role: t.role,
    text: t.content,
    outOfScope: t.outOfScope,
    toolsUsed: t.toolsUsed,
    audio: null,
    showText: true,
  }));
}

export function CopilotPage() {
  const qc = useQueryClient();
  const toast = useToast();

  const [sessionId, setSessionId] = useState<string>(() => sessionStorage.getItem(SESSION_KEY) ?? '');
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem(PREF_LANG_KEY) as Lang) || 'hinglish');
  const [replyMode, setReplyMode] = useState<ReplyMode>(() => (localStorage.getItem(PREF_REPLY_KEY) as ReplyMode) || 'both');
  const [msgs, setMsgs] = useState<DisplayMsg[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [reminders, setReminders] = useState<ReminderDraft[]>([]);
  const [activeCustomer, setActiveCustomer] = useState<{ id: string; name: string } | null>(null);
  const [pickingCustomer, setPickingCustomer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [heardBanner, setHeardBanner] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const audioEl = useRef<HTMLAudioElement | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { localStorage.setItem(PREF_LANG_KEY, lang); }, [lang]);
  useEffect(() => { localStorage.setItem(PREF_REPLY_KEY, replyMode); }, [replyMode]);
  useEffect(() => () => { audioEl.current?.pause(); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, reminders.length, draft.lines.length]);

  function invalidateAll() {
    for (const k of ALL_MERCHANT_KEYS) qc.invalidateQueries({ queryKey: [k] });
  }

  async function syncSession(sid?: string) {
    try {
      const q = sid ? `?sessionId=${encodeURIComponent(sid)}` : '';
      const snap = await api.get<SessionSnapshot>(`/copilot/session${q}`);
      setSessionId(snap.sessionId);
      sessionStorage.setItem(SESSION_KEY, snap.sessionId);
      setMsgs(toDisplayMsgs(snap.history));
      setDraft(snap.draft);
      setReminders(snap.reminders);
      setActiveCustomer(snap.activeCustomer);
    } catch {
      // Ignore initial load errors if offline
    }
  }

  useEffect(() => {
    syncSession(sessionId || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function playMsg(m: DisplayMsg) {
    audioEl.current?.pause();
    if (playing === m.id) { setPlaying(null); return; }
    if (!m.audio) {
      browserSpeak(m.text, lang);
      return;
    }
    const a = new Audio(m.audio);
    audioEl.current = a;
    a.onended = () => setPlaying(null);
    a.play().then(() => setPlaying(m.id)).catch(() => setPlaying(null));
  }

  async function sendMessage(raw: string, meta?: { heard?: string; sttProvider?: string }) {
    const q = raw.trim();
    if (!q || busy) return;
    setSavedNote(null);
    setHeardBanner(meta?.heard ? `${meta.heard}${meta.sttProvider ? ` (${meta.sttProvider})` : ''}` : null);

    const userMsgId = crypto.randomUUID();
    setMsgs((xs) => [...xs, { id: userMsgId, role: 'user', text: q, heard: meta?.heard, sttProvider: meta?.sttProvider }]);
    setBusy(true);

    try {
      const res = await api.post<SessionSnapshot & { reply: string; outOfScope: boolean; mutated?: boolean; toolsUsed: string[] }>(
        '/copilot/message',
        { sessionId: sessionId || undefined, message: q, lang, draft },
      );
      setSessionId(res.sessionId);
      sessionStorage.setItem(SESSION_KEY, res.sessionId);
      setDraft(res.draft);
      setReminders(res.reminders);
      setActiveCustomer(res.activeCustomer);
      if (res.mutated) {
        invalidateAll();
        if (res.toolsUsed.includes('confirm_draft')) {
          setSavedNote(res.reply);
        }
      }

      const botId = crypto.randomUUID();
      const wantsVoice = replyMode !== 'text';
      setMsgs((xs) => [
        ...xs,
        {
          id: botId,
          role: 'assistant',
          text: res.reply,
          outOfScope: res.outOfScope,
          toolsUsed: res.toolsUsed,
          audio: wantsVoice ? undefined : null,
          showText: replyMode !== 'voice',
        },
      ]);
      setBusy(false);

      if (wantsVoice) {
        const audio = await speechUrl(res.reply, lang);
        setMsgs((xs) => xs.map((x) => (x.id === botId ? { ...x, audio, showText: x.showText || !audio } : x)));
        if (audio) {
          playMsg({ id: botId, role: 'assistant', text: res.reply, audio });
        } else {
          browserSpeak(res.reply, lang);
        }
      }
    } catch (e) {
      setBusy(false);
      toast(e instanceof ApiError ? e.message : 'Could not reach KhataSync Copilot', 'error');
    }
  }

  async function clearSession() {
    audioEl.current?.pause();
    setPlaying(null);
    setHeardBanner(null);
    setSavedNote(null);
    setPickingCustomer(false);
    try {
      const snap = await api.post<SessionSnapshot>('/copilot/clear', { sessionId });
      setSessionId(snap.sessionId);
      sessionStorage.setItem(SESSION_KEY, snap.sessionId);
      setMsgs([]);
      setDraft(emptyDraft());
      setActiveCustomer(null);
      setReminders(snap.reminders);
      toast('Started a new conversation session');
    } catch {
      setMsgs([]);
      setDraft(emptyDraft());
      setActiveCustomer(null);
    }
  }

  const syncDraftToSession = async (next: Draft) => {
    setDraft(next);
    if (next.customerId && next.customerName) {
      setActiveCustomer({ id: next.customerId, name: next.customerName });
    }
    try {
      await api.post('/copilot/draft', { sessionId, draft: next });
    } catch {
      // Best-effort sync
    }
  };

  const confirmBill = useMutation({
    mutationFn: async () => {
      if (draft.kind === 'payment') {
        await api.post('/payments/confirm', {
          customerId: draft.customerId,
          amount: draft.amount,
          mode: draft.paymentMode === 'upi' ? 'upi' : 'cash',
        });
        return `Recorded payment of ${rupees(draft.amount ?? 0)} from ${draft.customerName}.`;
      }
      const out = await api.post<{ bill: { total: number } }>('/bills/confirm', {
        customerId: draft.customerId,
        paymentMode: draft.paymentMode,
        lines: draft.lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      });
      return `Saved ${draft.paymentMode} bill of ${rupees(out.bill.total)}${draft.customerName ? ` for ${draft.customerName}` : ''}.`;
    },
    onSuccess: async (msg) => {
      toast(msg);
      setSavedNote(msg);
      setPickingCustomer(false);
      await syncDraftToSession(emptyDraft());
      invalidateAll();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save', 'error'),
  });

  const approveAll = useMutation({
    mutationFn: () => api.post<{ approvedCount: number }>('/reminders/approve', { ids: reminders.map((r) => r.id) }),
    onSuccess: async (res) => {
      toast(`Approved and sent ${res.approvedCount} reminder${res.approvedCount === 1 ? '' : 's'}`);
      await syncSession(sessionId);
      invalidateAll();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not approve reminders', 'error'),
  });

  const htmlLang = VOICE_LANGS.find((l) => l.id === lang)?.htmlLang ?? 'en-IN';
  const voiceOnly = replyMode === 'voice';
  const isPayment = draft.kind === 'payment';
  const hasDraft = draft.lines.length > 0 || isPayment;
  const draftAmount = isPayment ? draft.amount ?? 0 : draftTotal(draft);
  const needsCustomer = (draft.paymentMode === 'udhaar' || isPayment) && !draft.customerId;
  const risky = draft.paymentMode === 'udhaar' && draft.credit?.band === 'risky';

  return (
    <main className="page ask-layout" lang={htmlLang}>
      <div className="split">
        <h1 style={{ fontSize: 22 }}>KhataSync Copilot</h1>
        <button className="btn ghost small" onClick={clearSession} disabled={busy}>
          <Trash2 size={16} />New session
        </button>
      </div>

      {/* Output preference + session context pills */}
      <section className="ask-prefs" aria-label="Voice and session settings">
        <div className="pref">
          <span className="pref-label" id="pl-out">Reply in</span>
          <div className="segmented" role="group" aria-labelledby="pl-out">
            <button aria-pressed={replyMode === 'text'} onClick={() => setReplyMode('text')}>Text</button>
            <button aria-pressed={replyMode === 'voice'} onClick={() => setReplyMode('voice')}>Voice</button>
            <button aria-pressed={replyMode === 'both'} onClick={() => setReplyMode('both')}>Both</button>
          </div>
        </div>
        {(activeCustomer || hasDraft || reminders.length > 0) && (
          <div className="session-context" aria-label="Active session memory">
            {activeCustomer && (
              <Link to={`/m/udhaar/${activeCustomer.id}`} className="pill me" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <UserRound size={13} />{activeCustomer.name}
              </Link>
            )}
            {hasDraft && <span className="pill">Draft: {rupees(draftAmount)}</span>}
            {reminders.length > 0 && <span className="pill">{reminders.length} reminder{reminders.length > 1 ? 's' : ''} to approve</span>}
          </div>
        )}
      </section>

      {savedNote && (
        <div className="notice good" role="status">
          <CircleCheck size={20} />
          <div><strong>{savedNote}</strong>Shop records updated.</div>
        </div>
      )}

      {/* Conversation thread */}
      <section className="chat" aria-live="polite" aria-label="Conversation">
        {msgs.length === 0 && (
          <div className="stack" style={{ gap: 10 }}>
            <p className="muted small">
              All-in-one voice &amp; chat Copilot for billing, customers, stock, pools, payment claims, shop analytics, and reminders in English, हिंदी, मराठी, or Hinglish.
            </p>
            <div className="suggestions">
              {SUGGEST[lang].map((s) => (
                <button key={s} className="chip" onClick={() => sendMessage(s)} disabled={busy}>{s}</button>
              ))}
            </div>
          </div>
        )}

        {msgs.map((m) => (
          m.role === 'user' ? (
            <div key={m.id} className="bubble me">
              <p>{m.text}</p>
              {m.sttProvider && <span className="small" style={{ opacity: 0.72, display: 'block', marginTop: 2 }}>via {m.sttProvider}</span>}
            </div>
          ) : (
            <div key={m.id} className={`bubble bot ${m.outOfScope ? 'refused' : ''}`}>
              {(!voiceOnly || m.showText || m.audio === null) && <p>{m.text}</p>}
              {m.audio === undefined && (
                <span className="small muted preparing"><LoaderCircle className="spin" size={14} />Preparing voice reply…</span>
              )}
              <div className="bubble-actions">
                <button
                  className="btn secondary small"
                  onClick={() => playMsg(m)}
                  aria-label={playing === m.id ? 'Stop voice reply' : 'Listen to reply'}
                >
                  {playing === m.id ? <><Square size={15} />Stop</> : <><Volume2 size={15} />{voiceOnly ? 'Play reply' : 'Listen'}</>}
                </button>
                {voiceOnly && (
                  <button
                    className="btn ghost small"
                    onClick={() => setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, showText: !x.showText } : x)))}
                  >
                    {m.showText ? 'Hide text' : 'Show text'}
                  </button>
                )}
              </div>
            </div>
          )
        ))}

        {busy && (
          <div className="bubble bot thinking" aria-label="Thinking">
            <LoaderCircle className="spin" size={18} />Working on your request…
          </div>
        )}
        <div ref={endRef} />
      </section>

      {/* Inline Draft Bill / Payment Card (with direct Customer Picker merged from Billing) */}
      {(hasDraft || pickingCustomer) && (
        <section className="receipt" aria-label="Draft bill from copilot">
          <div className="receipt-head">
            <strong>{isPayment ? `Draft payment · ${draft.customerName ?? 'Select customer'}` : `Draft bill (${draft.lines.length} item${draft.lines.length === 1 ? '' : 's'})`}</strong>
            <div className="composer-row">
              {!pickingCustomer && (
                <button className="btn ghost small" onClick={() => setPickingCustomer(true)}>
                  <UserRound size={14} />{draft.customerId ? 'Change' : 'Customer'}
                </button>
              )}
              <button className="btn ghost small" onClick={() => { setPickingCustomer(false); syncDraftToSession(emptyDraft()); }}>Clear draft</button>
            </div>
          </div>

          {(pickingCustomer || needsCustomer) && (
            <CustomerPicker
              hasCustomer={!!draft.customerId}
              onPick={(c) => {
                setPickingCustomer(false);
                syncDraftToSession({ ...draft, customerId: c.id, customerName: c.name, credit: c.credit, outstanding: c.outstanding });
              }}
              onCancel={() => setPickingCustomer(false)}
            />
          )}

          {draft.customerName && !pickingCustomer && (
            <div className="row" style={{ borderBottom: '1px solid var(--wall-2)' }}>
              <span className="main">
                <Link to={`/m/udhaar/${draft.customerId}`} className="title" style={{ color: 'inherit' }}>{draft.customerName}</Link>
                {draft.credit && <span className={`meta ${draft.credit.band === 'good' ? '' : draft.credit.band}`}>{bandLabel(draft.credit.band)}, owes {rupees(draft.outstanding ?? 0)}</span>}
              </span>
              {draft.credit && <Score score={draft.credit.score} band={draft.credit.band} />}
              {!isPayment && (
                <button
                  className="icon-btn"
                  aria-label="Remove customer"
                  onClick={() => syncDraftToSession({ ...draft, customerId: undefined, customerName: undefined, credit: undefined, outstanding: undefined })}
                >
                  <X size={18} />
                </button>
              )}
            </div>
          )}

          {isPayment ? (
            <div className="row">
              <span className="main"><span className="title">Repayment amount</span></span>
              <span className="amount">{rupees(draftAmount)}</span>
            </div>
          ) : (
            draft.lines.map((l) => (
              <div className="receipt-line" key={l.productId}>
                <div>
                  <div className="name">{l.name}</div>
                  <div className="each">{rupees(l.unitPrice)} per {l.unit ?? 'unit'}</div>
                </div>
                <div className="stepper">
                  <button
                    aria-label={`One less ${l.name}`}
                    onClick={() => syncDraftToSession({
                      ...draft,
                      lines: l.qty - 1 <= 0
                        ? draft.lines.filter((x) => x.productId !== l.productId)
                        : draft.lines.map((x) => (x.productId === l.productId ? { ...x, qty: l.qty - 1 } : x)),
                    })}
                  ><Minus size={16} /></button>
                  <span>{l.qty}</span>
                  <button
                    aria-label={`One more ${l.name}`}
                    onClick={() => syncDraftToSession({
                      ...draft,
                      lines: draft.lines.map((x) => (x.productId === l.productId ? { ...x, qty: l.qty + 1 } : x)),
                    })}
                  ><Plus size={16} /></button>
                </div>
                <div className="amount" style={{ minWidth: 72, textAlign: 'right' }}>{rupees(Math.round(l.qty * l.unitPrice))}</div>
              </div>
            ))
          )}

          {hasDraft && (
            <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--wall-2)' }}>
              <div className="segmented" role="group" aria-label="Payment mode">
                <button aria-pressed={draft.paymentMode === 'cash'} onClick={() => syncDraftToSession({ ...draft, paymentMode: 'cash' })}><Banknote />Cash</button>
                <button aria-pressed={draft.paymentMode === 'upi'} onClick={() => syncDraftToSession({ ...draft, paymentMode: 'upi' })}><Smartphone />UPI</button>
                {!isPayment && (
                  <button className="udhaar" aria-pressed={draft.paymentMode === 'udhaar'} onClick={() => syncDraftToSession({ ...draft, paymentMode: 'udhaar' })}><NotebookPen />Udhaar</button>
                )}
              </div>

              {risky && draft.credit && (
                <div className="notice risky" role="alert">
                  <TriangleAlert size={20} />
                  <div><strong>{draft.customerName} is risky (score {draft.credit.score})</strong>{draft.credit.reasons[0]}</div>
                </div>
              )}

              <button
                className={`btn block ${risky ? 'danger' : 'primary'} ${confirmBill.isPending ? 'loading' : ''}`}
                disabled={draftAmount <= 0 || needsCustomer || confirmBill.isPending || busy}
                onClick={() => confirmBill.mutate()}
              >
                <CircleCheck />
                {needsCustomer
                  ? 'Pick a customer above first'
                  : isPayment
                  ? `Record payment ${rupees(draftAmount)}`
                  : risky
                  ? `Give udhaar anyway, ${rupees(draftAmount)}`
                  : `Confirm ${draft.paymentMode} bill, ${rupees(draftAmount)}`}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Inline Payment Reminder Approval Cards */}
      {reminders.length > 0 && (
        <section className="section" aria-label="Payment reminders awaiting merchant approval">
          <div className="section-head">
            <h2>Reminders to approve ({reminders.length})</h2>
            {reminders.length > 1 && (
              <button
                type="button"
                className={`btn primary small ${approveAll.isPending ? 'loading' : ''}`}
                disabled={approveAll.isPending}
                onClick={() => approveAll.mutate()}
              >
                <Send size={15} />Approve &amp; Send all
              </button>
            )}
          </div>
          <div className="stack" style={{ gap: 10 }}>
            {reminders.map((r) => (
              <ReminderApprovalCard key={r.id} reminder={r} onChanged={() => syncSession(sessionId)} />
            ))}
          </div>
        </section>
      )}

      {/* Unified Voice + Text Composer */}
      <VoiceComposer
        lang={lang}
        onLangChange={setLang}
        voiceOut={replyMode !== 'text'}
        onVoiceOutChange={(v) => setReplyMode(v ? 'both' : 'text')}
        busy={busy}
        statusText={busy ? 'Working on your request…' : null}
        heardText={heardBanner}
        placeholder={PLACEHOLDER[lang]}
        onSubmitText={sendMessage}
      />
    </main>
  );
}

function CustomerPicker({
  hasCustomer,
  onPick,
  onCancel,
}: {
  hasCustomer: boolean;
  onPick: (c: CustomerSummary) => void;
  onCancel: () => void;
}) {
  const [q, setQ] = useState('');
  const { data: customers } = useQuery({ queryKey: ['customers'], queryFn: () => api.get<CustomerSummary[]>('/customers') });
  const matches = useMemo(
    () => (customers ?? []).filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) || (c.phone ?? '').includes(q.replace(/\s/g, ''))).slice(0, 6),
    [customers, q],
  );

  return (
    <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--wall-2)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="split">
        <span className="small strong">Pick a customer</span>
        {hasCustomer && (
          <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>
        )}
      </div>
      <input className="input" placeholder="Search customer name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="rows">
        {matches.map((c) => (
          <li key={c.id}>
            <button type="button" className="row" onClick={() => onPick(c)} style={{ padding: '8px 4px', width: '100%' }}>
              <span className="main">
                <span className="title">{c.name}</span>
                <span className="meta">Owes {rupees(c.totalDue)}</span>
              </span>
              <Score score={c.credit.score} band={c.credit.band} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
