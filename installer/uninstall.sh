#!/usr/bin/env bash
# ============================================================================
#  Coreles — удаление установки на сервере Ubuntu / Debian.
#
#  Docker-режим (по умолчанию): останавливает и удаляет контейнеры coreles +
#  caddy, локальный образ coreles, CLI `coreles`, compose/Caddyfile, файлы в
#  /opt/coreles. Данные (/var/lib/coreles) сохраняются.
#  Native-режим: останавливает и удаляет systemd-сервис, бинарник и панель.
#  С флагом --purge удаляет также данные (/var/lib/coreles) и (в native)
#  системного пользователя coreles.
# ============================================================================
set -euo pipefail

if [ -t 1 ]; then
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_OFF=$'\033[0m'
else
  C_OK=''; C_WARN=''; C_ERR=''; C_OFF=''
fi
say()  { printf '%s\n' "$*"; }
ok()   { printf '%s[OK]%s %s\n' "$C_OK" "$C_OFF" "$*"; }
warn() { printf '%s[!]%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }
die()  { printf '%s[ОШИБКА]%s %s\n' "$C_ERR" "$C_OFF" "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Удаление Coreles с сервера Ubuntu / Debian.

Использование:
  sudo bash uninstall.sh [--purge] [--yes]

Опции:
  --purge   удалить также данные (/var/lib/coreles: серверы, клиенты, темы,
            настройки, журнал, сертификаты Caddy) и системного пользователя
            coreles (если он создавался native-режимом)
  --yes     не спрашивать подтверждение при --purge (для скриптов/CI)
  -h, --help

Без --purge данные сохраняются — их можно забрать или удалить вручную.
EOF
}

PURGE=0; ASSUME_YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --purge) PURGE=1; shift ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Неизвестная опция: $1 (см. --help)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Нужны права root. Запустите: sudo bash $0 $*"

SERVICE_NAME="coreles"
CONF_DIR="${CORELES_CONF_DIR:-/etc/coreles}"
UNIT_DIR="${CORELES_UNIT_DIR:-/etc/systemd/system}"
CONF_FILE="$CONF_DIR/install.conf"
PREFIX="/opt/coreles"
DATA_DIR="/var/lib/coreles"
SVC_USER="coreles"
MODE=""
DOMAIN=""
CLI_PATH=""
LOCAL_PORT=""
PUBLIC_PORT=""
VERSION=""
CONF_VERSION=""; CONF_MODE=""; CONF_DOMAIN=""; CONF_PREFIX=""; CONF_DATA_DIR=""; CONF_USER=""
CONF_SERVICE_NAME=""; CONF_PORT=""; CONF_CLI_PATH=""; CONF_LOCAL_PORT=""; CONF_PUBLIC_PORT=""

if [ -r "$CONF_FILE" ]; then
  # shellcheck source=/dev/null
  . "$CONF_FILE"
  SERVICE_NAME="${CONF_SERVICE_NAME:-$SERVICE_NAME}"
  PREFIX="${CONF_PREFIX:-$PREFIX}"
  DATA_DIR="${CONF_DATA_DIR:-$DATA_DIR}"
  SVC_USER="${CONF_USER:-$SVC_USER}"
  CLI_PATH="${CONF_CLI_PATH:-$CLI_PATH}"
  DOMAIN="${CONF_DOMAIN:-$DOMAIN}"
  LOCAL_PORT="${CONF_LOCAL_PORT:-$LOCAL_PORT}"
  PUBLIC_PORT="${CONF_PUBLIC_PORT:-$PUBLIC_PORT}"
  VERSION="${CONF_VERSION:-$VERSION}"
fi

if [ -n "${CONF_MODE:-}" ]; then
  MODE="$CONF_MODE"
elif [ -n "${CONF_PORT:-}" ] || [ -f "$UNIT_DIR/$SERVICE_NAME.service" ]; then
  MODE="native"
elif [ -f "$PREFIX/compose.yml" ]; then
  MODE="docker"
fi
[ -n "$MODE" ] || MODE="native"

