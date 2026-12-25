import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { del, errText, get, patch, post } from '../api';
import type { Link, Server, Topology as Topo } from '../types';
import { DemoTag, ErrorNote, RoleTag } from '../components/ui';

const VW = 900;
const VH = 560;
const NW = 150;
const NH = 56;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function buildChains(nodes: Server[], links: Link[]): string[] {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const l of links) {
    if (l.status === 'down') continue;
    if (!byId.has(l.from) || !byId.has(l.to)) continue;
    if (!adj.has(l.from)) adj.set(l.from, []);
    adj.get(l.from)!.push(l.to);
  }
  const out: string[] = [];
  const dfs = (id: string, path: string[]) => {
    if (out.length >= 8) return;
    const n = byId.get(id);
    if (!n) return;
    if (n.role === 'EXIT' && path.length > 1) {
      out.push(path.map(p => byId.get(p)?.name ?? p).join(' → '));
      return;
    }
    if (path.length >= 5) return;
    for (const nxt of adj.get(id) ?? []) {
      if (path.includes(nxt)) continue;
      dfs(nxt, [...path, nxt]);
    }
  };
  for (const n of nodes) if (n.role === 'ENTRY') dfs(n.id, [n.id]);
  return Array.from(new Set(out));
}

export default function Topology({ tick, lang }: { tick: number; lang: string }) {
  const [nodes, setNodes] = useState<Server[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [err, setErr] = useState('');
  const [linkMode, setLinkMode] = useState(false);
  const [pick, setPick] = useState<string[]>([]);
  const [selLink, setSelLink] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const refresh = async () => {
    try {
      const t = await get<Topo>('/topology');
      setNodes(t.nodes);
      setLinks(t.links);
      setErr('');
    } catch (e) {
      setErr(errText(e));
    }
  };

  useEffect(() => {
    let alive = true;
    get<Topo>('/topology')
      .then(t => {
        if (!alive || drag.current) return;
        setNodes(t.nodes);
        setLinks(t.links);
        setErr('');
      })
      .catch((e: unknown) => alive && setErr(errText(e)));
    return () => {
      alive = false;
    };
  }, [tick]);

  const byId = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);
  const chains = useMemo(() => buildChains(nodes, links), [nodes, links]);
  const selected = links.find(l => l.id === selLink) ?? null;

  const toSvg = (e: { clientX: number; clientY: number }) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - rect.left) / rect.width) * VW,
      y: ((e.clientY - rect.top) / rect.height) * VH,
    };
  };

  const togglePick = (id: string) => {
    if (pick.includes(id)) {
      setPick(pick.filter(p => p !== id));
      return;
    }
    if (pick.length === 0) {
      setPick([id]);
      return;
    }
    const from = pick[0];
    setPick([]);
    createLink(from, id);
  };

  const createLink = async (from: string, to: string) => {
    try {
      await post('/topology/links', { from, to });
      await refresh();
      setLinkMode(false);
    } catch (e) {
      setErr(errText(e));
    }
  };

  const onNodeDown = (e: ReactPointerEvent<SVGGElement>, n: Server) => {
    e.stopPropagation();
    if (linkMode) {
      togglePick(n.id);
      return;
    }
    const p = toSvg(e);
    drag.current = { id: n.id, dx: p.x - n.x, dy: p.y - n.y, moved: false };
    setDragId(n.id);
    setSelLink(null);
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const p = toSvg(e);
    const x = clamp(p.x - d.dx, NW / 2 + 6, VW - NW / 2 - 6);
    const y = clamp(p.y - d.dy, NH / 2 + 6, VH - NH / 2 - 6);
    d.moved = true;
    setNodes(ns => ns.map(n => (n.id === d.id ? { ...n, x, y } : n)));
  };

  const onUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragId(null);
    try {
      svgRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (!d.moved) return;
    const p = toSvg(e);
    const x = clamp(p.x - d.dx, NW / 2 + 6, VW - NW / 2 - 6);
    const y = clamp(p.y - d.dy, NH / 2 + 6, VH - NH / 2 - 6);
    setNodes(ns => ns.map(n => (n.id === d.id ? { ...n, x, y } : n)));
    patch(`/servers/${d.id}`, { x, y }).catch((err: unknown) => setErr(errText(err)));
  };

  const setLinkStatus = async (id: string, status: string) => {
    try {
      await patch(`/topology/links/${id}`, { status });
      await refresh();
    } catch (e) {
      setErr(errText(e));
    }
  };

  const setLinkDir = async (id: string, direction: string) => {
    try {
      await patch(`/topology/links/${id}`, { direction });
      await refresh();
    } catch (e) {
      setErr(errText(e));
    }
  };

  const removeLink = async (id: string) => {
    try {
      await del(`/topology/links/${id}`);
      setSelLink(null);
      await refresh();
    } catch (e) {
      setErr(errText(e));
    }
  };

  const tr = (ru: string, en: string) => (lang === 'en' ? en : ru);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>
            {tr('Топология', 'Topology')} <DemoTag />
          </h1>
          <p>
            Интерактивная карта инфраструктуры: узлы с ролями ENTRY / TRANSIT / EXIT, направленные связи и логические
            цепочки. Перетаскивайте узлы мышью — координаты сохраняются через API. Все связи и их состояния —
            симуляция Local Mode.
          </p>
        </div>
        <div className="head-meta">
          <span className="badge badge-muted">узлов: {nodes.length}</span>
          <span className="badge badge-muted">связей: {links.length}</span>
        </div>
      </div>

      <ErrorNote err={err} />

      <div className="topo-layout">
        <div className="topo-canvas">
          <svg
            ref={svgRef}
            className="topo-svg"
            viewBox={`0 0 ${VW} ${VH}`}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <defs>
              <pattern id="topo-grid" width="30" height="30" patternUnits="userSpaceOnUse">
                <path d="M 30 0 L 0 0 0 30" fill="none" stroke="var(--border)" strokeWidth="0.6" opacity="0.55" />
              </pattern>
              <marker id="topo-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
              </marker>
            </defs>

            <rect width={VW} height={VH} fill="url(#topo-grid)" onClick={() => setSelLink(null)} />

            {links.map(l => {
              const a = byId.get(l.from);
              const b = byId.get(l.to);
              if (!a || !b) return null;
              const ang = Math.atan2(b.y - a.y, b.x - a.x);
              const edge = (nx: number, ny: number, sign: number) => {
                const ax = Math.abs(Math.cos(ang));
                const ay = Math.abs(Math.sin(ang));
                const t = Math.min((NW / 2 + 8) / Math.max(ax, 0.001), (NH / 2 + 8) / Math.max(ay, 0.001));
                return { x: nx + sign * Math.cos(ang) * t, y: ny + sign * Math.sin(ang) * t };
              };
              const p1 = edge(a.x, a.y, 1);
              const p2 = edge(b.x, b.y, -1);
              const color = l.status === 'active' ? 'var(--accent)' : l.status === 'degraded' ? '#f59e0b' : '#ef4444';
              const isSel = selLink === l.id;
              const mx = (p1.x + p2.x) / 2;
              const my = (p1.y + p2.y) / 2;
              return (
                <g key={l.id} onClick={e => { e.stopPropagation(); setSelLink(l.id); }} style={{ cursor: 'pointer' }}>
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={16} />
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={color}
                    strokeWidth={isSel ? 3.4 : 2}
                    strokeDasharray={l.status === 'active' ? undefined : l.status === 'degraded' ? '8 5' : '3 6'}
                    opacity={l.status === 'down' ? 0.65 : 0.95}
                    markerEnd="url(#topo-arrow)"
                    markerStart={l.direction === 'both' ? 'url(#topo-arrow)' : undefined}
                  />
                  {isSel && (
                    <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={color} strokeWidth={10} opacity={0.16} />
                  )}
                  <text x={mx} y={my - 7} textAnchor="middle" fontSize="10" fontWeight={600} fill={color} style={{ pointerEvents: 'none' }}>
                    {l.status} · {l.direction === 'both' ? '⇄' : '→'}
                  </text>
                </g>
              );
            })}

            {nodes.map(n => {
              const active = dragId === n.id;
              const picked = pick.includes(n.id);
              const dot = n.status === 'online' ? '#22c55e' : n.status === 'degraded' ? '#f59e0b' : '#ef4444';
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x - NW / 2}, ${n.y - NH / 2})`}
                  onPointerDown={e => onNodeDown(e, n)}
                  style={{ cursor: linkMode ? 'crosshair' : active ? 'grabbing' : 'grab' }}
                >
                  <rect
                    width={NW}
                    height={NH}
                    rx={11}
                    fill="var(--card)"
                    stroke={picked ? 'var(--accent)' : active ? 'var(--primary)' : 'var(--border)'}
                    strokeWidth={picked || active ? 2.2 : 1.2}
                  />
                  <rect width={NW} height={NH} rx={11} fill="var(--hover)" opacity={active || picked ? 1 : 0} />
                  <circle cx={15} cy={17} r={4} fill={dot} />
                  <text x={25} y={21} fontSize="12" fontWeight={600} fill="var(--text)" style={{ pointerEvents: 'none', userSelect: 'none' }}>
                    {short(n.name, 16)}
                  </text>
                  <text x={14} y={38} fontSize="9.5" fill="var(--dim)" style={{ pointerEvents: 'none', userSelect: 'none' }}>
                    {n.role} · {n.country} · {short(n.ip, 15)}
                  </text>
                  <text x={14} y={50} fontSize="9" fill="var(--dim)" opacity={0.85} style={{ pointerEvents: 'none', userSelect: 'none' }}>
                    {n.status}
                    {n.status !== 'offline' ? ` · CPU ${Math.round(n.cpu)}%` : ''}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head">
              <div className="card-title">
                Карта связей <DemoTag />
              </div>
            </div>
            <p className="card-sub" style={{ marginTop: 0 }}>
              {linkMode
                ? pick.length
                  ? `Выберите второй узел. Первый: ${byId.get(pick[0])?.name ?? pick[0]}`
                  : 'Режим соединения: кликните первый узел.'
                : 'Кликните по узлу для перемещения. Кликните по линии, чтобы изменить её состояние.'}
            </p>
            <div className="cell-actions">
              <button
                className={`btn btn-sm ${linkMode ? 'btn-primary' : ''}`}
                onClick={() => {
                  setLinkMode(m => !m);
                  setPick([]);
                }}
              >
                {linkMode ? 'Отменить соединение' : 'Соединить узлы'}
              </button>
            </div>
            <div className="legend" style={{ marginTop: 12 }}>
              <span><i className="sw" style={{ background: 'var(--accent)' }} /> active</span>
              <span><i className="sw" style={{ background: '#f59e0b' }} /> degraded</span>
              <span><i className="sw" style={{ background: '#ef4444' }} /> down</span>
            </div>
            <div className="legend" style={{ marginTop: 8 }}>
              <RoleTag role="ENTRY" />
              <RoleTag role="TRANSIT" />
              <RoleTag role="EXIT" />
            </div>

            {selected && (
              <div className="sel-box">
                <div className="cell-strong">
                  {byId.get(selected.from)?.name ?? selected.from} → {byId.get(selected.to)?.name ?? selected.to}
                </div>
                <div className="cell-sub mono" style={{ marginBottom: 8 }}>
                  {selected.id}
                </div>
                <div className="field" style={{ marginBottom: 8 }}>
                  Состояние связи (симуляция)
                  <div className="cell-actions" style={{ marginTop: 4 }}>
                    {(['active', 'degraded', 'down'] as const).map(st => (
                      <button
                        key={st}
                        className={`btn btn-sm ${selected.status === st ? 'btn-primary' : ''}`}
                        onClick={() => void setLinkStatus(selected.id, st)}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field" style={{ marginBottom: 8 }}>
                  Направление
                  <select className="select" value={selected.direction} onChange={e => void setLinkDir(selected.id, e.target.value)}>
                    <option value="both">both — двунаправленная (⇄)</option>
                    <option value="from-to">from-to — от первого ко второму (→)</option>
                  </select>
                </div>
                <button className="btn btn-sm btn-danger" onClick={() => void removeLink(selected.id)}>
                  Удалить связь
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <div className="card-title">Логические цепочки</div>
              <span className="card-sub">ENTRY → EXIT</span>
            </div>
            {chains.length === 0 ? (
              <div className="card-sub">Нет завершённых цепочек ENTRY → EXIT по активным и деградировавшим связям.</div>
            ) : (
              <div className="stack" style={{ gap: 6 }}>
                {chains.map(c => (
                  <div key={c} className="chain">
                    {c}
                  </div>
                ))}
              </div>
            )}
            <div className="card-sub" style={{ marginTop: 10 }}>
              Цепочки вычисляются по текущим связям; связи с состоянием down не учитываются.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
