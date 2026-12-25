package api

import (
	"encoding/json"
	"fmt"
	"math"
	"math/rand"
	"net/http"
	"strings"
	"time"

	"github.com/gorilla/websocket"

	"coreles/internal/domain"
	"coreles/internal/events"
	"coreles/internal/geo"
	"coreles/internal/protocols"
	"coreles/internal/store"
)

// API exposes Coreles Core over REST + WebSocket. The panel never touches the
// store or simulator directly: everything goes through these endpoints.
type API struct {
	st       *store.Store
	bus      *events.Bus
	upgrader websocket.Upgrader
}

func New(st *store.Store, bus *events.Bus) *API {
	return &API{
		st:  st,
		bus: bus,
		upgrader: websocket.Upgrader{
			CheckOrigin: func(r *http.Request) bool { return true },
		},
	}
}

// CORS allows the Vite dev server (another origin) to call the API.
func CORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *API) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/health", a.health)
	mux.HandleFunc("GET /api/v1/system/status", a.systemStatus)
	mux.HandleFunc("GET /api/v1/system/history", a.systemHistory)

	mux.HandleFunc("GET /api/v1/servers", a.listServers)
	mux.HandleFunc("POST /api/v1/servers", a.createServer)
	mux.HandleFunc("POST /api/v1/servers/demo", a.demoServer)
	mux.HandleFunc("PATCH /api/v1/servers/{id}", a.patchServer)
	mux.HandleFunc("DELETE /api/v1/servers/{id}", a.deleteServer)

	mux.HandleFunc("GET /api/v1/topology", a.topology)
	mux.HandleFunc("POST /api/v1/topology/links", a.createLink)
	mux.HandleFunc("PATCH /api/v1/topology/links/{id}", a.patchLink)
	mux.HandleFunc("DELETE /api/v1/topology/links/{id}", a.deleteLink)

	mux.HandleFunc("GET /api/v1/protocols", a.listProtocols)
	mux.HandleFunc("GET /api/v1/protocols/stubs", a.listProtocolStubs)
	mux.HandleFunc("GET /api/v1/protocols/{id}/stub", a.protocolStub)
	mux.HandleFunc("PATCH /api/v1/protocols/{id}", a.patchProtocol)

	mux.HandleFunc("GET /api/v1/events", a.listEvents)

	mux.HandleFunc("GET /api/v1/clients", a.listClients)
	mux.HandleFunc("POST /api/v1/clients", a.createClient)
	mux.HandleFunc("PATCH /api/v1/clients/{id}", a.patchClient)
	mux.HandleFunc("DELETE /api/v1/clients/{id}", a.deleteClient)

	mux.HandleFunc("GET /api/v1/settings", a.getSettings)
	mux.HandleFunc("PUT /api/v1/settings", a.putSettings)

	mux.HandleFunc("GET /api/v1/themes", a.listThemes)
	mux.HandleFunc("POST /api/v1/themes", a.createTheme)
	mux.HandleFunc("PATCH /api/v1/themes/{id}", a.patchTheme)
	mux.HandleFunc("DELETE /api/v1/themes/{id}", a.deleteTheme)

	mux.HandleFunc("GET /api/v1/terminal/geo", a.geoList)
	mux.HandleFunc("POST /api/v1/terminal/geo/check", a.geoCheck)
	mux.HandleFunc("GET /api/v1/terminal/logs", a.terminalLogs)

	mux.HandleFunc("GET /api/v1/ws", a.ws)
}

