import { useEffect, useMemo, useState } from 'react';
import { del, errText, get, patch, post } from '../api';
import type { Server } from '../types';
import { Badge, DemoTag, ErrorNote, RoleTag, bytes, statusTone, uptime } from '../components/ui';

interface ServerForm {
  name: string;
  ip: string;
  domain: string;
  country: string;
  role: string;
  status: string;
}

const EMPTY: ServerForm = { name: '', ip: '', domain: '', country: '', role: 'EXIT', status: 'online' };

export default function Servers({ tick, lang }: { tick: number; lang: string }) {
  const [list, setList] = useState<Server[]>([]);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [fStatus, setFStatus] = useState('all');
  const [fRole, setFRole] = useState('all');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ServerForm>({ ...EMPTY });
  const [editId, setEditId] = useState<string | null>(null);
  const [edit, setEdit] = useState<ServerForm>({ ...EMPTY });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setList(await get<Server[]>('/servers'));
      setErr('');
    } catch (e) {
      setErr(errText(e));
    }
  };

  useEffect(() => {
    let alive = true;
    get<Server[]>('/servers')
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
      await post('/servers', form);
      setForm({ ...EMPTY });
      setFormOpen(false);
    });

  const demo = () => act(() => post('/servers/demo'));

  const startEdit = (s: Server) => {
    setFormOpen(false);
    setEditId(s.id);
    setEdit({ name: s.name, ip: s.ip, domain: s.domain, country: s.country, role: s.role, status: s.status });
  };

  const saveEdit = () =>
    act(async () => {
      if (!editId) return;
      await patch(`/servers/${editId}`, edit);
      setEditId(null);
    });

  const remove = (s: Server) => {
    if (!window.confirm(`Удалить сервер «${s.name}» и все его связи?`)) return;
    void act(() => del(`/servers/${s.id}`));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter(s => {
      if (q && !`${s.name} ${s.ip} ${s.domain} ${s.country} ${s.id}`.toLowerCase().includes(q)) return false;
      if (fStatus !== 'all' && s.status !== fStatus) return false;
      if (fRole !== 'all' && s.role !== fRole) return false;
      return true;
    });
  }, [list, search, fStatus, fRole]);

  const cnt = (st: string) => list.filter(s => s.status === st).length;
  const tr = (ru: string, en: string) => (lang === 'en' ? en : ru);

  const setF = (k: keyof ServerForm, v: string) => setForm(f => ({ ...f, [k]: v }));
  const setE = (k: keyof ServerForm, v: string) => setEdit(f => ({ ...f, [k]: v }));

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>
            {tr('Сервера', 'Servers')} <DemoTag />
          </h1>
          <p>
            Управление узлами инфраструктуры в Local Mode: добавление, редактирование, статусы и тестовая телеметрия.
            IP и домены принимаются произвольно — реальные подключения не выполняются.
          </p>
        </div>
        <div className="head-meta">
          <Badge tone="ok">online: {cnt('online')}</Badge>
          <Badge tone="warn">degraded: {cnt('degraded')}</Badge>
          <Badge tone="bad">offline: {cnt('offline')}</Badge>
        </div>
      </div>

      <ErrorNote err={err} />

      <div className="toolbar">
        <input
          className="input"
          style={{ width: 250 }}
          placeholder="Поиск: имя, IP, домен, страна…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <select className="select" value={fStatus} onChange={e => setFStatus(e.target.value)} aria-label="Фильтр по статусу">
          <option value="all">Статус: все</option>
          <option value="online">online</option>
          <option value="degraded">degraded</option>
          <option value="offline">offline</option>
        </select>
        <select className="select" value={fRole} onChange={e => setFRole(e.target.value)} aria-label="Фильтр по роли">
          <option value="all">Роль: все</option>
          <option value="ENTRY">ENTRY</option>
          <option value="TRANSIT">TRANSIT</option>
          <option value="EXIT">EXIT</option>
        </select>
        <span className="card-sub">
          показано {filtered.length} из {list.length}
        </span>
        <span className="spacer" />
        <button
          className="btn"
          onClick={() => {
            setFormOpen(o => !o);
            setEditId(null);
          }}
        >
          {formOpen ? 'Скрыть форму' : '+ Добавить сервер'}
        </button>
        <button className="btn btn-primary" disabled={busy} onClick={demo}>
          ✦ Сгенерировать демо-сервер
        </button>
      </div>

      {formOpen && (
        <div className="panel">
          <div className="card-head">
            <div className="card-title">Новый сервер</div>
            <DemoTag />
          </div>
          <div className="form-grid">
            <label className="field">
              Название
              <input className="input" placeholder="например, coreles-edge-msk" value={form.name} onChange={e => setF('name', e.target.value)} />
            </label>
            <label className="field">
              Тестовый IP
              <input className="input mono" placeholder="любой IP, напр. 10.20.30.40" value={form.ip} onChange={e => setF('ip', e.target.value)} />
            </label>
            <label className="field">
              Домен
              <input className="input mono" placeholder="node.example.test" value={form.domain} onChange={e => setF('domain', e.target.value)} />
            </label>
            <label className="field">
              Страна (код)
              <input className="input" placeholder="RU" maxLength={3} value={form.country} onChange={e => setF('country', e.target.value)} />
            </label>
            <label className="field">
              Роль в топологии
              <select className="select" value={form.role} onChange={e => setF('role', e.target.value)}>
                <option value="ENTRY">ENTRY</option>
                <option value="TRANSIT">TRANSIT</option>
                <option value="EXIT">EXIT</option>
              </select>
            </label>
            <label className="field">
              Статус
              <select className="select" value={form.status} onChange={e => setF('status', e.target.value)}>
                <option value="online">online</option>
                <option value="degraded">degraded</option>
                <option value="offline">offline</option>
              </select>
            </label>
          </div>
          <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
            <span className="card-sub">Пустые поля будут заполнены случайными демо-значениями. Реальных проверок нет.</span>
            <span className="spacer" />
            <button className="btn btn-primary" disabled={busy} onClick={() => void create()}>
              Создать
            </button>
            <button className="btn btn-ghost" onClick={() => setFormOpen(false)}>
              Отмена
            </button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Сервер</th>
              <th>IP / домен</th>
              <th>Страна / роль</th>
              <th>Статус</th>
              <th>Нагрузка</th>
              <th>Uptime</th>
              <th>Трафик (in / out)</th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="card-sub" style={{ textAlign: 'center', padding: 26 }}>
                  Ничего не найдено. Измените фильтр или добавьте сервер.
                </td>
              </tr>
            )}
            {filtered.map(s => (
              <ServerRow
                key={s.id}
                s={s}
                editId={editId}
                edit={edit}
                busy={busy}
                setE={setE}
                startEdit={startEdit}
                cancelEdit={() => setEditId(null)}
                saveEdit={saveEdit}
                remove={remove}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-sub">
        Телеметрия (CPU, RAM, трафик, uptime) генерируется симулятором ядра и помечена как DEMO; агент узла — имитация
        (coreles-agent/0.1 DEMO).
      </div>
    </div>
  );
}

function ServerRow({
  s,
  editId,
  edit,
  busy,
  setE,
  startEdit,
  cancelEdit,
  saveEdit,
  remove,
}: {
  s: Server;
  editId: string | null;
  edit: ServerForm;
  busy: boolean;
  setE: (k: keyof ServerForm, v: string) => void;
  startEdit: (s: Server) => void;
  cancelEdit: () => void;
  saveEdit: () => void;
  remove: (s: Server) => void;
}) {
  if (editId === s.id) {
    return (
      <tr>
        <td colSpan={8}>
          <div className="form-grid">
            <label className="field">
              Название
              <input className="input" value={edit.name} onChange={e => setE('name', e.target.value)} />
            </label>
            <label className="field">
              IP
              <input className="input mono" value={edit.ip} onChange={e => setE('ip', e.target.value)} />
            </label>
            <label className="field">
              Домен
              <input className="input mono" value={edit.domain} onChange={e => setE('domain', e.target.value)} />
            </label>
            <label className="field">
              Страна
              <input className="input" maxLength={3} value={edit.country} onChange={e => setE('country', e.target.value)} />
            </label>
            <label className="field">
              Роль
              <select className="select" value={edit.role} onChange={e => setE('role', e.target.value)}>
                <option value="ENTRY">ENTRY</option>
                <option value="TRANSIT">TRANSIT</option>
                <option value="EXIT">EXIT</option>
              </select>
            </label>
            <label className="field">
              Статус
              <select className="select" value={edit.status} onChange={e => setE('status', e.target.value)}>
                <option value="online">online</option>
                <option value="degraded">degraded</option>
                <option value="offline">offline</option>
              </select>
            </label>
          </div>
          <div className="cell-actions" style={{ marginTop: 10 }}>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={saveEdit}>
              Сохранить
            </button>
            <button className="btn btn-ghost btn-sm" onClick={cancelEdit}>
              Отмена
            </button>
            <span className="cell-sub" style={{ alignSelf: 'center' }}>
              {s.id}
            </span>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>
        <div className="cell-strong">{s.name}</div>
        <div className="cell-sub mono">{s.id}</div>
      </td>
      <td>
        <div className="mono">{s.ip}</div>
        <div className="cell-sub mono">{s.domain}</div>
      </td>
      <td>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <RoleTag role={s.role} />
          <span className="cell-sub">{s.country}</span>
        </div>
      </td>
      <td>
        <Badge tone={statusTone(s.status)}>{s.status}</Badge>
      </td>
      <td>
        <div className="cell-sub" style={{ whiteSpace: 'nowrap' }}>
          CPU {s.cpu.toFixed(0)}% · RAM {s.ram.toFixed(0)}%
        </div>
        <div className="bar" style={{ marginTop: 4 }}>
          <i style={{ width: `${Math.min(100, Math.max(0, s.cpu))}%` }} />
        </div>
      </td>
      <td className="cell-sub">{s.status === 'offline' ? '—' : uptime(s.uptime)}</td>
      <td>
        <div className="mono">↑ {bytes(s.trafficIn)}</div>
        <div className="mono cell-sub">↓ {bytes(s.trafficOut)}</div>
      </td>
      <td>
        <div className="cell-actions">
          <button className="btn btn-sm" disabled={busy} onClick={() => startEdit(s)}>
            Изменить
          </button>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(s)}>
            Удалить
          </button>
        </div>
        <div className="cell-sub" title={`Агент: ${s.agent} · последний ответ: ${s.lastSeen}`} style={{ marginTop: 4 }}>
          {s.lastSeen ? new Date(s.lastSeen).toLocaleTimeString('ru-RU') : '—'}
        </div>
      </td>
    </tr>
  );
}
