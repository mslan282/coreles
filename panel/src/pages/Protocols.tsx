import { useEffect, useState } from 'react';
import { errText, get, patch } from '../api';
import type { Protocol, ProtocolStub } from '../types';
import { Badge, DemoTag, ErrorNote, statusTone } from '../components/ui';

export default function Protocols({ tick, lang }: { tick: number; lang: string }) {
  const [list, setList] = useState<Protocol[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [stubs, setStubs] = useState<Record<string, ProtocolStub | undefined>>({});
  const [stubBusy, setStubBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      setList(await get<Protocol[]>('/protocols'));
      setErr('');
    } catch (e) {
      setErr(errText(e));
    }
  };

  useEffect(() => {
    let alive = true;
    get<Protocol[]>('/protocols')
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

  const toggle = async (p: Protocol) => {
    setBusy(p.id);
    try {
      await patch(`/protocols/${p.id}`, { status: p.status === 'simulated' ? 'disabled' : 'simulated' });
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const toggleStub = async (p: Protocol) => {
    if (stubs[p.id]) {
      setStubs(s => ({ ...s, [p.id]: undefined }));
      return;
    }
    setStubBusy(p.id);
    try {
      const data = await get<ProtocolStub>(`/protocols/${p.id}/stub`);
      setStubs(s => ({ ...s, [p.id]: data }));
      setErr('');
    } catch (e) {
      setErr(errText(e));
    } finally {
      setStubBusy(null);
    }
  };

  const downloadStub = (p: Protocol) => {
    const data = stubs[p.id];
    if (!data) return;
    const blob = new Blob([data.stub], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.file || `${p.id}.yaml`}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tr = (ru: string, en: string) => (lang === 'en' ? en : ru);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>
            {tr('Протоколы', 'Protocols')} <DemoTag />
          </h1>
          <p>
            Реестр записей о поддерживаемых протоколах и архитектура адаптеров к существующим сетевым движкам. В Local
            Mode ни один движок не запускается и не подключается: записи и статусы — демонстрационные.
          </p>
        </div>
        <div className="head-meta">
          <Badge tone="info">записей: {list.length}</Badge>
        </div>
      </div>

      <ErrorNote err={err} />

      <div className="card note-card">
        <div className="card-head">
          <div className="card-title">Архитектура адаптеров движков</div>
          <Badge tone="info">адаптеры не подключены (Local Mode)</Badge>
        </div>
        <div className="card-sub" style={{ marginBottom: 8 }}>
          Панель не работает с протоколами напрямую. Пакет <span className="mono">core/internal/protocols</span> задаёт
          границу <span className="mono">EngineAdapter</span>: <span className="mono">Name()</span>,{' '}
          <span className="mono">Version()</span>, <span className="mono">Capabilities()</span>,{' '}
          <span className="mono">Status()</span>, <span className="mono">Apply(Config)</span>. Реальный адаптер (например,
          Mihomo) подключается вместо заглушки без изменения API и панели.
        </div>
        <div className="adapter-row">
          <div>
            <div className="cell-strong">Mihomo</div>
            <div className="cell-sub">адаптер-заглушка · adapter-stub 0.1 (local) · статус: simulated</div>
          </div>
          <div className="cell-sub mono" style={{ textAlign: 'right' }}>
            Apply() → ошибка «адаптер не подключён» · заявленные движки: vless, vmess, trojan, shadowsocks, hysteria2,
            tuic, wireguard
          </div>
        </div>
      </div>

      <div className="proto-grid">
        {list.map(p => (
          <div className="card proto-card" key={p.id}>
            <div className="card-head" style={{ marginBottom: 8 }}>
              <div>
                <div className="proto-name">{p.name}</div>
                <div className="cell-sub mono">{p.id}</div>
              </div>
              <Badge tone={statusTone(p.status)}>{p.status === 'simulated' ? 'симуляция' : p.status === 'disabled' ? 'отключён (демо)' : p.status}</Badge>
            </div>
            <div className="kv">
              <span>Версия</span>
              <b>{p.version}</b>
              <span>Совместимость</span>
              <b>{p.compatible}</b>
              <span>Движок</span>
              <b>{p.engine}</b>
              <span>Адаптер</span>
              <b className="mono">{p.adapter}</b>
            </div>
            <p className="card-sub" style={{ margin: '10px 0' }}>{p.description}</p>
            <div className="chips">
              {Object.entries(p.settings).map(([k, v]) => (
                <span className="chip mono" key={k}>
                  {k}: {v}
                </span>
              ))}
            </div>
            {stubs[p.id] && (
              <div className="stub-box">
                <div className="stub-head">
                  <span>
                    Заготовка конфигурации · <span className="mono">{stubs[p.id]?.file}</span>{' '}
                    <Badge tone="warn">STUB · не применена</Badge>
                  </span>
                  <button className="btn btn-sm" onClick={() => downloadStub(p)}>
                    Скачать YAML
                  </button>
                </div>
                <div className="card-sub" style={{ marginBottom: 6 }}>
                  {stubs[p.id]?.note}
                </div>
                <pre className="stub-pre mono">{stubs[p.id]?.stub}</pre>
              </div>
            )}
            <div className="card-foot">
              <span className="card-sub">источник: {p.source} · DEMO</span>
              <div className="cell-actions">
                <button className="btn btn-sm" disabled={stubBusy === p.id} onClick={() => void toggleStub(p)}>
                  {stubs[p.id] ? 'Скрыть заготовку' : 'Заготовка конфигурации'}
                </button>
                <button className="btn btn-sm" disabled={busy === p.id} onClick={() => void toggle(p)}>
                  {p.status === 'simulated' ? 'Отключить запись' : 'Включить запись'}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="card-sub">
        Переключение меняет только демонстрационную запись в ядре (статус simulated / disabled) и фиксируется в журнале
        событий. Реальные подключения и настройка движков не выполняются. У каждого протокола есть <b>заготовка
        конфигурации</b> (шаблон Mihomo YAML, <span className="mono">GET /api/v1/protocols/&#123;id&#125;/stub</span>):
        она только показывается и скачивается, движком не применяется; при Docker-развёртывании те же файлы лежат в{' '}
        <span className="mono">/opt/coreles/protocols</span> (в контейнере — <span className="mono">/app/protocols</span>).
      </div>
    </div>
  );
}
