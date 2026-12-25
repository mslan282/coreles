#!/usr/bin/env bash
# ============================================================================
#  Coreles — установка на сервер Ubuntu / Debian (Local Mode, DEMO)
#
#  Режим по умолчанию — Docker (как у mikan):
#    1. Если Docker не установлен — ставится автоматически (get.docker.com).
#    2. Coreles Core + Panel запускаются контейнером (docker compose).
#    3. Caddy — reverse proxy:
#         • указан домен  → автоматический HTTPS (Let's Encrypt), 80/443;
#         • домена нет    → доступ по IP сервера, HTTP (по умолчанию порт 80).
#    4. CLI управления: coreles url | status | logs | restart | doctor
#
#  Режим --native — без Docker: systemd-сервис coreles (порт по умолчанию 8080).
#
#  Запуск из репозитория:  sudo bash installer/install.sh [опции]
#  Запуск из архива:       sudo bash install.sh [опции]
# ============================================================================
set -euo pipefail

VERSION="0.1.0"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [ -t 1 ]; then
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_BOLD=$'\033[1m'; C_OFF=$'\033[0m'
else
  C_OK=''; C_WARN=''; C_ERR=''; C_BOLD=''; C_OFF=''
fi
say()  { printf '%s\n' "$*"; }
ok()   { printf '%s[OK]%s %s\n' "$C_OK" "$C_OFF" "$*"; }
warn() { printf '%s[!]%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }
die()  { printf '%s[ОШИБКА]%s %s\n' "$C_ERR" "$C_OFF" "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Установка Coreles (Core + Panel) на сервер Ubuntu 22.04+ / Debian 12+.
Local Mode · DEMO: данные — JSON-файл, реальных серверов и подключений нет.

Режимы:
  Docker (по умолчанию) — установщик сам ставит Docker (если его нет), поднимает
      контейнер Coreles и Caddy. С доменом — HTTPS Let's Encrypt (порты 80/443),
      без домена — HTTP по IP сервера (порт 80 или --port).
  --native — без Docker: systemd-сервис coreles (порт по умолчанию 8080).

Использование:
  sudo bash install.sh [опции]

Основные опции:
  --domain DOMAIN   домен для HTTPS (A/AAAA-запись должна указывать на сервер).
                    Без --domain (и без ответа на вопрос) — доступ по IP.
                    В интерактивном режиме установщик сам спросит домен.
                    Пустое значение «--domain ""» — принудительно режим IP.
  --email EMAIL     email для Let's Encrypt (необязательно, только с доменом)
  --port N          публичный HTTP-порт в режиме IP (по умолчанию 80);
                    в native-режиме — порт панели/API (по умолчанию 8080)
  --no-start        установить файлы/unit/конфигурацию, но не запускать
  --open-firewall   открыть нужные порты в UFW (если UFW активен)
  --yes, -y         без интерактивных вопросов (для скриптов/CI)

Опции native-режима (--native):
  --host H          адрес привязки (127.0.0.1 — только локально; пусто — все)
  --prefix PATH     каталог установки [/opt/coreles] (и для Docker-режима)
  --data-dir PATH   каталог данных [/var/lib/coreles]
  --user NAME       системный пользователь сервиса [coreles]

Примеры:
  sudo bash install.sh                                  # спросит домен; Docker
  sudo bash install.sh --domain vpn.example.com --email admin@example.com
  sudo bash install.sh --yes                            # без вопросов: IP, Docker
  sudo bash install.sh --yes --port 8080                # IP: http://IP:8080/
  sudo bash install.sh --native --port 8080             # systemd без Docker

Управление после установки (Docker-режим):
  coreles url | status | logs | restart | doctor
  cd /opt/coreles && docker compose logs -f
EOF
}

# --- Аргументы ----------------------------------------------------------------
DOMAIN=""; DOMAIN_SET=0; EMAIL=""; EMAIL_SET=0
PORT=""; HOST=""; HOST_SET=0; PREFIX=""; DATA_DIR=""; SVC_USER=""
NO_START=0; OPEN_FIREWALL=0; ASSUME_YES=0; MODE_FLAG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --docker)     MODE_FLAG="docker"; shift ;;
    --native)     MODE_FLAG="native"; shift ;;
    --domain)     [ $# -ge 2 ] || die "Опция --domain требует значение (пустое: --domain \"\")"; DOMAIN="$2"; DOMAIN_SET=1; shift 2 ;;
    --domain=*)   DOMAIN="${1#*=}"; DOMAIN_SET=1; shift ;;
    --email)      [ $# -ge 2 ] || die "Опция --email требует значение"; EMAIL="$2"; EMAIL_SET=1; shift 2 ;;
    --email=*)    EMAIL="${1#*=}"; EMAIL_SET=1; shift ;;
    --port)       [ $# -ge 2 ] || die "Опция --port требует значение"; PORT="$2"; shift 2 ;;
    --port=*)     PORT="${1#*=}"; shift ;;
    --host)       [ $# -ge 2 ] || die "Опция --host требует значение"; HOST="$2"; HOST_SET=1; shift 2 ;;
    --host=*)     HOST="${1#*=}"; HOST_SET=1; shift ;;
    --prefix)     [ $# -ge 2 ] || die "Опция --prefix требует значение"; PREFIX="$2"; shift 2 ;;
    --prefix=*)   PREFIX="${1#*=}"; shift ;;
    --data-dir)   [ $# -ge 2 ] || die "Опция --data-dir требует значение"; DATA_DIR="$2"; shift 2 ;;
    --data-dir=*) DATA_DIR="${1#*=}"; shift ;;
    --user)       [ $# -ge 2 ] || die "Опция --user требует значение"; SVC_USER="$2"; shift 2 ;;
    --user=*)     SVC_USER="${1#*=}"; shift ;;
    --open-firewall) OPEN_FIREWALL=1; shift ;;
    --no-start)      NO_START=1; shift ;;
    --yes|-y)        ASSUME_YES=1; shift ;;
    -h|--help)       usage; exit 0 ;;
    *) die "Неизвестная опция: $1 (см. --help)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Нужны права root. Запустите скрипт через sudo: sudo bash $0"

# Служебные переменные (переопределяются автотестом установщика; обычно не задаются).
SERVICE_NAME="coreles"
CONF_DIR="${CORELES_CONF_DIR:-/etc/coreles}"
UNIT_DIR="${CORELES_UNIT_DIR:-/etc/systemd/system}"
BIN_DIR="${CORELES_BIN_DIR:-/usr/local/bin}"
CONF_FILE="$CONF_DIR/install.conf"

