#!/usr/bin/env bash
# ============================================================================
#  Coreles — установка одной командой с GitHub (Ubuntu / Debian).
#
#     curl -fsSL https://raw.githubusercontent.com/OWNER/coreles/main/install.sh | sudo bash
#     curl -fsSL .../install.sh | sudo bash -s -- --domain vpn.example.com --email admin@example.com
#     curl -fsSL .../install.sh | sudo bash -s -- --yes --port 8080
#
#  Скрипт (bootstrap) не содержит самого установщика: он находит последний
#  GitHub Release репозитория, скачивает архив coreles-<версия>-linux-<arch>.tar.gz
#  и SHA256SUMS.txt, проверяет контрольную сумму, распаковывает во временный
#  каталог и запускает install.sh из архива (Docker + Caddy; домен → HTTPS,
#  без домена → доступ по IP). Все аргументы после «--» передаются установщику.
#
#  Если релиза ещё нет — скачивает исходники ветки и запускает
#  installer/install.sh (тогда на сервере нужны Go 1.24+ и Node.js 18+/npm).
#
#  Переменные окружения:
#    CORELES_VERSION=v0.1.0   конкретный тег релиза вместо последнего
#    CORELES_REPO=owner/repo  переопределить репозиторий
#    CORELES_BRANCH=main      ветка для fallback-режима без релиза
# ============================================================================
set -euo pipefail

REPO="${CORELES_REPO:-mslan282/coreles}"
VERSION="${CORELES_VERSION:-}"
BRANCH="${CORELES_BRANCH:-main}"

say() { printf '%s\n' "$*"; }
ok()  { printf '[OK] %s\n' "$*"; }
warn() { printf '[!] %s\n' "$*" >&2; }
die() { printf '[ОШИБКА] %s\n' "$*" >&2; exit 1; }

case "$REPO" in
  mslan282/coreles|""|OWNER/*)
    die "В этом install.sh не указан GitHub-репозиторий. Скачайте его из репозитория Coreles (raw.githubusercontent.com) или задайте CORELES_REPO=owner/repo." ;;
esac

[ "$(id -u)" -eq 0 ] || die "Нужны права root. Запустите: curl -fsSL https://raw.githubusercontent.com/$REPO/$BRANCH/install.sh | sudo bash"

have() { command -v "$1" >/dev/null 2>&1; }
have curl || have wget || die "Нужен curl или wget (sudo apt-get install -y curl)."
have tar || die "Нужен tar."
have sha256sum || die "Нужен sha256sum (пакет coreutils)."

case "$(uname -m)" in
  x86_64|amd64) ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) die "Архитектура $(uname -m) не поддерживается: готовые сборки есть для amd64 и arm64." ;;
esac

dl() { # dl URL OUTFILE
  if have curl; then
    curl -fsSL --retry 3 --connect-timeout 15 --max-time 900 "$1" -o "$2"
  else
    wget -qO "$2" --timeout=30 --tries=3 "$1"
  fi
}

TMP="$(mktemp -d "${TMPDIR:-/tmp}/coreles-install.XXXXXX" 2>/dev/null || echo "/tmp/coreles-install.$$")"
mkdir -p "$TMP"
trap 'rm -rf "$TMP"' EXIT

# --- 1. Последний релиз ------------------------------------------------------
TAG=""
if [ -n "$VERSION" ]; then
  TAG="$VERSION"
  case "$TAG" in v*) : ;; *) TAG="v$TAG" ;; esac
elif have curl; then
  TAG="$(curl -fsS --max-time 20 -o /dev/null -w '%{redirect_url}' "https://github.com/$REPO/releases/latest" 2>/dev/null \
    | sed -n 's#.*/tag/##p' | head -n1 || true)"
fi
if [ -z "$TAG" ]; then
  if dl "https://api.github.com/repos/$REPO/releases/latest" "$TMP/latest.json" 2>/dev/null; then
    TAG="$(sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$TMP/latest.json" | head -n1)"
  fi
fi

if [ -n "$TAG" ]; then
  VER="${TAG#v}"
  ASSET="coreles-$VER-linux-$ARCH.tar.gz"
  BASE_URL="https://github.com/$REPO/releases/download/$TAG"
  say "Coreles: репозиторий $REPO · релиз $TAG · платформа linux/$ARCH"
  say "Скачивание $ASSET…"
  if dl "$BASE_URL/$ASSET" "$TMP/$ASSET"; then
    # Проверка SHA-256 по SHA256SUMS.txt из того же релиза.
    if dl "$BASE_URL/SHA256SUMS.txt" "$TMP/SHA256SUMS.txt" 2>/dev/null; then
      EXPECTED="$(awk -v f="$ASSET" '$2 == f || $2 == ("*" f) { print $1; exit }' "$TMP/SHA256SUMS.txt" || true)"
      if [ -n "$EXPECTED" ]; then
        ACTUAL="$(sha256sum "$TMP/$ASSET" | awk '{print $1}')"
        [ "$EXPECTED" = "$ACTUAL" ] || die "Контрольная сумма $ASSET не совпадает (ожидалось $EXPECTED, получено $ACTUAL). Загрузка прервана."
        ok "SHA-256 проверена: $ACTUAL"
      else
        warn "В SHA256SUMS.txt нет строки для $ASSET — пропускаю проверку контрольной суммы."
      fi
    else
      warn "SHA256SUMS.txt не найден в релизе — пропускаю проверку контрольной суммы."
    fi
    tar -xzf "$TMP/$ASSET" -C "$TMP" || die "Не удалось распаковать $ASSET."
    SRC="$TMP/coreles-$VER-linux-$ARCH"
    [ -f "$SRC/install.sh" ] || die "В архиве $ASSET нет install.sh."
    ok "Архив распакован. Запуск установщика Coreles $VER…"
    cd "$SRC"
    bash "$SRC/install.sh" "$@"
    exit $?
  fi
  warn "Не удалось скачать $ASSET из релиза $TAG (https://github.com/$REPO/releases). Пробую установку из исходников ветки $BRANCH…"
fi

# --- 2. Fallback: исходники ветки (нужны Go и Node.js/npm на сервере) --------
[ -z "$TAG" ] && say "Релиз с готовыми архивами не найден (https://github.com/$REPO/releases)."
say "Загрузка исходников: https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH…"
if ! dl "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" "$TMP/src.tar.gz"; then
  die "Не удалось скачать ни релиз, ни исходники из https://github.com/$REPO. Проверьте имя репозитория и доступ в интернет."
fi
mkdir -p "$TMP/src"
tar -xzf "$TMP/src.tar.gz" -C "$TMP/src" || die "Не удалось распаковать исходники."
SRC="$(find "$TMP/src" -mindepth 1 -maxdepth 1 -type d | head -n1)"
[ -n "$SRC" ] && [ -f "$SRC/installer/install.sh" ] || die "В исходниках не найден installer/install.sh."
warn "Установка из исходников: понадобятся Go 1.24+ и Node.js 18+/npm (если их нет — создайте релиз в GitHub Actions: тег v0.1.0)."
cd "$SRC"
bash "$SRC/installer/install.sh" "$@"
exit $?
