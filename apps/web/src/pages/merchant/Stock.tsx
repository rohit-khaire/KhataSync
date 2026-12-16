import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Handshake, PackagePlus, Search, Pencil, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { Home, Product } from '../../lib/types';
import { rupees, rupeesWhole } from '../../lib/format';
import { Skeleton, Empty } from '../../components/bits';
import { useToast } from '../../components/Toast';

export function StockPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ['products'], queryFn: () => api.get<Product[]>('/products') });
  const { data: home } = useQuery({ queryKey: ['home'], queryFn: () => api.get<Home>('/home') });
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const update = useMutation({
    mutationFn: ({ id, stockQty }: { id: string; stockQty: number }) => api.patch<Product>(`/products/${id}`, { stockQty }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['products'] }); qc.invalidateQueries({ queryKey: ['home'] }); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not update stock', 'error'),
  });

  const nudges = new Map((home?.lowStock ?? []).filter((p) => p.nudge).map((p) => [p.id, p.nudge!]));
  const filtered = (data ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) || p.category.toLowerCase().includes(q.toLowerCase()));
  const low = filtered.filter((p) => p.low);
  const groups = useMemo(() => {
    const m = new Map<string, Product[]>();
    for (const p of filtered.filter((x) => !x.low)) m.set(p.category, [...(m.get(p.category) ?? []), p]);
    return [...m];
  }, [filtered]);

  const row = (p: Product) => {
    const nudge = nudges.get(p.id);
    if (editing === p.id) return <li key={p.id}><ProductForm product={p} onDone={() => setEditing(null)} /></li>;
    return (
      <li key={p.id}>
        <div className="row">
          <button className="icon-btn" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p.id)}><Pencil size={18} /></button>
          <span className="main">
            <span className="title">{p.name}</span>
            <span className={`meta ${p.low ? 'risky' : ''}`}>{rupees(p.price)} per {p.unit}, reorder at {p.reorderLevel}</span>
            {nudge && <Link to={`/m/pools#${nudge.poolId}`} className="meta" style={{ color: 'var(--indigo)', fontWeight: 700 }}><Handshake size={14} style={{ verticalAlign: -2 }} /> Pool nearby saves {rupeesWhole(nudge.savings)}</Link>}
          </span>
          <div className="stepper" aria-label={`${p.name} stock`}>
            <button aria-label={`Remove one ${p.unit}`} onClick={() => update.mutate({ id: p.id, stockQty: Math.max(0, p.stockQty - 1) })}><Minus size={16} /></button>
            <span>{p.stockQty}</span>
            <button aria-label={`Add one ${p.unit}`} onClick={() => update.mutate({ id: p.id, stockQty: p.stockQty + 1 })}><Plus size={16} /></button>
          </div>
        </div>
      </li>
    );
  };

  return (
    <main className="page">
      <div className="split">
        <h1 style={{ fontSize: 22 }}>Stock</h1>
        <button className="btn secondary small" onClick={() => setAdding((v) => !v)}><PackagePlus />Add item</button>
      </div>
      {adding && <ProductForm onDone={() => setAdding(false)} />}
      <div style={{ position: 'relative' }}>
        <Search size={18} style={{ position: 'absolute', left: 14, top: 15, color: 'var(--ink-3)' }} />
        <input className="input" style={{ paddingLeft: 40 }} placeholder="Search items or categories" aria-label="Search stock" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {isLoading ? <Skeleton h={60} n={6} /> : filtered.length === 0 ? <Empty icon={<Search size={28} />}>Nothing matches “{q}”.</Empty> : (
        <>
          {low.length > 0 && (
            <section className="section" aria-labelledby="low">
              <div className="section-head"><h2 id="low" style={{ color: 'var(--red)' }}>Running low</h2><span className="aside">{low.length} items</span></div>
              <div className="panel"><ul className="rows">{low.map(row)}</ul></div>
            </section>
          )}
          {groups.map(([cat, items]) => (
            <section key={cat} className="section" aria-label={cat}>
              <div className="section-head"><h2>{cat}</h2></div>
              <div className="panel"><ul className="rows">{items.map(row)}</ul></div>
            </section>
          ))}
        </>
      )}
    </main>
  );
}

