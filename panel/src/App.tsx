import { useCallback, useEffect, useState } from 'react';
import { get } from './api';
import type { Settings, Theme, ThemeVars } from './types';
import { BUILTIN_THEMES, applyTheme, resolveVars } from './theme';
import Dashboard from './pages/Dashboard';
import Servers from './pages/Servers';
import Topology from './pages/Topology';
import Protocols from './pages/Protocols';
import Clients from './pages/Clients';
import SettingsPage from './pages/Settings';
import Terminal from './pages/Terminal';

type SectionId = 'dashboard' | 'servers' | 'topology' | 'protocols' | 'clients' | 'settings' | 'terminal';

const NAV: { id: SectionId; ru: string; en: string; icon: string }[] = [
  { id: 'dashboard', ru: 'Характеристики и состояние', en: 'Status & overview', icon: '◈' },
  { id: 'servers', ru: 'Сервера', en: 'Servers', icon: '▤' },
  { id: 'topology', ru: 'Топология', en: 'Topology', icon: '⬡' },
  { id: 'protocols', ru: 'Протоколы', en: 'Protocols', icon: '⇄' },
  { id: 'clients', ru: 'Клиенты', en: 'Clients', icon: '◉' },
  { id: 'settings', ru: 'Настройки', en: 'Settings', icon: '⚙' },
  { id: 'terminal', ru: 'Терминал', en: 'Terminal', icon: '>_' },
];

const DEFAULT_SETTINGS: Settings = { language: 'ru', themeId: 'granite-dark', notifications: true, compact: false };

export default function App() {
  const [section, setSection] = useState<SectionId>('dashboard');
  const [themes, setThemes] = useState<Theme[]>(BUILTIN_THEMES);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState('');
  const [previewVars, setPreviewVars] = useState<ThemeVars | null>(null);
  const [tick, setTick] = useState(0);
  const [wsOnline, setWsOnline] = useState(false);

  const loadMeta = useCallback(async () => {
    const [th, st] = await Promise.all([get<Theme[]>('/themes'), get<Settings>('/settings')]);
    const list = th.length ? th : BUILTIN_THEMES;
    setThemes(list);
    setSettings(st);
  }, []);

  // Initial bootstrap: themes + settings from the Core API.
  useEffect(() => {
    let alive = true;
    loadMeta()
      .then(() => {
        if (alive) {
          setBootError('');
          setReady(true);
        }
      })
      .catch(() => {
        if (alive) {
          setBootError(
            'Не удалось подключиться к Coreles Core (http://localhost:8080). Запустите ядро: core\\coreles-core.exe (или installer\\run.bat), затем обновите страницу.',
          );
          setReady(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [loadMeta]);

  // Centralized theme application through CSS Variables (live preview overrides).
  useEffect(() => {
    applyTheme(previewVars ?? resolveVars(themes, settings.themeId));
  }, [previewVars, themes, settings.themeId]);

  // "Системная" theme follows OS colour-scheme changes.
  useEffect(() => {
    if (settings.themeId !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme(resolveVars(themes, 'system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings.themeId, themes]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.compact = settings.compact ? '1' : '0';
    root.dataset.lang = settings.language;
    root.lang = settings.language;
  }, [settings.compact, settings.language]);

  // Live updates over WebSocket: each message bumps `tick`, pages refetch via REST.
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retry: number | undefined;
    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/api/v1/ws`);
      ws.onopen = () => setWsOnline(true);
      ws.onmessage = () => setTick(t => t + 1);
      ws.onclose = () => {
        setWsOnline(false);
        if (!closed) retry = window.setTimeout(connect, 2500);
      };
      ws.onerror = () => {
        try {
          ws?.close();
        } catch {
          /* ignore */
        }
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) window.clearTimeout(retry);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const lang = settings.language;
  const active = NAV.find(n => n.id === section) ?? NAV[0];
  const t = (ru: string, en: string) => (lang === 'en' ? en : ru);

  if (!ready) {
    return (
      <div className="splash">
        <div>
          <div className="brand-mark" style={{ margin: '0 auto 10px' }}>
            C
          </div>
          <div className="splash-title">Coreles Panel</div>
          <div className="splash-sub">Подключение к ядру…</div>
        </div>
      </div>
    );
  }

  const renderSection = () => {
    switch (section) {
      case 'dashboard':
        return <Dashboard tick={tick} lang={lang} />;
      case 'servers':
        return <Servers tick={tick} lang={lang} />;
      case 'topology':
        return <Topology tick={tick} lang={lang} />;
      case 'protocols':
        return <Protocols tick={tick} lang={lang} />;
      case 'clients':
        return <Clients tick={tick} lang={lang} />;
      case 'settings':
        return (
          <SettingsPage
            themes={themes}
            settings={settings}
            lang={lang}
            reload={loadMeta}
            setPreviewVars={setPreviewVars}
          />
        );
      case 'terminal':
        return <Terminal lang={lang} />;
    }
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div>
            <div className="brand-name">Coreles</div>
            <div className="brand-sub">Panel · Local Mode</div>
          </div>
        </div>

        <nav className="nav" aria-label="Разделы панели">
          {NAV.map((n, i) => (
            <button
              key={n.id}
              className={`nav-item ${section === n.id ? 'active' : ''}`}
              onClick={() => setSection(n.id)}
              title={n.en}
            >
              <span className="nav-icon">{n.icon}</span>
              <span className="nav-label">{lang === 'en' ? n.en : n.ru}</span>
              <span className="nav-index">{i + 1}</span>
            </button>
          ))}
        </nav>

        <div className="side-footer">
          <div className="side-row">
            <span className="demo-tag">LOCAL MODE</span>
            <span className="demo-tag" style={{ color: '#f59e0b', borderColor: 'rgba(245,158,11,.45)', background: 'rgba(245,158,11,.1)' }}>
              DEMO
            </span>
          </div>
          <div className="side-note">
            Демонстрационный режим: узлы, телеметрия, геобаза и связи симулируются. Реальные серверы и сеть не используются.
          </div>
          <div className="side-ver">Coreles 0.1.0 · Go + React</div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumbs">
            <span>Coreles</span>
            <span>/</span>
            <b>{lang === 'en' ? active.en : active.ru}</b>
          </div>
          <div className="top-right">
            <span className="badge badge-muted hide-sm">LOCAL MODE · DEMO</span>
            <span className={`badge ${wsOnline ? 'badge-info' : 'badge-bad'}`}>
              <span className={`dot ${wsOnline ? 'on' : 'off'}`} />
              WS {wsOnline ? 'online' : 'offline'}
            </span>
          </div>
        </header>

        <main className="content">
          {bootError && <div className="error-note">{bootError}</div>}
          <div key={section} className="fade">
            {renderSection()}
          </div>
        </main>
      </div>
    </div>
  );
}