# Защита от опасных путей: rm -rf выполняется только для проверенных каталогов.
validate_path() {
  local label="$1" val="$2"
  [ -n "$val" ] || die "$label пуст — удаление остановлено"
  case "$val" in /*) ;; *) die "$label должен быть абсолютным путём: $val" ;; esac
  [[ "$val" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "$label: недопустимые символы в пути: $val"
  case "$val" in *..*) die "$label содержит «..» — удаление остановлено: $val" ;; esac
  [ "$val" != "/" ] || die "$label = / — удаление остановлено"
  case "$val" in
    /bin|/boot|/dev|/etc|/home|/lib|/lib32|/lib64|/media|/mnt|/opt|/proc|/root|/run|/sbin|/srv|/sys|/tmp|/usr|/var)
      die "$label указывает на системный каталог ($val) — удаление остановлено" ;;
  esac
}
trim_slashes() {
  local v="$1"
  while [ "${#v}" -gt 1 ] && [ "${v%/}" != "$v" ]; do v="${v%/}"; done
  printf '%s' "$v"
}
PREFIX="$(trim_slashes "$PREFIX")"
DATA_DIR="$(trim_slashes "$DATA_DIR")"
validate_path "PREFIX" "$PREFIX"
validate_path "DATA_DIR" "$DATA_DIR"
[ "$PREFIX" != "$DATA_DIR" ] || die "PREFIX и DATA_DIR совпадают — удаление остановлено"
case "$DATA_DIR" in "$PREFIX"/*) die "DATA_DIR внутри PREFIX — удаление остановлено" ;; esac
case "$PREFIX" in "$DATA_DIR"/*) die "PREFIX внутри DATA_DIR — удаление остановлено" ;; esac
[[ "$SERVICE_NAME" =~ ^[a-zA-Z0-9_.@-]+$ ]] || die "Недопустимое имя сервиса: $SERVICE_NAME"
[[ "$SVC_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || die "Недопустимое имя пользователя: $SVC_USER"
if [ -n "$CLI_PATH" ]; then
  validate_path "CLI_PATH" "$CLI_PATH"
  case "$CLI_PATH" in */coreles) : ;; *) CLI_PATH="" ;; esac
fi
if [ -n "$VERSION" ]; then
  [[ "$VERSION" =~ ^[A-Za-z0-9._-]+$ ]] || VERSION=""
fi

# Подтверждение удаления данных — до любых изменений.
if [ "$PURGE" = 1 ] && [ "$ASSUME_YES" = 0 ]; then
  if [ -t 0 ]; then
    printf 'Удалить ВСЕ данные Coreles в %s (серверы, клиенты, темы, настройки, журнал)? [y/N]: ' "$DATA_DIR"
    read -r answer || answer=""
    case "$answer" in
      y|Y|yes|Yes|да|Да) : ;;
      *) die "Отменено — ничего не удалено." ;;
    esac
  else
    die "Неинтерактивный запуск: для удаления данных используйте «uninstall.sh --purge --yes»."
  fi
fi

HAVE_SYSTEMD=0
if [ -n "${CORELES_UNIT_DIR:-}" ]; then
  HAVE_SYSTEMD=1 # тестовый режим
