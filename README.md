# Coreles — Local Mode (демонстрационная версия)

**Версия:** 0.1.0 · **Статус:** локальная демонстрационная сборка (Local Mode, все данные — DEMO) · **Дата:** 26.12.2026

Coreles — модульная экосистема управления сетевой инфраструктурой: собственное ядро (Go), административная
панель (React + TypeScript), менеджер узлов, в перспективе — конфигуратор и клиентские приложения
(Android / Desktop). Текущая версия — качественная **локальная демонстрация** (Local Mode, все данные DEMO): без
реальных серверов, сети, движков и PostgreSQL. Для Ubuntu-сервера есть установка **одной командой**: установщик
сам ставит Docker, поднимает Core + Panel + Caddy и привязывается к домену (HTTPS Let's Encrypt) или, если домена
нет, отдаёт панель по IP; у каждого из 7 реальных протоколов есть **заготовка конфигурации** (YAML, STUB).

> **Для ИИ-агента, который продолжит работу:** этот README — основной handoff-документ. Прочитай разделы
> «Архитектура», «Local Mode», «Проверка», «Ограничения» и «Что дальше». Первоначальный черновой план лежал в
> `C:\Users\петрович\.opencode\plan\coreles-handoff.md` (может быть устаревшим — актуален этот файл).

---

## 1. Быстрый старт

### Готовый запуск (Windows)

```bat
installer\install.bat
```

Установщик: выбор языка (RU/EN) → выбор режима (сборка компонентов / готовая сборка / выход) → проверка окружения
(Go, Node.js, npm, собранные артефакты) → сборка → параметры (порт API, по умолчанию 8080) → установка
(сохранение `installer\coreles.conf`) → запуск ядра → проверка `health` и раздачи панели → предложение запустить панель.

```bat
installer\run.bat
```

Запускает `core\coreles-core.exe` (свёрнуто) на порту из `installer\coreles.conf` (или 8080) и открывает
`http://localhost:8080/` в браузере. Ядро раздаёт собранную панель из `panel\dist` и API `/api/v1`.

### Запуск вручную (PowerShell)

```powershell
# 1) Ядро (раздаёт и API, и собранную панель)
cd core
.\coreles-core.exe -addr :8080 -data coreles-data.json -web ..\panel\dist

# 2) (опционально) режим разработки панели с HMR — в другом окне
cd panel
npm.cmd install
npm.cmd run dev        # http://localhost:5173, /api проксируется на 8080
```

Требования: Windows, Go 1.24+ (проверено на 1.27.5), Node.js 18+ (проверено на 26.15.1) + npm. **Docker, PostgreSQL,
Git для Local Mode не нужны.** В PowerShell npm вызывать как `npm.cmd` (обёртка `npm.ps1` может блокироваться
ExecutionPolicy). PATH после установки Go/Node берётся из Machine + User.

Пересборка:

```powershell
cd core;  & "C:\Program Files\Go\bin\go.exe" build -o coreles-core.exe ./cmd/coreles-core
cd ..\panel; npm.cmd run build      # tsc --noEmit && vite build
```

### Установка одной командой с GitHub (curl | sudo bash)

Репозиторий опубликован: **https://github.com/mslan282/coreles** (публичный, тег и релиз `v0.1.0` с архивами уже
загружены). Установщик запускается прямо с сервера — без `scp` и распаковки:

```bash
# доступ по IP (HTTP, порт 80):
curl -fsSL https://raw.githubusercontent.com/mslan282/coreles/main/install.sh | sudo bash

# с доменом (Caddy сам получит HTTPS-сертификат Let's Encrypt):
curl -fsSL https://raw.githubusercontent.com/mslan282/coreles/main/install.sh | sudo bash -s -- --domain vpn.example.com --email admin@example.com

# IP + свой порт:
curl -fsSL https://raw.githubusercontent.com/mslan282/coreles/main/install.sh | sudo bash -s -- --yes --port 8080
```

Корневой `install.sh` — bootstrap: находит последний GitHub Release, скачивает `coreles-<версия>-linux-<arch>.tar.gz`
и `SHA256SUMS.txt`, проверяет SHA-256, распаковывает во временный каталог и запускает установщик из архива. Если релиза
ещё нет — скачивает исходники ветки `main` и запускает `installer/install.sh` (тогда на сервере нужны Go 1.24+ и
Node.js 18+/npm). При запуске через `curl | sudo bash` stdin — pipe, поэтому вопрос о домене не задаётся: без
`--domain` выбирается доступ по IP; аргументы установщику передаются после `--` (`sudo bash -s -- ...`).

### Установка на сервер Ubuntu / Debian (одна команда: Docker + Caddy)

Панель разворачивается сама: установщик ставит Docker (если его нет), поднимает контейнеры ядра и панели (`coreles-app`)
и reverse proxy Caddy (`coreles-caddy`) и настраивает доступ:

- **указан домен** → `https://<домен>/` — Caddy сам получает и продлевает сертификат Let's Encrypt (порты 80/443);
- **домена нет** → `http://<IP-сервера>/` — HTTP на порту 80 (или `--port N`).

Сборка архивов для сервера (Windows/Linux, нужен Python 3.8+ и Go 1.24+; панель уже собрана в `panel/dist`):

```powershell
python installer\package_linux.py                # → release\coreles-0.1.0-linux-{amd64,arm64}.tar.gz + release\SHA256SUMS.txt
python installer\package_linux.py --build-panel  # дополнительно пересобрать панель (нужен Node.js 18+)
```

Внутри архива: `install.sh`, `uninstall.sh`, `coreles-cli.sh.in`, `README-Ubuntu.txt`, `bin/coreles-core` (Linux ELF,
статический, amd64/arm64), `web/` (панель), `protocols/` (7 заготовок протоколов YAML).

На сервере (Ubuntu 22.04+/24.04, Debian 12+, x86_64 или arm64; нужны `curl`/`wget` и интернет для установки Docker):

```bash
scp release/coreles-0.1.0-linux-amd64.tar.gz user@SERVER:/tmp/
ssh user@SERVER
cd /tmp && tar -xzf coreles-0.1.0-linux-amd64.tar.gz && cd coreles-0.1.0-linux-amd64
sudo bash install.sh                     # спросит домен (Enter — доступ по IP)
# или без вопросов:
sudo bash install.sh --domain vpn.example.com --email admin@example.com
sudo bash install.sh --yes               # доступ по IP, HTTP-порт 80
sudo bash install.sh --yes --port 8080   # доступ по IP, http://IP:8080/
```

