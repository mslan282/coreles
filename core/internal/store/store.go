package store

import (
	"encoding/json"
	"math"
	"math/rand"
	"os"
	"path/filepath"
	"sync"
	"time"

	"coreles/internal/domain"
	"coreles/internal/geo"
)

// State is the full persisted state of the Local Mode demo.
type State struct {
	Servers   []domain.Server   `json:"servers"`
	Links     []domain.Link     `json:"links"`
	Clients   []domain.Client   `json:"clients"`
	Protocols []domain.Protocol `json:"protocols"`
	Events    []domain.Event    `json:"events"`
	History   []domain.Metric   `json:"history"`
	Themes    []domain.Theme    `json:"themes"` // пользовательские; встроенные — domain.BuiltinThemes()
	Settings  domain.Settings   `json:"settings"`
	Geo       []domain.GeoEntry `json:"geo"`
}

// Store is a tiny JSON-file-backed repository. Local Mode uses it directly;
// a PostgreSQL repository can replace it later behind the same API layer.
type Store struct {
	mu   sync.RWMutex
	path string
	st   *State
}

func Open(path string) (*Store, error) {
	s := &Store{path: path, st: &State{}}
	if path != "" {
		if b, err := os.ReadFile(path); err == nil && len(b) > 0 {
			if err := json.Unmarshal(b, s.st); err != nil {
				return nil, err
			}
		} else if err != nil && !os.IsNotExist(err) {
			return nil, err
		}
	}
	if len(s.st.Servers) == 0 && len(s.st.Protocols) == 0 {
		Seed(s.st)
		s.saveLocked()
	}
	return s, nil
}

func (s *Store) Read(fn func(*State)) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fn(s.st)
}

func (s *Store) Update(fn func(*State)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fn(s.st)
	s.saveLocked()
}

func (s *Store) saveLocked() {
	if s.path == "" {
		return
	}
	_ = os.MkdirAll(filepath.Dir(s.path), 0o755)
	b, err := json.MarshalIndent(s.st, "", "  ")
	if err != nil {
		return
	}
	_ = os.WriteFile(s.path, b, 0o644)
}