elif [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
  HAVE_SYSTEMD=1
fi

say "Удаление Coreles (режим: $MODE): каталог $PREFIX, данные $DATA_DIR…"
STOPPED_SOMETHING=0

if [ "$MODE" = "docker" ]; then
  if command -v docker >/dev/null 2>&1; then
    if [ -f "$PREFIX/compose.yml" ]; then
      say "  Остановка контейнеров Coreles…"
      if docker compose version >/dev/null 2>&1; then
        docker compose -f "$PREFIX/compose.yml" down --remove-orphans --rmi local >/dev/null 2>&1 || true
      elif command -v docker-compose >/dev/null 2>&1; then
        docker-compose -f "$PREFIX/compose.yml" down --remove-orphans --rmi local >/dev/null 2>&1 || true
      fi
    fi
    # Страховка, если compose-файл уже удалён, а контейнеры остались.
    if docker info >/dev/null 2>&1; then
      for c in coreles-app coreles-caddy; do
        if docker container inspect "$c" >/dev/null 2>&1; then
          docker rm -f "$c" >/dev/null 2>&1 || true
        fi
      done
      if [ -n "$VERSION" ]; then
        docker image rm "coreles:$VERSION" >/dev/null 2>&1 || true
      fi
      ok "Контейнеры и локальный образ Coreles остановлены и удалены."
    else
      warn "Docker демон не отвечает — контейнеры могли остаться. После запуска Docker выполните: docker rm -f coreles-app coreles-caddy"
    fi
  else
    warn "Docker не установлен — контейнеры не остановлены (возможно, уже удалены)."
  fi
  # CLI `coreles` и systemd-сервис (мог остаться от native-режима/обновления).
  if [ -n "$CLI_PATH" ]; then
    rm -f "$CLI_PATH"
    ok "CLI управления удалён: $CLI_PATH"
  fi
  if [ "$HAVE_SYSTEMD" = 1 ] && [ -f "$UNIT_DIR/$SERVICE_NAME.service" ]; then
    systemctl disable --now "$SERVICE_NAME.service" >/dev/null 2>&1 || true
    ok "Прежний systemd-сервис $SERVICE_NAME остановлен."
  fi
  rm -f "$UNIT_DIR/$SERVICE_NAME.service" 2>/dev/null || true
  if [ "$HAVE_SYSTEMD" = 1 ]; then systemctl daemon-reload >/dev/null 2>&1 || true; fi
  # Пользователь мог остаться от прежней native-установки.
  SVC_USER_TO_DELETE=""
  if [ "$PURGE" = 1 ] && id -u "$SVC_USER" >/dev/null 2>&1; then SVC_USER_TO_DELETE="$SVC_USER"; fi
else
  # native (systemd / без Docker)
  if [ "$HAVE_SYSTEMD" = 1 ]; then
    if systemctl disable --now "$SERVICE_NAME.service" >/dev/null 2>&1; then STOPPED_SOMETHING=1; fi
    rm -f "$UNIT_DIR/$SERVICE_NAME.service"
    systemctl daemon-reload >/dev/null 2>&1 || true
    ok "Сервис $SERVICE_NAME остановлен, удалён из автозагрузки и systemd."
  else
    warn "systemd не обнаружен — удаляю только файлы. Если процесс запущен вручную, остановите его сами."
  fi
  # Если это была миграция с Docker-режима — остатки CLI и compose-файлов.
  if [ -n "$CLI_PATH" ]; then rm -f "$CLI_PATH"; fi
  SVC_USER_TO_DELETE=""
  if [ "$PURGE" = 1 ] && id -u "$SVC_USER" >/dev/null 2>&1; then SVC_USER_TO_DELETE="$SVC_USER"; fi
fi
: "$STOPPED_SOMETHING"

rm -rf "$PREFIX"
ok "Удалены файлы Coreles (бинарник, панель, заготовки протоколов, compose/Caddyfile): $PREFIX"

rm -f "$CONF_FILE"
rmdir "$CONF_DIR" 2>/dev/null || true

if [ "$PURGE" = 1 ]; then
  rm -rf "$DATA_DIR"
  ok "Удалены данные: $DATA_DIR"
  if [ -n "$SVC_USER_TO_DELETE" ]; then
    if userdel "$SVC_USER_TO_DELETE" 2>/dev/null; then
      ok "Системный пользователь $SVC_USER_TO_DELETE удалён."
    else
      warn "Не удалось удалить пользователя $SVC_USER_TO_DELETE (возможно, есть его процессы). Удалите вручную: userdel $SVC_USER_TO_DELETE"
    fi
  fi
  echo
  ok "Coreles полностью удалён с сервера."
  if [ "$MODE" = "docker" ]; then
    say "  Docker и образ caddy:2-alpine не удалялись — они могут использоваться другими сервисами."
    say "  При желании: docker image rm caddy:2-alpine"
  fi
else
  echo
  ok "Coreles удалён. Данные сохранены: $DATA_DIR"
  say "  Чтобы удалить и их: sudo rm -rf '$DATA_DIR'"
  say "  Или в следующий раз: sudo bash uninstall.sh --purge"
  if [ "$MODE" = "docker" ] && [ -n "$LOCAL_PORT$PUBLIC_PORT$DOMAIN" ]; then
    say "  (В $DATA_DIR также лежат сертификаты Caddy: caddy-data/ и caddy-config/.)"
  fi
fi
