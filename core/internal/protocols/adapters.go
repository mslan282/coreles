// Package protocols defines the adapter boundary to real network engines.
// Local Mode registers only stubs: no real engine is started or contacted.
package protocols

import (
	"embed"
	"errors"
	"strings"
)

// ErrNotAvailable is returned by local stub adapters.
var ErrNotAvailable = errors.New("адаптер не подключён в Local Mode (симуляция)")

// Config is an engine-agnostic configuration document.
type Config struct {
	Name string         `json:"name"`
	Raw  map[string]any `json:"raw"`
}

// EngineAdapter describes integration with an existing network engine (e.g. Mihomo).
// A real implementation would translate Config into the engine's native config.
type EngineAdapter interface {
	Name() string
	Version() string
	Capabilities() []string
	Status() string // simulated | ready | error
	Apply(cfg Config) error
}

// MihomoAdapter is a LOCAL STUB. It advertises the engine and its capabilities,
// but Apply never touches a network or process.
type MihomoAdapter struct{}

func (MihomoAdapter) Name() string    { return "Mihomo" }
func (MihomoAdapter) Version() string { return "adapter-stub 0.1 (local)" }
func (MihomoAdapter) Capabilities() []string {
	return []string{"vless", "vmess", "trojan", "shadowsocks", "hysteria2", "tuic", "wireguard"}
}
func (MihomoAdapter) Status() string         { return "simulated" }
func (MihomoAdapter) Apply(cfg Config) error { return ErrNotAvailable }

// Registry lists all available engine adapters.
func Registry() []EngineAdapter {
	return []EngineAdapter{MihomoAdapter{}}
}

// StubProtocols lists protocol keys (also template file names) that have a config stub.
var StubProtocols = []string{"vless", "vmess", "trojan", "shadowsocks", "hysteria2", "tuic", "wireguard"}

// StubTemplate is one demo configuration template for a real protocol.
type StubTemplate struct {
	Key     string `json:"key"`
	Title   string `json:"title"`
	File    string `json:"file"`
	Content string `json:"content"`
}

//go:embed templates/*.yaml
var stubFS embed.FS

// StubConfig returns the embedded demo config stub for a protocol id ("proto-vless")
// or key ("vless"). The stub is a placeholder template only: it is never applied.
func StubConfig(id string) (string, bool) {
	key := strings.ToLower(strings.TrimSpace(id))
	key = strings.TrimPrefix(key, "proto-")
	if key == "" || strings.ContainsAny(key, "/\\. ") {
		return "", false
	}
	b, err := stubFS.ReadFile("templates/" + key + ".yaml")
	if err != nil {
		return "", false
	}
	return string(b), true
}

// Stubs returns all embedded protocol stubs in a stable order.
func Stubs() []StubTemplate {
	titles := map[string]string{
		"vless":       "VLESS",
		"vmess":       "VMess",
		"trojan":      "Trojan",
		"shadowsocks": "Shadowsocks",
		"hysteria2":   "Hysteria2",
		"tuic":        "TUIC",
		"wireguard":   "WireGuard",
	}
	out := make([]StubTemplate, 0, len(StubProtocols))
	for _, key := range StubProtocols {
		content, ok := StubConfig(key)
		if !ok {
			continue
		}
		out = append(out, StubTemplate{
			Key:     key,
			Title:   titles[key],
			File:    key + ".yaml",
			Content: content,
		})
	}
	return out
}