/** Add a new item, or edit every field of an existing one (and delete it). */
function ProductForm({ product, onDone }: { product?: Product; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState(product
    ? { name: product.name, category: product.category, unit: product.unit, price: String(product.price / 100), stockQty: String(product.stockQty), reorderLevel: String(product.reorderLevel), aliases: product.aliases.join(', ') }
    : { name: '', category: 'Staples', unit: 'pack', price: '', stockQty: '', reorderLevel: '10', aliases: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const refresh = () => { for (const k of ['products', 'home']) qc.invalidateQueries({ queryKey: [k] }); };
  const body = () => ({
    name: f.name.trim(), category: f.category.trim(), unit: f.unit.trim(), price: Math.round(Number(f.price) * 100),
    stockQty: Number(f.stockQty), reorderLevel: Number(f.reorderLevel), aliases: f.aliases.split(',').map((a) => a.trim()).filter(Boolean),
  });
  const save = useMutation({
    mutationFn: () => (product ? api.patch(`/products/${product.id}`, body()) : api.post('/products', body())),
    onSuccess: () => { refresh(); toast(product ? `${f.name} saved` : `${f.name} added`); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save item', 'error'),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/products/${product!.id}`),
    onSuccess: () => { refresh(); toast(`${product!.name} removed`); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not remove item', 'error'),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const valid = f.name.trim() && Number(f.price) > 0 && f.stockQty !== '' && Number(f.stockQty) >= 0 && Number(f.reorderLevel) >= 0;
  const k = product?.id ?? 'new';
  return (
    <form className="sheet-card" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-label={product ? `Edit ${product.name}` : 'New item'}>
      <h3>{product ? `Edit ${product.name}` : 'New item'}</h3>
      <div className="form-grid">
        <div className="field span"><label htmlFor={`${k}-n`}>Name</label><input id={`${k}-n`} className="input" value={f.name} onChange={set('name')} required /></div>
        <div className="field"><label htmlFor={`${k}-c`}>Category</label><input id={`${k}-c`} className="input" value={f.category} onChange={set('category')} /></div>
        <div className="field"><label htmlFor={`${k}-u`}>Unit</label><input id={`${k}-u`} className="input" value={f.unit} onChange={set('unit')} /></div>
        <div className="field"><label htmlFor={`${k}-p`}>Price ₹</label><input id={`${k}-p`} className="input" inputMode="decimal" value={f.price} onChange={set('price')} required /></div>
        <div className="field"><label htmlFor={`${k}-s`}>In stock</label><input id={`${k}-s`} className="input" inputMode="decimal" value={f.stockQty} onChange={set('stockQty')} required /></div>
        <div className="field"><label htmlFor={`${k}-r`}>Reorder at</label><input id={`${k}-r`} className="input" inputMode="decimal" value={f.reorderLevel} onChange={set('reorderLevel')} /></div>
        <div className="field"><label htmlFor={`${k}-a`}>Other names</label><input id={`${k}-a`} className="input" placeholder="chawal, akki" value={f.aliases} onChange={set('aliases')} /></div>
      </div>
      <p className="hint">Other names help voice billing find the item when customers use Hindi or local words.</p>
      <div className="split">
        {product ? (
          confirmDelete
            ? <button type="button" className="btn danger small" disabled={remove.isPending} onClick={() => remove.mutate()}><Trash2 />Yes, remove {product.name}</button>
            : <button type="button" className="btn ghost small" onClick={() => setConfirmDelete(true)}><Trash2 />Remove item</button>
        ) : <span />}
        <span className="composer-row">
          <button type="button" className="btn ghost small" onClick={onDone}>Cancel</button>
          <button className="btn primary" disabled={!valid || save.isPending}>{product ? 'Save item' : 'Add item'}</button>
        </span>
      </div>
    </form>
  );
}
