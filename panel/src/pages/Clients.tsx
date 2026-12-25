import { useEffect, useState } from 'react';
import { del, errText, get, patch, post } from '../api';
import type { Client } from '../types';
import { Badge, DemoTag, ErrorNote, bytes, fmtClock, statusTone } from '../components/ui';

const PLANS = ['Free', 'Standard', 'Pro', 'Business'];

function dateIn(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function Clients({ tick, lang }: { tick: number; lang: string }) {
  const [list, setList] = useState<Client[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [histId, setHistId] = useState<string | null>(null);
  const [filter, setFilter] = useState('all');
  const [form, setForm] = useState({ name: '', plan: 'Standard', expiresAt: dateIn(30), limitGb: '250' });

  const load = async () => {
    try {
      setList(await get<Client[]>('/clients'));
      setErr('');
    } catch (e) {
      setErr(errText(e));
    }
  };

  useEffect(() => {
    let alive = true;
    get<Client[]>('/clients')
      .then(l => {
        if (alive) {
          setList(l);
          setErr('');
        }
      })
      .catch((e: unknown) => alive && setErr(errText(e)));
    return () => {
      alive = false;
    };
  }, [tick]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    act(async () => {
      const gb = parseFloat(form.limitGb.replace(',', '.'));
      await post('/clients', {
        name: form.name,
        plan: form.plan,
        status: 'active',
        expiresAt: form.expiresAt,
        trafficLimit: isNaN(gb) || gb <= 0 ? 250 * 1024 ** 3 : Math.round(gb * 1024 ** 3),
      });
      setForm({ name: '', plan: 'Standard', expiresAt: dateIn(30), limitGb: '250' });
      setOpen(false);
    });

  const update = (c: Client, body: Partial<{ plan: string; status: string }>) =>
    act(() => patch(`/clients/${c.id}`, body));

  const remove = (c: Client) => {
    if (!window.confirm(`Удалить тестового клиента «${c.name}» (${c.id})?`)) return;
    if (histId === c.id) setHistId(null);
    void act(() => del(`/clients/${c.id}`));
  };

  const visible = filter === 'all' ? list : list.filter(c => c.status === filter);
  const tr = (ru: string, en: string) => (lang === 'en' ? en : ru);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>
            {tr('Клиенты', 'Clients')} <DemoTag />
          </h1>
          <p>
            Тестовые аккаунты Local Mode: статусы, тарифы, срок действия, расход трафика, история активности и управление
            доступом. Реальные пользователи не создаются и не затрагиваются.
          </p>
        </div>
        <div className="head-meta">
          <Badge tone="ok">активных: {list.filter(c => c.status === 'active').length}</Badge>
          <Badge tone="muted">всего: {list.length}</Badge>
        </div>
      </div>

      <ErrorNote err={err} />

      <div className="toolbar">
        <select className="select" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Фильтр по статусу">
          <option value="all">Статус: все</option>
          <option value="active">active</option>
          <option value="disabled">disabled</option>
          <option value="expired">expired</option>
        </select>
        <span className="card-sub">показано {visible.length} из {list.length}</span>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={() => setOpen(o => !o)}>
          {open ? 'Скрыть форму' : '+ Добавить клиента'}
        </button>
      </div>

      {open && (
        <div className="panel">
          <div className="card-head">
            <div className="card-title">Новый тестовый клиент</div>
            <DemoTag />
          </div>
          <div className="form-grid">
            <label className="field">
              Имя / устройство
              <input className="input" placeholder="например, Тестовый ноутбук" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
            </label>
            <label className="field">
              Тариф
              <select className="select" value={form.plan} onChange={e => setForm(f => ({ ...f, plan: e.target.value }))}>
                {PLANS.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Срок действия
              <input className="input" type="date" value={form.expiresAt} onChange={e => setForm(f => ({ ...f, expiresAt: e.target.value }))} />
            </label>
            <label className="field">
              Лимит трафика, ГБ
              <input className="input" type="number" min={1} value={form.limitGb} onChange={e => setForm(f => ({ ...f, limitGb: e.target.value }))} />
            </label>
          </div>
          <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
            <span className="card-sub">ID аккаунта и стартовая история генерируются автоматически.</span>
            <span className="spacer" />
            <button className="btn btn-primary" disabled={busy} onClick={() => void create()}>
              Создать
            </button>
            <button className="btn btn-ghost" onClick={() => setOpen(false)}>
              Отмена
            </button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Клиент / ID</th>
              <th>Статус</th>
              <th>Тариф</th>
              <th>Действует до</th>
              <th>Трафик</th>
              <th>Последняя активность</th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={7} className="card-sub" style={{ textAlign: 'center', padding: 26 }}>
                  Клиентов не найдено.
                </td>
              </tr>
            )}
            {visible.map(c => {
              const pct = c.trafficLimit > 0 ? Math.min(100, (c.trafficUsed / c.trafficLimit) * 100) : 0;
              return (
                <ClientRows
                  key={c.id}
                  c={c}
                  pct={pct}
                  busy={busy}
                  expanded={histId === c.id}
                  onToggleHist={() => setHistId(histId === c.id ? null : c.id)}
                  onUpdate={update}
                  onRemove={remove}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card-sub">
        Трафик и история активности — тестовые данные. Изменение тарифа или статуса добавляет запись в историю
        клиента и в общий журнал событий.
      </div>
    </div>
  );
}

function ClientRows({
  c,
  pct,
  busy,
  expanded,
  onToggleHist,
  onUpdate,
  onRemove,
}: {
  c: Client;
  pct: number;
  busy: boolean;
  expanded: boolean;
  onToggleHist: () => void;
  onUpdate: (c: Client, body: Partial<{ plan: string; status: string }>) => void;
  onRemove: (c: Client) => void;
}) {
  return (
    <>
      <tr>
        <td>
          <div className="cell-strong">{c.name}</div>
          <div className="cell-sub mono">{c.id}</div>
        </td>
        <td>
          <Badge tone={statusTone(c.status)}>{c.status === 'active' ? 'активен' : c.status === 'disabled' ? 'отключён' : c.status === 'expired' ? 'истёк' : c.status}</Badge>
          <div style={{ marginTop: 6 }}>
            <select
              className="select select-sm"
              value={c.status}
              disabled={busy}
              onChange={e => onUpdate(c, { status: e.target.value })}
              aria-label="Статус клиента"
            >
              <option value="active">active</option>
              <option value="disabled">disabled</option>
              <option value="expired">expired</option>
            </select>
          </div>
        </td>
        <td>
          <select
            className="select select-sm"
            value={c.plan}
            disabled={busy}
            onChange={e => onUpdate(c, { plan: e.target.value })}
            aria-label="Тариф клиента"
          >
            {PLANS.map(p => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </td>
        <td className="mono">{c.expiresAt}</td>
        <td style={{ minWidth: 150 }}>
          <div className="cell-sub" style={{ whiteSpace: 'nowrap' }}>
            {bytes(c.trafficUsed)} / {bytes(c.trafficLimit)}
          </div>
          <div className="bar" style={{ marginTop: 4 }}>
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="cell-sub">{pct.toFixed(1)}%</div>
        </td>
        <td className="cell-sub">{fmtClock(c.lastActive)}</td>
        <td>
          <div className="cell-actions">
            <button className="btn btn-sm" onClick={onToggleHist}>
              {expanded ? 'Скрыть' : 'История'}
            </button>
            <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => onRemove(c)}>
              Удалить
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={7} style={{ background: 'var(--hover)' }}>
            <div className="cell-strong" style={{ marginBottom: 6 }}>История активности (DEMO)</div>
            {c.history.length === 0 ? (
              <div className="card-sub">Записей нет</div>
            ) : (
              <ol className="hist-list">
                {c.history.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ol>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
