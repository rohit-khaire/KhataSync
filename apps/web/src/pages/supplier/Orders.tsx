import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Truck, PackageCheck, CircleCheck, Ban, Inbox } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { PoolStatus, SupplierOrder } from '../../lib/types';
import { rupees, closesIn, ago, phoneText, telHref } from '../../lib/format';
import { Skeleton, Empty } from '../../components/bits';
import { useToast } from '../../components/Toast';

const LABEL: Record<PoolStatus, string> = { open: 'Collecting', closed: 'New order', accepted: 'Accepted', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
const TONE: Record<PoolStatus, string> = { open: 'indigo', closed: 'watch', accepted: 'good', dispatched: 'good', delivered: 'quiet', cancelled: 'risky' };
const ACTION: Partial<Record<PoolStatus, { text: string; icon: typeof Truck; cls: string }>> = {
  accepted: { text: 'Accept order', icon: CircleCheck, cls: 'primary' },
  dispatched: { text: 'Mark dispatched', icon: Truck, cls: 'primary' },
  delivered: { text: 'Mark delivered', icon: PackageCheck, cls: 'primary' },
  cancelled: { text: 'Cancel', icon: Ban, cls: 'secondary' },
};
type Filter = 'action' | 'open' | 'done' | 'all';

export function OrdersPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ['orders'], queryFn: () => api.get<SupplierOrder[]>('/supplier/orders'), refetchInterval: 10_000 });
  const [filter, setFilter] = useState<Filter>('action');
  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: PoolStatus }) => api.post(`/supplier/orders/${id}/status`, { status }),
    onSuccess: (_d, v) => { toast(`Order ${LABEL[v.status].toLowerCase()}`); qc.invalidateQueries({ queryKey: ['orders'] }); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not update', 'error'),
  });

  const all = data ?? [];
  const groups: Record<Filter, SupplierOrder[]> = {
    action: all.filter((o) => ['closed', 'accepted', 'dispatched'].includes(o.status)),
    open: all.filter((o) => o.status === 'open'),
    done: all.filter((o) => ['delivered', 'cancelled'].includes(o.status)),
    all,
  };
  const list = groups[filter];
  const pendingValue = groups.action.reduce((s, o) => s + o.gross + o.deliveryFee, 0);

  return (
    <main className="page">
      <section className="plate" aria-label="Orders to fulfil">
        <div className="plate-label">Orders to fulfil</div>
        <span className="plate-num">{rupees(pendingValue)}</span>
        <div className="plate-sub">{groups.action.length} pooled order{groups.action.length === 1 ? '' : 's'} from shops, {groups.open.length} still collecting</div>
      </section>

      <div className="chip-row" role="group" aria-label="Filter orders">
        {([['action', 'To do'], ['open', 'Collecting'], ['done', 'Done'], ['all', 'All']] as [Filter, string][]).map(([f, l]) => (
          <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{l} <span className="count">{groups[f].length}</span></button>
        ))}
      </div>

      {isLoading ? <Skeleton h={220} n={2} /> : list.length === 0 ? <Empty icon={<Inbox size={28} />}>Nothing here right now.</Empty> : (
        <div className="orders-grid orders">
          {list.map((o) => (
            <article key={o.id} className="sheet-card order-card">
              <div className="split" style={{ alignItems: 'flex-start' }}>
                <div>
                  <h3>{o.product.name}</h3>
                  <span className="small muted">{o.status === 'open' ? closesIn(o.closesAt) : `Updated ${ago(o.updatedAt)}`}</span>
                </div>
                <span className={`status ${TONE[o.status]}`}>{LABEL[o.status]}</span>
              </div>
              <div className="plate-row" style={{ background: 'var(--wall)', borderRadius: 10, padding: '10px 12px' }}>
                <div><div className="small muted">Total quantity</div><div style={{ font: '600 34px/1 var(--font-plate)' }}>{o.totalQty} <span style={{ fontSize: 20 }}>{o.product.unit}</span></div></div>
                <div style={{ textAlign: 'right' }}><div className="small muted">At {o.discountPct}% off</div><div style={{ font: '600 34px/1 var(--font-plate)' }}>{rupees(o.gross)}</div></div>
              </div>
              <span className="small muted">Plus delivery {rupees(o.deliveryFee)}. List price {rupees(o.product.listPrice)} per {o.product.unit}.</span>
              <div className="order-side">
              <table className="table">
                <thead><tr><th>Drop at</th><th className="num">Qty</th></tr></thead>
                <tbody>
                  {o.drops.map((d) => (
                    <tr key={d.shopName}><td><div className="strong">{d.shopName}</div><div className="small muted">{d.address}</div>{d.phone && <a className="small" href={telHref(d.phone)}>Call {phoneText(d.phone)}</a>}</td><td className="num strong">{d.qty}</td></tr>
                  ))}
                </tbody>
              </table>
              {o.nextStatuses.length > 0 && (
                <div className="composer-row" style={{ flexWrap: 'wrap' }}>
                  {o.nextStatuses.map((s) => {
                    const a = ACTION[s]!;
                    return <button key={s} className={`btn ${a.cls} ${s === 'cancelled' ? 'small' : ''}`} style={s === 'cancelled' ? undefined : { flex: 1 }} disabled={move.isPending} onClick={() => move.mutate({ id: o.id, status: s })}><a.icon />{a.text}</button>;
                  })}
                </div>
              )}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
