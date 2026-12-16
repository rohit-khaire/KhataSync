import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapContainer, TileLayer, Marker, Popup, Circle } from 'react-leaflet';
import L from 'leaflet';
import { Handshake, Plus, Lock, Store, Phone } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useMe } from '../../lib/auth';
import type { Home, NearbyMerchant, Pool, SupplierProduct } from '../../lib/types';
import { rupees, rupeesWhole, closesIn, phoneText, telHref } from '../../lib/format';
import { SectionHead, Skeleton, Empty } from '../../components/bits';
import { ContactLinks } from '../../components/ledger';
import { useToast } from '../../components/Toast';

const pin = (cls: string) => L.divIcon({ className: '', html: `<div class="map-pin ${cls}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
const STATUS: Record<Pool['status'], { text: string; tone: string }> = {
  open: { text: 'Collecting orders', tone: 'indigo' }, closed: { text: 'Waiting for supplier', tone: 'watch' },
  accepted: { text: 'Accepted', tone: 'good' }, dispatched: { text: 'On the way', tone: 'good' },
  delivered: { text: 'Delivered', tone: 'quiet' }, cancelled: { text: 'Cancelled', tone: 'risky' },
};

export function PoolsPage() {
  const { data: me } = useMe();
  const { hash } = useLocation();
  const [view, setView] = useState<'pools' | 'map'>('pools');
  const [starting, setStarting] = useState(false);
  const { data: pools, isLoading } = useQuery({ queryKey: ['pools'], queryFn: () => api.get<Pool[]>('/pools'), refetchInterval: 15_000 });
  const { data: nearby } = useQuery({ queryKey: ['nearby'], queryFn: () => api.get<NearbyMerchant[]>('/nearby') });
  const { data: home } = useQuery({ queryKey: ['home'], queryFn: () => api.get<Home>('/home') });

  useEffect(() => {
    if (!hash || !pools) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [hash, pools]);

  const open = (pools ?? []).filter((p) => p.status === 'open');
  const mine = (pools ?? []).filter((p) => p.status !== 'open');
  const totalSaved = (pools ?? []).reduce((s, p) => s + (p.myShare?.savedVsAlone ?? 0), 0);
  const suggestions = (home?.lowStock ?? []).filter((p) => p.nudge && !(pools ?? []).find((x) => x.id === p.nudge!.poolId)?.myShare);
  const potential = suggestions.reduce((s, p) => s + p.nudge!.savings, 0);
  const showPotential = totalSaved === 0 && potential > 0;

  return (
    <main className="page">
      <section className="plate indigo" aria-label="Savings from pools">
        <div className="plate-label">{showPotential ? `Join ${suggestions.length} pool${suggestions.length > 1 ? 's' : ''} for items you are low on and save` : 'Saved by buying together'}</div>
        <span className="plate-num">{rupeesWhole(showPotential ? potential : totalSaved)}</span>
        <div className="plate-sub">{nearby?.length ?? 0} shops within 5 km, {open.length} pools collecting now</div>
      </section>

      <div className="segmented" role="group" aria-label="View">
        <button aria-pressed={view === 'pools'} onClick={() => setView('pools')}><Handshake />Pools</button>
        <button aria-pressed={view === 'map'} onClick={() => setView('map')}><Store />Nearby shops</button>
      </div>

      {view === 'map' ? (
        <NearbyMap me={me} nearby={nearby ?? []} onPool={(id) => { setView('pools'); setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); }} />
      ) : (
        <>
          <button className="btn haldi block" onClick={() => setStarting((v) => !v)}><Plus />Start a pool</button>
          {starting && <StartPool onDone={() => setStarting(false)} />}
          {isLoading ? <Skeleton h={200} n={2} /> : (
            <>
              <section className="section" aria-labelledby="openp">
                <SectionHead title="Collecting now" aside="Join before it closes" />
                {open.length === 0 ? <Empty icon={<Handshake size={28} />}>No pools nearby yet. Start one and shops within 5 km can join.</Empty>
                  : open.map((p) => <PoolCard key={p.id} pool={p} highlight={hash === `#${p.id}`} />)}
              </section>
              {mine.length > 0 && (
                <section className="section" aria-labelledby="minep">
                  <SectionHead title="Your orders" />
                  {mine.map((p) => <PoolCard key={p.id} pool={p} highlight={hash === `#${p.id}`} />)}
                </section>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}

function PoolCard({ pool: p, highlight }: { pool: Pool; highlight: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [qty, setQty] = useState(String(p.myShare?.qty ?? 50));
  const refresh = () => { for (const k of ['pools', 'home', 'nearby', 'notifications']) qc.invalidateQueries({ queryKey: [k] }); };
  const join = useMutation({
    mutationFn: () => api.post<Pool>(`/pools/${p.id}/join`, { qty: Number(qty) }),
    onSuccess: (np) => { toast(p.myShare ? 'Your quantity is updated' : `You joined, saving ${rupeesWhole(np.myShare?.savedVsAlone ?? 0)}`); refresh(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not join', 'error'),
  });
  const close = useMutation({
    mutationFn: () => api.post<Pool>(`/pools/${p.id}/close`),
    onSuccess: () => { toast('Pool closed and sent to the supplier'); refresh(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not close', 'error'),
  });

  const tiers = [...p.product.tiers].sort((a, b) => a.minQty - b.minQty);
  const scaleMax = Math.max(p.totalQty, tiers.at(-1)!.minQty) * 1.12;
  const st = STATUS[p.status];
  const pct = `${(p.currentTier.discountPct)}%`;

  return (
    <article id={p.id} className="sheet-card" style={highlight ? { boxShadow: '0 0 0 3px var(--indigo), var(--shadow-2)' } : undefined}>
      <div className="split" style={{ alignItems: 'flex-start' }}>
        <div>
          <h3>{p.product.name}</h3>
          <span className="small muted">{p.supplier.name}, started by {p.isCreator ? 'you' : `${p.creator.name}, ${p.distanceKm} km away`}</span>
        </div>
        <span className={`status ${st.tone}`}>{st.text}</span>
      </div>

      <div>
        <div className="split small"><span className="strong">{p.totalQty} {p.product.unit} together, {pct} off</span>{p.status === 'open' && <span className="muted">{closesIn(p.closesAt)}</span>}</div>
        <div className="tier-track" aria-hidden>
          <div className="fill" style={{ width: `${Math.min(100, (p.totalQty / scaleMax) * 100)}%` }} />
          {tiers.filter((t) => t.minQty > 0).map((t) => (
            <span key={t.minQty} className={`tick ${p.totalQty >= t.minQty ? 'reached' : ''}`} style={{ left: `${(t.minQty / scaleMax) * 100}%` }}>{t.discountPct}% at {t.minQty}</span>
          ))}
        </div>
        {p.nextTier && p.status === 'open' && <span className="small" style={{ color: 'var(--indigo)', fontWeight: 700 }}>{p.nextTier.unitsAway} more {p.product.unit} unlocks {p.nextTier.discountPct}% off for everyone</span>}
      </div>

      <div className="pill-list" aria-label="Shops in this pool">
        {p.participants.map((s) => s.isMe || !s.phone
          ? <span key={s.shopName} className={`pill ${s.isMe ? 'me' : ''}`}>{s.isMe ? 'You' : s.shopName}, {s.qty}</span>
          : <a key={s.shopName} className="pill call" href={telHref(s.phone)} aria-label={`Call ${s.shopName}, ${phoneText(s.phone)}`}><Phone size={12} />{s.shopName}, {s.qty}</a>)}
      </div>

      {p.myShare && (
        <dl className="kv" style={{ background: 'var(--wall)', padding: 12, borderRadius: 10 }}>
          <dt>Your {p.myShare.qty} {p.product.unit}</dt><dd>{rupees(p.myShare.goods)}</dd>
          <dt>Your share of delivery</dt><dd>{rupees(p.myShare.delivery)}</dd>
          <dt>{p.myShare.projected ? 'You pay, if it closes now' : 'You pay'}</dt><dd>{rupees(p.myShare.total)}</dd>
          <dt style={{ color: 'var(--green)', fontWeight: 700 }}>Saved vs ordering alone</dt><dd style={{ color: 'var(--green)' }}>{rupeesWhole(p.myShare.savedVsAlone)}</dd>
        </dl>
      )}

      {p.status === 'open' && (
        <div className="composer-row">
          <input className="input" inputMode="numeric" aria-label={`Quantity of ${p.product.name}`} value={qty} onChange={(e) => setQty(e.target.value)} style={{ maxWidth: 110 }} />
          <button className="btn primary" style={{ flex: 1 }} disabled={!(Number(qty) > 0) || join.isPending} onClick={() => join.mutate()}>
            <Handshake />{p.myShare ? 'Update my quantity' : 'Join this pool'}
          </button>
          {p.isCreator && <button className="btn secondary" aria-label="Close pool now" title="Close pool now" disabled={close.isPending} onClick={() => close.mutate()}><Lock /></button>}
        </div>
      )}
    </article>
  );
}

function StartPool({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: catalogue } = useQuery({ queryKey: ['catalogue'], queryFn: () => api.get<SupplierProduct[]>('/supplier-products') });
  const [spId, setSpId] = useState('');
  const [qty, setQty] = useState('50');
  const [hours, setHours] = useState('48');
  const sp = catalogue?.find((x) => x.id === spId);
  const start = useMutation({
    mutationFn: () => api.post('/pools', { supplierProductId: spId, qty: Number(qty), closesInHours: Number(hours) }),
    onSuccess: () => { toast('Pool started. Nearby shops can join now.'); qc.invalidateQueries({ queryKey: ['pools'] }); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not start pool', 'error'),
  });
  return (
    <form className="sheet-card" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
      <h3>Start a pool</h3>
      <div className="field">
        <label htmlFor="sp">Product</label>
        <select id="sp" className="input" value={spId} onChange={(e) => setSpId(e.target.value)} required>
          <option value="">Choose from supplier catalogue</option>
          {catalogue?.map((c) => <option key={c.id} value={c.id}>{c.name}, {rupees(c.listPrice)}/{c.unit} from {c.supplierName}</option>)}
        </select>
      </div>
      {sp && <p className="hint">Discounts: {sp.tiers.filter((t) => t.minQty > 0).map((t) => `${t.discountPct}% at ${t.minQty} ${sp.unit}`).join(', ')}. Delivery {rupees(sp.deliveryFee)}, split by quantity.</p>}
      <div className="form-grid">
        <div className="field"><label htmlFor="sq">Your quantity</label><input id="sq" className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div className="field"><label htmlFor="sh">Closes in (hours)</label><input id="sh" className="input" inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} /></div>
      </div>
      <button className="btn primary" disabled={!spId || !(Number(qty) > 0) || start.isPending}>Start pool</button>
    </form>
  );
}

function NearbyMap({ me, nearby, onPool }: { me: ReturnType<typeof useMe>['data']; nearby: NearbyMerchant[]; onPool: (id: string) => void }) {
  if (!me?.lat || !me.lng) return <Skeleton h={300} />;
  const center: [number, number] = [me.lat, me.lng];
  return (
    <>
      <div className="map">
        <MapContainer center={center} zoom={14} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
          <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <Circle center={center} radius={5000} pathOptions={{ color: '#2a3f8f', weight: 1.5, fillOpacity: 0.04 }} />
          <Marker position={center} icon={pin('me')}><Popup><strong>{me.name}</strong><br />Your shop</Popup></Marker>
          {nearby.map((m) => (
            <Marker key={m.id} position={[m.lat, m.lng]} icon={pin(m.openPools.length ? 'pool' : '')}>
              <Popup>
                <strong>{m.name}</strong><br />{m.distanceKm} km away<br />
                <span style={{ color: '#66625a' }}>{m.categories.join(', ')}</span>
                {m.phone && <><br /><a href={telHref(m.phone)}>Call {phoneText(m.phone)}</a></>}
                {m.openPools.map((p) => <div key={p.id} style={{ marginTop: 6 }}><button className="btn primary small" onClick={() => onPool(p.id)}>Join {p.name} pool</button></div>)}
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
      <p className="hint">Shops share only what they sell, never their prices or quantities. Green pins have a pool you can join.</p>
      <div className="panel">
        <ul className="rows">
          {nearby.map((m) => (
            <li key={m.id}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <span className={`lead-icon ${m.openPools.length ? 'good' : 'indigo'}`}><Store size={20} /></span>
                <span className="main">
                  <span className="title">{m.name}</span>
                  <span className="meta">{m.distanceKm} km, {m.address}{m.ownerName ? `, ${m.ownerName}` : ''}</span>
                  <ContactLinks phone={m.phone} name={m.name} message={`Namaste, main ${me.name} se. Kya hum saath mein stock order karein?`} />
                  <span className="pill-list" style={{ marginTop: 6 }}>{m.categories.map((c) => <span key={c} className="pill">{c}</span>)}</span>
                  {m.openPools.map((p) => <button key={p.id} className="btn ghost pool small" style={{ alignSelf: 'flex-start', marginTop: 4, paddingLeft: 0 }} onClick={() => onPool(p.id)}><Handshake size={16} />{p.name} pool, {closesIn(p.closesAt)}</button>)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