// ---------- helpers ----------

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func decode(r *http.Request, v any) error {
	defer r.Body.Close()
	return json.NewDecoder(r.Body).Decode(v)
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

func clampF(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

const hexDigits = "0123456789abcdef"

func randHex(n int) string {
	b := make([]byte, n)
	for i := range b {
		b[i] = hexDigits[rand.Intn(len(hexDigits))]
	}
	return string(b)
}

func randIP() string {
	return fmt.Sprintf("%d.%d.%d.%d", 5+rand.Intn(215), rand.Intn(256), rand.Intn(256), 1+rand.Intn(253))
}

var countries = []string{"RU", "DE", "NL", "FI", "TR", "KZ", "FR", "SE", "PL", "GB", "US", "AE", "AM", "RS"}

func randCountry() string { return countries[rand.Intn(len(countries))] }

func randRole() string {
	roles := []string{"ENTRY", "TRANSIT", "EXIT", "ENTRY", "EXIT"}
	return roles[rand.Intn(len(roles))]
}

func normalizeRole(s string) string {
	switch strings.ToUpper(strings.TrimSpace(s)) {
	case "ENTRY":
		return "ENTRY"
	case "TRANSIT":
		return "TRANSIT"
	case "EXIT":
		return "EXIT"
	}
	return "EXIT"
}

func normalizeStatus(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "online":
		return "online"
	case "degraded":
		return "degraded"
	case "offline":
		return "offline"
	}
	return "online"
}

func normalizePlan(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "free":
		return "Free"
	case "standard":
		return "Standard"
	case "pro":
		return "Pro"
	case "business":
		return "Business"
	}
	return "Standard"
}

func normalizeClientStatus(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "active":
		return "active"
	case "disabled":
		return "disabled"
	case "expired":
		return "expired"
	}
	return "active"
}

func addEvent(st *store.State, cat, level, msg string) domain.Event {
	ev := domain.Event{ID: domain.ID("evt"), Time: domain.Now(), Category: cat, Level: level, Message: msg, Source: domain.SourceLocal}
	st.Events = append(st.Events, ev)
	if len(st.Events) > 300 {
		st.Events = st.Events[len(st.Events)-300:]
	}
	return ev
}

func copySlice[T any](in []T) []T {
	out := make([]T, len(in))
	copy(out, in)
	return out
}

// ---------- system ----------

func (a *API) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "ok", "service": "coreles-core", "mode": "local", "demo": true, "source": domain.SourceLocal, "time": domain.Now(),
	})
}

func (a *API) systemStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.st.Status())
}

func (a *API) systemHistory(w http.ResponseWriter, r *http.Request) {
	out := []domain.Metric{}
	a.st.Read(func(st *store.State) { out = copySlice(st.History) })
	writeJSON(w, http.StatusOK, out)
}

// ---------- servers ----------

type serverInput struct {
	Name    string `json:"name"`
	IP      string `json:"ip"`
	Domain  string `json:"domain"`
	Country string `json:"country"`
	Role    string `json:"role"`
	Status  string `json:"status"`
}

func buildServer(in serverInput) domain.Server {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = "node-" + randHex(4)
	}
	ip := strings.TrimSpace(in.IP)
	if ip == "" {
		ip = randIP()
	}
	dom := strings.TrimSpace(in.Domain)
	if dom == "" {
		dom = "node-" + randHex(4) + ".coreles.local"
	}
	country := strings.ToUpper(strings.TrimSpace(in.Country))
	if country == "" {
		country = randCountry()
	}
	status := normalizeStatus(in.Status)
	cpu, ram := 0.0, 0.0
	agent := "coreles-agent/0.1 (DEMO, нет связи)"
	if status != "offline" {
		cpu = round1(12 + rand.Float64()*44)
		ram = round1(26 + rand.Float64()*34)
		agent = "coreles-agent/0.1 (DEMO)"
	}
	return domain.Server{
		ID: domain.ID("srv"), Name: name, IP: ip, Domain: dom, Country: country,
		Role: normalizeRole(in.Role), Status: status, CPU: cpu, RAM: ram,
		Uptime: int64(rand.Intn(300000)), TrafficIn: int64(rand.Intn(90000)) * 1024 * 1024,
		TrafficOut: int64(rand.Intn(50000)) * 1024 * 1024, Agent: agent, LastSeen: domain.Now(),
		Source: domain.SourceLocal, X: float64(80 + rand.Intn(720)), Y: float64(70 + rand.Intn(380)),
	}
}

