import { useEffect, useRef, useState } from 'react';
import { errText, get, post } from '../api';
import type { GeoEntry, SystemStatus } from '../types';
import { Badge, DemoTag } from '../components/ui';

interface Line {
  kind: 'in' | 'out' | 'err' | 'sys';
  text: string;
}

const HELP = [
  'help                — список команд',
  'geo list            — показать локальную демо-геобазу (открывается ли в РФ)',
  'geo check <domain>  — проверить домен по локальной геобазе (демо, офлайн)',
  'logs [category]     — журнал событий: all, system, servers, clients, protocols, errors, warnings, settings',
  'status              — сводка состояния системы (DEMO)',
  'clear               — очистить экран',
];

const WELCOME: Line[] = [
  { kind: 'sys', text: 'Coreles Terminal · Local Mode (DEMO)' },
  { kind: 'sys', text: 'Команды выполняются локально и обращаются только к Coreles API на этом компьютере.' },
  { kind: 'sys', text: 'Геобаза демонстрационная и работает офлайн; реальные сетевые проверки доступности не выполняются.' },
  { kind: 'out', text: "Введите 'help', чтобы увидеть список команд." },
];

const QUICK = ['help', 'geo list', 'geo check youtube.com', 'geo check yandex.ru', 'geo check github.com', 'logs', 'logs warnings', 'status', 'clear'];

function labelOf(status: string): string {
  switch (status) {
    case 'open':
      return 'открывается';
    case 'restricted':
      return 'ограничен';
    case 'blocked':
      return 'заблокирован';
    default:
      return 'нет данных';
  }
}

