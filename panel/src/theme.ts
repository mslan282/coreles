// Coreles Theme Engine: centralized CSS Variables + built-in theme fallbacks.
// Themes are stored in Coreles Core (custom ones) and applied via CSS custom properties.
import type { Theme, ThemeVars } from './types';

export const BUILTIN_THEMES: Theme[] = [
  {
    id: 'light', name: 'Светлая', builtIn: true,
    vars: { bg: '#f2f4f8', card: '#ffffff', sidebar: '#e8ecf3', text: '#182230', dim: '#5b6778', primary: '#2563eb', accent: '#0ea5e9', border: '#d5dce8', radius: '10px', opacity: '1' },
  },
  {
    id: 'black', name: 'Чёрная', builtIn: true,
    vars: { bg: '#000000', card: '#0b0b0d', sidebar: '#060607', text: '#f2f2f3', dim: '#8c8c94', primary: '#3b82f6', accent: '#22d3ee', border: '#1e1e23', radius: '8px', opacity: '1' },
  },
  {
    id: 'granite-dark', name: 'Тёмный гранит', builtIn: true,
    vars: { bg: '#16181c', card: '#1f2227', sidebar: '#101215', text: '#eceef1', dim: '#989ea9', primary: '#6ea8fe', accent: '#7dd3fc', border: '#2e323a', radius: '10px', opacity: '0.97' },
  },
  {
    id: 'granite-light', name: 'Светлый гранит', builtIn: true,
    vars: { bg: '#e8e6e1', card: '#f8f7f5', sidebar: '#dad8d2', text: '#292825', dim: '#6b6861', primary: '#5b7f7e', accent: '#b07a3f', border: '#c7c4bc', radius: '10px', opacity: '1' },
  },
  {
    id: 'brown', name: 'Коричневая', builtIn: true,
    vars: { bg: '#1c1511', card: '#291f19', sidebar: '#140f0c', text: '#f1e7da', dim: '#a99784', primary: '#cb8d4e', accent: '#e0a96d', border: '#3c2e24', radius: '12px', opacity: '0.98' },
  },
  {
    id: 'navy', name: 'Тёмно-синяя', builtIn: true,
    vars: { bg: '#0a1322', card: '#111f37', sidebar: '#070f1c', text: '#e5eefc', dim: '#8aa0c1', primary: '#4d8dff', accent: '#38bdf8', border: '#1d3155', radius: '10px', opacity: '0.97' },
  },
  {
    id: 'system', name: 'Системная', builtIn: true,
    vars: { bg: '#16181c', card: '#1f2227', sidebar: '#101215', text: '#eceef1', dim: '#989ea9', primary: '#6ea8fe', accent: '#7dd3fc', border: '#2e323a', radius: '10px', opacity: '0.97' },
  },
];

export const DARK_FALLBACK: ThemeVars = { ...BUILTIN_THEMES[2].vars };
export const LIGHT_FALLBACK: ThemeVars = { ...BUILTIN_THEMES[0].vars };

export const COLOR_KEYS: { key: keyof ThemeVars; label: string }[] = [
  { key: 'bg', label: 'Фон' },
  { key: 'card', label: 'Карточки' },
  { key: 'sidebar', label: 'Боковая панель' },
  { key: 'text', label: 'Текст' },
  { key: 'dim', label: 'Вторичный текст' },
  { key: 'primary', label: 'Основной цвет' },
  { key: 'accent', label: 'Акценты' },
  { key: 'border', label: 'Границы' },
];

export function resolveVars(themes: Theme[], themeId: string): ThemeVars {
  if (themeId === 'system') {
    const dark =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    return dark
      ? themes.find(t => t.id === 'granite-dark')?.vars ?? DARK_FALLBACK
      : themes.find(t => t.id === 'light')?.vars ?? LIGHT_FALLBACK;
  }
  return themes.find(t => t.id === themeId)?.vars ?? DARK_FALLBACK;
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = (hex || '').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return [0, 0, 0];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// <input type="color"> only accepts #rrggbb.
export function safeHex(hex: string): string {
  const h = (hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(h)) return h;
  if (/^#[0-9a-fA-F]{3}$/.test(h)) {
    return '#' + h.slice(1).split('').map(c => c + c).join('');
  }
  return '#000000';
}

// applyTheme writes every visual token to :root CSS custom properties.
export function applyTheme(v: ThemeVars): void {
  const root = document.documentElement.style;
  const opRaw = parseFloat(v.opacity);
  const op = Math.min(1, Math.max(0.4, isNaN(opRaw) ? 1 : opRaw));
  const radius = /^\d+(\.\d+)?$/.test(v.radius) ? `${v.radius}px` : v.radius || '10px';

  root.setProperty('--bg', v.bg);
  root.setProperty('--card', v.card);
  root.setProperty('--sidebar', v.sidebar);
  root.setProperty('--text', v.text);
  root.setProperty('--dim', v.dim);
  root.setProperty('--primary', v.primary);
  root.setProperty('--accent', v.accent);
  root.setProperty('--border', v.border);
  root.setProperty('--radius', radius);

  root.setProperty('--card-bg', rgba(v.card, op));
  root.setProperty('--sidebar-bg', rgba(v.sidebar, op));
  root.setProperty('--topbar-bg', rgba(v.bg, Math.max(0.55, op)));
  root.setProperty('--hover', rgba(v.text, 0.06));
  root.setProperty('--input-bg', rgba(v.bg, 0.62));
  root.setProperty('--primary-soft', rgba(v.primary, 0.14));
  root.setProperty('--accent-soft', rgba(v.accent, 0.14));

  const [r, g, b] = hexToRgb(v.primary);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  root.setProperty('--on-primary', lum > 0.62 ? '#0b0f14' : '#ffffff');
}
