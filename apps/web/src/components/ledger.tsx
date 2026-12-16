import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Phone, MessageCircle, ReceiptText, IndianRupee, ChevronDown } from 'lucide-react';
import { api } from '../lib/api';
import type { Transaction } from '../lib/types';
import { rupees, shortDate, timeOf, phoneText, telHref, waHref } from '../lib/format';
import { Empty, Skeleton } from './bits';

/** Call and WhatsApp buttons for a phone number, or a quiet note when there is none. */
export function ContactLinks({ phone, name, message }: { phone: string | null | undefined; name: string; message?: string }) {
  if (!phone) return <span className="small muted">No phone number added</span>;
  return (
    <span className="contact-links">
      <a className="btn ghost small" href={telHref(phone)} aria-label={`Call ${name}`}><Phone />{phoneText(phone)}</a>
      <a className="btn ghost small" href={waHref(phone, message)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${name}`}><MessageCircle />WhatsApp</a>
    </span>
  );
}

const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI', udhaar: 'Udhaar' };

/** Bills and payments, newest first. With `customerId`, one customer's; otherwise every customer's. */
export function TransactionList({ customerId, limit }: { customerId?: string; limit?: number }) {
  const { data, isLoading } = useQuery({
    queryKey: ['transactions', customerId ?? 'all'],
    queryFn: () => api.get<Transaction[]>(`/transactions${customerId ? `?customerId=${customerId}` : ''}`),
  });
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  if (isLoading || !data) return <Skeleton h={58} n={5} />;
  const rows = data.filter((t) => !q || t.customerName.toLowerCase().includes(q.toLowerCase())
    || String(t.type === 'bill' ? t.invoiceNo : t.receiptNo) === q.replace('#', '')).slice(0, limit ?? 200);

  return (
    <div className="stack" style={{ gap: 10 }}>
      {!customerId && (
        <input className="input" placeholder="Search by customer or invoice number" aria-label="Search transactions" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      {rows.length === 0 ? <Empty icon={<ReceiptText size={28} />}>No transactions{q ? ` match “${q}”` : ' yet'}.</Empty> : (
        <div className="panel">
          <ul className="rows">
            {rows.map((t) => {
              const isBill = t.type === 'bill';
              const expanded = open === t.id;
              const title = customerId ? (isBill ? `Invoice #${t.invoiceNo}` : `Receipt #${t.receiptNo}`) : t.customerName;
              const meta = [
                customerId ? null : isBill ? `Invoice #${t.invoiceNo}` : `Receipt #${t.receiptNo}`,
                `${shortDate(t.at)}, ${timeOf(t.at)}`,
                isBill ? (t.mode === 'udhaar' ? 'on udhaar' : `paid by ${MODE[t.mode] ?? t.mode}`) : `received by ${MODE[t.mode] ?? t.mode}`,
              ].filter(Boolean).join(', ');
              return (
                <li key={t.id}>
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <span className={`lead-icon ${isBill ? (t.mode === 'udhaar' ? 'watch' : 'quiet') : 'good'}`}>
                      {isBill ? <ReceiptText size={20} /> : <IndianRupee size={20} />}
                    </span>
                    <span className="main">
                      {customerId ? <span className="title">{title}</span> : <Link to={`/m/udhaar/${t.customerId}`} className="title link-quiet">{title}</Link>}
                      <span className="meta">{meta}</span>
                      {!isBill && t.interestPaid > 0 && <span className="meta">Includes {rupees(t.interestPaid)} interest</span>}
                      {isBill && expanded && (
                        <ul className="bill-lines">
                          {t.lines.map((l, i) => (
                            <li key={i}><span>{l.qty} × {l.name}</span><span>{rupees(Math.round(l.qty * l.unitPrice))}</span></li>
                          ))}
                        </ul>
                      )}
                    </span>
                    <span className="end">
                      <span className={`amount ${isBill ? '' : 'in'}`}>{isBill ? '' : '+'}{rupees(t.amount)}</span>
                      {isBill && (
                        <button className="icon-btn" aria-expanded={expanded} aria-label={expanded ? 'Hide items' : 'Show items'} onClick={() => setOpen(expanded ? null : t.id)}>
                          <ChevronDown size={18} style={{ transform: expanded ? 'rotate(180deg)' : undefined }} />
                        </button>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