func (a *API) listServers(w http.ResponseWriter, r *http.Request) {
	out := []domain.Server{}
	a.st.Read(func(st *store.State) { out = copySlice(st.Servers) })
	writeJSON(w, http.StatusOK, out)
}

func (a *API) createServer(w http.ResponseWriter, r *http.Request) {
	var in serverInput
	if err := decode(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	srv := buildServer(in)
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		st.Servers = append(st.Servers, srv)
		ev = addEvent(st, "servers", "info", fmt.Sprintf("Сервер «%s» добавлен (IP %s, домен %s) — Local Mode, DEMO", srv.Name, srv.IP, srv.Domain))
	})
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusCreated, srv)
}

func (a *API) demoServer(w http.ResponseWriter, r *http.Request) {
	srv := buildServer(serverInput{Role: randRole(), Country: randCountry(), Status: func() string {
		if rand.Intn(6) == 0 {
			return "degraded"
		}
		return "online"
	}()})
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		st.Servers = append(st.Servers, srv)
		ev = addEvent(st, "servers", "info", fmt.Sprintf("Сгенерирован демо-сервер «%s» (%s, %s, %s) — DEMO", srv.Name, srv.Country, srv.Role, srv.IP))
	})
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusCreated, srv)
}

type serverPatch struct {
	Name    *string  `json:"name"`
	IP      *string  `json:"ip"`
	Domain  *string  `json:"domain"`
	Country *string  `json:"country"`
	Role    *string  `json:"role"`
	Status  *string  `json:"status"`
	X       *float64 `json:"x"`
	Y       *float64 `json:"y"`
}