# Предыдущая установка (обновление сохраняет режим, домен, порты, пути).
CONF_VERSION=""; CONF_MODE=""; CONF_DOMAIN=""; CONF_EMAIL=""; CONF_PUBLIC_PORT=""; CONF_LOCAL_PORT=""
CONF_SERVICE_NAME=""; CONF_PORT=""; CONF_HOST=""; CONF_PREFIX=""; CONF_DATA_DIR=""; CONF_USER=""; CONF_CLI_PATH=""
if [ -r "$CONF_FILE" ]; then
  # shellcheck source=/dev/null
  . "$CONF_FILE"
fi
SERVICE_NAME="${CONF_SERVICE_NAME:-coreles}"

PREV_MODE=""
if [ "$CONF_MODE" = "docker" ] || [ "$CONF_MODE" = "native" ]; then
  PREV_MODE="$CONF_MODE"
elif [ -n "$CONF_PORT" ]; then
  PREV_MODE="native" # конфигурация старой версии (только systemd)
fi
MODE="${MODE_FLAG:-${PREV_MODE:-docker}}"
# Предыдущая версия установки (для информации в install.conf).
[ -n "$CONF_VERSION" ] || CONF_VERSION="$VERSION"

PREFIX="${PREFIX:-${CONF_PREFIX:-/opt/coreles}}"
DATA_DIR="${DATA_DIR:-${CONF_DATA_DIR:-/var/lib/coreles}}"
SVC_USER="${SVC_USER:-${CONF_USER:-coreles}}"

# --- Общие проверки / утилиты -------------------------------------------------
trim_slashes() {
  local v="$1"
  while [ "${#v}" -gt 1 ] && [ "${v%/}" != "$v" ]; do v="${v%/}"; done
  printf '%s' "$v"
}

