package domain

import (
	"math/rand"
	"strconv"
	"time"
)

// SourceLocal marks every record produced by Local Mode (demo/simulated data).
const SourceLocal = "local"

func Now() string { return time.Now().Format(time.RFC3339) }

func ID(prefix string) string {
	return prefix + "-" + strconv.FormatInt(time.Now().UnixNano(), 36) + "-" + strconv.Itoa(rand.Intn(900)+100)
}

type Server struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	IP         string  `json:"ip"`
	Domain     string  `json:"domain"`
	Country    string  `json:"country"`
	Role       string  `json:"role"`   // ENTRY | TRANSIT | EXIT
	Status     string  `json:"status"` // online | degraded | offline
	CPU        float64 `json:"cpu"`
	RAM        float64 `json:"ram"`
	Uptime     int64   `json:"uptime"`
	TrafficIn  int64   `json:"trafficIn"`
	TrafficOut int64   `json:"trafficOut"`
	Agent      string  `json:"agent"`
	LastSeen   string  `json:"lastSeen"`
	Source     string  `json:"source"`
	X          float64 `json:"x"`
	Y          float64 `json:"y"`
}

type Link struct {
	ID        string `json:"id"`
	From      string `json:"from"`
	To        string `json:"to"`
	Status    string `json:"status"`    // active | degraded | down
	Direction string `json:"direction"` // both | from-to
	Source    string `json:"source"`
}

type Client struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Status       string   `json:"status"` // active | disabled | expired
	Plan         string   `json:"plan"`
	ExpiresAt    string   `json:"expiresAt"`
	TrafficUsed  int64    `json:"trafficUsed"`
	TrafficLimit int64    `json:"trafficLimit"`
	LastActive   string   `json:"lastActive"`
	History      []string `json:"history"`
	Source       string   `json:"source"`
}

type Protocol struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Version     string            `json:"version"`
	Status      string            `json:"status"` // simulated | disabled
	Compatible  string            `json:"compatible"`
	Description string            `json:"description"`
	Engine      string            `json:"engine"`
	Adapter     string            `json:"adapter"`
	Settings    map[string]string `json:"settings"`
	Source      string            `json:"source"`
}

type Event struct {
	ID       string `json:"id"`
	Time     string `json:"time"`
	Category string `json:"category"` // system | servers | clients | protocols | errors | warnings | settings
	Level    string `json:"level"`    // info | warn | error
	Message  string `json:"message"`
	Source   string `json:"source"`
}

type Metric struct {
	Time        string  `json:"time"`
	CPU         float64 `json:"cpu"`
	RAM         float64 `json:"ram"`
	Connections int     `json:"connections"`
	In          float64 `json:"in"`
	Out         float64 `json:"out"`
}

type ThemeVars struct {
	BG      string `json:"bg"`
	Card    string `json:"card"`
	Sidebar string `json:"sidebar"`
	Text    string `json:"text"`
	Dim     string `json:"dim"`
	Primary string `json:"primary"`
	Accent  string `json:"accent"`
	Border  string `json:"border"`
	Radius  string `json:"radius"`
	Opacity string `json:"opacity"`
}

type Theme struct {
	ID      string    `json:"id"`
	Name    string    `json:"name"`
	BuiltIn bool      `json:"builtIn"`
	Vars    ThemeVars `json:"vars"`
}

type Settings struct {
	Language      string `json:"language"`
	ThemeID       string `json:"themeId"`
	Notifications bool   `json:"notifications"`
	Compact       bool   `json:"compact"`
	UpdatedAt     string `json:"updatedAt,omitempty"`
}

type GeoEntry struct {
	Domain    string `json:"domain"`
	Service   string `json:"service"`
	Status    string `json:"status"` // open | restricted | blocked | unknown
	Note      string `json:"note"`
	CheckedAt string `json:"checkedAt"`
	Source    string `json:"source"`
}

