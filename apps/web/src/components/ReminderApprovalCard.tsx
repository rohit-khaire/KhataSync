import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, MessageCircle, Pencil, Send, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { rupees, waHref } from '../lib/format';
import type { ReminderDraft } from '../lib/types';
import { useToast } from './Toast';

export function ReminderApprovalCard({
  reminder,
  onChanged,
}: {
  reminder: ReminderDraft;
  onChanged?: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draftMsg, setDraftMsg] = useState(reminder.message);

  const refresh = () => {
    for (const k of ['home', 'customers', 'customer', 'notifications', 'reminders']) {
      qc.invalidateQueries({ queryKey: [k] });
    }
    onChanged?.();
  };

  const saveEdit = useMutation({
    mutationFn: () => api.patch<ReminderDraft>(`/reminders/${reminder.id}`, { message: draftMsg }),
    onSuccess: (updated) => {
      setDraftMsg(updated.message);
      setEditing(false);
      toast('Reminder message updated');
      refresh();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not update reminder', 'error'),
  });

  const approve = useMutation({
    mutationFn: () => api.post<{ notification: { status: string } | null }>(`/reminders/${reminder.id}/approve`),
    onSuccess: (res) => {
      const sentTg = res.notification?.status === 'sent';
      toast(
        sentTg
          ? `Approved and sent to ${reminder.customerName} on Telegram`
          : `Approved for ${reminder.customerName} (logged; customer can pay via WhatsApp or link Telegram)`,
      );
      refresh();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not approve reminder', 'error'),
  });

  const reject = useMutation({
    mutationFn: () => api.post(`/reminders/${reminder.id}/reject`),
    onSuccess: () => {
      toast(`Dismissed reminder for ${reminder.customerName}`);
      refresh();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not dismiss reminder', 'error'),
  });

  const busy = saveEdit.isPending || approve.isPending || reject.isPending;

  return (
    <article className="sheet-card reminder-card" aria-label={`Prepared reminder for ${reminder.customerName}`}>
      <div className="split" style={{ alignItems: 'flex-start' }}>
        <div className="stack" style={{ gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Link to={`/m/udhaar/${reminder.customerId}`} className="strong link-quiet" style={{ fontSize: 17 }}>
              {reminder.customerName}
            </Link>
            <span className={`status ${reminder.overdueAmount > 0 ? 'risky' : 'watch'}`}>
              {reminder.overdueAmount > 0 ? `${reminder.oldestLateDays}d overdue` : 'Due soon'}
            </span>
            <span className={`status ${reminder.telegramLinked ? 'good' : 'quiet'}`}>
              {reminder.telegramLinked ? 'Telegram ready' : 'Not on Telegram'}
            </span>
          </div>
          <span className="small muted">
            Total due: <strong style={{ color: 'var(--ink)' }}>{rupees(reminder.totalDue)}</strong>
            {reminder.interestDue > 0 ? ` (incl. ${rupees(reminder.interestDue)} interest)` : ''}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Dismiss reminder for ${reminder.customerName}`}
          disabled={busy}
          onClick={() => reject.mutate()}
        >
          <X size={18} />
        </button>
      </div>

      {editing ? (
        <div className="stack" style={{ gap: 8 }}>
          <textarea
            className="input"
            rows={5}
            aria-label="Edit reminder message"
            value={draftMsg}
            onChange={(e) => setDraftMsg(e.target.value)}
          />
          <div className="split">
            <button type="button" className="btn ghost small" onClick={() => { setDraftMsg(reminder.message); setEditing(false); }}>
              Cancel
            </button>
            <button
              type="button"
              className="btn secondary small"
              disabled={!draftMsg.trim() || saveEdit.isPending}
              onClick={() => saveEdit.mutate()}
            >
              <CircleCheck size={16} />Save text
            </button>
          </div>
        </div>
      ) : (
        <pre className="reminder-preview">{reminder.message}</pre>
      )}

      <div className="composer-row" style={{ flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn primary small ${approve.isPending ? 'loading' : ''}`}
          disabled={busy || editing}
          onClick={() => approve.mutate()}
        >
          <Send size={16} />Approve &amp; Send
        </button>
        {!editing && (
          <button type="button" className="btn secondary small" disabled={busy} onClick={() => setEditing(true)}>
            <Pencil size={16} />Edit
          </button>
        )}
        {reminder.phone && (
          <a
            className="btn ghost small"
            href={waHref(reminder.phone, reminder.message)}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle size={16} />WhatsApp
          </a>
        )}
      </div>
    </article>
  );
}
