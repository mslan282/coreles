package sim

import (
	"context"
	"math"
	"math/rand"
	"time"

	"coreles/internal/domain"
	"coreles/internal/events"
	"coreles/internal/store"
)

// Simulator generates Local Mode telemetry, events and state changes.
// It is the ONLY component allowed to invent demo data; the UI consumes it
// exclusively through the API.
type Simulator struct {
	st  *store.Store
	bus *events.Bus
}

func New(st *store.Store, bus *events.Bus) *Simulator {
	return &Simulator{st: st, bus: bus}
}

func (s *Simulator) Start(ctx context.Context) {
	go func() {
		t := time.NewTicker(2 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				s.step()
			}
		}
	}()
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

var eventPool = []struct{ cat, level, msg string }{
	{"system", "info", "Плановый опрос агентов завершён: доступные узлы ответили (DEMO, симуляция)"},
	{"servers", "info", "Телеметрия узлов обновлена (DEMO, симуляция)"},
	{"servers", "warn", "Кратковременная деградация канала на транзитном узле (DEMO, симуляция)"},
	{"servers", "warn", "Задержка ответа агента выше порога (DEMO, симуляция)"},
	{"clients", "info", "Клиент подключился к точке входа (DEMO, симуляция)"},
	{"clients", "info", "Пересчитан расход трафика тестовых аккаунтов (DEMO, симуляция)"},
	{"protocols", "info", "Проверка конфигурации адаптера Mihomo: заглушка, движок не запущен (DEMO)"},
	{"errors", "error", "Имитация ошибки: таймаут ответа агента узла (DEMO, симуляция)"},
	{"warnings", "warn", "Имитация предупреждения: рост использования RAM на узле (DEMO, симуляция)"},
	{"settings", "info", "Настройки панели синхронизированы с ядром (Local Mode)"},
}

func (s *Simulator) step() {
	var ev *domain.Event
	s.st.Update(func(st *store.State) {
		for i := range st.Servers {
			sv := &st.Servers[i]
			if sv.Status == "offline" {
				if rand.Intn(12) == 0 {
					sv.Status = "online"
					sv.Agent = "coreles-agent/0.1 (DEMO)"
					sv.CPU = 18 + rand.Float64()*20
					sv.RAM = 28 + rand.Float64()*18
					sv.Uptime = 2
					sv.LastSeen = domain.Now()
					e := domain.Event{ID: domain.ID("evt"), Time: domain.Now(), Category: "servers", Level: "info",
						Message: "Узел «" + sv.Name + "» вернулся в сеть (DEMO, симуляция)", Source: domain.SourceLocal}
					st.Events = append(st.Events, e)
					ev = &e
				}
				continue
			}
			sv.CPU = round1(clamp(sv.CPU+(rand.Float64()*2-1)*6, 3, 97))
			sv.RAM = round1(clamp(sv.RAM+(rand.Float64()*2-1)*2.5, 15, 92))
			sv.Uptime += 2
			sv.TrafficIn += int64((20 + rand.Intn(140)) * 1024 * 1024)
			sv.TrafficOut += int64((10 + rand.Intn(80)) * 1024 * 1024)
			sv.LastSeen = domain.Now()
			if sv.Status == "online" && rand.Intn(110) == 0 {
				sv.Status = "degraded"
				e := domain.Event{ID: domain.ID("evt"), Time: domain.Now(), Category: "servers", Level: "warn",
					Message: "Узел «" + sv.Name + "» перешёл в состояние degraded (DEMO, симуляция)", Source: domain.SourceLocal}
				st.Events = append(st.Events, e)
				ev = &e
			} else if sv.Status == "degraded" && rand.Intn(9) == 0 {
				sv.Status = "online"
				e := domain.Event{ID: domain.ID("evt"), Time: domain.Now(), Category: "servers", Level: "info",
					Message: "Узел «" + sv.Name + "» восстановлен (DEMO, симуляция)", Source: domain.SourceLocal}
				st.Events = append(st.Events, e)
				ev = &e
			}
		}

		prev := domain.Metric{CPU: 25, RAM: 40, Connections: 100, In: 40, Out: 20}
		if n := len(st.History); n > 0 {
			prev = st.History[n-1]
		}
		cur := domain.Metric{
			Time:        domain.Now(),
			CPU:         round1(clamp(prev.CPU+(rand.Float64()*2-1)*4.5, 5, 95)),
			RAM:         round1(clamp(prev.RAM+(rand.Float64()*2-1)*1.8, 20, 90)),
			Connections: prev.Connections + rand.Intn(11) - 5,
			In:          round1(clamp(prev.In+(rand.Float64()*2-1)*4, 2, 180)),
			Out:         round1(clamp(prev.Out+(rand.Float64()*2-1)*3, 1, 140)),
		}
		if cur.Connections < 0 {
			cur.Connections = 0
		}
		st.History = append(st.History, cur)
		if len(st.History) > 90 {
			st.History = st.History[len(st.History)-90:]
		}

		if rand.Float64() < 0.5 {
			tpl := eventPool[rand.Intn(len(eventPool))]
			e := domain.Event{ID: domain.ID("evt"), Time: domain.Now(), Category: tpl.cat, Level: tpl.level, Message: tpl.msg, Source: domain.SourceLocal}
			st.Events = append(st.Events, e)
			ev = &e
		}
		if len(st.Events) > 300 {
			st.Events = st.Events[len(st.Events)-300:]
		}
	})
	if ev != nil {
		s.bus.Publish("event", *ev)
	}
	s.bus.Publish("status", s.st.Status())
}