Что делает `install.sh`: проверяет ОС/архитектуру/аргументы → в Docker-режиме ставит Docker через `get.docker.com`
(если его нет) → копирует файлы в `/opt/coreles` → генерирует `Dockerfile`, `Caddyfile`, `compose.yml` → поднимает
`coreles-app` и `coreles-caddy` → ждёт `{"status":"ok"}` и панель → печатает адрес, DNS-предупреждения, firewall и
напоминание о безопасности. Если `ufw` активен — `--open-firewall` открывает нужные порты (80/443 или `--port`).

Управление (CLI `/usr/local/bin/coreles`):

```bash
coreles url        # адрес панели
coreles status     # контейнеры + проверка API
coreles logs       # журнал в реальном времени
coreles restart    # перезапуск контейнеров
coreles doctor     # Docker, контейнеры, API, DNS/HTTPS, UFW
```

Обновление, смена домена, удаление:

```bash
sudo bash install.sh                             # обновление: данные, домен, порты, режим берутся из /etc/coreles/install.conf
sudo bash install.sh --domain new.example.com    # сменить домен; --domain "" → снова доступ по IP
sudo bash uninstall.sh                           # остановить/удалить контейнеры, файлы и CLI; данные сохранить
sudo bash uninstall.sh --purge --yes             # удалить всё, включая /var/lib/coreles (данные и сертификаты Caddy)
```

Файлы на сервере: `/opt/coreles/{compose.yml,Caddyfile,Dockerfile,coreles-core,web/,protocols/}`,
`/var/lib/coreles/coreles-data.json` (+ `caddy-data/`, `caddy-config/` — сертификаты Caddy), `/etc/coreles/install.conf`,
`/usr/local/bin/coreles`. Контейнеры: `coreles-app` (UID/GID 10001, `no-new-privileges`, healthcheck, порт 8080
публикуется только на `127.0.0.1:<local>` для проверки/отладки), `coreles-caddy` (порты 80/443 или публичный порт).
Данные — bind mount `/data`, переживают обновления и обычное удаление.

Без Docker (`--native`): systemd-сервис `coreles` (системный пользователь `coreles`, hardened unit: `ProtectSystem=strict`,
`NoNewPrivileges`, `ReadWritePaths=/var/lib/coreles`, `Restart=on-failure`, `TimeoutStopSec=10`), бинарник и панель в
`/opt/coreles`, порт по умолчанию 8080 (`--host 127.0.0.1` — только localhost). `install.sh --docker` и
`install.sh --native` переключают режимы: прежний стек/сервис останавливается, данные сохраняются.

**Безопасность.** Local Mode — демо: аутентификации нет. Caddy даёт HTTPS по домену, но панель открыта любому, кто
знает адрес. Для публичного сервера закройте порт firewall'ом/VPN или поставьте reverse proxy с Basic Auth
(`deploy/nginx-coreles.conf.example`, не тестировался); в облаке откройте 80/443 (или выбранный порт) в security group.
В Docker-режиме при `--host`-подобной привязке наружу смотрит только Caddy; в native-режиме используйте `--host 127.0.0.1`
+ свой reverse proxy.

### Публикация на GitHub и CI

```powershell
# вариант 1: вход через браузер (Git Credential Manager), токен в командной строке не нужен
python installer\publish_github.py --owner ВАШ_ЛОГИН --repo coreles --browser-login

# вариант 2: классический PAT с правом repo в переменной окружения
$env:GITHUB_TOKEN = "ghp_..."
python installer\publish_github.py --owner ВАШ_ЛОГИН --repo coreles

# только локальная подготовка (git init/commit/тег), без сети:
python installer\publish_github.py --owner ВАШ_ЛОГИН --repo coreles --local-only
```

`publish_github.py` (только stdlib): проверяет токен → создаёт публичный репозиторий (если его нет) → подставляет
`owner/repo` вместо `mslan282/coreles` в корневой `install.sh` и README → `git init`/commit/тег `v0.1.0` (скрипты с
исполняемым битом) → push `main` и тега (токен передаётся только заголовком через окружение, в `.git/config` не
сохраняется) → создаёт GitHub Release и загружает `release/coreles-0.1.0-linux-{amd64,arm64}.tar.gz` +
`SHA256SUMS.txt` → проверяет публичные ссылки и печатает команду установки. Если архивов нет — запускает
`installer/package_linux.py`. Для существующего непустого репозитория push без `--force`: при расхождении истории
скрипт останавливается.

GitHub Actions:
- `.github/workflows/ci.yml` — на push в `main` и PR: `go vet`, `go build`, сборка панели (`npm ci && npm run build`),
  `bash -n` + ShellCheck для `installer/install.sh`, `uninstall.sh`, `coreles-cli.sh.in`, корневого `install.sh`,
  `py_compile` для `package_linux.py` и `publish_github.py`.
- `.github/workflows/release.yml` — на push тега `v*` или вручную (Actions → release → Run workflow): пересобирает
  панель и архивы amd64/arm64 и создаёт/обновляет GitHub Release с архивами и `SHA256SUMS.txt` (то же делает
  `publish_github.py`, поэтому релиз доступен сразу; workflow затем перезаливает активы с `--clobber`).

Проверено локально и в GitHub: ShellCheck/`bash -n` корневого `install.sh`, mock-прогон bootstrap (заглушка `curl`:
скачивание архива и `SHA256SUMS.txt`, проверка SHA-256, распаковка, запуск установщика), `--local-only` тест
`publish_github.py`; **реальная публикация выполнена** — создан публичный репозиторий `mslan282/coreles`, отправлены
`main` и тег `v0.1.0`, создан Release с архивами `amd64`/`arm64` + `SHA256SUMS.txt`; workflow **`ci`** (push в `main`)
— `success`, **`release`** (`workflow_dispatch` по `v0.1.0`) — `success`, все шаги включая пересборку и проверку активов
релиза. Не проверено: прямой `curl ... | sudo bash` на чистом Ubuntu-сервере (см. «Что осталось»).

Альтернатива без архива: скопировать репозиторий на сервер и запустить `sudo bash installer/install.sh` — установщик
сам определяет архив/репозиторий, при отсутствии готового Linux-бинарника собирает ядро через Go (и панель через npm,
если нет `panel/dist`). Корневые `docker-compose.yml` + `deploy/Dockerfile.core` — ранняя заготовка (не проверялась);
для сервера используйте этот установщик.

---

## 2. Архитектура

```
┌──────────────────────────────┐        REST /api/v1 + WebSocket /api/v1/ws        ┌──────────────────────────────┐
│        Coreles Panel         │  ◄──────────────────────────────────────────────►  │        Coreles Core          │
│  React 18 + TypeScript+Vite  │          (единственный канал взаимодействия)      │  Go · net/http + gorilla/ws  │
│  CSS Variables (Theme Engine)│                                                    │  internal/api → store/status │
└──────────────────────────────┘                                                    └──────────────┬───────────────┘
                                                                                                    │
                                              ┌─────────────────────────────────────────────────────┼──────────────────────┐
                                              ▼                         ▼                           ▼                      ▼
                                     store (JSON-файл)          sim (DEMO-генератор)      protocols (адаптеры)      geo (демо-геобаза)
                                     State: серверы,            телеметрия, события,      EngineAdapter;           офлайн-справочник
                                     связи, клиенты,            случайные изменения       MihomoAdapter —           «открывается в РФ»
                                     протоколы, события,        статусов, история         заглушка (Apply → err)    (без сети)
                                     история, темы, настройки
```

