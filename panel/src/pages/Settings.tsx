import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { del, errText, get, patch, post, put } from '../api';
import type { Settings, Theme, ThemeVars } from '../types';
import { COLOR_KEYS, DARK_FALLBACK, resolveVars, safeHex } from '../theme';
import { Badge, DemoTag, ErrorNote, fmtTime } from '../components/ui';

const BUILTIN_IDS = ['light', 'black', 'granite-dark', 'granite-light', 'brown', 'navy', 'system'];

interface Props {
  themes: Theme[];
  settings: Settings;
  lang: string;
  reload: () => Promise<void>;
  setPreviewVars: (v: ThemeVars | null) => void;
}

export default function SettingsPage({ themes, settings, lang, reload, setPreviewVars }: Props) {
  const [selectedId, setSelectedId] = useState(settings.themeId);
  const [draft, setDraft] = useState<ThemeVars>(() => ({ ...resolveVars(themes, settings.themeId) }));
  const [draftName, setDraftName] = useState(() => themes.find(t => t.id === settings.themeId)?.name ?? 'Своя тема');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const selectedTheme = themes.find(t => t.id === selectedId) ?? null;
  const isNew = selectedId === 'new';
  const isCustom = !!selectedTheme && !selectedTheme.builtIn;
  const isBuiltin = !!selectedTheme && selectedTheme.builtIn;

  const varsOf = (id: string): ThemeVars => {
    if (id === 'system') return { ...resolveVars(themes, 'system') };
    const t = themes.find(x => x.id === id);
    return t ? { ...t.vars } : { ...DARK_FALLBACK };
  };

  // Live preview: any draft change is immediately applied to the whole panel.
  useEffect(() => {
    setPreviewVars(draft);
  }, [draft, setPreviewVars]);

  // Leaving the section drops the preview; the saved active theme applies again.
  useEffect(() => () => setPreviewVars(null), [setPreviewVars]);

  const selectTheme = (id: string) => {
    setMsg('');
    setErr('');
    setSelectedId(id);
    if (id === 'new') {
      setDraft({ ...resolveVars(themes, settings.themeId) });
      setDraftName('Моя тема');
      return;
    }
    setDraft(varsOf(id));
    setDraftName(themes.find(t => t.id === id)?.name ?? '');
  };

  const setField = (key: keyof ThemeVars, value: string) => setDraft(d => ({ ...d, [key]: value }));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const putSettings = async (next: Settings) => {
    await put('/settings', next);
    await reload();
  };

  const applySelected = () =>
    run(async () => {
      if (isNew || !selectedTheme) return;
      if (isCustom) {
        await patch(`/themes/${selectedId}`, { name: draftName.trim() || 'Своя тема', vars: draft });
      }
      await putSettings({ ...settings, themeId: selectedId });
      if (isBuiltin) {
        const v = varsOf(selectedId);
        setDraft(v);
        setDraftName(selectedTheme.name);
      }
      setPreviewVars(null);
      setMsg(`Тема «${draftName || selectedTheme.name}» применена ко всей панели и сохранена.`);
    });

  const saveCurrent = () =>
    run(async () => {
      if (selectedId === 'new') {
        const created = await post<Theme>('/themes', { name: draftName.trim() || 'Своя тема', vars: draft });
        await putSettings({ ...settings, themeId: created.id });
        setSelectedId(created.id);
        setDraftName(created.name);
        setPreviewVars(null);
        setMsg(`Тема «${created.name}» создана, применена и сохранена.`);
        return;
      }
      if (isCustom) {
        await patch(`/themes/${selectedId}`, { name: draftName.trim() || 'Своя тема', vars: draft });
        await putSettings({ ...settings, themeId: selectedId });
        setDraftName(draftName.trim() || 'Своя тема');
        setPreviewVars(null);
        setMsg('Изменения темы сохранены и применены.');
      }
    });

  const saveAsOwn = () =>
    run(async () => {
      const created = await post<Theme>('/themes', { name: draftName.trim() || 'Своя тема', vars: draft });
      await putSettings({ ...settings, themeId: created.id });
      setSelectedId(created.id);
      setDraftName(created.name);
      setPreviewVars(null);
      setMsg(`Сохранено как своя тема «${created.name}» и применено.`);
    });

  const renameTheme = () =>
    run(async () => {
      if (!isCustom || !selectedTheme) return;
      const next = window.prompt('Новое название темы', selectedTheme.name)?.trim();
      if (!next) return;
      await patch(`/themes/${selectedId}`, { name: next });
      await reload();
      setDraftName(next);
      setMsg(`Тема переименована в «${next}».`);
    });

  const removeTheme = () =>
    run(async () => {
      if (!isCustom || !selectedTheme) return;
      if (!window.confirm(`Удалить свою тему «${selectedTheme.name}»?`)) return;
      await del(`/themes/${selectedId}`);
      await reload();
      setPreviewVars(null);
      setSelectedId('granite-dark');
      setDraft({ ...DARK_FALLBACK });
      setDraftName('Тёмный гранит');
      setMsg(`Тема «${selectedTheme.name}» удалена. Активна тема по умолчанию.`);
    });

  const resetDraft = () => {
    setErr('');
    setMsg('');
    if (isNew) {
      setDraft({ ...resolveVars(themes, settings.themeId) });
      setDraftName('Моя тема');
    } else {
      setDraft(varsOf(selectedId));
      setDraftName(selectedTheme?.name ?? '');
    }
    setPreviewVars(null);
  };

  const exportSettings = () => {
    const data = {
      app: 'coreles',
      kind: 'settings-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings,
      customThemes: themes.filter(t => !t.builtIn),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'coreles-settings.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importSettings = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== 'object' || data.app !== 'coreles') {
        throw new Error('Это не файл экспорта настроек Coreles');
      }
      const idMap: Record<string, string> = {};
      const imported: unknown[] = Array.isArray(data.customThemes) ? data.customThemes : [];
      for (const raw of imported) {
        const t = raw as { id?: string; name?: string; vars?: ThemeVars };
        if (!t || typeof t.name !== 'string' || !t.vars) continue;
        const existing = themes.find(x => !x.builtIn && x.name === t.name);
        if (existing) {
          if (t.id) idMap[t.id] = existing.id;
          continue;
        }
        const created = await post<Theme>('/themes', { name: t.name, vars: t.vars });
        if (t.id) idMap[t.id] = created.id;
      }
      const src = (data.settings && typeof data.settings === 'object' ? data.settings : {}) as Partial<Settings>;
      const mappedTheme = src.themeId ? idMap[src.themeId] ?? src.themeId : settings.themeId;
      const themeOk =
        !!mappedTheme &&
        (BUILTIN_IDS.includes(mappedTheme) || Object.values(idMap).includes(mappedTheme) || themes.some(t => t.id === mappedTheme));
      const finalThemeId = themeOk ? mappedTheme : settings.themeId;
      await put('/settings', {
        language: src.language === 'en' ? 'en' : 'ru',
        themeId: finalThemeId,
        notifications: typeof src.notifications === 'boolean' ? src.notifications : settings.notifications,
        compact: typeof src.compact === 'boolean' ? src.compact : settings.compact,
      });
      await reload();
      const [th, st] = await Promise.all([get<Theme[]>('/themes'), get<Settings>('/settings')]);
      setPreviewVars(null);
      setSelectedId(st.themeId);
      setDraft({ ...resolveVars(th, st.themeId) });
      setDraftName(th.find(t => t.id === st.themeId)?.name ?? 'Своя тема');
      setMsg(`Импорт выполнен: настроек и тем — ${Object.keys(idMap).length}. Настройки применены.`);
    } catch (ex) {
      setErr(errText(ex));
    } finally {
      setBusy(false);
    }
  };

  const tr = (ru: string, en: string) => (lang === 'en' ? en : ru);
  const opacityNum = Math.min(1, Math.max(0.5, parseFloat(draft.opacity) || 1));
  const radiusNumRaw = parseInt(draft.radius, 10);
  const radiusNum = isNaN(radiusNumRaw) ? 10 : Math.min(24, Math.max(0, radiusNumRaw));

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>
            {tr('Настройки', 'Settings')} <DemoTag />
          </h1>
          <p>
            Язык, оформление (Coreles Theme Engine), уведомления, интерфейс, локальные параметры и экспорт/импорт.
            Настройки хранятся в ядре (Local Mode) и применяются ко всей панели через CSS Variables.
          </p>
        </div>
        <div className="head-meta">
          <span className="card-sub">обновлено: {settings.updatedAt ? fmtTime(settings.updatedAt) : '—'}</span>
        </div>
      </div>

      <ErrorNote err={err} />
      {msg && <div className="ok-note">{msg}</div>}

      <div className="card">
        <div className="card-head">
          <div className="card-title">
            Оформление · Theme Engine <DemoTag />
          </div>
          <span className="card-sub">живой предпросмотр применяется сразу ко всей панели</span>
        </div>

        <div className="theme-grid">
          {themes.map(t => (
            <div
              key={t.id}
              className={`theme-card ${selectedId === t.id ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => selectTheme(t.id)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') selectTheme(t.id);
              }}
            >
              <div className="swatches">
                <span style={{ background: t.vars.bg }} />
                <span style={{ background: t.vars.card }} />
                <span style={{ background: t.vars.sidebar }} />
                <span style={{ background: t.vars.text }} />
                <span style={{ background: t.vars.primary }} />
                <span style={{ background: t.vars.accent }} />
              </div>
              <div className="theme-name">
                <span>{t.name}</span>
                {settings.themeId === t.id && <span className="badge badge-ok">активна</span>}
              </div>
              <div className="cell-sub">{t.builtIn ? (t.id === 'system' ? 'встроенная · по схеме ОС' : 'встроенная') : 'своя тема'}</div>
            </div>
          ))}
          <div
            className={`theme-card ${isNew ? 'selected' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => selectTheme('new')}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') selectTheme('new');
            }}
          >
            <div className="theme-new">+ Новая тема</div>
            <div className="cell-sub">на основе текущего оформления</div>
          </div>
        </div>

        <div className="panel" style={{ marginTop: 14, marginBottom: 0 }}>
          <div className="editor-head">
            <div style={{ flex: 1, minWidth: 200 }}>
              <label className="field">
                Название темы
                <input className="input" value={draftName} onChange={e => setDraftName(e.target.value)} placeholder="например, Светло-чёрный гранит" />
              </label>
            </div>
            <div className="cell-actions">
              {isNew && (
                <button className="btn btn-primary" disabled={busy} onClick={() => void saveCurrent()}>
                  Создать тему
                </button>
              )}
              {isBuiltin && (
                <>
                  <button className="btn btn-primary" disabled={busy} onClick={() => void applySelected()}>
                    Применить
                  </button>
                  <button className="btn" disabled={busy} onClick={() => void saveAsOwn()}>
                    Сохранить как свою
                  </button>
                </>
              )}
              {isCustom && (
                <>
                  <button className="btn btn-primary" disabled={busy} onClick={() => void applySelected()}>
                    Применить и сохранить
                  </button>
                  <button className="btn" disabled={busy} onClick={() => void saveAsOwn()}>
                    Сохранить копию
                  </button>
                  <button className="btn" disabled={busy} onClick={() => void renameTheme()}>
                    Переименовать
                  </button>
                  <button className="btn btn-danger" disabled={busy} onClick={() => void removeTheme()}>
                    Удалить
                  </button>
                </>
              )}
              <button className="btn btn-ghost" disabled={busy} onClick={resetDraft}>
                Сбросить
              </button>
            </div>
          </div>
          <div className="card-sub" style={{ marginBottom: 10 }}>
            {isNew
              ? 'Настройте параметры и нажмите «Создать тему» — она сохранится в ядре как пользовательская. Все изменения сразу видны на всей панели.'
              : isCustom
                ? 'Своя тема: изменения применяются кнопкой «Применить и сохранить», «Сбросить» возвращает сохранённые значения.'
                : 'Встроенная тема: можно менять параметры для предпросмотра и сохранить результат как свою тему («Сохранить как свою»). «Сбросить» вернёт исходный вид.'}
          </div>

          <div className="color-grid">
            {COLOR_KEYS.map(({ key, label }) => (
              <div className="color-row" key={key}>
                <label htmlFor={`clr-${key}`}>{label}</label>
                <input
                  id={`clr-${key}`}
                  type="color"
                  value={safeHex(draft[key])}
                  onChange={e => setField(key, e.target.value)}
                  aria-label={`${label} — выбор цвета`}
                />
                <input
                  className="input mono"
                  type="text"
                  value={draft[key]}
                  spellCheck={false}
                  placeholder="#rrggbb"
                  onChange={e => setField(key, e.target.value)}
                  aria-label={`${label} — HEX`}
                />
              </div>
            ))}
          </div>

          <div className="range-grid">
            <div className="range-row">
              <label htmlFor="rng-opacity">Прозрачность</label>
              <input
                id="rng-opacity"
                type="range"
                min={0.5}
                max={1}
                step={0.01}
                value={opacityNum}
                onChange={e => setField('opacity', e.target.value)}
              />
              <span className="mono range-val">{opacityNum.toFixed(2)}</span>
            </div>
            <div className="range-row">
              <label htmlFor="rng-radius">Скругление углов</label>
              <input
                id="rng-radius"
                type="range"
                min={0}
                max={24}
                step={1}
                value={radiusNum}
                onChange={e => setField('radius', `${e.target.value}px`)}
              />
              <span className="mono range-val">{radiusNum}px</span>
            </div>
          </div>
        </div>
      </div>

      <div className="settings-grid">
        <div className="card">
          <div className="card-head">
            <div className="card-title">Основные настройки</div>
          </div>
          <div className="field" style={{ marginBottom: 10 }}>
            Язык интерфейса
            <select
              className="select"
              value={settings.language}
              disabled={busy}
              onChange={e => void run(() => putSettings({ ...settings, language: e.target.value }))}
            >
              <option value="ru">Русский</option>
              <option value="en">English (навигация и заголовки)</option>
            </select>
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.notifications}
              disabled={busy}
              onChange={e => void run(() => putSettings({ ...settings, notifications: e.target.checked }))}
            />
            Уведомления о событиях
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.compact}
              disabled={busy}
              onChange={e => void run(() => putSettings({ ...settings, compact: e.target.checked }))}
            />
            Компактный интерфейс (уменьшенные отступы)
          </label>
          <div className="card-sub" style={{ marginTop: 8 }}>
            Настройки сохраняются в ядре через <span className="mono">PUT /api/v1/settings</span> и дублируются в
            активной теме. Полная локализация данных — в следующих версиях; переключатель языка меняет навигацию и
            заголовки разделов.
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div className="card-title">
              Локальные параметры <Badge tone="info">Local Mode</Badge>
            </div>
          </div>
          <div className="kv">
            <span>Режим</span>
            <b>Local Mode · демонстрация (DEMO)</b>
            <span>Ядро API</span>
            <b className="mono">/api/v1 → http://localhost:8080</b>
            <span>WebSocket</span>
            <b className="mono">/api/v1/ws</b>
            <span>Хранилище</span>
            <b>JSON-файл ядра (coreles-data.json)</b>
            <span>Геобаза</span>
            <b>локальная демо-база, офлайн-проверка</b>
            <span>Внешние запросы</span>
            <b>не выполняются</b>
          </div>
          <div className="card-sub" style={{ marginTop: 10 }}>
            Для перехода на реальные сервисы достаточно заменить реализацию store и адаптеры движков — интерфейс панели
            и контракт API остаются прежними.
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div className="card-title">Информация о версии</div>
            <Badge tone="info">v0.1.0</Badge>
          </div>
          <div className="kv">
            <span>Продукт</span>
            <b>Coreles — Local Mode demo</b>
            <span>Coreles Core</span>
            <b>Go 1.27 · REST + WebSocket</b>
            <span>Coreles Panel</span>
            <b>React 18 + TypeScript + Vite</b>
            <span>Стилизация</span>
            <b>CSS Variables (Theme Engine)</b>
            <span>Компоненты</span>
            <b>Core · Panel · Node Manager (симуляция) · Configurator (план) · Client (план)</b>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div className="card-title">Экспорт и импорт настроек</div>
          </div>
          <div className="card-sub" style={{ marginBottom: 10 }}>
            Экспортируется JSON с настройками и вашими темами. Импорт создаёт отсутствующие темы и применяет
            настройки. Файл: <span className="mono">coreles-settings.json</span>.
          </div>
          <div className="cell-actions">
            <button className="btn btn-primary" onClick={exportSettings}>
              Экспорт настроек
            </button>
            <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
              Импорт из файла…
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={e => void importSettings(e)} />
          </div>
          <div className="card-sub" style={{ marginTop: 10 }}>
            Активная тема: <b>{themes.find(t => t.id === settings.themeId)?.name ?? settings.themeId}</b> · тема в
            редакторе: <b>{isNew ? 'новая (не сохранена)' : selectedTheme?.name ?? '—'}</b>
          </div>
        </div>
      </div>
    </div>
  );
}