type Component struct {
	Name   string `json:"name"`
	Status string `json:"status"` // ok | simulated | down
	Info   string `json:"info"`
}

type SystemStatus struct {
	State         string      `json:"state"` // operational | degraded
	Mode          string      `json:"mode"`
	Demo          bool        `json:"demo"`
	Source        string      `json:"source"`
	Servers       int         `json:"servers"`
	OnlineServers int         `json:"onlineServers"`
	Clients       int         `json:"clients"`
	ActiveClients int         `json:"activeClients"`
	Connections   int         `json:"connections"`
	CPU           float64     `json:"cpu"`
	RAM           float64     `json:"ram"`
	NetIn         float64     `json:"netIn"`
	NetOut        float64     `json:"netOut"`
	Components    []Component `json:"components"`
	UpdatedAt     string      `json:"updatedAt"`
}

// BuiltinThemes returns the seven bundled themes. "system" is resolved on the
// client according to prefers-color-scheme.
func BuiltinThemes() []Theme {
	return []Theme{
		{ID: "light", Name: "Светлая", BuiltIn: true, Vars: ThemeVars{
			BG: "#f2f4f8", Card: "#ffffff", Sidebar: "#e8ecf3", Text: "#182230", Dim: "#5b6778",
			Primary: "#2563eb", Accent: "#0ea5e9", Border: "#d5dce8", Radius: "10px", Opacity: "1"}},
		{ID: "black", Name: "Чёрная", BuiltIn: true, Vars: ThemeVars{
			BG: "#000000", Card: "#0b0b0d", Sidebar: "#060607", Text: "#f2f2f3", Dim: "#8c8c94",
			Primary: "#3b82f6", Accent: "#22d3ee", Border: "#1e1e23", Radius: "8px", Opacity: "1"}},
		{ID: "granite-dark", Name: "Тёмный гранит", BuiltIn: true, Vars: ThemeVars{
			BG: "#16181c", Card: "#1f2227", Sidebar: "#101215", Text: "#eceef1", Dim: "#989ea9",
			Primary: "#6ea8fe", Accent: "#7dd3fc", Border: "#2e323a", Radius: "10px", Opacity: "0.97"}},
		{ID: "granite-light", Name: "Светлый гранит", BuiltIn: true, Vars: ThemeVars{
			BG: "#e8e6e1", Card: "#f8f7f5", Sidebar: "#dad8d2", Text: "#292825", Dim: "#6b6861",
			Primary: "#5b7f7e", Accent: "#b07a3f", Border: "#c7c4bc", Radius: "10px", Opacity: "1"}},
		{ID: "brown", Name: "Коричневая", BuiltIn: true, Vars: ThemeVars{
			BG: "#1c1511", Card: "#291f19", Sidebar: "#140f0c", Text: "#f1e7da", Dim: "#a99784",
			Primary: "#cb8d4e", Accent: "#e0a96d", Border: "#3c2e24", Radius: "12px", Opacity: "0.98"}},
		{ID: "navy", Name: "Тёмно-синяя", BuiltIn: true, Vars: ThemeVars{
			BG: "#0a1322", Card: "#111f37", Sidebar: "#070f1c", Text: "#e5eefc", Dim: "#8aa0c1",
			Primary: "#4d8dff", Accent: "#38bdf8", Border: "#1d3155", Radius: "10px", Opacity: "0.97"}},
		{ID: "system", Name: "Системная", BuiltIn: true, Vars: ThemeVars{
			BG: "#16181c", Card: "#1f2227", Sidebar: "#101215", Text: "#eceef1", Dim: "#989ea9",
			Primary: "#6ea8fe", Accent: "#7dd3fc", Border: "#2e323a", Radius: "10px", Opacity: "0.97"}},
	}
}

// SystemLightVars is used by the client as the light half of the "system" theme.
func SystemLightVars() ThemeVars {
	return BuiltinThemes()[0].Vars
}