Ключевые правила (соблюдены в коде):

1. **Panel ≠ Core.** Панель не импортирует модели/стор/симулятор ядра и не содержит бизнес-логики — только вызовы
   `/api/v1/*` (`panel/src/api.ts`) и отображение.
2. **Единственный источник демо-данных — `core/internal/sim`.** Остальные модули только читают/меняют состояние
   через store. Интерфейс не привязан к симулятору: он видит обычные REST-ресурсы.
3. **Local Mode по умолчанию.** Хранилище — JSON-файл (`core/coreles-data.json`), создаётся при первом запуске.
   За интерфейсом API можно заменить store на PostgreSQL и адаптеры на реальные движки без переписывания панели.
4. **Никаких выдуманных протоколов.** TLCS, RealyTLS и т.п. не реализованы и не упоминаются. В реестре протоколов —
   только реальные названия (VLESS, VMess, Trojan, Shadowsocks, Hysteria2, TUIC, WireGuard) со статусом
   `simulated` и явным описанием «демо-запись, движок не запущен».
5. **Никакой фальсификации.** Все демо-записи имеют `source: "local"`, в UI — бейджи `DEMO` / `LOCAL MODE`. Геобаза —
   офлайн-справочник, а не реальная проверка доступности; телеметрия — симуляция; агент узла — имитация.

### Дерево проекта

```
coreless/
├─ README.md                     # этот файл (handoff)
├─ install.sh                    # GitHub-bootstrap: curl | sudo bash → последний Release (SHA-256) → установщик
├─ .github/workflows/
│  ├─ ci.yml                     # CI: go vet/build, сборка панели, ShellCheck, py_compile
│  └─ release.yml                # Release: тег v* / вручную → архивы amd64+arm64 + SHA256SUMS в GitHub Release
├─ .gitignore / .gitattributes / .dockerignore
├─ docker-compose.yml            # ранняя заготовка (НЕ проверялась)
├─ deploy/Dockerfile.core        # ранняя заготовка сборки образа (НЕ проверялась)
├─ deploy/nginx-coreles.conf.example  # пример reverse proxy с Basic Auth (НЕ тестировался)
├─ release/                      # артефакты package_linux.py (gitignored)
│  ├─ coreles-0.1.0-linux-amd64.tar.gz / -arm64.tar.gz
│  └─ SHA256SUMS.txt
├─ db/migrations/001_init.sql    # SQL-схема PostgreSQL на будущее (НЕ применялась)
├─ configurator/README.md        # заготовка будущего модуля Configurator
├─ installer/
│  ├─ install.sh                 # Ubuntu/Debian: Docker+Caddy (домен→HTTPS / IP→HTTP) или --native (systemd)
│  ├─ uninstall.sh               # удаление (--purge, --yes), защита путей, сохраняет данные без --purge
│  ├─ coreles-cli.sh.in          # шаблон CLI `coreles` (url|status|logs|restart|doctor) → /usr/local/bin/coreles
│  ├─ package_linux.py           # кросс-сборка Go (amd64/arm64) + tar.gz (точные права) + SHA256SUMS.txt
│  ├─ publish_github.py          # публикация на GitHub: репозиторий, placeholder → owner/repo, push, Release
│  ├─ README-Ubuntu.txt          # памятка для архива (ставится рядом)
│  ├─ install.bat                # Windows-установщик: язык, режим, окружение, сборка, параметры, проверка
│  └─ run.bat                    # запуск ядра + открытие панели
├─ core/                         # Coreles Core (Go)
│  ├─ go.mod / go.sum            # module coreles; github.com/gorilla/websocket v1.5.3
│  ├─ coreles-core-linux-*       # Linux-бинарники (gitignored, собирает package_linux.py)
│  ├─ cmd/coreles-core/main.go   # флаги -addr, -data, -web, -version; статика + API; SIGTERM/SIGINT → Shutdown
│  └─ internal/
│     ├─ domain/models.go        # DTO: Server, Link, Client, Protocol, Event, Metric, Theme, Settings, GeoEntry, SystemStatus + 7 встроенных тем
│     ├─ store/store.go          # JSON-store, Seed() демо-данных, ComputeStatus() (агрегат Dashboard)
│     ├─ events/bus.go           # pub/sub для WebSocket-рассылки
│     ├─ sim/sim.go              # симулятор: тик 2 с (CPU/RAM/connections/трафик), случайные события, смена статусов
│     ├─ protocols/adapters.go   # EngineAdapter + MihomoAdapter (заглушка: Apply → ErrNotAvailable), StubConfig()/Stubs()
│     ├─ protocols/templates/    # 7 заготовок YAML (STUB): vless, vmess, trojan, shadowsocks, hysteria2, tuic, wireguard
│     ├─ geo/geo.go              # локальная демо-геобаза (13 доменов), Check(), StatusLabel()
│     └─ api/api.go              # REST-обработчики, CORS, WebSocket-хаб, /protocols/stubs и /protocols/{id}/stub
└─ panel/                        # Coreles Panel (React 18 + TS + Vite 6)
   ├─ package.json / tsconfig.json / vite.config.ts / index.html
   └─ src/
      ├─ main.tsx, App.tsx       # оболочка: сайдбар (7 разделов), топбар, WS-подписка, применение темы, загрузка settings/themes
      ├─ api.ts                  # fetch-клиент /api/v1
      ├─ types.ts                # TS-типы DTO (зеркало domain/models.go)
      ├─ theme.ts                # Theme Engine: BUILTIN_THEMES, resolveVars(), applyTheme() → CSS-переменные
      ├─ styles.css              # enterprise-стили, только на CSS Variables; адаптив; компактный режим
      ├─ components/ui.tsx       # Badge, DemoTag, RoleTag, Sparkline (SVG), форматтеры
      └─ pages/
         ├─ Dashboard.tsx        # 1. Характеристики и состояние
         ├─ Servers.tsx          # 2. Сервера
         ├─ Topology.tsx         # 3. Топология (SVG-карта, drag&drop, связи, цепочки)
         ├─ Protocols.tsx        # 4. Протоколы (адаптеры движков)
         ├─ Clients.tsx          # 5. Клиенты
         ├─ Settings.tsx         # 6. Настройки + Theme Engine + экспорт/импорт
         └─ Terminal.tsx         # 7. Терминал (локально: геобаза + логи)
```

