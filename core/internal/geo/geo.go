package geo

import (
	"strings"
	"time"

	"coreles/internal/domain"
)

func now() string { return time.Now().Format(time.RFC3339) }

// Base is a strictly local demo geo base. It is NOT a real reachability check.
var Base = []domain.GeoEntry{
	{Domain: "yandex.ru", Service: "Яндекс", Status: "open", Note: "Демо-геобаза: открывается в РФ", Source: domain.SourceLocal},
	{Domain: "vk.com", Service: "VK", Status: "open", Note: "Демо-геобаза: открывается в РФ", Source: domain.SourceLocal},
	{Domain: "ok.ru", Service: "Одноклассники", Status: "open", Note: "Демо-геобаза: открывается в РФ", Source: domain.SourceLocal},
	{Domain: "wikipedia.org", Service: "Wikipedia", Status: "open", Note: "Демо-геобаза: открывается в РФ", Source: domain.SourceLocal},
	{Domain: "gosuslugi.ru", Service: "Госуслуги", Status: "open", Note: "Демо-геобаза: открывается в РФ", Source: domain.SourceLocal},
	{Domain: "sberbank.ru", Service: "Сбербанк", Status: "open", Note: "Демо-геобаза: открывается в РФ", Source: domain.SourceLocal},
	{Domain: "telegram.org", Service: "Telegram", Status: "restricted", Note: "Демо-геобаза: ограничения в РФ", Source: domain.SourceLocal},
	{Domain: "github.com", Service: "GitHub", Status: "restricted", Note: "Демо-геобаза: нестабильный доступ в РФ", Source: domain.SourceLocal},
	{Domain: "youtube.com", Service: "YouTube", Status: "blocked", Note: "Демо-геобаза: замедление/блокировка в РФ", Source: domain.SourceLocal},
	{Domain: "discord.com", Service: "Discord", Status: "blocked", Note: "Демо-геобаза: заблокирован в РФ", Source: domain.SourceLocal},
	{Domain: "instagram.com", Service: "Instagram", Status: "blocked", Note: "Демо-геобаза: заблокирован в РФ", Source: domain.SourceLocal},
	{Domain: "rutracker.org", Service: "RuTracker", Status: "blocked", Note: "Демо-геобаза: заблокирован в РФ", Source: domain.SourceLocal},
	{Domain: "speedtest.net", Service: "Speedtest", Status: "open", Note: "Демо-геобаза: открывается в РФ", Source: domain.SourceLocal},
}

func Seed() []domain.GeoEntry {
	out := make([]domain.GeoEntry, len(Base))
	copy(out, Base)
	ts := now()
	for i := range out {
		out[i].CheckedAt = ts
	}
	return out
}

func normalize(input string) string {
	d := strings.ToLower(strings.TrimSpace(input))
	d = strings.TrimPrefix(d, "https://")
	d = strings.TrimPrefix(d, "http://")
	d = strings.TrimPrefix(d, "www.")
	if i := strings.IndexAny(d, "/:?# "); i >= 0 {
		d = d[:i]
	}
	return d
}

func StatusLabel(status string) string {
	switch status {
	case "open":
		return "открывается"
	case "restricted":
		return "ограничен"
	case "blocked":
		return "заблокирован"
	default:
		return "нет данных"
	}
}

// Check looks a domain up in the local demo geo base (offline, no network).
func Check(input string) domain.GeoEntry {
	d := normalize(input)
	for _, e := range Base {
		if d != "" && (e.Domain == d || strings.HasSuffix(d, "."+e.Domain)) {
			c := e
			c.CheckedAt = now()
			return c
		}
	}
	return domain.GeoEntry{
		Domain:    d,
		Service:   "-",
		Status:    "unknown",
		Note:      "Нет записи в локальной демо-геобазе (офлайн-проверка, не реальный тест доступности)",
		CheckedAt: now(),
		Source:    domain.SourceLocal,
	}
}