func (a *API) patchServer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var p serverPatch
	if err := decode(r, &p); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	var out domain.Server
	var ev *domain.Event
	coordsOnly := p.X != nil || p.Y != nil
	if p.Name == nil && p.IP == nil && p.Domain == nil && p.Country == nil && p.Role == nil && p.Status == nil {
		coordsOnly = true
	}
	found := false
	a.st.Update(func(st *store.State) {
		for i := range st.Servers {
			if st.Servers[i].ID != id {
				continue
			}
			found = true
			srv := &st.Servers[i]
			if p.Name != nil && strings.TrimSpace(*p.Name) != "" {
				srv.Name = strings.TrimSpace(*p.Name)
			}
			if p.IP != nil && strings.TrimSpace(*p.IP) != "" {
				srv.IP = strings.TrimSpace(*p.IP)
			}
			if p.Domain != nil {
				srv.Domain = strings.TrimSpace(*p.Domain)
			}
			if p.Country != nil && strings.TrimSpace(*p.Country) != "" {
				srv.Country = strings.ToUpper(strings.TrimSpace(*p.Country))
			}
			if p.Role != nil {
				srv.Role = normalizeRole(*p.Role)
			}
			if p.X != nil {
				srv.X = clampF(*p.X, 30, 870)
			}
			if p.Y != nil {
				srv.Y = clampF(*p.Y, 30, 530)
			}
			if p.Status != nil {
				ns := normalizeStatus(*p.Status)
				if ns != srv.Status {
					if ns == "offline" {
						srv.CPU, srv.RAM = 0, 0
						srv.Agent = "coreles-agent/0.1 (DEMO, нет связи)"
					}
					if srv.Status == "offline" && ns != "offline" {
						srv.CPU, srv.RAM, srv.Uptime = 22, 36, 2
						srv.Agent = "coreles-agent/0.1 (DEMO)"
						srv.LastSeen = domain.Now()
					}
					srv.Status = ns
				}
			}
			if !coordsOnly {
				level := "info"
				if srv.Status != "online" {
					level = "warn"
				}
				e := addEvent(st, "servers", level, fmt.Sprintf("Сервер «%s» обновлён: IP %s, домен %s, роль %s, статус %s (Local Mode, DEMO)", srv.Name, srv.IP, srv.Domain, srv.Role, srv.Status))
				ev = &e
			}
			out = *srv
			break
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "сервер не найден")
		return
	}
	if ev != nil {
		a.bus.Publish("event", *ev)
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteServer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var ev domain.Event
	found := false
	a.st.Update(func(st *store.State) {
		kept := make([]domain.Server, 0, len(st.Servers))
		name := ""
		for _, srv := range st.Servers {
			if srv.ID == id {
				found = true
				name = srv.Name
				continue
			}
			kept = append(kept, srv)
		}
		if !found {
			return
		}
		st.Servers = kept
		links := make([]domain.Link, 0, len(st.Links))
		for _, l := range st.Links {
			if l.From == id || l.To == id {
				continue
			}
			links = append(links, l)
		}
		st.Links = links
		ev = addEvent(st, "servers", "info", fmt.Sprintf("Сервер «%s» и его связи удалены (Local Mode, DEMO)", name))
	})
	if !found {
		writeErr(w, http.StatusNotFound, "сервер не найден")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ---------- topology ----------

func (a *API) topology(w http.ResponseWriter, r *http.Request) {
	var nodes []domain.Server
	links := []domain.Link{}
	a.st.Read(func(st *store.State) {
		nodes = copySlice(st.Servers)
		links = copySlice(st.Links)
	})
	if nodes == nil {
		nodes = []domain.Server{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"nodes": nodes, "links": links, "demo": true, "source": domain.SourceLocal})
}

func (a *API) createLink(w http.ResponseWriter, r *http.Request) {
	var in struct {
		From string `json:"from"`
		To   string `json:"to"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	if in.From == "" || in.To == "" || in.From == in.To {
		writeErr(w, http.StatusBadRequest, "укажите два разных узла")
		return
	}
	var link domain.Link
	var ev domain.Event
	errMsg := ""
	a.st.Update(func(st *store.State) {
		hasFrom, hasTo := false, false
		names := map[string]string{}
		for _, s := range st.Servers {
			names[s.ID] = s.Name
			if s.ID == in.From {
				hasFrom = true
			}
			if s.ID == in.To {
				hasTo = true
			}
		}
		if !hasFrom || !hasTo {
			errMsg = "узел не найден"
			return
		}
		for _, l := range st.Links {
			if (l.From == in.From && l.To == in.To) || (l.From == in.To && l.To == in.From) {
				errMsg = "связь между этими узлами уже существует"
				return
			}
		}
		link = domain.Link{ID: domain.ID("lnk"), From: in.From, To: in.To, Status: "active", Direction: "both", Source: domain.SourceLocal}
		st.Links = append(st.Links, link)
		ev = addEvent(st, "servers", "info", fmt.Sprintf("Создана симулированная связь %s → %s (Local Mode, DEMO)", names[in.From], names[in.To]))
	})
	if errMsg != "" {
		writeErr(w, http.StatusBadRequest, errMsg)
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusCreated, link)
}

func (a *API) patchLink(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var p struct {
		Status    *string `json:"status"`
		Direction *string `json:"direction"`
	}
	if err := decode(r, &p); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	var out domain.Link
	var ev domain.Event
	found := false
	a.st.Update(func(st *store.State) {
		for i := range st.Links {
			if st.Links[i].ID != id {
				continue
			}
			found = true
			l := &st.Links[i]
			if p.Status != nil {
				s := strings.ToLower(strings.TrimSpace(*p.Status))
				if s == "active" || s == "degraded" || s == "down" {
					l.Status = s
				}
			}
			if p.Direction != nil {
				d := strings.ToLower(strings.TrimSpace(*p.Direction))
				if d == "both" || d == "from-to" {
					l.Direction = d
				}
			}
			level := "info"
			if l.Status != "active" {
				level = "warn"
			}
			ev = addEvent(st, "servers", level, fmt.Sprintf("Связь %s изменена: статус %s, направление %s (симуляция)", l.ID, l.Status, l.Direction))
			out = *l
			break
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "связь не найдена")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteLink(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	found := false
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		kept := make([]domain.Link, 0, len(st.Links))
		for _, l := range st.Links {
			if l.ID == id {
				found = true
				continue
			}
			kept = append(kept, l)
		}
		if found {
			st.Links = kept
			ev = addEvent(st, "servers", "info", fmt.Sprintf("Связь %s удалена (Local Mode, DEMO)", id))
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "связь не найдена")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ---------- protocols ----------

func (a *API) listProtocols(w http.ResponseWriter, r *http.Request) {
	out := []domain.Protocol{}
	a.st.Read(func(st *store.State) { out = copySlice(st.Protocols) })
	writeJSON(w, http.StatusOK, out)
}

// listProtocolStubs returns the demo configuration templates (stubs) for all real protocols.
// They are never applied to an engine: MihomoAdapter.Apply always returns ErrNotAvailable.
func (a *API) listProtocolStubs(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"items":   protocols.Stubs(),
		"applied": false,
		"demo":    true,
		"source":  "local",
		"note":    "Заготовки конфигураций (STUB / DEMO): движок не запущен, ничего не применяется.",
	})
}

// protocolStub returns the config stub for one protocol record, e.g. GET /protocols/proto-vless/stub.
func (a *API) protocolStub(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var pr domain.Protocol
	found := false
	a.st.Read(func(st *store.State) {
		for _, p := range st.Protocols {
			if p.ID == id {
				pr = p
				found = true
				break
			}
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "протокол не найден")
		return
	}
	stub, ok := protocols.StubConfig(id)
	if !ok {
		writeErr(w, http.StatusNotFound, "заготовка для протокола не найдена")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id":      pr.ID,
		"name":    pr.Name,
		"engine":  pr.Engine,
		"adapter": pr.Adapter,
		"stub":    stub,
		"file":    strings.TrimPrefix(id, "proto-") + ".yaml",
		"applied": false,
		"demo":    true,
		"source":  "local",
		"note":    "Заготовка конфигурации (STUB / DEMO). Движок не запущен, Apply() адаптера возвращает ошибку; это не рабочая конфигурация.",
	})
}

func (a *API) patchProtocol(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var p struct {
		Status      *string           `json:"status"`
		Description *string           `json:"description"`
		Version     *string           `json:"version"`
		Settings    map[string]string `json:"settings"`
	}
	if err := decode(r, &p); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	var out domain.Protocol
	var ev domain.Event
	found := false
	a.st.Update(func(st *store.State) {
		for i := range st.Protocols {
			if st.Protocols[i].ID != id {
				continue
			}
			found = true
			pr := &st.Protocols[i]
			if p.Status != nil {
				s := strings.ToLower(strings.TrimSpace(*p.Status))
				if s == "simulated" || s == "disabled" {
					pr.Status = s
				}
			}
			if p.Description != nil {
				pr.Description = *p.Description
			}
			if p.Version != nil && strings.TrimSpace(*p.Version) != "" {
				pr.Version = strings.TrimSpace(*p.Version)
			}
			if p.Settings != nil {
				pr.Settings = p.Settings
			}
			ev = addEvent(st, "protocols", "info", fmt.Sprintf("Протокол %s обновлён: статус %s (запись симуляции, движок не запущен)", pr.Name, pr.Status))
			out = *pr
			break
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "протокол не найден")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, out)
}

// ---------- clients ----------

func genAccountID() string {
	return fmt.Sprintf("CL-%04X-%04X", rand.Intn(0x10000), rand.Intn(0x10000))
}

func (a *API) listClients(w http.ResponseWriter, r *http.Request) {
	out := []domain.Client{}
	a.st.Read(func(st *store.State) { out = copySlice(st.Clients) })
	writeJSON(w, http.StatusOK, out)
}

func (a *API) createClient(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name         string `json:"name"`
		Plan         string `json:"plan"`
		Status       string `json:"status"`
		ExpiresAt    string `json:"expiresAt"`
		TrafficLimit int64  `json:"trafficLimit"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = "user-" + randHex(4)
	}
	exp := strings.TrimSpace(in.ExpiresAt)
	if _, err := time.Parse("2006-01-02", exp); err != nil {
		exp = time.Now().AddDate(0, 0, 30).Format("2006-01-02")
	}
	limit := in.TrafficLimit
	if limit <= 0 {
		limit = 250 * 1024 * 1024 * 1024
	}
	cl := domain.Client{
		ID: genAccountID(), Name: name, Status: normalizeClientStatus(in.Status), Plan: normalizePlan(in.Plan),
		ExpiresAt: exp, TrafficUsed: 0, TrafficLimit: limit, LastActive: domain.Now(),
		History: []string{"Аккаунт создан в Local Mode (DEMO)"}, Source: domain.SourceLocal,
	}
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		st.Clients = append(st.Clients, cl)
		ev = addEvent(st, "clients", "info", fmt.Sprintf("Тестовый клиент «%s» (%s) создан, тариф %s (DEMO)", cl.Name, cl.ID, cl.Plan))
	})
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusCreated, cl)
}

