import type { ReactNode } from 'react';

export function bytes(n: number): string {
  if (n === undefined || n === null || isNaN(n)) return '—';
  const u = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${u[i]}`;
}

export function uptime(sec: number): string {
  if (!sec) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d} д ${h} ч` : `${h} ч ${m} м`;
}

export function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso || '—';
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function fmtClock(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso || '—';
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const TONES: Record<string, string> = {
  online: 'ok', active: 'ok', ok: 'ok', operational: 'ok',
  degraded: 'warn', warn: 'warn', restricted: 'warn',
  simulated: 'info', info: 'info',
  offline: 'bad', down: 'bad', blocked: 'bad', error: 'bad', expired: 'bad',
  disabled: 'muted', unknown: 'muted',
};

export function statusTone(s: string): string {
  return TONES[s] ?? 'muted';
}

export function eventTone(level: string): string {
  return level === 'error' ? 'bad' : level === 'warn' ? 'warn' : 'info';
}

export function Badge({ tone = 'muted', children }: { tone?: string; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function DemoTag() {
  return <span className="demo-tag">DEMO</span>;
}

export function RoleTag({ role }: { role: string }) {
  const r = role.toLowerCase();
  return <span className={`role role-${r}`}>{role}</span>;
}

export function ErrorNote({ err }: { err: string }) {
  if (!err) return null;
  return <div className="error-note">{err}</div>;
}

// Dependency-free SVG sparkline rendered from a plain number array.
export function Sparkline({ values, color = 'var(--accent)', height = 40 }: { values: number[]; color?: string; height?: number }) {
  if (!values.length) {
    return <svg className="spark" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ height }} />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const n = values.length;
  const pts = values.map((v, i) => {
    const x = n === 1 ? 50 : (i / (n - 1)) * 100;
    const y = height - 4 - ((v - min) / span) * (height - 8);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const area = `0,${height} ${pts.join(' ')} 100,${height}`;
  return (
    <svg className="spark" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ height }}>
      <polygon points={area} fill={color} opacity={0.1} />
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
