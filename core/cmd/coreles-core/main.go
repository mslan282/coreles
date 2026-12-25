package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"coreles/internal/api"
	"coreles/internal/events"
	"coreles/internal/sim"
	"coreles/internal/store"
)

// version задаётся при сборке: -ldflags "-X main.version=0.1.0".
var version = "0.1.0-dev"

func main() {
	addr := flag.String("addr", ":8080", "адрес HTTP API и панели (например, :8080 или 127.0.0.1:8080)")
	data := flag.String("data", "coreles-data.json", "файл локальных данных (Local Mode)")
	web := flag.String("web", "../panel/dist", "папка собранной панели (если существует)")
	showVersion := flag.Bool("version", false, "показать версию и выйти")
	flag.Parse()

	if *showVersion {
		fmt.Println("coreles-core " + version)
		return
	}

	st, err := store.Open(*data)
	if err != nil {
		log.Fatalf("не удалось открыть хранилище: %v", err)
	}
	bus := events.NewBus()

	// SIGTERM (systemd stop/restart) и Ctrl+C завершают работу штатно.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	sim.New(st, bus).Start(ctx)

	mux := http.NewServeMux()
	api.New(st, bus).Register(mux)

	if fi, err := os.Stat(filepath.Join(*web, "index.html")); err == nil && !fi.IsDir() {
		mux.Handle("/", http.FileServer(http.Dir(*web)))
		log.Printf("Панель раздаётся из %s", *web)
	} else {
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			if len(r.URL.Path) >= 5 && r.URL.Path[:5] == "/api/" {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusNotFound)
				_, _ = w.Write([]byte(`{"error":"not found"}`))
				return
			}
			_, _ = w.Write([]byte("Coreles Core (Local Mode). API: /api/v1/health. Панель запускается через `npm run dev` в panel/ или собирается `npm run build`."))
		})
	}

	srv := &http.Server{Addr: *addr, Handler: api.CORS(mux), ReadHeaderTimeout: 10 * time.Second}

	shutdownDone := make(chan struct{})
	go func() {
		<-ctx.Done()
		log.Printf("Получен сигнал остановки, завершаем работу…")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
		close(shutdownDone)
	}()

	log.Printf("Coreles Core %s запущен (Local Mode, DEMO): http://localhost%s/api/v1/health", version, *addr)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("ошибка HTTP-сервера: %v", err)
	}
	<-shutdownDone
	log.Printf("Coreles Core остановлен")
}