export default function Terminal({ lang }: { lang: string }) {
  const [lines, setLines] = useState<Line[]>(WELCOME);
  const [cmd, setCmd] = useState('');
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const run = async (raw: string) => {
    const input = raw.trim();
    const echo: Line = { kind: 'in', text: `coreles@local:~$ ${raw}` };
    if (!input) {
      setLines(prev => [...prev, echo]);
      return;
    }
    const parts = input.split(/\s+/);
    const c = parts[0].toLowerCase();
    if (c === 'clear') {
      setLines([]);
      return;
    }
    const out: Line[] = [];
    const add = (kind: Line['kind'], text: string) => out.push({ kind, text });
    setBusy(true);
    try {
      if (c === 'help') {
        add('sys', 'Доступные команды (Local Mode):');
        HELP.forEach(h => add('out', '  ' + h));
      } else if (c === 'geo') {
        const sub = (parts[1] ?? '').toLowerCase();
        if (sub === 'list' || sub === '') {
          const r = await get<{ items: GeoEntry[] }>('/terminal/geo');
          add('sys', 'Локальная демо-геобаза (офлайн, DEMO) — статус доступности в РФ:');
          r.items.forEach(it => add('out', `  ${it.domain.padEnd(18)} ${labelOf(it.status).padEnd(13)} ${it.service} — ${it.note}`));
          add('sys', `  Записей: ${r.items.length}. Источник: local (DEMO). Реальные проверки недоступности не выполнялись.`);
        } else if (sub === 'check') {
          const domain = parts.slice(2).join(' ').trim();
          if (!domain) {
            add('err', 'Использование: geo check <domain>');
          } else {
            const r = await post<{ entry: GeoEntry; label: string }>('/terminal/geo/check', { query: domain });
            add('sys', `Проверка по локальной геобазе (DEMO, офлайн): ${r.entry.domain || domain}`);
            add('out', `  Сервис: ${r.entry.service}`);
            add('out', `  Статус: ${r.label} (${r.entry.status})`);
            add('out', `  Примечание: ${r.entry.note}`);
            add('out', `  Проверено: ${new Date(r.entry.checkedAt).toLocaleString('ru-RU')}`);
            add('out', `  Источник: ${r.entry.source} (DEMO) · реальный сетевой запрос не выполнялся`);
          }
        } else {
          add('err', 'Использование: geo list | geo check <domain>');
        }
      } else if (c === 'logs') {
        const category = (parts[1] ?? 'all').toLowerCase();
        const allowed = ['all', 'system', 'servers', 'clients', 'protocols', 'errors', 'warnings', 'settings'];
        if (!allowed.includes(category)) {
          add('err', `Неизвестная категория «${category}». Доступно: ${allowed.join(', ')}`);
        } else {
          const r = await get<{ lines: string[]; count: number }>(`/terminal/logs?category=${encodeURIComponent(category)}`);
          if (r.count === 0) {
            add('sys', 'Записей в журнале нет.');
          } else {
            add('sys', `Журнал событий (${category}), записей: ${r.count} — новые сверху:`);
            r.lines.forEach(l => add('out', l));
          }
        }
      } else if (c === 'status') {
        const s = await get<SystemStatus>('/system/status');
        add('sys', 'Состояние системы (DEMO):');
        add('out', `  state=${s.state} · servers=${s.onlineServers}/${s.servers} online · clients=${s.activeClients}/${s.clients} · connections=${s.connections}`);
        add('out', `  CPU=${s.cpu.toFixed(1)}% · RAM=${s.ram.toFixed(1)}% · netIn=${s.netIn.toFixed(1)} · netOut=${s.netOut.toFixed(1)}`);
      } else {
        add('err', `Команда не найдена: ${c}. Введите help.`);
      }
    } catch (e) {
      add('err', `Ошибка выполнения: ${errText(e)}`);
    } finally {
      setLines(prev => [...prev, echo, ...out]);
      setBusy(false);
    }
  };

  const tr = (ru: string, en: string) => (lang === 'en' ? en : ru);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>
            {tr('Терминал', 'Terminal')} <DemoTag />
          </h1>
          <p>
            Локальный терминал панели: проверка доменов по демо-геобазе «открывается в РФ» и просмотр логов из единого
            журнала событий. Всё работает офлайн, только через Coreles API на этом компьютере.
          </p>
        </div>
        <div className="head-meta">
          <Badge tone="ok">локально</Badge>
          <Badge tone="info">без реальной сети</Badge>
        </div>
      </div>

      <div className="card note-card">
        <div className="card-sub">
          <b>Важно:</b> геобаза — демонстрационная (локальный список доменов и статусов). Команда{' '}
          <span className="mono">geo check</span> не делает сетевых запросов и не является реальной проверкой
          доступности; результаты помечены как DEMO / LOCAL. Каждая проверка дополнительно пишется в журнал событий
          ядра.
        </div>
      </div>

      <div className="chips">
        {QUICK.map(q => (
          <button key={q} className="btn btn-sm mono" disabled={busy} onClick={() => void run(q)}>
            {q}
          </button>
        ))}
      </div>

      <div
        className="term"
        onClick={() => {
          if (!window.getSelection()?.toString()) inputRef.current?.focus();
        }}
      >
        <div className="term-head">
          <span className="term-dot" style={{ background: '#ef4444' }} />
          <span className="term-dot" style={{ background: '#f59e0b' }} />
          <span className="term-dot" style={{ background: '#22c55e' }} />
          <span style={{ marginLeft: 6 }}>coreles@local — local demo terminal (offline)</span>
          <span style={{ marginLeft: 'auto' }}>LOCAL / DEMO</span>
        </div>
        <div className="term-body" ref={bodyRef}>
          {lines.map((l, i) => (
            <div key={i} className={`term-line ${l.kind}`}>
              {l.text}
            </div>
          ))}
        </div>
        <form
          className="term-input-row"
          onSubmit={e => {
            e.preventDefault();
            if (busy) return;
            const raw = cmd;
            setCmd('');
            void run(raw);
          }}
        >
          <span className="term-prompt">coreles@local:~$</span>
          <input
            ref={inputRef}
            className="term-input"
            value={cmd}
            disabled={busy}
            spellCheck={false}
            autoComplete="off"
            placeholder="введите команду (help)…"
            onChange={e => setCmd(e.target.value)}
          />
          <button className="btn btn-sm btn-primary" type="submit" disabled={busy}>
            Выполнить
          </button>
        </form>
      </div>
    </div>
  );
}
