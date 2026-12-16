import { NavLink, Outlet } from 'react-router';
import { LogOut } from 'lucide-react';
import type { Me } from '../lib/types';
import { useLogout } from '../lib/auth';

export function SupplierShell({ me }: { me: Me }) {
  const logout = useLogout();
  return (
    <div className="shell wide">
      <header className="topbar">
        <div className="brand">
          <strong>{me.name}</strong>
          <span>Supplier, {me.address}</span>
        </div>
        <button className="icon-btn" onClick={logout} aria-label="Log out"><LogOut size={22} /></button>
      </header>
      <nav className="supplier-tabs" aria-label="Supplier">
        <NavLink end to="/s">Pooled orders</NavLink>
        <NavLink to="/s/products">Catalogue</NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