func (s *Store) Status() domain.SystemStatus {
	var out domain.SystemStatus
	s.Read(func(st *State) { out = ComputeStatus(st) })
	return out
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

// ComputeStatus aggregates the Local Mode state into the dashboard payload.
func ComputeStatus(st *State) domain.SystemStatus {
	out := domain.SystemStatus{
		State: "operational", Mode: "Local Mode (демонстрация)", Demo: true, Source: domain.SourceLocal,
		UpdatedAt: domain.Now(),
	}
	out.Servers = len(st.Servers)
	out.Clients = len(st.Clients)
	var sumCPU, sumRAM float64
	n := 0
	for _, sv := range st.Servers {
		if sv.Status == "online" {
			out.OnlineServers++
			sumCPU += sv.CPU
			sumRAM += sv.RAM
			n++
		} else {
			out.State = "degraded"
		}
	}
	if n > 0 {
		out.CPU = round1(sumCPU / float64(n))
		out.RAM = round1(sumRAM / float64(n))
	}
	if m := len(st.History); m > 0 {
		last := st.History[m-1]
		out.NetIn = last.In
		out.NetOut = last.Out
		out.Connections = last.Connections
		if n == 0 {
			out.CPU = last.CPU
			out.RAM = last.RAM
		}
	}
	for _, c := range st.Clients {
		if c.Status == "active" {
			out.ActiveClients++
		}
	}
	out.Components = []domain.Component{
		{Name: "Coreles Core", Status: "ok", Info: "Go · Local Mode, JSON-хранилище"},
		{Name: "Coreles API", Status: "ok", Info: "REST /api/v1"},
		{Name: "WebSocket", Status: "ok", Info: "/api/v1/ws · обновления каждые 2 с"},
		{Name: "Coreles Node Manager", Status: "simulated", Info: "агенты имитируются (DEMO)"},
		{Name: "Coreles Panel", Status: "ok", Info: "React + TypeScript + CSS Variables"},
		{Name: "Локальная геобаза", Status: "simulated", Info: "демо-данные, офлайн-проверка"},
		{Name: "Симулятор Local Mode", Status: "simulated", Info: "телеметрия и события (DEMO)"},
	}
	return out
}

func jitter(n float64) float64 { return (rand.Float64()*2 - 1) * n }

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// Seed fills the state with initial Local Mode demo data.
func Seed(st *State) {
	now := domain.Now()
	today := time.Now()

	st.Servers = []domain.Server{
		{ID: "srv-1", Name: "coreles-edge-msk", IP: "89.108.64.10", Domain: "msk.coreles.local", Country: "RU", Role: "ENTRY", Status: "online",
			CPU: 24, RAM: 41, Uptime: 864000, TrafficIn: 128_400_000_000, TrafficOut: 71_200_000_000, Agent: "coreles-agent/0.1 (DEMO)", LastSeen: now, Source: domain.SourceLocal, X: 130, Y: 150},
		{ID: "srv-2", Name: "coreles-transit-fra", IP: "185.198.70.22", Domain: "fra.coreles.local", Country: "DE", Role: "TRANSIT", Status: "online",
			CPU: 38, RAM: 52, Uptime: 502200, TrafficIn: 341_000_000_000, TrafficOut: 214_500_000_000, Agent: "coreles-agent/0.1 (DEMO)", LastSeen: now, Source: domain.SourceLocal, X: 410, Y: 110},
		{ID: "srv-3", Name: "coreles-exit-ams", IP: "45.87.213.55", Domain: "ams.coreles.local", Country: "NL", Role: "EXIT", Status: "online",
			CPU: 31, RAM: 47, Uptime: 380400, TrafficIn: 289_700_000_000, TrafficOut: 198_100_000_000, Agent: "coreles-agent/0.1 (DEMO)", LastSeen: now, Source: domain.SourceLocal, X: 700, Y: 170},
		{ID: "srv-4", Name: "coreles-edge-spb", IP: "195.122.14.7", Domain: "spb.coreles.local", Country: "RU", Role: "ENTRY", Status: "degraded",
			CPU: 61, RAM: 66, Uptime: 90500, TrafficIn: 64_300_000_000, TrafficOut: 38_900_000_000, Agent: "coreles-agent/0.1 (DEMO)", LastSeen: now, Source: domain.SourceLocal, X: 140, Y: 360},
		{ID: "srv-5", Name: "coreles-exit-hel", IP: "95.216.42.9", Domain: "hel.coreles.local", Country: "FI", Role: "EXIT", Status: "offline",
			CPU: 0, RAM: 0, Uptime: 0, TrafficIn: 17_800_000_000, TrafficOut: 9_600_000_000, Agent: "coreles-agent/0.1 (DEMO, нет связи)", LastSeen: time.Now().Add(-42 * time.Minute).Format(time.RFC3339), Source: domain.SourceLocal, X: 690, Y: 400},
	}
	st.Links = []domain.Link{
		{ID: "lnk-1", From: "srv-1", To: "srv-2", Status: "active", Direction: "both", Source: domain.SourceLocal},
		{ID: "lnk-2", From: "srv-2", To: "srv-3", Status: "active", Direction: "both", Source: domain.SourceLocal},
		{ID: "lnk-3", From: "srv-4", To: "srv-2", Status: "degraded", Direction: "both", Source: domain.SourceLocal},
		{ID: "lnk-4", From: "srv-2", To: "srv-5", Status: "down", Direction: "both", Source: domain.SourceLocal},
		{ID: "lnk-5", From: "srv-1", To: "srv-3", Status: "active", Direction: "from-to", Source: domain.SourceLocal},
	}

	st.Clients = []domain.Client{
		{ID: "CL-8F2A-41C0", Name: "Алексей К.", Status: "active", Plan: "Pro", ExpiresAt: today.AddDate(0, 0, 24).Format("2006-01-02"), TrafficUsed: 184_000_000_000, TrafficLimit: 500_000_000_000, LastActive: now, Source: domain.SourceLocal,
			History: []string{"Аккаунт создан (DEMO)", "Подключение: coreles-exit-ams", "Подключение: coreles-transit-fra"}},
		{ID: "CL-1B77-9DE3", Name: "Мария С.", Status: "active", Plan: "Standard", ExpiresAt: today.AddDate(0, 0, 11).Format("2006-01-02"), TrafficUsed: 96_500_000_000, TrafficLimit: 250_000_000_000, LastActive: now, Source: domain.SourceLocal,
			History: []string{"Аккаунт создан (DEMO)", "Подключение: coreles-edge-msk"}},
		{ID: "CL-53D0-2A18", Name: "Иван П.", Status: "active", Plan: "Business", ExpiresAt: today.AddDate(0, 1, 0).Format("2006-01-02"), TrafficUsed: 410_200_000_000, TrafficLimit: 1_000_000_000_000, LastActive: now, Source: domain.SourceLocal,
			History: []string{"Аккаунт создан (DEMO)", "Тариф изменён: Pro → Business"}},
		{ID: "CL-C4EE-7F52", Name: "Ольга В.", Status: "disabled", Plan: "Free", ExpiresAt: today.AddDate(0, 0, 4).Format("2006-01-02"), TrafficUsed: 12_300_000_000, TrafficLimit: 20_000_000_000, LastActive: time.Now().Add(-3 * time.Hour).Format(time.RFC3339), Source: domain.SourceLocal,
			History: []string{"Аккаунт создан (DEMO)", "Доступ приостановлен вручную"}},
		{ID: "CL-9A01-66B4", Name: "Дмитрий Н.", Status: "expired", Plan: "Standard", ExpiresAt: today.AddDate(0, 0, -6).Format("2006-01-02"), TrafficUsed: 248_900_000_000, TrafficLimit: 250_000_000_000, LastActive: time.Now().Add(-8 * 24 * time.Hour).Format(time.RFC3339), Source: domain.SourceLocal,
			History: []string{"Аккаунт создан (DEMO)", "Срок действия истёк"}},
		{ID: "CL-27F6-0C9D", Name: "Тестовое устройство", Status: "active", Plan: "Free", ExpiresAt: today.AddDate(0, 0, 7).Format("2006-01-02"), TrafficUsed: 4_700_000_000, TrafficLimit: 20_000_000_000, LastActive: now, Source: domain.SourceLocal,
			History: []string{"Аккаунт создан (DEMO)"}},
	}

	st.Protocols = []domain.Protocol{
		{ID: "proto-vless", Name: "VLESS", Version: "1.0 (демо-запись)", Status: "simulated", Compatible: "Mihomo, sing-box, Xray (через адаптер)",
			Description: "Симуляция записи протокола. Реальный движок в Local Mode не запущен.", Engine: "Mihomo (адаптер-заглушка)", Adapter: "mihomo",
			Settings: map[string]string{"flow": "xtls-rprx-vision (demo)", "transport": "tcp", "tls": "demo-profile"}, Source: domain.SourceLocal},
		{ID: "proto-vmess", Name: "VMess", Version: "1.0 (демо-запись)", Status: "simulated", Compatible: "Mihomo, sing-box, Xray (через адаптер)",
			Description: "Симуляция записи протокола. Реальный движок в Local Mode не запущен.", Engine: "Mihomo (адаптер-заглушка)", Adapter: "mihomo",
			Settings: map[string]string{"transport": "ws (demo)", "tls": "demo-profile"}, Source: domain.SourceLocal},
		{ID: "proto-trojan", Name: "Trojan", Version: "1.0 (демо-запись)", Status: "simulated", Compatible: "Mihomo, sing-box (через адаптер)",
			Description: "Симуляция записи протокола. Реальный движок в Local Mode не запущен.", Engine: "Mihomo (адаптер-заглушка)", Adapter: "mihomo",
			Settings: map[string]string{"transport": "tcp", "tls": "demo-profile"}, Source: domain.SourceLocal},
		{ID: "proto-shadowsocks", Name: "Shadowsocks", Version: "1.0 (демо-запись)", Status: "simulated", Compatible: "Mihomo, sing-box (через адаптер)",
			Description: "Симуляция записи протокола. Реальный движок в Local Mode не запущен.", Engine: "Mihomo (адаптер-заглушка)", Adapter: "mihomo",
			Settings: map[string]string{"method": "aes-256-gcm (demo)", "transport": "tcp"}, Source: domain.SourceLocal},
		{ID: "proto-hysteria2", Name: "Hysteria2", Version: "1.0 (демо-запись)", Status: "simulated", Compatible: "Mihomo, sing-box (через адаптер)",
			Description: "Симуляция записи протокола. Реальный движок в Local Mode не запущен.", Engine: "Mihomo (адаптер-заглушка)", Adapter: "mihomo",
			Settings: map[string]string{"transport": "udp (QUIC, demo)"}, Source: domain.SourceLocal},
		{ID: "proto-tuic", Name: "TUIC", Version: "1.0 (демо-запись)", Status: "simulated", Compatible: "Mihomo, sing-box (через адаптер)",
			Description: "Симуляция записи протокола. Реальный движок в Local Mode не запущен.", Engine: "Mihomo (адаптер-заглушка)", Adapter: "mihomo",
			Settings: map[string]string{"transport": "udp (QUIC, demo)"}, Source: domain.SourceLocal},
		{ID: "proto-wireguard", Name: "WireGuard", Version: "1.0 (демо-запись)", Status: "simulated", Compatible: "Mihomo, WireGuard (через адаптер)",
			Description: "Симуляция записи протокола. Реальный движок в Local Mode не запущен.", Engine: "Mihomo (адаптер-заглушка)", Adapter: "mihomo",
			Settings: map[string]string{"transport": "udp", "mtu": "1420 (demo)"}, Source: domain.SourceLocal},
	}

	st.Settings = domain.Settings{Language: "ru", ThemeID: "granite-dark", Notifications: true, Compact: false, UpdatedAt: now}
	st.Geo = geo.Seed()

	// Seed metric history (random walk).
	hist := make([]domain.Metric, 0, 40)
	cpu, ram, conn, in, out := 27.0, 43.0, 132, 42.0, 21.0
	for i := 0; i < 40; i++ {
		cpu = clamp(cpu+jitter(3), 8, 85)
		ram = clamp(ram+jitter(1.8), 25, 80)
		conn += rand.Intn(9) - 4
		if conn < 20 {
			conn = 20
		}
		in = clamp(in+jitter(4), 5, 150)
		out = clamp(out+jitter(3), 3, 110)
		hist = append(hist, domain.Metric{
			Time: time.Now().Add(-time.Duration(40-i) * 2 * time.Second).Format(time.RFC3339),
			CPU:  round1(cpu), RAM: round1(ram), Connections: conn, In: round1(in), Out: round1(out),
		})
	}
	st.History = hist

	st.Events = []domain.Event{
		{ID: "evt-seed-1", Time: now, Category: "system", Level: "info", Message: "Coreles Core запущен в Local Mode (демонстрация, без реальных подключений)", Source: domain.SourceLocal},
		{ID: "evt-seed-2", Time: now, Category: "servers", Level: "info", Message: "Загружены 5 демонстрационных узлов (DEMO)", Source: domain.SourceLocal},
		{ID: "evt-seed-3", Time: now, Category: "servers", Level: "warn", Message: "Узел coreles-edge-spb в состоянии degraded (симуляция)", Source: domain.SourceLocal},
		{ID: "evt-seed-4", Time: now, Category: "servers", Level: "error", Message: "Узел coreles-exit-hel недоступен: нет ответа агента (симуляция)", Source: domain.SourceLocal},
		{ID: "evt-seed-5", Time: now, Category: "protocols", Level: "info", Message: "Адаптер Mihomo не подключён: протоколы в режиме симуляции", Source: domain.SourceLocal},
		{ID: "evt-seed-6", Time: now, Category: "clients", Level: "info", Message: "Загружены тестовые аккаунты клиентов (DEMO)", Source: domain.SourceLocal},
		{ID: "evt-seed-7", Time: now, Category: "settings", Level: "info", Message: "Настройки по умолчанию: тема «Тёмный гранит», язык RU", Source: domain.SourceLocal},
	}
}
