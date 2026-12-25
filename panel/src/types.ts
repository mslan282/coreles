// DTOs mirroring the Go domain models (core/internal/domain/models.go).
// Every Local Mode record carries source: "local" and is marked DEMO in the UI.

export interface Server {
  id: string;
  name: string;
  ip: string;
  domain: string;
  country: string;
  role: 'ENTRY' | 'TRANSIT' | 'EXIT' | string;
  status: 'online' | 'degraded' | 'offline' | string;
  cpu: number;
  ram: number;
  uptime: number;
  trafficIn: number;
  trafficOut: number;
  agent: string;
  lastSeen: string;
  source: string;
  x: number;
  y: number;
}

export interface Link {
  id: string;
  from: string;
  to: string;
  status: 'active' | 'degraded' | 'down' | string;
  direction: 'both' | 'from-to' | string;
  source: string;
}

export interface Client {
  id: string;
  name: string;
  status: 'active' | 'disabled' | 'expired' | string;
  plan: string;
  expiresAt: string;
  trafficUsed: number;
  trafficLimit: number;
  lastActive: string;
  history: string[];
  source: string;
}

export interface Protocol {
  id: string;
  name: string;
  version: string;
  status: 'simulated' | 'disabled' | string;
  compatible: string;
  description: string;
  engine: string;
  adapter: string;
  settings: Record<string, string>;
  source: string;
}

export interface ProtocolStub {
  id: string;
  name: string;
  engine: string;
  adapter: string;
  stub: string;
  file: string;
  applied: boolean;
  demo: boolean;
  source: string;
  note: string;
}

export interface AppEvent {
  id: string;
  time: string;
  category: string;
  level: 'info' | 'warn' | 'error' | string;
  message: string;
  source: string;
}

export interface Metric {
  time: string;
  cpu: number;
  ram: number;
  connections: number;
  in: number;
  out: number;
}

export interface ThemeVars {
  bg: string;
  card: string;
  sidebar: string;
  text: string;
  dim: string;
  primary: string;
  accent: string;
  border: string;
  radius: string;
  opacity: string;
}

export interface Theme {
  id: string;
  name: string;
  builtIn: boolean;
  vars: ThemeVars;
}

export interface Settings {
  language: string;
  themeId: string;
  notifications: boolean;
  compact: boolean;
  updatedAt?: string;
}

export interface ComponentInfo {
  name: string;
  status: string;
  info: string;
}

export interface SystemStatus {
  state: string;
  mode: string;
  demo: boolean;
  source: string;
  servers: number;
  onlineServers: number;
  clients: number;
  activeClients: number;
  connections: number;
  cpu: number;
  ram: number;
  netIn: number;
  netOut: number;
  components: ComponentInfo[];
  updatedAt: string;
}

export interface GeoEntry {
  domain: string;
  service: string;
  status: string;
  note: string;
  checkedAt: string;
  source: string;
}

export interface Topology {
  nodes: Server[];
  links: Link[];
  demo?: boolean;
  source?: string;
}