validate_path() {
  local label="$1" val="$2"
  [ -n "$val" ] || die "$label не может быть пустым"
  case "$val" in /*) ;; *) die "$label должен быть абсолютным путём: $val" ;; esac
  [[ "$val" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "$label: недопустимые символы в пути: $val"
  case "$val" in *..*) die "$label не должен содержать «..»: $val" ;; esac
  [ "$val" != "/" ] || die "$label не может быть корнем /"
  case "$val" in
    /bin|/boot|/dev|/etc|/home|/lib|/lib32|/lib64|/media|/mnt|/opt|/proc|/root|/run|/sbin|/srv|/sys|/tmp|/usr|/var)
      die "$label не может быть системным каталогом: $val" ;;
  esac
}

PREFIX="$(trim_slashes "$PREFIX")"
DATA_DIR="$(trim_slashes "$DATA_DIR")"
validate_path "--prefix" "$PREFIX"
validate_path "--data-dir" "$DATA_DIR"
[ "$PREFIX" != "$DATA_DIR" ] || die "--prefix и --data-dir не должны совпадать"
case "$DATA_DIR" in "$PREFIX"/*) die "--data-dir не должен находиться внутри --prefix" ;; esac
case "$PREFIX" in "$DATA_DIR"/*) die "--prefix не должен находиться внутри --data-dir" ;; esac

ARCH_RAW="$(uname -m)"
case "$ARCH_RAW" in
  x86_64|amd64)  ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) die "Архитектура $ARCH_RAW не поддерживается готовыми сборками (есть amd64 и arm64)." ;;
esac

OS_NAME="неизвестно"; OS_ID=""; ID_LIKE=""
if [ -r /etc/os-release ]; then
  # Читаем в подоболочке: /etc/os-release задаёт свои VERSION/NAME/ID и не должен
  # затирать VERSION Coreles (иначе тег образа превращается в "24.04.4 LTS (Noble Numbat)").
  os_release_fields() {
    # shellcheck source=/dev/null
    ( set +u; . /etc/os-release >/dev/null 2>&1; printf '%s\n%s\n%s\n' "${PRETTY_NAME:-${NAME:-неизвестно}}" "${ID:-}" "${ID_LIKE:-}" )
  }
  { IFS= read -r OS_NAME || true; IFS= read -r OS_ID || true; IFS= read -r ID_LIKE || true; } < <(os_release_fields)
  [ -n "$OS_NAME" ] || OS_NAME="неизвестно"
fi
case " ${OS_ID} ${ID_LIKE} " in
  *" ubuntu "*|*" debian "*) : ;;
  *) warn "Система «$OS_NAME» не похожа на Ubuntu/Debian — продолжаю, но гарантируется только Ubuntu 22.04+." ;;
esac

http_get() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 3 "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO- --timeout=3 "$1"
  else
    return 127
  fi
}

port_listening() {
  command -v ss >/dev/null 2>&1 || return 1
  if ss -H -ltn 2>/dev/null | awk '{print $4}' | grep -E "[:.]${1}\$" >/dev/null; then
    return 0
  fi
  return 1
}

check_port_free() {
  local p="$1" label="$2"
  if port_listening "$p"; then
    die "Порт $p ($label) уже занят другим процессом. Освободите его или укажите другой порт."
  fi
}

HAVE_SYSTEMD=0
if [ -n "${CORELES_UNIT_DIR:-}" ]; then
  HAVE_SYSTEMD=1 # тестовый режим (systemctl подменяется заглушкой)
elif [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
  HAVE_SYSTEMD=1
fi

# --- Режим, домен, порты ------------------------------------------------------
PUBLIC_PORT=""
LOCAL_PORT=""
NATIVE_PORT=""
NATIVE_USER=""
CLI_PATH=""
HOST_BIND=""

normalize_domain() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//; s/\.$//'
}

if [ "$MODE" = "docker" ]; then
  [ "$HOST_SET" = 0 ] || warn "Опция --host используется только в native-режиме и здесь игнорируется."
  HOST=""
  if [ "$DOMAIN_SET" = 0 ]; then DOMAIN="${CONF_DOMAIN:-}"; fi
  if [ "$EMAIL_SET" = 0 ]; then EMAIL="${CONF_EMAIL:-}"; fi
  DOMAIN="$(normalize_domain "$DOMAIN")"
  if [ "$DOMAIN_SET" = 0 ] && [ -z "$DOMAIN" ] && [ "$ASSUME_YES" = 0 ] && [ -t 0 ]; then
    printf 'Домен для панели (например, vpn.example.com; Enter — доступ по IP): '
    read -r DOMAIN || DOMAIN=""
    DOMAIN="$(normalize_domain "$DOMAIN")"
  fi
  if [ -n "$DOMAIN" ]; then
    [[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || die "Некорректный домен: «$DOMAIN». Пример: vpn.example.com (или --domain \"\" для режима IP)."
  fi
  if [ -z "$DOMAIN" ] && [ "$EMAIL_SET" = 0 ]; then EMAIL=""; fi # режим IP: email из прежней установки не тянем
  if [ -n "$EMAIL" ]; then
    [[ "$EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "Некорректный email: «$EMAIL»"
  fi
  [ -z "$EMAIL" ] || [ -n "$DOMAIN" ] || die "--email имеет смысл только вместе с доменом (--domain)."

  if [ -n "$DOMAIN" ]; then
    if [ -n "$PORT" ]; then
      warn "В режиме домена Caddy слушает порты 80 и 443 (HTTPS); --port игнорируется."
    fi
    PORT=""
    PUBLIC_PORT="443" # фактически проверяются 80/tcp и 443/tcp
  else
    if [ -n "$PORT" ]; then
      PUBLIC_PORT="$PORT"
    elif [ "$PREV_MODE" = "docker" ] && [ -z "$CONF_DOMAIN" ] && [ -n "${CONF_PUBLIC_PORT:-}" ] && [ "$CONF_PUBLIC_PORT" != "443" ]; then
      PUBLIC_PORT="$CONF_PUBLIC_PORT" # обновление IP-установки: сохраняем прежний порт
    else
      PUBLIC_PORT=80
    fi
    [[ "$PUBLIC_PORT" =~ ^[0-9]+$ ]] || die "Порт должен быть числом: «$PUBLIC_PORT»"
    [ "$PUBLIC_PORT" -ge 1 ] && [ "$PUBLIC_PORT" -le 65535 ] || die "Порт вне диапазона 1–65535: $PUBLIC_PORT"
  fi
  CLI_PATH="$BIN_DIR/coreles"

  # Свободный локальный порт для проверки/отладки (127.0.0.1:LOCAL_PORT -> coreles:8080).
  # Порт прежнего Docker-стека переиспользуем: он освободится после compose down.
  CAND="${CONF_LOCAL_PORT:-18080}"
  [[ "$CAND" =~ ^[0-9]+$ ]] || CAND=18080
  OWN_PORT=""
  if [ "$PREV_MODE" = "docker" ] && [ -f "$PREFIX/compose.yml" ] && [ -n "${CONF_LOCAL_PORT:-}" ]; then
    OWN_PORT="$CONF_LOCAL_PORT"
  fi
  tries=0
  while :; do
    if [ "$CAND" -lt 1024 ] || [ "$CAND" -gt 65535 ]; then CAND=18080; fi
    if [ -n "$DOMAIN" ] || [ "$CAND" != "$PUBLIC_PORT" ]; then
      if [ "$CAND" = "$OWN_PORT" ] || ! port_listening "$CAND"; then LOCAL_PORT="$CAND"; break; fi
    fi
    CAND=$((CAND + 1)); tries=$((tries + 1))
    [ "$tries" -lt 200 ] || die "Не удалось подобрать локальный порт для проверки (18080+)."
  done
else
  # native (systemd)
  if [ -n "$DOMAIN" ]; then warn "Домен/Caddy используются только в Docker-режиме; в native-режиме настройте reverse proxy сами."; fi
  DOMAIN=""; EMAIL=""; DOMAIN_SET=0
  PORT="${PORT:-${CONF_PORT:-8080}}"
  [[ "$PORT" =~ ^[0-9]+$ ]] || die "Порт должен быть числом: «$PORT»"
  [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "Порт вне диапазона 1–65535: $PORT"
  if [ "$HOST_SET" = 0 ]; then HOST="${CONF_HOST:-}"; fi
  if [ -n "$HOST" ]; then
    [[ "$HOST" =~ ^[A-Za-z0-9._:-]+$ ]] || die "Недопустимый адрес привязки --host: «$HOST» (примеры: 127.0.0.1, ::1, 0.0.0.0)"
  fi
  [[ "$SVC_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || die "Недопустимое имя пользователя --user: «$SVC_USER»"
  NATIVE_PORT="$PORT"
  NATIVE_USER="$SVC_USER"
fi

# --- Заголовок ----------------------------------------------------------------
say "${C_BOLD}============================================================${C_OFF}"
say "${C_BOLD} Coreles $VERSION — установка на сервер (Local Mode / DEMO)${C_OFF}"
say " ОС: $OS_NAME · архитектура: $ARCH"
if [ "$MODE" = "docker" ]; then
  if [ -n "$DOMAIN" ]; then
    say " Режим: Docker · домен: $DOMAIN (HTTPS Let's Encrypt через Caddy)"
  else
    say " Режим: Docker · без домена → доступ по IP, HTTP-порт $PUBLIC_PORT"
  fi
else
  say " Режим: native (systemd, без Docker) · порт: $PORT"
fi
say " Каталог: $PREFIX · данные: $DATA_DIR"
say "${C_BOLD}============================================================${C_OFF}"

# --- Проверка DNS домена (предупреждение, не ошибка) ---------------------------
if [ "$MODE" = "docker" ] && [ -n "$DOMAIN" ] && command -v getent >/dev/null 2>&1; then
  RESOLVED_IPS="$(getent ahosts "$DOMAIN" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
  if [ -z "${RESOLVED_IPS// /}" ]; then
    warn "DNS: домен $DOMAIN пока не резолвится. Caddy выпустит сертификат только после того, как A/AAAA-запись домена будет указывать на этот сервер."
  else
    SERVER_IPS="$(hostname -I 2>/dev/null || true) $(ip -4 -o addr show scope global 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | tr '\n' ' ' || true)"
    PUBLIC_IP="$(http_get https://api.ipify.org 2>/dev/null | tr -d '[:space:]' || true)"
    DNS_OK=0
    for ip in $RESOLVED_IPS; do
      case " $SERVER_IPS $PUBLIC_IP " in *" $ip "*) DNS_OK=1 ;; esac
    done
    if [ "$DNS_OK" != 1 ]; then
      warn "DNS: домен $DOMAIN указывает на [$RESOLVED_IPS], а адреса сервера: [$(echo "$SERVER_IPS $PUBLIC_IP" | tr '\n' ' ')]. Продолжаю, но Let's Encrypt не выпустит сертификат, пока A/AAAA-запись не указывает на этот сервер, а порты 80/443 открыты."
    fi
  fi
fi

# --- Источник файлов (архив или репозиторий) ----------------------------------
SRC_BIN=""; SRC_WEB=""; SRC_PROTOCOLS=""; SRC_CLI=""; SOURCE_DESC=""
if [ -f "$SCRIPT_DIR/bin/coreles-core" ] && [ -f "$SCRIPT_DIR/web/index.html" ]; then
  SRC_BIN="$SCRIPT_DIR/bin/coreles-core"
  SRC_WEB="$SCRIPT_DIR/web"
  SRC_PROTOCOLS="$SCRIPT_DIR/protocols"
  SRC_CLI="$SCRIPT_DIR/coreles-cli.sh.in"
  SOURCE_DESC="готовый архив"
else
  ROOT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
  SRC_BIN="$ROOT_DIR/core/coreles-core-linux-$ARCH"
  if [ ! -f "$SRC_BIN" ]; then
    if [ -f "$ROOT_DIR/core/go.mod" ] && command -v go >/dev/null 2>&1; then
      say "Готовый бинарник не найден — собираю ядро из исходников (Go, linux/$ARCH)…"
      if ! ( cd "$ROOT_DIR/core" && CGO_ENABLED=0 GOOS=linux GOARCH="$ARCH" go build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o "coreles-core-linux-$ARCH" ./cmd/coreles-core ); then
        die "Не удалось собрать ядро. Нужен Go 1.24+ или готовый архив coreles-$VERSION-linux-$ARCH.tar.gz."
      fi
    else
      die "Не найден бинарник $ROOT_DIR/core/coreles-core-linux-$ARCH. Используйте готовый архив coreles-$VERSION-linux-$ARCH.tar.gz (см. README) или установите Go 1.24+."
    fi
  fi
  SRC_WEB="$ROOT_DIR/panel/dist"
  if [ ! -f "$SRC_WEB/index.html" ]; then
    if [ -f "$ROOT_DIR/panel/package.json" ] && command -v npm >/dev/null 2>&1; then
      say "Собранная панель не найдена — собираю (npm install && npm run build)…"
      if ! ( cd "$ROOT_DIR/panel" && { [ -d node_modules ] || npm install --no-fund --no-audit; } && npm run build ); then
        die "Не удалось собрать панель. Нужны Node.js 18+ и npm (или используйте готовый архив)."
      fi
    else
      die "Не найдена собранная панель $ROOT_DIR/panel/dist. Используйте готовый архив или установите Node.js 18+ и npm."
    fi
  fi
  SRC_PROTOCOLS="$ROOT_DIR/core/internal/protocols/templates"
  SRC_CLI="$ROOT_DIR/installer/coreles-cli.sh.in"
  SOURCE_DESC="репозиторий ($ROOT_DIR)"
fi
[ -f "$SRC_CLI" ] || die "Не найден шаблон CLI: $SRC_CLI"
compgen -G "$SRC_PROTOCOLS/*.yaml" >/dev/null || die "Не найдены заготовки протоколов (*.yaml) в $SRC_PROTOCOLS"
say "Источник: $SOURCE_DESC"

# --- Общие функции установки файлов -------------------------------------------
install_files() {
  install -d -m 0755 "$PREFIX" || die "Не удалось создать каталог $PREFIX"
  install -m 0755 "$SRC_BIN" "$PREFIX/coreles-core.new" || die "Не удалось скопировать бинарник"
  mv -f "$PREFIX/coreles-core.new" "$PREFIX/coreles-core" || die "Не удалось заменить бинарник"

  rm -rf "$PREFIX/web.new" "$PREFIX/web.old"
  install -d -m 0755 "$PREFIX/web.new" || die "Не удалось создать $PREFIX/web.new"
  cp -a "$SRC_WEB/." "$PREFIX/web.new/" || die "Не удалось скопировать панель"
  chmod -R u=rwX,go=rX "$PREFIX/web.new"
  if [ -d "$PREFIX/web" ]; then mv "$PREFIX/web" "$PREFIX/web.old" || die "Не удалось заменить панель"; fi
  mv "$PREFIX/web.new" "$PREFIX/web" || die "Не удалось активировать новую панель"
  rm -rf "$PREFIX/web.old"

  rm -rf "$PREFIX/protocols.new" "$PREFIX/protocols.old"
  install -d -m 0755 "$PREFIX/protocols.new" || die "Не удалось создать $PREFIX/protocols.new"
  cp -a "$SRC_PROTOCOLS/." "$PREFIX/protocols.new/" || die "Не удалось скопировать заготовки протоколов"
  chmod -R u=rwX,go=rX "$PREFIX/protocols.new"
  if [ -d "$PREFIX/protocols" ]; then mv "$PREFIX/protocols" "$PREFIX/protocols.old"; fi
  mv "$PREFIX/protocols.new" "$PREFIX/protocols" || die "Не удалось активировать заготовки протоколов"
  rm -rf "$PREFIX/protocols.old"
  ok "Файлы: $PREFIX/coreles-core · $PREFIX/web · $PREFIX/protocols (заготовки протоколов, YAML)"
}

config_path() { printf '%s' "$1"; }
write_conf() {
  # $1 mode, $2 domain, $3 email, $4 public_port, $5 local_port, $6 native_port, $7 host, $8 user, $9 cli_path
  install -d -m 0755 "$CONF_DIR" || die "Не удалось создать $CONF_DIR"
  cat > "$CONF_FILE" <<EOF
# Создано install.sh — параметры установки Coreles (обновление и удаление).
CONF_VERSION="$VERSION"
CONF_MODE="$1"
CONF_DOMAIN="$2"
CONF_EMAIL="$3"
CONF_PUBLIC_PORT="$4"
CONF_LOCAL_PORT="$5"
CONF_SERVICE_NAME="$SERVICE_NAME"
CONF_PORT="$6"
CONF_HOST="$7"
CONF_PREFIX="$PREFIX"
CONF_DATA_DIR="$DATA_DIR"
CONF_USER="$8"
CONF_CLI_PATH="$9"
EOF
  chmod 0644 "$CONF_FILE"
  ok "Параметры установки: $CONF_FILE"
}

# ============================================================================
#  DOCKER-РЕЖИМ (по умолчанию): Docker + Caddy (домен→HTTPS, иначе IP→HTTP)
# ============================================================================
if [ "$MODE" = "docker" ]; then
  COMPOSE_KIND=""

  ensure_docker() {
    if ! command -v docker >/dev/null 2>&1; then
      say "Шаг: Docker не найден — устанавливаю автоматически (get.docker.com)…"
      local dl="" script=""
      if command -v curl >/dev/null 2>&1; then
        dl="curl"
      elif command -v wget >/dev/null 2>&1; then
        dl="wget"
      else
        die "Для автоустановки Docker нужен curl или wget. Установите Docker вручную: https://docs.docker.com/engine/install/ubuntu/"
      fi
      script="$(mktemp 2>/dev/null || echo "/tmp/coreles-get-docker.$$.sh")"
      if [ "$dl" = "curl" ]; then
        if ! curl -fsSL --max-time 180 https://get.docker.com -o "$script"; then
          rm -f "$script"; die "Не удалось скачать https://get.docker.com (нужен доступ в интернет)."
        fi
      else
        if ! wget -qO "$script" https://get.docker.com; then
          rm -f "$script"; die "Не удалось скачать https://get.docker.com (нужен доступ в интернет)."
        fi
      fi
      if ! sh "$script"; then rm -f "$script"; die "Скрипт установки Docker завершился с ошибкой. Установите Docker вручную и повторите."; fi
      rm -f "$script"
      ok "Docker установлен."
    else
      say "Docker уже установлен: $(docker --version 2>/dev/null | head -n1 || true)"
    fi
    systemctl enable --now docker >/dev/null 2>&1 || true
    local tries=1
    while ! docker info >/dev/null 2>&1; do
      [ "$tries" -lt 30 ] || die "Docker установлен, но демон не отвечает. Проверьте: systemctl status docker"
      sleep 0.5; tries=$((tries + 1))
    done

    if docker compose version >/dev/null 2>&1; then COMPOSE_KIND="plugin"; return 0; fi
    if command -v docker-compose >/dev/null 2>&1; then COMPOSE_KIND="standalone"; return 0; fi

    say "Плагин Docker Compose не найден — устанавливаю…"
    if command -v apt-get >/dev/null 2>&1; then
      apt-get update -y >/dev/null 2>&1 || true
      DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose-plugin >/dev/null 2>&1 \
        || DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose-v2 >/dev/null 2>&1 || true
    fi
    if docker compose version >/dev/null 2>&1; then COMPOSE_KIND="plugin"; return 0; fi

    local carch=""
    case "$ARCH" in amd64) carch="x86_64" ;; arm64) carch="aarch64" ;; esac
    install -d -m 0755 /usr/local/lib/docker/cli-plugins
    if command -v curl >/dev/null 2>&1 \
      && curl -fsSL --max-time 180 "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-${carch}" -o /usr/local/lib/docker/cli-plugins/docker-compose; then
      chmod 0755 /usr/local/lib/docker/cli-plugins/docker-compose
    else
      rm -f /usr/local/lib/docker/cli-plugins/docker-compose
    fi
    if docker compose version >/dev/null 2>&1; then COMPOSE_KIND="plugin"; return 0; fi
    die "Не удалось установить Docker Compose. Установите вручную: sudo apt-get install -y docker-compose-plugin (или docker-compose-v2) и повторите."
  }

  compose() {
    if [ "$COMPOSE_KIND" = "standalone" ]; then
      docker-compose -f "$PREFIX/compose.yml" "$@"
    else
      docker compose -f "$PREFIX/compose.yml" "$@"
    fi
  }

  # Миграция с native-режима: останавливаем systemd-сервис.
  if [ "$PREV_MODE" = "native" ] && [ "$HAVE_SYSTEMD" = 1 ]; then
    say "Шаг: остановка прежнего native-сервиса $SERVICE_NAME…"
    systemctl disable --now "$SERVICE_NAME.service" >/dev/null 2>&1 || true
    rm -f "$UNIT_DIR/$SERVICE_NAME.service"
    systemctl daemon-reload >/dev/null 2>&1 || true
  fi

  if [ "$NO_START" = 0 ]; then
    ensure_docker
    if [ -f "$PREFIX/compose.yml" ]; then
      say "Шаг: остановка предыдущего стека Coreles…"
      compose down --remove-orphans >/dev/null 2>&1 || true
    fi
  fi

  # Порты: публичные + локальный (после остановки старого стека; при --no-start не проверяем).
  if [ "$NO_START" = 0 ]; then
    if [ -z "$DOMAIN" ]; then
      check_port_free "$PUBLIC_PORT" "публичный HTTP"
    else
      check_port_free 80 "HTTP (ACME + редирект на HTTPS)"
      check_port_free 443 "HTTPS"
    fi
    if port_listening "$LOCAL_PORT"; then
      die "Локальный порт 127.0.0.1:$LOCAL_PORT уже занят. Укажите другой через переменную CORELES_LOCAL_PORT или освободите его."
    fi
  fi

  say "Шаг: установка файлов в $PREFIX…"
  install_files
  install -d -m 0750 "$DATA_DIR" || die "Не удалось создать каталог данных $DATA_DIR"
  chown -R 10001:10001 "$DATA_DIR" || die "Не удалось назначить владельца данных (10001:10001): $DATA_DIR"
  ok "Каталог данных: $DATA_DIR (UID/GID 10001, пользователь coreles в контейнере)"

  cat > "$PREFIX/Dockerfile" <<'EOF'
# Сгенерировано Coreles install.sh. Образ собирается из готовых бинарника и панели.
FROM alpine:3.20
RUN addgroup -g 10001 -S coreles && adduser -u 10001 -S -D -H -G coreles coreles
WORKDIR /app
COPY coreles-core /app/coreles-core
COPY web /app/web
COPY protocols /app/protocols
RUN mkdir -p /data && chown coreles:coreles /data
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/app/coreles-core"]
CMD ["-addr", ":8080", "-data", "/data/coreles-data.json", "-web", "/app/web"]
EOF
  chmod 0644 "$PREFIX/Dockerfile"

  if [ -n "$DOMAIN" ]; then
    {
      if [ -n "$EMAIL" ]; then
        printf '{\n\temail %s\n}\n\n' "$EMAIL"
      fi
      printf '%s {\n\tencode zstd gzip\n\treverse_proxy coreles:8080\n}\n' "$DOMAIN"
    } > "$PREFIX/Caddyfile"
  else
    printf '{\n\tauto_https off\n}\n\n:80 {\n\tencode zstd gzip\n\treverse_proxy coreles:8080\n}\n' > "$PREFIX/Caddyfile"
  fi
  chmod 0644 "$PREFIX/Caddyfile"

  {
    say "# Сгенерировано Coreles install.sh ($VERSION). Режим: $([ -n "$DOMAIN" ] && echo "домен $DOMAIN (HTTPS через Caddy)" || echo "доступ по IP, HTTP-порт $PUBLIC_PORT")."
    say "services:"
    say "  coreles:"
    say "    build:"
    say "      context: ."
    say "      dockerfile: Dockerfile"
    say "    image: coreles:$VERSION"
    say "    container_name: coreles-app"
    say "    restart: unless-stopped"
    say "    security_opt:"
    say "      - no-new-privileges:true"
    say "    volumes:"
    say "      - $DATA_DIR:/data"
    say "    ports:"
    say "      - \"127.0.0.1:$LOCAL_PORT:8080\""
    say "    healthcheck:"
    say "      test: [\"CMD\", \"wget\", \"-qO-\", \"http://127.0.0.1:8080/api/v1/health\"]"
    say "      interval: 15s"
    say "      timeout: 5s"
    say "      retries: 3"
    say "      start_period: 5s"
    say "  caddy:"
    say "    image: caddy:2-alpine"
    say "    container_name: coreles-caddy"
    say "    restart: unless-stopped"
    say "    depends_on:"
    say "      - coreles"
    say "    security_opt:"
    say "      - no-new-privileges:true"
    say "    ports:"
    if [ -n "$DOMAIN" ]; then
      say "      - \"80:80\""
      say "      - \"443:443\""
      say "      - \"443:443/udp\""
    else
      say "      - \"$PUBLIC_PORT:80\""
    fi
    say "    volumes:"
    say "      - $DATA_DIR/caddy-data:/data"
    say "      - $DATA_DIR/caddy-config:/config"
    say "      - $PREFIX/Caddyfile:/etc/caddy/Caddyfile:ro"
  } > "$PREFIX/compose.yml"
  chmod 0644 "$PREFIX/compose.yml"

  # CLI управления `coreles` (аналог mikan: url / status / logs / restart / doctor).
  install -d -m 0755 "$BIN_DIR" || die "Не удалось создать $BIN_DIR"
  sed -e "s|@PREFIX@|$PREFIX|g" -e "s|@CONF_FILE@|$CONF_FILE|g" "$SRC_CLI" > "$BIN_DIR/coreles.new" || die "Не удалось создать CLI coreles"
  chmod 0755 "$BIN_DIR/coreles.new"
  mv -f "$BIN_DIR/coreles.new" "$BIN_DIR/coreles"
  ok "CLI управления: $CLI_PATH (coreles url | status | logs | restart | doctor)"

  write_conf "docker" "$DOMAIN" "$EMAIL" "$PUBLIC_PORT" "$LOCAL_PORT" "" "$HOST" "" "$CLI_PATH"

  if [ "$NO_START" = 1 ]; then
    ok "Файлы установлены (Docker-режим). Запуск пропущен (--no-start)."
    say "Запустить вручную: cd $PREFIX && docker compose up -d --build   (затем: coreles url)"
    exit 0
  fi

  say "Шаг: сборка образа и запуск контейнеров (coreles + caddy)…"
  if ! compose up -d --build --remove-orphans; then
    die "docker compose не смог собрать/запустить стек. Проверьте: cd $PREFIX && docker compose logs --tail=50"
  fi

  say "Шаг: проверка готовности (127.0.0.1:$LOCAL_PORT)…"
  ready=0; attempt=1
  while [ "$attempt" -le 60 ]; do
    if http_get "http://127.0.0.1:$LOCAL_PORT/api/v1/health" 2>/dev/null | grep -E '"status"[[:space:]]*:[[:space:]]*"ok"' >/dev/null 2>&1 \
       && http_get "http://127.0.0.1:$LOCAL_PORT/" 2>/dev/null | grep -i 'coreles' >/dev/null 2>&1; then
      ready=1; break
    fi
    sleep 0.5; attempt=$((attempt + 1))
  done
  if [ "$ready" != 1 ]; then
    warn "Контейнер Coreles не ответил за 30 секунд. Диагностика:"
    compose ps 2>&1 | sed -n '1,20p' || true
    compose logs --tail=40 2>&1 | sed -n '1,60p' || true
    die "Проверка не пройдена. Журнал: cd $PREFIX && docker compose logs --tail=100"
  fi
  ok "Ядро отвечает: {\"status\":\"ok\"} · панель отдаётся."

  if [ -n "$DOMAIN" ]; then
    # Caddy — отдельный контейнер; проверяем проксирование по HTTPS (сертификат может выпускаться не сразу).
    HTTPS_OK=0
    if command -v curl >/dev/null 2>&1; then
      if curl -fsS --max-time 6 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/v1/health" 2>/dev/null | grep -E '"status"[[:space:]]*:[[:space:]]*"ok"' >/dev/null 2>&1; then
        HTTPS_OK=1
      fi
    fi
    if [ "$HTTPS_OK" = 1 ]; then
      ok "HTTPS через Caddy работает: https://$DOMAIN/"
    else
      warn "Проверка https://$DOMAIN/ изнутри сервера не прошла (сертификат ещё выпускается, DNS не указывает на сервер или закрыты порты 80/443)."
      warn "Caddy продолжит попытки; журнал: cd $PREFIX && docker compose logs caddy"
    fi
  else
    HOSTPORT=""; [ "$PUBLIC_PORT" = 80 ] || HOSTPORT=":$PUBLIC_PORT"
    PURL="http://127.0.0.1$HOSTPORT"
    if http_get "$PURL/api/v1/health" 2>/dev/null | grep -E '"status"[[:space:]]*:[[:space:]]*"ok"' >/dev/null 2>&1; then
      ok "Caddy проксирует панель: $PURL/"
    else
      warn "Caddy пока не отвечает на $PURL/ — проверьте: cd $PREFIX && docker compose logs caddy"
    fi
  fi

  if [ "$OPEN_FIREWALL" = 1 ]; then
    if command -v ufw >/dev/null 2>&1; then
      if LC_ALL=C ufw status 2>/dev/null | grep -E '^Status: active' >/dev/null; then
        if [ -n "$DOMAIN" ]; then LC_ALL=C ufw allow 80/tcp >/dev/null; LC_ALL=C ufw allow 443/tcp >/dev/null; LC_ALL=C ufw allow 443/udp >/dev/null; ok "UFW: открыты 80/tcp, 443/tcp, 443/udp."; else LC_ALL=C ufw allow "$PUBLIC_PORT/tcp" >/dev/null; ok "UFW: открыт $PUBLIC_PORT/tcp."; fi
      else
        warn "UFW установлен, но не активен — правила не добавлены."
      fi
    else
      warn "ufw не установлен — откройте порты в firewall / security group облака вручную."
    fi
  fi

  SERVER_IPS="$(hostname -I 2>/dev/null | tr '\n' ' ' | awk '{$1=$1; print}' || true)"
  FIRST_IP="${SERVER_IPS%% *}"; [ -n "$FIRST_IP" ] || FIRST_IP="<IP-сервера>"
  if [ -n "$DOMAIN" ]; then
    NET_URL="https://$DOMAIN/"
  else
    HOSTPORT=""; [ "$PUBLIC_PORT" = 80 ] || HOSTPORT=":$PUBLIC_PORT"
    NET_URL="http://$FIRST_IP$HOSTPORT/"
  fi

  echo
  ok "Coreles $VERSION установлен и запущен в Docker (Local Mode, DEMO)."
  cat <<EOF

  Панель:            $NET_URL
  Панель (локально): http://127.0.0.1:$LOCAL_PORT/   (loopback для проверки/SSH-туннеля)
  API health:        http://127.0.0.1:$LOCAL_PORT/api/v1/health

  Управление:        coreles url | status | logs | restart | doctor
                     cd $PREFIX && docker compose ps
                     cd $PREFIX && docker compose logs -f

  Файлы:
    compose.yml / Caddyfile / Dockerfile:  $PREFIX
    бинарник и панель (в образе):          $PREFIX/coreles-core, $PREFIX/web
    заготовки протоколов (STUB, YAML):     $PREFIX/protocols  (в контейнере: /app/protocols)
    данные:                                $DATA_DIR/coreles-data.json
    параметры установки:                   $CONF_FILE

  Обновление:  sudo bash install.sh          (данные, домен и порты сохраняются)
  Удаление:    sudo bash uninstall.sh        (данные сохраняются)
               sudo bash uninstall.sh --purge (удалить и данные)
EOF
  if [ -n "$DOMAIN" ]; then
    say "  HTTPS-сертификат: Caddy (Let's Encrypt) выпускает и продлевает его автоматически;"
    say "  нужны A/AAAA-запись $DOMAIN → этот сервер и открытые 80/tcp, 443/tcp (и 443/udp для HTTP/3)."
  elif command -v ufw >/dev/null 2>&1 && LC_ALL=C ufw status 2>/dev/null | grep -E '^Status: active' >/dev/null; then
    say "  UFW активен: доступ извне откроет команда  sudo ufw allow $PUBLIC_PORT/tcp"
  fi
  cat <<EOF

  ВАЖНО (Local Mode, DEMO): в сборке нет аутентификации, реальных сетевых
  подключений и проверок доступности. Не публикуйте панель в интернете без
  firewall, VPN или reverse proxy с TLS и аутентификацией (пример:
  deploy/nginx-coreles.conf.example; в Docker-режиме Caddy уже даёт HTTPS,
  но собственной авторизации у панели нет).
EOF
  exit 0
fi

# ============================================================================
#  NATIVE-РЕЖИМ (--native): systemd-сервис без Docker
# ============================================================================
say "Шаг 1/6. Подготовка ($PREFIX)…"

# Миграция с Docker-режима: останавливаем стек и убираем docker-файлы.
if [ "$PREV_MODE" = "docker" ] && [ -f "$PREFIX/compose.yml" ] && command -v docker >/dev/null 2>&1; then
  say "  Останавливаю прежний Docker-стек Coreles…"
  if docker compose version >/dev/null 2>&1; then
    docker compose -f "$PREFIX/compose.yml" down --remove-orphans >/dev/null 2>&1 || true
  elif command -v docker-compose >/dev/null 2>&1; then
    docker-compose -f "$PREFIX/compose.yml" down --remove-orphans >/dev/null 2>&1 || true
  fi
fi
rm -f "$PREFIX/Dockerfile" "$PREFIX/compose.yml" "$PREFIX/Caddyfile"
rm -rf "$DATA_DIR/caddy-data" "$DATA_DIR/caddy-config"
if [ -n "$CONF_CLI_PATH" ]; then rm -f "$CONF_CLI_PATH"; fi
rm -f "$BIN_DIR/coreles"

if [ "$HAVE_SYSTEMD" = 1 ] && systemctl is-active --quiet "$SERVICE_NAME.service" 2>/dev/null; then
  say "  Останавливаю предыдущую версию сервиса $SERVICE_NAME…"
  systemctl stop "$SERVICE_NAME.service" || true
fi
check_port_free "$PORT" "порт панели/API"

say "Шаг 2/6. Системный пользователь $SVC_USER…"
if ! id -u "$SVC_USER" >/dev/null 2>&1; then
  NOLOGIN_PATH="$(command -v nologin 2>/dev/null || true)"
  [ -n "$NOLOGIN_PATH" ] || NOLOGIN_PATH="/usr/sbin/nologin"
  if ! useradd --system --user-group --home-dir "$DATA_DIR" --no-create-home --shell "$NOLOGIN_PATH" "$SVC_USER"; then
    die "Не удалось создать системного пользователя $SVC_USER"
  fi
  ok "Создан системный пользователь $SVC_USER (без входа в систему)."
else
  say "  Пользователь $SVC_USER уже существует — использую его."
fi
SVC_GROUP="$(id -gn "$SVC_USER" 2>/dev/null || true)"
[ -n "$SVC_GROUP" ] || SVC_GROUP="$SVC_USER"

say "Шаг 3/6. Установка файлов…"
install_files
install -d -m 0750 "$DATA_DIR" || die "Не удалось создать каталог данных $DATA_DIR"
chown -R "$SVC_USER:$SVC_GROUP" "$DATA_DIR" || die "Не удалось назначить владельца данных ($SVC_USER:$SVC_GROUP)"
ok "Каталог данных: $DATA_DIR (владелец $SVC_USER:$SVC_GROUP)"

HOST_BIND="$HOST"
case "$HOST_BIND" in
  "" ) ADDR=":$PORT" ;;
  *:* ) case "$HOST_BIND" in \[*\]) ADDR="$HOST_BIND:$PORT" ;; *) ADDR="[$HOST_BIND]:$PORT" ;; esac ;;
  * ) ADDR="$HOST_BIND:$PORT" ;;
esac

UNIT_FILE="$UNIT_DIR/$SERVICE_NAME.service"
if [ "$HAVE_SYSTEMD" = 1 ]; then
  say "Шаг 4/6. systemd unit и параметры…"
  install -d -m 0755 "$UNIT_DIR" || die "Не удалось создать $UNIT_DIR"
  cat > "$UNIT_FILE" <<EOF
[Unit]
Description=Coreles Core + Panel (Local Mode demo)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SVC_USER
Group=$SVC_GROUP
WorkingDirectory=$DATA_DIR
ExecStart=$PREFIX/coreles-core -addr $ADDR -data $DATA_DIR/coreles-data.json -web $PREFIX/web
Restart=on-failure
RestartSec=3
TimeoutStopSec=10
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
ReadWritePaths=$DATA_DIR

[Install]
WantedBy=multi-user.target
EOF
  chmod 0644 "$UNIT_FILE" || die "Не удалось выставить права на $UNIT_FILE"
  ok "systemd unit: $UNIT_FILE"
  write_conf "native" "" "" "" "" "$NATIVE_PORT" "$HOST" "$NATIVE_USER" ""
else
  say "Шаг 4/6. systemd не обнаружен — unit не создаётся."
  write_conf "native" "" "" "" "" "$NATIVE_PORT" "$HOST" "$NATIVE_USER" ""
fi

if [ "$HAVE_SYSTEMD" = 0 ]; then
  say ""
  ok "Файлы установлены (native-режим)."
  say "Ручной запуск:"
  say "  \"$PREFIX/coreles-core\" -addr \"$ADDR\" -data \"$DATA_DIR/coreles-data.json\" -web \"$PREFIX/web\""
  say "Для автозапуска нужен systemd (обычный сервер Ubuntu 22.04+)."
  exit 0
fi

say "Шаг 5/6. Запуск сервиса $SERVICE_NAME.service…"
systemctl daemon-reload || die "systemctl daemon-reload завершился с ошибкой"
systemctl enable "$SERVICE_NAME.service" >/dev/null || die "Не удалось включить сервис в автозагрузку"
if [ "$NO_START" = 1 ]; then
  ok "Сервис включён в автозагрузку; запуск пропущен (--no-start)."
  say "Запустить вручную: sudo systemctl start $SERVICE_NAME"
  exit 0
fi
systemctl restart "$SERVICE_NAME.service" || die "Не удалось запустить сервис $SERVICE_NAME. Журнал: journalctl -u $SERVICE_NAME -n 50 --no-pager"

CHECK_HOST="$HOST"
case "$CHECK_HOST" in
  ""|0.0.0.0|"::"|"[::]") CHECK_HOST="127.0.0.1" ;;
esac
case "$CHECK_HOST" in
  \[*\]) : ;;
  *:*)   CHECK_HOST="[$CHECK_HOST]" ;;
esac
BASE_URL="http://$CHECK_HOST:$PORT"
HEALTH_URL="$BASE_URL/api/v1/health"

say "Шаг 6/6. Проверка: $HEALTH_URL и панель $BASE_URL/…"
ready=0; attempt=1
while [ "$attempt" -le 30 ]; do
  if http_get "$HEALTH_URL" 2>/dev/null | grep -E '"status"[[:space:]]*:[[:space:]]*"ok"' >/dev/null 2>&1 \
     && http_get "$BASE_URL/" 2>/dev/null | grep -i 'coreles' >/dev/null 2>&1; then
    ready=1; break
  fi
  sleep 0.5; attempt=$((attempt + 1))
done
if [ "$ready" != 1 ]; then
  warn "Сервис не ответил за 15 секунд. Диагностика:"
  systemctl status "$SERVICE_NAME.service" --no-pager -l 2>&1 | sed -n '1,25p' || true
  say "--- журнал (последние 30 строк) ---"
  journalctl -u "$SERVICE_NAME.service" -n 30 --no-pager 2>&1 | sed -n '1,40p' || true
  die "Проверка не пройдена. Журнал: journalctl -u $SERVICE_NAME -n 50 --no-pager"
fi
ok "API отвечает: {\"status\":\"ok\"} · панель отдаётся (HTTP 200)."

if [ "$OPEN_FIREWALL" = 1 ]; then
  if command -v ufw >/dev/null 2>&1; then
    if LC_ALL=C ufw status 2>/dev/null | grep -E '^Status: active' >/dev/null; then
      LC_ALL=C ufw allow "$PORT/tcp" >/dev/null && ok "UFW: порт $PORT/tcp открыт."
    else
      warn "UFW установлен, но не активен — правило не добавлено."
    fi
  else
    warn "ufw не установлен — откройте порт $PORT/tcp в firewall / security group облака вручную."
  fi
fi

SERVER_IPS="$(hostname -I 2>/dev/null | tr '\n' ' ' | awk '{$1=$1; print}' || true)"
FIRST_IP="${SERVER_IPS%% *}"; [ -n "$FIRST_IP" ] || FIRST_IP="<IP-сервера>"

echo
ok "Coreles $VERSION установлен и запущен (native, systemd; Local Mode DEMO)."
cat <<EOF

  Панель (с сервера):  $BASE_URL/
  Панель (по сети):    http://$FIRST_IP:$PORT/
  API health:          $HEALTH_URL

  Управление сервисом ($SERVICE_NAME.service):
    sudo systemctl status $SERVICE_NAME
    sudo systemctl restart $SERVICE_NAME
    sudo journalctl -u $SERVICE_NAME -f

  Файлы:
    бинарник:   $PREFIX/coreles-core
    панель:     $PREFIX/web
    заготовки протоколов (STUB, YAML): $PREFIX/protocols
    данные:     $DATA_DIR/coreles-data.json
    параметры:  $CONF_FILE
    сервис:     $UNIT_FILE

  Обновление:  sudo bash install.sh --native   (данные и настройки сохраняются)
  Удаление:    sudo bash uninstall.sh          (данные сохраняются)
               sudo bash uninstall.sh --purge  (удалить и данные)
EOF

if command -v ufw >/dev/null 2>&1 && LC_ALL=C ufw status 2>/dev/null | grep -E '^Status: active' >/dev/null; then
  say "  UFW активен: доступ извне откроет команда  sudo ufw allow $PORT/tcp"
  say "  (на облачных серверах также откройте порт $PORT в security group)."
fi

cat <<EOF

  ВАЖНО (Local Mode, DEMO): в сборке нет аутентификации, реальных сетевых
  подключений и проверок доступности. Не публикуйте порт $PORT в интернете без
  firewall, VPN или reverse proxy с TLS и аутентификацией
  (пример конфигурации nginx: deploy/nginx-coreles.conf.example).
EOF