### CORS и WebSocket

- CORS открыт (`*`) для dev-режима Vite (порт 5173). В production панель и API обычно на одном origin (порт 8080).
- WebSocket `/api/v1/ws`: при подключении отправляет `{type:"status", payload:SystemStatus}`; симулятор каждые 2 с
  публикует `status`, а при изменениях — `event`. Панель на любое сообщение увеличивает `tick` и перезапрашивает
  нужные REST-ресурсы (простая и надёжная синхронизация; при офлайне WS переподключается через 2.5 с).

---

## 3. API (Local Mode)

Базовый URL: `http://localhost:8080/api/v1`. Все списки возвращаются JSON-массивами (кроме отмеченных объектов).

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/health` | `{status:"ok", service, mode:"local", demo:true, source:"local", time}` |
| GET | `/system/status` | агрегат Dashboard: state, servers/onlineServers, clients/activeClients, connections, cpu, ram, netIn, netOut, components[], demo, mode, updatedAt |
| GET | `/system/history` | история метрик (до 90 точек `{time,cpu,ram,connections,in,out}`) |
| GET | `/servers` | список узлов |
| POST | `/servers` | создать узел `{name?, ip?, domain?, country?, role?, status?}` — произвольные IP/домен, пустые поля заполняются случайно |
| POST | `/servers/demo` | сгенерировать случайный демо-узел |
| PATCH | `/servers/{id}` | изменить name/ip/domain/country/role/status/x/y (x,y — координаты в топологии) |
| DELETE | `/servers/{id}` | удалить узел и инцидентные связи |
| GET | `/topology` | `{nodes:[Server], links:[Link], demo:true, source:"local"}` |
| POST | `/topology/links` | `{from,to}` — создать симулированную связь (active, both) |
| PATCH | `/topology/links/{id}` | `{status?: active\|degraded\|down, direction?: both\|from-to}` |
| DELETE | `/topology/links/{id}` | удалить связь |
| GET | `/protocols` | записи протоколов (7 шт., status `simulated`) |
| GET | `/protocols/stubs` | все заготовки конфигураций: `{items:[{key,title,file,content}], applied:false, demo:true, source:"local", note}` |
| GET | `/protocols/{id}/stub` | заготовка одного протокола (напр. `proto-vless`): `{id,name,engine,adapter,stub,file,applied:false,demo:true,source:"local",note}`; неизвестный id → 404. `stub` — YAML-шаблон Mihomo (STUB), движком НЕ применяется |
| PATCH | `/protocols/{id}` | `{status?, description?, version?, settings?}` (status: simulated \| disabled) |
| GET | `/clients` | тестовые аккаунты |
| POST | `/clients` | `{name?, plan?, status?, expiresAt?, trafficLimit?}` (limit в байтах; пустое → 250 ГБ, срок +30 дней) |
| PATCH | `/clients/{id}` | `{name?, status?, plan?, expiresAt?, trafficLimit?}` — изменения пишутся в историю клиента |
| DELETE | `/clients/{id}` | удалить клиента |
| GET | `/events?category=&level=&q=` | журнал событий (новые сверху, до 200) |
| GET | `/settings` | `{language, themeId, notifications, compact, updatedAt}` |
| PUT | `/settings` | сохранить настройки (валидируются язык и существование темы) |
| GET | `/themes` | 7 встроенных + пользовательские темы |
| POST | `/themes` | `{name?, vars}` — создать пользовательскую тему (все 10 полей vars обязательны) |
| PATCH | `/themes/{id}` | `{name?, vars?}` — только пользовательская (встроенную вернуть нельзя: 400) |
| DELETE | `/themes/{id}` | только пользовательская; если была активной — settings сбрасываются на `granite-dark` |
| GET | `/terminal/geo` | `{items:[GeoEntry], demo:true, source:"local"}` — локальная демо-геобаза |
| POST | `/terminal/geo/check` | `{query}` → `{entry, label, demo:true}`; ищет в локальной базе (офлайн), пишет событие в журнал, помечает проверку |
| GET | `/terminal/logs?category=&level=&q=` | `{lines:[форматированные строки], count, demo:true}` — логи из журнала событий |
| GET (WS) | `/ws` | WebSocket-поток обновлений `{type, payload}` |

Категории событий: `system, servers, clients, protocols, errors, warnings, settings`. Уровни: `info, warn, error`.
Формат записи: `{id, time(RFC3339), category, level, message, source:"local"}`.

Все мутирующие операции добавляют запись в журнал событий и публикуют её в WS.

---

## 4. Разделы панели (порядок строго по ТЗ + Терминал)

1. **Характеристики и состояние** (`Dashboard.tsx`) — состояние системы, серверы (online/всего), клиенты
   (активные/всего), активные соединения, CPU, RAM, сетевая статистика, история метрик (3 SVG-спарклайна), состояние
   компонентов (Core, API, WS, Node Manager, Panel, геобаза, симулятор), последние события. Всё с бейджами DEMO.
2. **Сервера** (`Servers.tsx`) — добавление (форма: имя, произвольный IP, произвольный домен, страна, роль, статус),
   генерация демо-сервера, инлайн-редактирование, удаление, поиск (имя/IP/домен/страна), фильтры по статусу и роли,
   сводные счётчики, нагрузка (CPU/RAM + полоса), uptime, трафик in/out, агент/время последнего ответа.
3. **Топология** (`Topology.tsx`) — интерактивная SVG-карта (viewBox 900×560): узлы (drag мышью/пальцем, координаты
   сохраняются через `PATCH /servers/{id}`), линии связей с цветом по статусу (active/degraded/down), штриховкой и
   стрелками направления (`both` ⇄ / `from-to` →), подписями; клик по линии выбирает её и открывает панель управления
   (статус, направление, удаление); режим «Соединить узлы» (выбрать два узла → POST связи); легенда; блок «Логические
   цепочки» — обход графа ENTRY → … → EXIT по не-down связям (до 8 цепочек).
4. **Протоколы** (`Protocols.tsx`) — карточки записей: название, версия, статус (`simulated`/`disabled`), совместимость,
   описание, движок, адаптер, настройки (chips). Блок «Архитектура адаптеров движков» описывает интерфейс
   `EngineAdapter` и заглушку Mihomo. Кнопка «Отключить/Включить запись» меняет только демо-статус. Кнопка
   «Заготовка конфигурации» показывает YAML-шаблон (`GET /api/v1/protocols/{id}/stub`, бейдж «STUB · не применена»,
   пояснение, что движок не запущен) и даёт скачать файл `*.yaml`; при установке на сервер те же 7 файлов лежат в
   `/opt/coreles/protocols` (в контейнере `/app/protocols`).
5. **Клиенты** (`Clients.tsx`) — таблица тестовых аккаунтов: имя, ID, статус (+ select), тариф (+ select), срок
   действия, трафик (использовано/лимит + прогресс-бар + %), последняя активность, раскрываемая история активности,
   удаление, форма добавления (имя, тариф, дата окончания, лимит ГБ), фильтр по статусу.
6. **Настройки** (`Settings.tsx`) — см. ниже Theme Engine; плюс язык (RU/EN: навигация, заголовки разделов и
   подсказки мастера; данные остаются на русском), уведомления, компактный интерфейс, локальные параметры,
   информация о версии, экспорт/импорт настроек (`coreles-settings.json`: settings + пользовательские темы;
   импорт создаёт отсутствующие темы по имени, переназначает активную тему, применяет настройки).
7. **Терминал** (`Terminal.tsx`) — локальный терминал (тёмный, независимо от темы): команды
   `help`, `geo list`, `geo check <domain>`, `logs [category]`, `status`, `clear`; быстрые кнопки команд.
   Геобаза — локальный список (Яндекс, VK, Одноклассники, Wikipedia, Госуслуги, Сбербанк — открываются; Telegram,
   GitHub — ограничены; YouTube, Discord, Instagram, RuTracker — заблокированы; Speedtest — открывается; неизвестный
   домен — «нет данных»). Проверка `geo check` не делает сетевых запросов, помечается как DEMO/LOCAL и пишется в
   журнал событий. Логи читаются из единого журнала ядра (`/terminal/logs`).

### Coreles Theme Engine

- Реализация: `panel/src/theme.ts` + CSS-переменные в `styles.css`. Все цвета/скругления/прозрачность панели берутся
  из `:root`: `--bg, --card, --sidebar, --text, --dim, --primary, --accent, --border, --radius`, а также производные
  `--card-bg, --sidebar-bg, --topbar-bg, --hover, --input-bg, --primary-soft, --accent-soft, --on-primary`
  (rgba вычисляются из HEX + прозрачности; контрастный цвет текста на primary подбирается по яркости).
- Встроенные темы (7): Светлая, Чёрная, Тёмный гранит, Светлый гранит, Коричневая, Тёмно-синяя, Системная
  (для «Системной» панель следит за `prefers-color-scheme` и выбирает светлую/тёмный гранит).
- Параметры темы (`ThemeVars`, 10 полей): `bg, card, sidebar, text, dim, primary, accent, border, radius, opacity`.
- Редактор: выбор темы в галерее (мини-свотчи), поля «Название темы», 8 цветов (Color Picker `<input type="color">` +
  HEX-поле `<input type="text">`), ползунки «Прозрачность» (0.5–1.0) и «Скругление углов» (0–24px).
- **Живой предпросмотр**: любое изменение черновика сразу применяется ко всей панели через `setPreviewVars` в App;
  при уходе из раздела или сбросе предпросмотр снимается, применяется сохранённая активная тема.
- Действия: «Применить» (встроенная тема), «Применить и сохранить» (своя тема: PATCH + PUT settings), «Сохранить как
  свою» / «Создать тему» (POST → новая тема сразу активна), «Сохранить копию», «Переименовать» (prompt → PATCH name),
  «Удалить» (только своя; при удалении активной — сброс на «Тёмный гранит»), «Сбросить» (вернуть значения выбранной
  темы/предпросмотра).
- Хранение: встроенные темы — в коде (Go `domain.BuiltinThemes()` + резервная копия в `theme.ts` для офлайн-старта),
  пользовательские — в JSON-хранилище ядра, активная тема — `settings.themeId`.
- Проверено API-сценариями: создание темы → PUT settings с её id → удаление → авто-сброс активной темы на
  `granite-dark`. Визуальная проверка в браузере не автоматизирована (см. «Проверка»).

---

## 5. Local Mode и границы симуляции

| Что | Как реализовано | Где |
|---|---|---|
| Серверы, их нагрузка, uptime, трафик | начальный `Seed()` + случайное блуждание каждые 2 с | `store/store.go`, `sim/sim.go` |
| Статусы узлов (online/degraded/offline) | симулятор меняет online↔degraded; offline→online возвращается с вероятностью 1/12 за тик | `sim/sim.go` |
| Связи топологии | хранятся как записи; пользователь создаёт/меняет/удаляет; симулятор их не трогает | `api/api.go` |
| Клиенты, трафик | тестовые аккаунты, трафик не растёт автоматически (меняется только пользователем в UI/API) | `store/store.go`, `api` |
| Протоколы | записи со статусом `simulated`/`disabled`; движки не запускаются | `protocols/adapters.go`, `store` |
| Заготовки протоколов | встроенные YAML-шаблоны Mihomo (VLESS, VMess, Trojan, Shadowsocks, Hysteria2, TUIC, WireGuard) — только показ/скачивание; `Apply()` = ErrNotAvailable | `protocols/adapters.go`, `protocols/templates/` |
| Телеметрия/события | тик 2 с: метрики, история (до 90), журнал (до 300, случайные события из пула) | `sim/sim.go` |
| Геобаза «открывается в РФ» | локальный список 13 доменов, офлайн-поиск | `geo/geo.go` |
| Node Manager (агенты) | имитация: поле `agent` + компонент статуса «симуляция»; отдельных агентов нет | `domain`, `store.ComputeStatus` |
| WebSocket | реальный WS-сервер (gorilla/websocket) с реальной рассылкой | `api/api.go`, `events/bus.go` |

**Переход к реальным сервисам** (без переписывания панели):

1. `store.State`/`Store` → репозиторий PostgreSQL (схема-заготовка: `db/migrations/001_init.sql`); контракт REST/WS
   не меняется.
2. `protocols.MihomoAdapter` → реальная реализация `EngineAdapter.Apply(Config)` (генерация конфига, запуск движка,
   проверка статуса). Записи протоколов в store заменяются данными адаптера; статусы `simulated` → `ready`.
3. `sim.Simulator` → отключить/заменить сборщиком реальной телеметрии от агентов (Node Manager); источник данных в
   `ComputeStatus` — реальные метрики.
4. `geo` → заменить локальную базу на реальный сервис проверки доступности (с честной пометкой источника).
5. Аутентификация/RBAC сейчас отсутствуют — добавить на уровне API перед публичным развёртыванием.

---

## 6. Проверка (что фактически выполнено)

| Проверка | Результат |
|---|---|
| `go mod tidy`, `go build -o coreles-core.exe ./cmd/coreles-core`, `go vet ./...` | успешно, без предупреждений; `gofmt -l` пуст |
| Smoke-тест API (временный порт 18080, временный файл данных) | health `ok/local`; status: 5 серверов (3 online), 6 клиентов (4 active), 7 компонентов; демо-сервер создан; клиент создан/изменён (история+1); geo check `youtube.com` → `blocked`; 7 тем; 7 протоколов; топология 5→6 узлов; связь создана; фильтр событий; логи warn; 40 точек истории; настройки; через 3 с метрики изменились (CPU 31→34.6, connections 152→148) |
| `npm.cmd install`, `npm.cmd run build` (panel) | `tsc --noEmit` без ошибок; `vite build` — 37 модулей, `dist/index.html` + JS ~216 КБ + CSS ~18.8 КБ |
| Интеграция ядро+панель (порт 18081, `-web ..\panel\dist`) | `GET /` → HTTP 200, содержит «Coreles»; `/assets/index-*.js` → HTTP 200 (216 КБ) |
| API-сценарии темы/настройки/удаление | тема создана (`builtIn:false`) → сохранена в settings с `compact:true` → удалена → активная тема автоматически `granite-dark`; удаление сервера `srv-5` удалило 1 узел и 1 связь |
| Установщик `installer\install.bat` | проверен прогоном с вводом (язык/режим/порт): окружение, сборка/проверка существующих артефактов, запуск ядра, PowerShell health+panel check, остановка процесса — успешно; `installer\run.bat` запускает ядро и открывает браузер |
| Go после доработок (`main.go`: `-version`, SIGTERM/SIGINT → `srv.Shutdown`; `protocols/adapters.go` + 7 YAML) | `gofmt` чисто, `go build ./cmd/coreles-core`, `go vet ./...` — exit 0; `coreles-core.exe -version` → `coreles-core 0.1.0-dev`; smoke на порту 18083 с `-web ..\panel\dist`: health `ok/local/demo`, `/` HTTP 200 (Coreles), JS `/assets/index-CuXpjj_f.js` HTTP 200 (217 986 байт), `GET /protocols/proto-trojan/stub` → `applied:false`, маркер `coreles-stub-trojan` |
| Заготовки протоколов (API) | `GET /api/v1/protocols/stubs` → 7 items (`vless, vmess, trojan, shadowsocks, hysteria2, tuic, wireguard`); `GET /protocols/proto-vless/stub` → `applied=false, demo=true, file=vless.yaml`, 20 строк; `GET /protocols/proto-unknown/stub` → HTTP 404. `Apply()` адаптера по-прежнему возвращает `ErrNotAvailable` |
| Панель после добавления блока «Заготовка конфигурации» | `npm.cmd run build` (`tsc --noEmit && vite build`) — 37 модулей, JS 217.99 КБ (gzip 66.95 КБ), CSS 19.22 КБ (gzip 4.43 КБ); визуальная проверка в браузере не автоматизирована |
| Сборка серверных архивов `python installer\package_linux.py` | `release/coreles-0.1.0-linux-amd64.tar.gz` (2.99 МБ) и `...-arm64.tar.gz` (2.70 МБ), `release/SHA256SUMS.txt`; в архиве 20 записей (каталоги 0755): `install.sh`, `uninstall.sh`, `coreles-cli.sh.in` (0755), `README-Ubuntu.txt`, `bin/coreles-core` (0755), `web/` (index.html + JS + CSS), `protocols/*.yaml` (7 шт., 0644); остальные файлы 0644; CRLF в текстовых файлах нет |
| Формат Linux-бинарников | оба — ELF 64-bit little-endian (`e_type=EXEC`), машины `0x3e` (x86-64) и `0xb7` (AArch64), без `PT_INTERP` (статическая сборка, `CGO_ENABLED=0`), `-trimpath`, `main.version=0.1.0` |
| Линтеры скриптов | ShellCheck v0.12.0 `-x -s bash`: `installer/install.sh`, `uninstall.sh`, `coreles-cli.sh.in`, корневой GitHub-bootstrap `install.sh` — 0 замечаний; `bash -n` (Git Bash) для всех четырёх — exit 0; переводы строк LF |
| `installer/publish_github.py` (публикация на GitHub) | `py_compile` — OK; ошибки валидации (`--owner ../evil`, `--version abc`, нет владельца) — понятные сообщения; `--local-only` в копии: подстановка `testuser/coreles-test` в `install.sh` и README (0 плейсхолдеров), git init/commit, тег `v0.1.0`, режимы `100755` для `install.sh`, `installer/install.sh`, `uninstall.sh`, `installer/coreles-cli.sh.in`. **Реальная публикация выполнена** (`--browser-login`, вход `mslan282` через Git Credential Manager): создан публичный репозиторий `https://github.com/mslan282/coreles`, подставлен `mslan282/coreles`, push `main` + тега `v0.1.0`, создан Release `v0.1.0` с `coreles-0.1.0-linux-amd64.tar.gz` (3 134 817 Б), `...-arm64.tar.gz` (2 828 944 Б) и `SHA256SUMS.txt` (198 Б) — размеры совпали с локальными. Повторный запуск идемпотентен (сохранённый вход используется без браузера) |
| Корневой bootstrap `install.sh` (установка `curl ... \| sudo bash`) | Mock-прогон (Git Bash + заглушки `curl`, `id`): **20 проверок, 0 ошибок** — определение последнего релиза и архитектуры, скачивание архива и `SHA256SUMS.txt`, проверка SHA-256, распаковка и запуск установщика с аргументами (`--yes --port 8080`, `--domain/--email`), удаление временного каталога; несовпадение SHA-256 → установка прервана; нет релиза → fallback на исходники (`codeload`, `installer/install.sh`); нет релиза и исходников → ошибка; placeholder без репозитория → подсказка. В опубликованном репозитории `install.sh` содержит `mslan282/coreles`. **Прямое скачивание `raw.githubusercontent.com`/release-ассетов из сети агента не прошло** (TLS handshake обрывается — вероятно, блокировка у провайдера), поэтому на реальном Ubuntu-сервере установку ещё нужно прогнать |
| Workflow GitHub Actions (`.github/workflows/*.yml`) | YAML (PyYAML) — OK, все встроенные `run`-скрипты прошли `bash -n`. **На GitHub Actions выполнены**: `ci` (push `main`, run [51853037257](https://github.com/mslan282/coreles/actions/runs/51853037257)) — `success`; `release` (`workflow_dispatch`, вход `v0.1.0`, run [51853203592](https://github.com/mslan282/coreles/actions/runs/51853203592)) — `success`, все шаги: setup Go/Node/Python, сборка панели, core checks, ShellCheck, сборка архивов amd64/arm64, публикация и проверка активов Release |
| Mock-прогон установщика (Git Bash + заглушки `docker`, `systemctl`, `id`, `useradd/userdel`, `chown`, `ufw`, `hostname`, `getent`, `ss`, `curl`; **не настоящий Linux/Docker**) | **213 проверок, 0 ошибок**: (A) Docker/IP+`--open-firewall` — файлы, `compose.yml`, `Caddyfile`, `Dockerfile`, CLI, `install.conf`, `ufw allow 18080/tcp`; (B) `coreles url/status/logs/restart/doctor/help`; (C) повторная установка без аргументов — conf не изменился, данные и порты 18080/18081 сохранены, старый стек остановлен; (D) домен → HTTPS (`email`, сайт Caddy, 80/443, `https://`-проверка), DNS-предупреждения (несовпадение/не резолвится), HTTPS-предупреждение без ложного «работает», смена домена на IP (`auto_https off`, 80) и `--port 18090`; (E) `--no-start`; (F) сбой `compose up` и занятые порты 18080/80, 13 негативных проверок валидации (домен, email, порты, `--prefix /`, `..`, вложенные пути, `--user`, `--host`) — ничего не установлено; (G) `--native`: unit (User/Group/ExecStart/ReadWritePaths/ProtectSystem/Restart/TimeoutStopSec), `useradd`, `daemon-reload/enable/restart`, health-check, `--host ""`, занятый порт, `--no-start`, сервер без systemd (ручной запуск, код 0); (H) `uninstall.sh` docker/native: обычное удаление сохраняет данные, `--purge --yes` удаляет данные (в native — и пользователя `coreles`), `--purge` без `--yes` в неинтерактивном режиме отклонён, защита путей (`PREFIX=/`, вложенность, `..`, имя сервиса); (I) установка/удаление из готового архива (источник «готовый архив») |
| Реальный запуск на Ubuntu с Docker и systemd | **НЕ выполнялся**: в среде агента нет WSL-дистрибутива, Docker и прав администратора. Обязательно проверить на реальном сервере (см. ниже) |
| Ручной визуальный прогон всех 7 разделов в браузере | **не автоматизирован** в среде агента (нет браузерного раннера); требуется открыть `http://localhost:8080/` после запуска и пройти разделы. Сборка TS, API и раздача статики проверены |

Как проверить на реальном Ubuntu (после сборки архивов на машине разработчика):

```bash
# на сервере Ubuntu 22.04+/24.04 (x86_64), из каталога распакованного архива
sudo bash install.sh --yes --port 8080          # вариант «IP: http://IP:8080/»
coreles url && coreles doctor                   # адрес и диагностика
curl -fsS http://127.0.0.1:18080/api/v1/health  # локальный порт проверки из install.conf
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18080/
docker compose -f /opt/coreles/compose.yml ps
sudo bash install.sh --domain vpn.example.com --email admin@example.com   # вариант с HTTPS
curl -I https://vpn.example.com/                # после выпуска сертификата Caddy
sudo bash install.sh --native --port 8080       # вариант без Docker (systemd)
systemctl status coreles --no-pager ; journalctl -u coreles -n 30 --no-pager
sudo bash uninstall.sh --purge --yes            # полное удаление
```

Как повторить smoke-тест API без панели:

```powershell
cd core
Start-Process .\coreles-core.exe -ArgumentList "-addr","127.0.0.1:18080","-data","$env:TEMP\coreles-test.json" -WindowStyle Hidden
Invoke-RestMethod http://127.0.0.1:18080/api/v1/health
Invoke-RestMethod http://127.0.0.1:18080/api/v1/system/status
Stop-Process -Name coreles-core -Force
```

---

## 7. Ограничения текущей версии

- Нет реальных сетевых подключений, движков, агентов и проверок доступности: всё демонстрационное (см. таблицу выше).
- Нет аутентификации/авторизации и разграничения ролей — панель локальная, не предназначена для публикации в сети.
- JSON-хранилище рассчитано на один процесс; конкурентная запись из нескольких экземпляров ядра не поддерживается.
- `docker-compose.yml`, `deploy/Dockerfile.core`, `db/migrations/001_init.sql` — **ранние заготовки, не проверялись**:
  схема БД не применялась, образ не собирался. Актуальный путь для сервера — `installer/install.sh` + `package_linux.py`.
- Ubuntu-установщик (`install.sh`/`uninstall.sh`/CLI `coreles`, Docker+Caddy и `--native`) **не запускался на настоящем
  Linux с Docker**: в среде агента нет WSL-дистрибутива, Docker и прав администратора. Проверены ShellCheck, `bash -n`,
  mock-прогон на Git Bash с заглушками команд (`docker`, `systemctl`, `id`, `useradd`, `curl`, `ss`, `ufw`, …), формат
  и права архивов. Реальный `docker build`, выпуск сертификата Let's Encrypt и systemd-запуск нужно проверить на сервере
  (команды — в разделе «Проверка»).
- Публикация на GitHub (`installer/publish_github.py`, корневой bootstrap `install.sh`, `.github/workflows/*`):
  **проект опубликован** — https://github.com/mslan282/coreles (публичный), релиз `v0.1.0` с архивами и `SHA256SUMS.txt`,
  workflow `ci` и `release` прошли успешно. Не проверено с этой машины: прямое скачивание `raw.githubusercontent.com` и
  release-ассетов (в сети агента TLS-соединение обрывается — возможна блокировка провайдера), поэтому запуск
  `curl -fsSL https://raw.githubusercontent.com/mslan282/coreles/main/install.sh | sudo bash` на чистом Ubuntu-сервере
  ещё предстоит; если `raw.githubusercontent.com` недоступен и с сервера — скачать архив релиза или исходники через
  зеркало/прокси и запустить `installer/install.sh`.
- `configurator/` и клиентские приложения (Android/Desktop) не реализованы — только README-заготовка.
- Язык EN переключает навигацию/заголовки/подсказки мастера настроек; тексты внутри страниц и данные — на русском.
- Уведомления — только флаг в настройках (без всплывающих уведомлений/звука).
- Симулятор не меняет связи и трафик клиентов автоматически; для наглядности их меняют действия пользователя.
- Визуальная проверка UI в браузере не выполнялась автоматически (см. «Проверка»).
- Установщик проверялся прогоном в cmd с перенаправленным вводом; интерактивный ввод порта/пауз в обычном окне
  cmd следует проверить вручную при первом запуске.

---

## 8. Что осталось / следующие шаги

1. **Проверить установку одной командой на чистом Ubuntu-сервере**: репозиторий уже опубликован
   (https://github.com/mslan282/coreles, релиз `v0.1.0`, CI/Release прошли). Осталось выполнить на сервере
   `curl -fsSL https://raw.githubusercontent.com/mslan282/coreles/main/install.sh | sudo bash` (и с `--domain/--email`).
2. **Проверка установщика на реальном сервере**: Ubuntu 22.04/24.04 (amd64 и arm64) — `sudo bash install.sh` в трёх
   вариантах (домен с Let's Encrypt, IP:80, `--port`), `coreles doctor/url/status/logs/restart`, `--open-firewall`,
   обновление поверх установленной версии, `install.sh --native` и обратно, `uninstall.sh` и `--purge`; проверить
   `curl -fsS http://127.0.0.1:<local>/api/v1/health`, `curl -I https://<домен>/`, `docker compose ps`.
3. **Ручной прогон UI в браузере**: все 7 разделов, живой предпросмотр темы, создание темы «Светло-чёрный гранит с
   коричневыми акцентами», переименование/удаление/сброс, экспорт/импорт, компактный режим, адаптивность (сузить окно
   до <900px и <580px), команды терминала, drag узлов в топологии, блок «Заготовка конфигурации» у протоколов.
4. Реальный адаптер движка (Mihomo): `Apply(Config)` → генерация конфигурации, запуск/перезапуск, статус/метрики
   через API движка; статусы протоколов `simulated` → `ready`; никаких собственных «протоколов» не изобретать.
5. PostgreSQL-репозиторий вместо JSON + проверка `docker-compose`/Dockerfile на машине с Docker; миграции
   (`db/migrations/001_init.sql` уже содержит таблицы).
6. Настоящий Node Manager: Coreles Agent на узлах (идентификация, heartbeat, телеметрия, конфигурации, история
   подключений) + API/WS для агентов; заменить имитацию в `sim`/`store`.
7. Полная локализация RU/EN, уведомления (toast/центр уведомлений), аутентификация и RBAC для API/WS.
8. Coreles Configurator (отдельный модуль: создание/валидация конфигураций и применение через адаптеры).
9. Coreles Client: Android/Desktop-приложения, работающие с API ядра.
10. При переходе на реальные данные — сохранять явную маркировку источника (`source`), не выдавать симуляцию за
    реальные показатели; при замене компонентов не ломать контракт `/api/v1` без необходимости.

---

## 9. Заметки для следующего ИИ-агента

- **Среда:** Windows PowerShell; рабочая папка проекта `C:\Users\петрович\OneDrive\Desktop\coreless`. Go —
  `C:\Program Files\Go\bin\go.exe`, Node/npm — `C:\Program Files\nodejs\` (`npm.cmd`; `.ps1`-обёртки могут блокироваться
  ExecutionPolicy). Docker/PostgreSQL в PATH отсутствуют. Python 3.13 есть. Git в PATH нет, но есть PortableGit:
  `%TEMP%\coreles-linux-test-tools\portablegit\cmd\git.exe` (его находит `publish_github.py`); там же MSYS bash и
  ShellCheck (`%TEMP%\coreles-linux-test-tools\shellcheck\shellcheck.exe`).
- **Не менять** без нужды контракт DTO: `core/internal/domain/models.go` ↔ `panel/src/types.ts` (поля JSON совпадают).
- **Новый раздел панели:** добавить пункт в `NAV` в `App.tsx` (порядок!) → страницу в `pages/` → API-эндпоинты в
  `api.go` (`Register`) → при необходимости поля в `domain` и `store.Seed`. Стили — только через CSS-переменные.
- **Новый протокол-запись:** только реальное название протокола + честный статус симуляции; добавлять в `store.Seed`
  (и при необходимости перечислить в `MihomoAdapter.Capabilities()`).
- **При изменении встроенных тем** синхронизировать `domain.BuiltinThemes()` и `BUILTIN_THEMES` в `theme.ts`.
- **Проверка после изменений:** `go build ./...` + `go vet ./...` в `core`; `npm.cmd run build` в `panel`; запустить
  `coreles-core.exe -addr 127.0.0.1:18080 -web ../panel/dist -data <temp>` и проверить `/api/v1/health` и `/`.
  После сборки панели перезапустить ядро (оно читает `panel/dist` при старте).
- **Файл данных** `core/coreles-data.json` создаётся при первом запуске и хранит всё состояние (включая события,
  историю, темы, настройки). Для сброса демо-данных удалить файл при остановленном ядре.
- **Запреты из ТЗ:** не реализовывать/не упоминать TLCS, RealyTLS и любые выдуманные протоколы; не объединять Panel
  и Core; не смешивать бизнес-логику с UI; не выдавать симуляцию за реальные серверы/подключения/проверки.
- **Серверная часть (Ubuntu):** `installer/install.sh` (Docker+Caddy по умолчанию, `--native` = systemd),
  `installer/uninstall.sh`, `installer/coreles-cli.sh.in` (CLI `coreles`), `installer/package_linux.py` (кросс-сборка
  `core/coreles-core-linux-{amd64,arm64}` и архивы `release/coreles-0.1.0-linux-*.tar.gz` + `SHA256SUMS.txt`).
  Все `.sh` — только LF (`.gitattributes`), шаблон CLI тоже; при правках запускать ShellCheck и `bash -n`:
  `shellcheck -x -s bash installer/install.sh installer/uninstall.sh installer/coreles-cli.sh.in`.
  Для тестов без root предусмотрены `CORELES_CONF_DIR`, `CORELES_UNIT_DIR` (включает тестовый systemd-режим с
  заглушкой `systemctl`), `CORELES_BIN_DIR`, `CORELES_LOCAL_PORT`; в `install.sh` есть `--no-start`.
  При изменении `configurator`-шаблонов протоколов (`core/internal/protocols/templates/*.yaml`) их подхватывают
  `go:embed` в `protocols/adapters.go` и `package_linux.py` (кладут в `protocols/` архива).
  Docker-образ для сервера генерируется установщиком (`/opt/coreles/Dockerfile`: `alpine:3.20`, UID 10001, без root);
  `compose.yml` и `Caddyfile` тоже генерируются — шаблоны в `install.sh`.
- **GitHub-публикация:** репозиторий опубликован — https://github.com/mslan282/coreles (публичный), релиз `v0.1.0` с
  архивами `amd64`/`arm64` + `SHA256SUMS.txt`. Корневой `install.sh` — bootstrap установки одной командой (содержит
  `mslan282/coreles`; `publish_github.py` заменяет его на `owner/repo` в `install.sh` и README и делает коммит).
  `.github/workflows/ci.yml` — проверки на push в `main`/PR; `release.yml` — на тег `v*`/вручную пересобирает панель и
  архивы и создаёт/обновляет GitHub Release. Оба workflow на GitHub прошли успешно (runs 51853037257, 51853203592). Публикация: `python installer\publish_github.py --owner ЛОГИН --repo coreles
  --browser-login` (или `GITHUB_TOKEN`); `--local-only` — без сети. Токен не хранится в `.git/config` (передаётся
  через окружение git `GIT_CONFIG_*`). После правок корневого `install.sh` — ShellCheck и mock-bootstrap (20 проверок,
  скрипт теста лежал в `%TEMP%\coreles-e2e\bootstrap_test.sh`, в репозиторий не входит).
