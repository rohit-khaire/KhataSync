import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import type { Band } from '../lib/types';

export function Score({ score, band }: { score: number; band: Band }) {
  return <span className={`score ${band}`} aria-label={`Credit score ${score}, ${bandLabel(band)}`}>{score}</span>;
}

export const bandLabel = (b: Band) => (b === 'good' ? 'Good' : b === 'watch' ? 'Watch' : 'Risky');

export function SectionHead({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {aside && <span className="aside">{aside}</span>}
    </div>
  );
}

export function Skeleton({ h = 72, n = 1 }: { h?: number; n?: number }) {
  return <>{Array.from({ length: n }, (_, i) => <div key={i} className="skeleton" style={{ height: h }} />)}</>;
}

export function Empty({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <div className="empty">{icon}<div>{children}</div></div>;
}

export function Qr({ value, label }: { value: string; label: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    QRCode.toDataURL(value, { margin: 1, width: 360, color: { dark: '#1c1a17', light: '#ffffff' } }).then(setSrc);
  }, [value]);
  return <div className="qr">{src && <img src={src} alt={label} />}</div>;
}
