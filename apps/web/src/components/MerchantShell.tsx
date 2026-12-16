import { NavLink, Outlet, Link, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { House, NotebookPen, Mic, Package, Handshake, Settings, ChartColumn } from 'lucide-react';
import type { Me, Notification } from '../lib/types';
import { api } from '../lib/api';

export function MerchantShell({ me }: { me: Me }) {
  const { pathname } = useLocation();
  const { data: feed } = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<Notification[]>('/notifications'), refetchInterval: 15_000 });
  const { data: tg } = useQuery({ queryKey: ['telegram'], queryFn: () => api.get<{ linked: boolean }>('/me/telegram') });
  const needsTelegram = tg ? !tg.linked : false;
  const isCopilotActive = pathname.startsWith('/m/bill') || pathname.startsWith('/m/ask') || pathname.startsWith('/m/copilot');
  void feed;
  return (
    <div className="shell">
      <aside className="wall-sign" aria-hidden>
        <div className="board">{me.name}<small>खातासिंक</small></div>
        <p>Udhaar ledger, voice billing and group buying for {me.ownerName ?? 'the shop'}, in one phone screen.</p>
      </aside>
      <header className="topbar">
        <Link to="/m" className="brand" style={{ color: 'inherit', textDecoration: 'none' }}>
          <strong>{me.name}</strong>
          <span>{me.address}</span>
        </Link>
        <NavLink to="/m/analytics" className="icon-btn" aria-label="Analytics" title="Analytics"><ChartColumn size={22} /></NavLink>
        <Link to="/m/settings" className="icon-btn" aria-label={needsTelegram ? 'Settings: connect Telegram to get alerts' : 'Settings and activity'} title={needsTelegram ? 'Connect Telegram to get alerts' : 'Settings'}>
          <Settings size={22} />
          {needsTelegram && <span className="dot" aria-hidden />}
        </Link>
      </header>
      <Outlet />
      <nav className="tabbar" aria-label="Main">
        <NavLink end to="/m" className="tab"><House />Home</NavLink>
        <NavLink to="/m/udhaar" className="tab"><NotebookPen />Udhaar</NavLink>
        <Link to="/m/bill" className={`tab tab-mic${isCopilotActive ? ' active' : ''}`} aria-label="Copilot & Billing">
          <span className="mic-disc"><Mic size={28} /></span>Copilot
        </Link>
        <NavLink to="/m/stock" className="tab"><Package />Stock</NavLink>
        <NavLink to="/m/pools" className="tab"><Handshake />Pools</NavLink>
      </nav>
    </div>
  );
}