func (a *API) patchClient(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var p struct {
		Name         *string `json:"name"`
		Status       *string `json:"status"`
		Plan         *string `json:"plan"`
		ExpiresAt    *string `json:"expiresAt"`
		TrafficLimit *int64  `json:"trafficLimit"`
	}
	if err := decode(r, &p); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	var out domain.Client
	var ev domain.Event
	found := false
	a.st.Update(func(st *store.State) {
		for i := range st.Clients {
			if st.Clients[i].ID != id {
				continue
			}
			found = true
			c := &st.Clients[i]
			if p.Name != nil && strings.TrimSpace(*p.Name) != "" {
				c.Name = strings.TrimSpace(*p.Name)
			}
			if p.Status != nil {
				ns := normalizeClientStatus(*p.Status)
				if ns != c.Status {
					c.History = append(c.History, fmt.Sprintf("Статус изменён: %s → %s (DEMO)", c.Status, ns))
					c.Status = ns
				}
			}
			if p.Plan != nil {
				np := normalizePlan(*p.Plan)
				if np != c.Plan {
					c.History = append(c.History, fmt.Sprintf("Тариф изменён: %s → %s (DEMO)", c.Plan, np))
					c.Plan = np
				}
			}
			if p.ExpiresAt != nil {
				if _, err := time.Parse("2006-01-02", *p.ExpiresAt); err == nil {
					c.ExpiresAt = *p.ExpiresAt
				}
			}
			if p.TrafficLimit != nil && *p.TrafficLimit > 0 {
				c.TrafficLimit = *p.TrafficLimit
			}
			ev = addEvent(st, "clients", "info", fmt.Sprintf("Клиент «%s» (%s) изменён: статус %s, тариф %s (DEMO)", c.Name, c.ID, c.Status, c.Plan))
			out = *c
			break
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "клиент не найден")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteClient(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	found := false
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		kept := make([]domain.Client, 0, len(st.Clients))
		name := ""
		for _, c := range st.Clients {
			if c.ID == id {
				found = true
				name = c.Name
				continue
			}
			kept = append(kept, c)
		}
		if found {
			st.Clients = kept
			ev = addEvent(st, "clients", "info", fmt.Sprintf("Тестовый клиент «%s» (%s) удалён (DEMO)", name, id))
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "клиент не найден")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ---------- events / logs ----------

func filterEvents(st *store.State, category, level, q string) []domain.Event {
	out := make([]domain.Event, 0, len(st.Events))
	ql := strings.ToLower(strings.TrimSpace(q))
	for i := len(st.Events) - 1; i >= 0; i-- {
		e := st.Events[i]
		if category != "" && category != "all" && e.Category != category {
			continue
		}
		if level != "" && level != "all" && e.Level != level {
			continue
		}
		if ql != "" && !strings.Contains(strings.ToLower(e.Message), ql) {
			continue
		}
		out = append(out, e)
	}
	return out
}

func (a *API) listEvents(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	out := []domain.Event{}
	a.st.Read(func(st *store.State) {
		out = filterEvents(st, q.Get("category"), q.Get("level"), q.Get("q"))
		if len(out) > 200 {
			out = out[:200]
		}
	})
	writeJSON(w, http.StatusOK, out)
}

func (a *API) terminalLogs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	evs := []domain.Event{}
	a.st.Read(func(st *store.State) {
		evs = filterEvents(st, q.Get("category"), q.Get("level"), q.Get("q"))
		if len(evs) > 120 {
			evs = evs[:120]
		}
	})
	lines := make([]string, 0, len(evs))
	for _, e := range evs {
		ts := e.Time
		if t, err := time.Parse(time.RFC3339, e.Time); err == nil {
			ts = t.Local().Format("02.01 15:04:05")
		}
		lines = append(lines, fmt.Sprintf("%s  %-5s  %-9s  %s", ts, strings.ToUpper(e.Level), e.Category, e.Message))
	}
	writeJSON(w, http.StatusOK, map[string]any{"lines": lines, "count": len(lines), "demo": true, "source": domain.SourceLocal})
}

// ---------- settings ----------

func (a *API) getSettings(w http.ResponseWriter, r *http.Request) {
	var s domain.Settings
	a.st.Read(func(st *store.State) { s = st.Settings })
	writeJSON(w, http.StatusOK, s)
}

func (a *API) putSettings(w http.ResponseWriter, r *http.Request) {
	var in domain.Settings
	if err := decode(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	if in.Language != "ru" && in.Language != "en" {
		in.Language = "ru"
	}
	var ev domain.Event
	errMsg := ""
	var out domain.Settings
	a.st.Update(func(st *store.State) {
		exists := false
		for _, t := range domain.BuiltinThemes() {
			if t.ID == in.ThemeID {
				exists = true
			}
		}
		for _, t := range st.Themes {
			if t.ID == in.ThemeID {
				exists = true
			}
		}
		if !exists {
			errMsg = "тема не найдена"
			return
		}
		in.UpdatedAt = domain.Now()
		st.Settings = in
		out = in
		ev = addEvent(st, "settings", "info", fmt.Sprintf("Настройки сохранены: язык %s, тема %s, уведомления %v, компактный режим %v", in.Language, in.ThemeID, in.Notifications, in.Compact))
	})
	if errMsg != "" {
		writeErr(w, http.StatusBadRequest, errMsg)
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, out)
}

// ---------- themes ----------

func themeExists(st *store.State, id string) bool {
	for _, t := range domain.BuiltinThemes() {
		if t.ID == id {
			return true
		}
	}
	for _, t := range st.Themes {
		if t.ID == id {
			return true
		}
	}
	return false
}

func validVars(v domain.ThemeVars) bool {
	return v.BG != "" && v.Card != "" && v.Sidebar != "" && v.Text != "" && v.Dim != "" &&
		v.Primary != "" && v.Accent != "" && v.Border != "" && v.Radius != "" && v.Opacity != ""
}

func (a *API) listThemes(w http.ResponseWriter, r *http.Request) {
	all := domain.BuiltinThemes()
	a.st.Read(func(st *store.State) { all = append(all, st.Themes...) })
	writeJSON(w, http.StatusOK, all)
}

func (a *API) createTheme(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string           `json:"name"`
		Vars domain.ThemeVars `json:"vars"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	if !validVars(in.Vars) {
		writeErr(w, http.StatusBadRequest, "заполните все параметры темы")
		return
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = "Своя тема"
	}
	th := domain.Theme{ID: domain.ID("theme"), Name: name, BuiltIn: false, Vars: in.Vars}
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		st.Themes = append(st.Themes, th)
		ev = addEvent(st, "settings", "info", fmt.Sprintf("Создана пользовательская тема «%s» (%s)", th.Name, th.ID))
	})
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusCreated, th)
}

func (a *API) patchTheme(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var p struct {
		Name *string           `json:"name"`
		Vars *domain.ThemeVars `json:"vars"`
	}
	if err := decode(r, &p); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	var out domain.Theme
	var ev domain.Event
	found := false
	badVars := false
	a.st.Update(func(st *store.State) {
		for i := range st.Themes {
			if st.Themes[i].ID != id {
				continue
			}
			found = true
			t := &st.Themes[i]
			if p.Name != nil && strings.TrimSpace(*p.Name) != "" {
				t.Name = strings.TrimSpace(*p.Name)
			}
			if p.Vars != nil {
				if !validVars(*p.Vars) {
					badVars = true
					return
				}
				t.Vars = *p.Vars
			}
			ev = addEvent(st, "settings", "info", fmt.Sprintf("Тема «%s» обновлена", t.Name))
			out = *t
			break
		}
	})
	if badVars {
		writeErr(w, http.StatusBadRequest, "заполните все параметры темы")
		return
	}
	if !found {
		writeErr(w, http.StatusBadRequest, "встроенную тему нельзя изменить — сохраните её как свою")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteTheme(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	found := false
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		kept := make([]domain.Theme, 0, len(st.Themes))
		name := ""
		for _, t := range st.Themes {
			if t.ID == id {
				found = true
				name = t.Name
				continue
			}
			kept = append(kept, t)
		}
		if found {
			st.Themes = kept
			if st.Settings.ThemeID == id {
				st.Settings.ThemeID = "granite-dark"
				st.Settings.UpdatedAt = domain.Now()
			}
			ev = addEvent(st, "settings", "info", fmt.Sprintf("Пользовательская тема «%s» удалена", name))
		}
	})
	if !found {
		writeErr(w, http.StatusBadRequest, "встроенную тему удалить нельзя")
		return
	}
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ---------- terminal: local geo base ----------

func (a *API) geoList(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"items": geo.Seed(), "demo": true, "source": domain.SourceLocal})
}

func (a *API) geoCheck(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Query string `json:"query"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, http.StatusBadRequest, "некорректный JSON")
		return
	}
	q := strings.TrimSpace(in.Query)
	if q == "" {
		writeErr(w, http.StatusBadRequest, "укажите домен")
		return
	}
	entry := geo.Check(q)
	label := geo.StatusLabel(entry.Status)
	level := "info"
	if entry.Status == "restricted" || entry.Status == "blocked" {
		level = "warn"
	}
	var ev domain.Event
	a.st.Update(func(st *store.State) {
		ev = addEvent(st, "system", level, fmt.Sprintf("Геобаза (DEMO, офлайн): %s [%s] — %s", entry.Domain, entry.Service, label))
	})
	a.bus.Publish("event", ev)
	writeJSON(w, http.StatusOK, map[string]any{"entry": entry, "label": label, "demo": true, "source": domain.SourceLocal})
}

// ---------- websocket ----------

func (a *API) ws(w http.ResponseWriter, r *http.Request) {
	c, err := a.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	ch := a.bus.Subscribe()
	defer func() {
		a.bus.Unsubscribe(ch)
		_ = c.Close()
	}()
	stop := make(chan struct{})
	go func() {
		defer close(stop)
		for {
			if _, _, err := c.ReadMessage(); err != nil {
				return
			}
		}
	}()
	_ = c.WriteJSON(map[string]any{"type": "status", "payload": a.st.Status()})
	for {
		select {
		case <-stop:
			return
		case msg := <-ch:
			_ = c.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if err := c.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		}
	}
}
