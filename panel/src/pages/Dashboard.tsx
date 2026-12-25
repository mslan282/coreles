import { useEffect, useState } from 'react';
import { errText, get } from '../api';
import type { AppEvent, Metric, SystemStatus } from '../types';
import { Badge, DemoTag, ErrorNote, Sparkline, eventTone, fmtClock, statusTone } from '../components/ui';

const CAT_LABEL: Record<string, string> = {
  system: 'система',
  servers: 'сервера',
  clients: 'клиенты',
  protocols: 'протоколы',
  errors: 'ошибки',
  warnings: 'предупреждения',
  settings: 'настройки',
};

export default function Dashboard({ tick, lang }: { tick: number; lang: string }) {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [history, setHistory] = useState<Metric[]>([]);
  const [events, setEvents] = useState<AppEvent[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      get<SystemStatus>('/system/status'),
      get<Metric[]>('/system/history'),
      get<AppEvent[]>('/events'),
    ])
      .then(([s, h, e]) => {
        if (!alive) return;
        setStatus(s);
        setHistory(h);
        setEvents(e.slice(0, 9));
        setErr('');
      })
      .catch((e: unknown) => {
        if (alive) setErr(errText(e));
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  if (!status) {
    return (
      <div className="card">
        Загрузка показателей… <ErrorNote err={err} />
      </div>
    );
  }

  const cpu = history.map(m => m.cpu);
  const ram = history.map(m => m.ram);
  const net = history.map(m => m.in + m.out);
  const tr = (ru: string, en: string) => (lang === 'en' ? en : ru);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>
            {tr('Характеристики и состояние', 'Status & overview')} <DemoTag />
          </h1>
          <p>
            Сводка по ядру и инфраструктуре. Все показатели — демонстрационные (Local Mode): телеметрия генерируется
            симулятором и обновляется каждые 2 секунды по WebSocket.
          </p>
        </div>
        <div className="head-meta">
          <Badge tone="info">LOCAL MODE</Badge>
          <span className="card-sub">обновлено: {fmtClock(status.updatedAt)}</span>
        </div>
      </div>

      <ErrorNote err={err} />

      <div className="grid kpi-grid">
        <div className="card kpi">
          <div className="kpi-label">
            Состояние системы <DemoTag />
          </div>
          <div className="kpi-value" style={{ fontSize: 19, marginTop: 10 }}>
            <Badge tone={status.state === 'operational' ? 'ok' : 'warn'}>
              {status.state === 'operational' ? '● Работает штатно' : '● Есть отклонения'}
            </Badge>
          </div>
          <div className="kpi-foot">{status.mode} · источник данных: {status.source}</div>
        </div>

        <div className="card kpi">
          <div className="kpi-label">
            Серверы <DemoTag />
          </div>
          <div className="kpi-value">
            {status.onlineServers}
            <small> / {status.servers} online</small>
          </div>
          <div className="kpi-foot">Деградация или offline: {status.servers - status.onlineServers} из {status.servers}</div>
        </div>

        <div className="card kpi">
          <div className="kpi-label">
            Клиенты <DemoTag />
          </div>
          <div className="kpi-value">
            {status.activeClients}
            <small> / {status.clients} активных</small>
          </div>
          <div className="kpi-foot">Тестовые аккаунты Local Mode</div>
        </div>

        <div className="card kpi">
          <div className="kpi-label">
            Активные соединения <DemoTag />
          </div>
          <div className="kpi-value">{status.connections}</div>
          <div className="kpi-foot">Симулированный поток подключений</div>
        </div>
      </div>

      <div className="grid kpi-grid kpi-three">
        <div className="card kpi">
          <div className="kpi-label">
            CPU <DemoTag />
          </div>
          <div className="kpi-value">
            {status.cpu.toFixed(1)}
            <small> %</small>
          </div>
          <Sparkline values={cpu} color="var(--primary)" height={38} />
          <div className="kpi-foot">Среднее по online-узлам (DEMO)</div>
        </div>

        <div className="card kpi">
          <div className="kpi-label">
            RAM <DemoTag />
          </div>
          <div className="kpi-value">
            {status.ram.toFixed(1)}
            <small> %</small>
          </div>
          <Sparkline values={ram} color="var(--accent)" height={38} />
          <div className="kpi-foot">Среднее по online-узлам (DEMO)</div>
        </div>

        <div className="card kpi">
          <div className="kpi-label">
            Сетевая статистика <DemoTag />
          </div>
          <div className="kpi-value" style={{ fontSize: 22 }}>
            {status.netIn.toFixed(1)}
            <small> in </small>
            <span style={{ opacity: 0.4 }}>/</span> {status.netOut.toFixed(1)}
            <small> out</small>
          </div>
          <Sparkline values={net} color="#22c55e" height={38} />
          <div className="kpi-foot">Условные Мбит/с, суммарный поток (DEMO)</div>
        </div>
      </div>

      <div className="grid dash-grid">
        <div className="card">
          <div className="card-head">
            <div className="card-title">
              История метрик <DemoTag />
            </div>
            <span className="card-sub">последние {history.length} точек · шаг 2 с</span>
          </div>
          <div className="chart-row">
            <span className="chart-label">CPU, %</span>
            <div className="chart-spark">
              <Sparkline values={cpu} color="var(--primary)" height={54} />
            </div>
            <span className="chart-val">{status.cpu.toFixed(1)}</span>
          </div>
          <div className="chart-row">
            <span className="chart-label">RAM, %</span>
            <div className="chart-spark">
              <Sparkline values={ram} color="var(--accent)" height={54} />
            </div>
            <span className="chart-val">{status.ram.toFixed(1)}</span>
          </div>
          <div className="chart-row">
            <span className="chart-label">Сеть, in+out</span>
            <div className="chart-spark">
              <Sparkline values={net} color="#22c55e" height={54} />
            </div>
            <span className="chart-val">{(status.netIn + status.netOut).toFixed(1)}</span>
          </div>
          <div className="card-sub" style={{ marginTop: 8 }}>
            Данные симулируются модулем sim ядра; реальные метрики хостов не собираются.
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div className="card-title">Состояние компонентов</div>
            <DemoTag />
          </div>
          {status.components.map(c => (
            <div className="comp-row" key={c.name}>
              <div>
                <div className="comp-name">{c.name}</div>
                <div className="comp-info">{c.info}</div>
              </div>
              <Badge tone={statusTone(c.status)}>
                {c.status === 'ok' ? 'работает' : c.status === 'simulated' ? 'симуляция' : c.status}
              </Badge>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div className="card-title">Последние события</div>
          <span className="card-sub">единый журнал · полный список — в разделе «Терминал» и через /api/v1/events</span>
        </div>
        {events.length === 0 ? (
          <div className="card-sub">Событий пока нет.</div>
        ) : (
          events.map(ev => (
            <div className="ev-row" key={ev.id}>
              <span className="ev-time">{fmtClock(ev.time)}</span>
              <span className="ev-cat">
                <Badge tone={eventTone(ev.level)}>{CAT_LABEL[ev.category] ?? ev.category}</Badge>
              </span>
              <span className="ev-msg">{ev.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
