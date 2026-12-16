import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackagePlus, Plus, X, Pencil, Trash2, Minus } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { SupplierProduct, Tier } from '../../lib/types';
import { rupees } from '../../lib/format';
import { Skeleton } from '../../components/bits';
import { useToast } from '../../components/Toast';

export function CataloguePage() {
  const { data, isLoading } = useQuery({ queryKey: ['sp'], queryFn: () => api.get<SupplierProduct[]>('/supplier/products') });
  const [adding, setAdding] = useState(false);
  return (
    <main className="page">
      <div className="split">
        <h1 style={{ fontSize: 22 }}>Catalogue and bulk prices</h1>
        <button className="btn haldi small" onClick={() => setAdding((v) => !v)}><PackagePlus />Add product</button>
      </div>
      {adding && <AddSupplierProduct onDone={() => setAdding(false)} />}
      {isLoading ? <Skeleton h={120} n={3} /> : (
        <div className="orders-grid">
          {data?.map((p) => (
            <article key={p.id} className="sheet-card">
              <div className="split"><h3>{p.name}</h3><span className="pill">{p.category}</span></div>
              <StockControl p={p} />
              <table className="table">
                <thead><tr><th>Shops order together</th><th className="num">Discount</th><th className="num">Price per {p.unit}</th></tr></thead>
                <tbody>
                  {[...p.tiers].sort((a, b) => a.minQty - b.minQty).map((t) => (
                    <tr key={t.minQty}><td>{t.minQty === 0 ? 'Any quantity' : `${t.minQty}+ ${p.unit}`}</td><td className="num">{t.discountPct}%</td><td className="num strong">{rupees(Math.round(p.listPrice * (100 - t.discountPct) / 100))}</td></tr>
                  ))}
                </tbody>
              </table>
              <span className="small muted">Delivery {rupees(p.deliveryFee)} per pool, split between shops. Delivers within {p.radiusKm} km.</span>
              <EditSupplierProduct p={p} />
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

/** Stock on hand. Accepting a pooled order reserves stock, so this must cover the orders you take. */
function StockControl({ p }: { p: SupplierProduct }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (stockQty: number) => api.patch(`/supplier/products/${p.id}`, { stockQty }),
    onSuccess: (_d, q) => { qc.invalidateQueries({ queryKey: ['sp'] }); setV(null); toast(`${p.name}: ${q} ${p.unit} in stock`); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not update stock', 'error'),
  });
  const next = v === null ? p.stockQty : Number(v);
  return (
    <form className="split" onSubmit={(e) => { e.preventDefault(); save.mutate(next); }} aria-label={`${p.name} stock`}>
      <span className={`strong ${p.stockQty === 0 ? 'error-text' : ''}`}>{p.stockQty === 0 ? 'Out of stock' : 'In stock'}</span>
      <span className="composer-row">
        <div className="stepper">
          <button type="button" aria-label={`10 fewer ${p.unit}`} onClick={() => setV(String(Math.max(0, next - 10)))}><Minus size={16} /></button>
          <input className="stepper-input" inputMode="numeric" aria-label={`Units of ${p.name} in stock`} value={v ?? String(p.stockQty)} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} />
          <button type="button" aria-label={`10 more ${p.unit}`} onClick={() => setV(String(next + 10))}><Plus size={16} /></button>
        </div>
        {v !== null && Number(v) !== p.stockQty && <button className="btn primary small" disabled={save.isPending || v === ''}>Save</button>}
      </span>
    </form>
  );
}

function EditSupplierProduct({ p }: { p: SupplierProduct }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [f, setF] = useState({ listPrice: String(p.listPrice / 100), deliveryFee: String(p.deliveryFee / 100), radiusKm: String(p.radiusKm) });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = useMutation({
    mutationFn: () => api.patch(`/supplier/products/${p.id}`, { listPrice: Math.round(Number(f.listPrice) * 100), deliveryFee: Math.round(Number(f.deliveryFee) * 100), radiusKm: Number(f.radiusKm) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sp'] }); toast(`${p.name} saved`); setOpen(false); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save', 'error'),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/supplier/products/${p.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sp'] }); toast(`${p.name} removed`); },
    onError: (e) => { setConfirm(false); toast(e instanceof ApiError ? e.message : 'Could not remove', 'error'); },
  });
  if (!open) return <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}><Pencil />Edit price and delivery</button>;
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} style={{ gap: 10 }}>
      <div className="form-grid">
        <div className="field"><label htmlFor={`${p.id}-lp`}>List price ₹</label><input id={`${p.id}-lp`} className="input" inputMode="decimal" value={f.listPrice} onChange={set('listPrice')} /></div>
        <div className="field"><label htmlFor={`${p.id}-df`}>Delivery fee ₹</label><input id={`${p.id}-df`} className="input" inputMode="decimal" value={f.deliveryFee} onChange={set('deliveryFee')} /></div>
        <div className="field"><label htmlFor={`${p.id}-rk`}>Delivers within km</label><input id={`${p.id}-rk`} className="input" inputMode="decimal" value={f.radiusKm} onChange={set('radiusKm')} /></div>
      </div>
      <div className="split">
        {confirm
          ? <button type="button" className="btn danger small" disabled={remove.isPending} onClick={() => remove.mutate()}><Trash2 />Yes, remove</button>
          : <button type="button" className="btn ghost small" onClick={() => setConfirm(true)}><Trash2 />Remove product</button>}
        <span className="composer-row">
          <button type="button" className="btn ghost small" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn primary small" disabled={!(Number(f.listPrice) > 0) || !(Number(f.radiusKm) > 0) || save.isPending}>Save</button>
        </span>
      </div>
    </form>
  );
}

function AddSupplierProduct({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: '', category: '', unit: 'pack', listPrice: '', deliveryFee: '300', radiusKm: '15', stockQty: '' });
  const [tiers, setTiers] = useState<{ minQty: string; discountPct: string }[]>([{ minQty: '50', discountPct: '5' }, { minQty: '100', discountPct: '10' }]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const add = useMutation({
    mutationFn: () => api.post('/supplier/products', {
      name: f.name, category: f.category, unit: f.unit, listPrice: Math.round(Number(f.listPrice) * 100),
      deliveryFee: Math.round(Number(f.deliveryFee) * 100), radiusKm: Number(f.radiusKm), stockQty: Math.round(Number(f.stockQty) || 0),
      tiers: [{ minQty: 0, discountPct: 0 }, ...tiers.map((t) => ({ minQty: Number(t.minQty), discountPct: Number(t.discountPct) }) as Tier)],
    }),
    onSuccess: () => { toast(`${f.name} added to catalogue`); qc.invalidateQueries({ queryKey: ['sp'] }); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not add product', 'error'),
  });
  return (
    <form className="sheet-card" onSubmit={(e) => { e.preventDefault(); add.mutate(); }} style={{ maxWidth: 560 }}>
      <h3>New product</h3>
      <div className="form-grid">
        <div className="field span"><label htmlFor="n">Name (as shops call it)</label><input id="n" className="input" value={f.name} onChange={set('name')} required /></div>
        <div className="field"><label htmlFor="c">Category</label><input id="c" className="input" value={f.category} onChange={set('category')} required /></div>
        <div className="field"><label htmlFor="u">Unit</label><input id="u" className="input" value={f.unit} onChange={set('unit')} /></div>
        <div className="field"><label htmlFor="lp">List price ₹</label><input id="lp" className="input" inputMode="decimal" value={f.listPrice} onChange={set('listPrice')} required /></div>
        <div className="field"><label htmlFor="df">Delivery fee ₹</label><input id="df" className="input" inputMode="decimal" value={f.deliveryFee} onChange={set('deliveryFee')} /></div>
        <div className="field"><label htmlFor="sq">Units in stock</label><input id="sq" className="input" inputMode="numeric" value={f.stockQty} onChange={set('stockQty')} /></div>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <span className="label strong small">Bulk discounts</span>
        {tiers.map((t, i) => (
          <div key={i} className="composer-row">
            <input className="input" inputMode="numeric" aria-label="From quantity" value={t.minQty} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, minQty: e.target.value } : x)))} />
            <span className="small muted">units get</span>
            <input className="input" inputMode="decimal" aria-label="Discount percent" value={t.discountPct} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, discountPct: e.target.value } : x)))} />
            <span className="small muted">% off</span>
            <button type="button" className="icon-btn" aria-label="Remove discount" onClick={() => setTiers(tiers.filter((_, j) => j !== i))}><X size={18} /></button>
          </div>
        ))}
        <button type="button" className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setTiers([...tiers, { minQty: '', discountPct: '' }])}><Plus />Add discount level</button>
      </div>
      <button className="btn primary" disabled={!f.name || !f.category || !(Number(f.listPrice) > 0) || add.isPending}>Add product</button>
    </form>
  );
}
