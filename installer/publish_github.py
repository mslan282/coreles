#!/usr/bin/env python3
"""Coreles — публикация проекта на GitHub (репозиторий, push, GitHub Release).

Что делает скрипт (только stdlib Python 3.8+ и git):
  1. Проверяет токен GitHub (GET /user) и владельца репозитория.
  2. Создаёт публичный репозиторий (если его ещё нет) через GitHub API.
  3. Подставляет «owner/repo» вместо __GITHUB_REPO__ в install.sh и README.md.
  4. Инициализирует git-репозиторий (если нужно), делает коммит и тег v<версия>
     (install.sh, installer/*.sh — с исполняемым битом в индексе git).
  5. Пушит main и тег (токен передаётся только через окружение git, в .git/config не пишется).
  6. Создаёт GitHub Release и загружает архивы release/coreles-*-linux-*.tar.gz + SHA256SUMS.txt.
  7. Проверяет публичные ссылки (raw install.sh, последний релиз) и печатает команду установки.

Использование:
    python installer/publish_github.py --owner USER --repo coreles --browser-login
    GITHUB_TOKEN=... python installer/publish_github.py --owner USER --repo coreles
    python installer/publish_github.py --owner USER --repo coreles --local-only

Токен: переменная окружения GITHUB_TOKEN (или GH_TOKEN), либо --browser-login
(вход через браузер силами Git Credential Manager), либо ввод в терминале.
Для classic PAT нужен scope «repo» (или «public_repo» для публичного репозитория).

Если архивов нет — сначала запускается installer/package_linux.py (нужны Go 1.24+
и собранная панель panel/dist).
"""
import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASE_DIR = ROOT / "release"
PLACEHOLDER = "__GITHUB_REPO__"
API = "https://api.github.com"
UPLOADS = "https://uploads.github.com"
EXECUTABLES = (
    "install.sh",
    "installer/install.sh",
    "installer/uninstall.sh",
    "installer/coreles-cli.sh.in",
)
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$")
OWNER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
REPO_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")


def say(msg):
    print(msg, flush=True)


def die(msg):
    print(f"[ОШИБКА] {msg}", file=sys.stderr)
    sys.exit(1)


class ApiError(Exception):
    def __init__(self, status, raw):
        self.status = status
        self.raw = raw
        text = raw.decode("utf-8", errors="replace")
        try:
            data = json.loads(text)
            self.message = data.get("message", "")
            if data.get("errors"):
                self.message += " " + json.dumps(data["errors"], ensure_ascii=False)
        except ValueError:
            self.message = text[:500]
        super().__init__(f"HTTP {status}: {self.message}")


def reason(exc):
    return getattr(exc, "reason", exc)


def api_die(exc, action):
    hint = ""
    low = exc.message.lower()
    if exc.status == 401:
        hint = "Токен недействителен или истёк (проверьте GITHUB_TOKEN или повторите с --browser-login)."
    elif exc.status == 403 and "rate limit" in low:
        hint = "Превышен лимит GitHub API — повторите позже."
    elif exc.status in (403, 404):
        hint = "Не хватает прав: нужен classic PAT со scope repo (или public_repo), либо вход через браузер с доступом к репозиторию."
    elif exc.status == 422:
        hint = "Проверьте owner/repo и что репозиторий не содержит расходящейся истории."
    die(f"{action}: {exc}" + (f"\n  Подсказка: {hint}" if hint else ""))


# --- HTTP / GitHub API -------------------------------------------------------

def http(method, url, token=None, json_body=None, data=None, content_type=None,
         ok=(200, 201, 204), timeout=180):
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "coreles-publish",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = data
    if json_body is not None:
        body = json.dumps(json_body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    elif content_type:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            status = resp.status
    except urllib.error.HTTPError as e:
        raw = e.read()
        status = e.code
        if status not in ok:
            raise ApiError(status, raw) from None
    except (urllib.error.URLError, OSError) as e:
        raise ConnectionError(f"Нет соединения с {url}: {reason(e)}") from None
    if status not in ok:
        raise ApiError(status, raw)
    return status, raw


def api_json(method, url, token, json_body=None, ok=(200, 201, 204)):
    _, raw = http(method, url, token=token, json_body=json_body, ok=ok)
    if not raw:
        return None
    try:
        return json.loads(raw.decode("utf-8"))
    except ValueError:
        raise ApiError(0, raw) from None


# --- git ---------------------------------------------------------------------

def find_git():
    exe = shutil.which("git")
    if exe:
        return exe
    temp = os.environ.get("TEMP") or os.environ.get("TMPDIR") or "/tmp"
    candidates = [
        Path(temp) / "coreles-linux-test-tools" / "portablegit" / "cmd" / "git.exe",
        Path(r"C:\Program Files\Git\cmd\git.exe"),
        Path("/usr/bin/git"),
        Path("/usr/local/bin/git"),
    ]
    for cand in candidates:
        if cand.is_file():
            return str(cand)
    die("git не найден. Установите Git или добавьте его в PATH.")
    return ""


def git_run(git_exe, *args, check=True, capture=True, env=None):
    full_env = os.environ.copy()
    full_env["GIT_TERMINAL_PROMPT"] = "0"
    if env:
        full_env.update(env)
    res = subprocess.run(
        [git_exe, "-C", str(ROOT)] + list(args),
        env=full_env,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE if capture else None,
        stderr=subprocess.PIPE if capture else None,
    )
    if check and res.returncode != 0:
        out = ((res.stdout or "") + (res.stderr or "")).strip()
        die(f"git {' '.join(args)} завершился с кодом {res.returncode}:\n{out}")
    return res


# --- Токен -------------------------------------------------------------------

def read_stored_credential(git_exe):
    """Достаёт сохранённый Git Credential Manager вход (username, token) без UI.

    PortableGit может иметь helper-selector по умолчанию, поэтому список
    credential.helper очищается и явно подключается только manager.
    """
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"}
    try:
        res = subprocess.run(
            [git_exe, "-c", "credential.helper=", "-c", "credential.helper=manager",
             "credential", "fill"],
            input="protocol=https\nhost=github.com\n\n",
            text=True,
            encoding="utf-8",
            errors="replace",
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=30,
            cwd=str(ROOT),
            env=env,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if res.returncode != 0:
        return None
    username = ""
    password = ""
    for line in (res.stdout or "").splitlines():
        if line.startswith("username="):
            username = line[len("username="):].strip()
        elif line.startswith("password="):
            password = line[len("password="):].strip()
    return (username, password) if password else None


def browser_login(git_exe):
    stored = read_stored_credential(git_exe)
    if stored:
        say(f"[auth] Использую сохранённый вход GitHub: {stored[0]}")
        return stored[1]
    say("[auth] Вход в GitHub через браузер (Git Credential Manager)…")
    try:
        res = subprocess.run(
            [git_exe, "credential-manager", "github", "login"],
            stdin=subprocess.DEVNULL,
        )
    except OSError as e:
        die(f"Не удалось запустить Git Credential Manager: {e}")
    if res.returncode != 0:
        die("Вход через браузер не завершён. Повторите или задайте GITHUB_TOKEN.")
    stored = read_stored_credential(git_exe)
    if stored:
        say(f"[auth] Вход выполнен: {stored[0]}")
        return stored[1]
    die("Git Credential Manager не вернул токен GitHub. Задайте GITHUB_TOKEN.")
    return ""


def resolve_token(args, git_exe):
    if args.browser_login:
        return browser_login(git_exe)
    for name in ("GITHUB_TOKEN", "GH_TOKEN"):
        value = os.environ.get(name, "").strip()
        if value:
            return value
    stored = read_stored_credential(git_exe)
    if stored:
        say(f"[auth] Использую сохранённый вход GitHub: {stored[0]}")
        return stored[1]
    if sys.stdin.isatty() and not os.environ.get("CORELES_NO_PROMPT"):
        token = getpass.getpass("GitHub token (или Ctrl+C и запустите с --browser-login): ").strip()
        if token:
            return token
    die(
        "Нет токена GitHub. Варианты:\n"
        "  1) запустить с --browser-login (вход через браузер);\n"
        "  2) задать переменную окружения GITHUB_TOKEN (classic PAT, scope repo/public_repo).\n"
        "  PowerShell: $env:GITHUB_TOKEN = \"ghp_...\""
    )
    return ""


# --- Артефакты ---------------------------------------------------------------

def ensure_assets(version):
    assets = [
        RELEASE_DIR / f"coreles-{version}-linux-amd64.tar.gz",
        RELEASE_DIR / f"coreles-{version}-linux-arm64.tar.gz",
        RELEASE_DIR / "SHA256SUMS.txt",
    ]
    if not all(p.is_file() for p in assets):
        say(f"[pkg]  Архивы для {version} не найдены — запускаю installer/package_linux.py…")
        rc = subprocess.run(
            [sys.executable, str(ROOT / "installer" / "package_linux.py"), "--version", version]
        ).returncode
        if rc != 0 or not all(p.is_file() for p in assets):
            die("Не удалось собрать архивы. Запустите python installer/package_linux.py вручную и повторите.")
    sums = {}
    for line in assets[2].read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if len(parts) == 2:
            sums[parts[1]] = parts[0].lower()
    for path in assets[:2]:
        expected = sums.get(path.name)
        if not expected:
            die(f"В SHA256SUMS.txt нет строки для {path.name} — пересоберите архивы.")
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        if actual != expected:
            die(f"SHA-256 не совпадает для {path.name} (ожидалось {expected}, получено {actual}).")
        say(f"[ok]   {path.name}: {actual} ({path.stat().st_size / 1048576:.2f} МБ)")
    return assets


# --- Подстановка репозитория --------------------------------------------------

def substitute_repo(owner, repo):
    target = f"{owner}/{repo}"
    changed = []
    for rel in ("install.sh", "README.md"):
        path = ROOT / rel
        if not path.is_file():
            continue
        old = path.read_text(encoding="utf-8")
        new = old.replace(PLACEHOLDER, target)
        if rel == "install.sh":
            new = re.sub(
                r"(CORELES_REPO:-)[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+",
                lambda m: m.group(1) + target,
                new,
            )
        else:
            new = re.sub(
                r"https://raw\.githubusercontent\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/main/install\.sh",
                f"https://raw.githubusercontent.com/{target}/main/install.sh",
                new,
            )
        if new != old:
            path.write_bytes(new.encode("utf-8"))
            changed.append(rel)
    if changed:
        say(f"[repo] Подставлен {target} в: {', '.join(changed)}")
    else:
        say(f"[repo] install.sh/README.md уже указывают на {target}")
    return changed


# --- Локальный git -----------------------------------------------------------

def init_git_dir(git_exe):
    if not (ROOT / ".git").exists():
        say("[git]  Инициализация локального репозитория…")
        git_run(git_exe, "init", "-q")


def ensure_local_git(git_exe, owner, repo, author):
    init_git_dir(git_exe)
    branch = git_run(git_exe, "symbolic-ref", "--short", "HEAD", check=False).stdout.strip()
    if branch != "main":
        has_head = git_run(git_exe, "rev-parse", "--verify", "-q", "HEAD", check=False).returncode == 0
        if not has_head:
            git_run(git_exe, "symbolic-ref", "HEAD", "refs/heads/main")
        else:
            die(f"Текущая ветка «{branch}», а публикация идёт в main. Переключитесь: git checkout main")
    if not git_run(git_exe, "config", "--get", "user.name", check=False).stdout.strip():
        git_run(git_exe, "config", "user.name", author)
    if not git_run(git_exe, "config", "--get", "user.email", check=False).stdout.strip():
        git_run(git_exe, "config", "user.email", f"{author}@users.noreply.github.com")

    git_run(git_exe, "add", "-A")
    tracked = set(git_run(git_exe, "ls-files").stdout.splitlines())
    for rel in EXECUTABLES:
        if rel in tracked:
            git_run(git_exe, "update-index", "--chmod=+x", rel)

    staged = git_run(git_exe, "diff", "--cached", "--quiet", check=False).returncode != 0
    if staged:
        git_run(git_exe, "commit", "-q", "-m", f"Publish Coreles {owner}/{repo}")
        say("[git]  Коммит создан")
    else:
        say("[git]  Изменений для коммита нет")
    if git_run(git_exe, "rev-parse", "--verify", "-q", "HEAD", check=False).returncode != 0:
        die("В репозитории нет коммитов — нечего публиковать.")

    head = git_run(git_exe, "rev-parse", "HEAD").stdout.strip()
    tag = f"v{VERSION}"
    existing = git_run(git_exe, "rev-parse", "-q", "--verify", f"refs/tags/{tag}^{{commit}}", check=False)
    if existing.returncode == 0:
        if existing.stdout.strip() != head:
            die(
                f"Тег {tag} уже существует и указывает на другой коммит ({existing.stdout.strip()[:12]}).\n"
                f"  Удалите его (git tag -d {tag}) или укажите другой --version."
            )
        say(f"[git]  Тег {tag} уже указывает на HEAD")
    else:
        git_run(git_exe, "tag", "-a", tag, "-m", f"Coreles {tag}")
        say(f"[git]  Создан тег {tag}")

    remote_url = f"https://github.com/{owner}/{repo}.git"
    if git_run(git_exe, "remote", "get-url", "origin", check=False).returncode == 0:
        git_run(git_exe, "remote", "set-url", "origin", remote_url)
    else:
        git_run(git_exe, "remote", "add", "origin", remote_url)
    return tag


def push(git_exe, owner, repo, tag, token):
    url = f"https://github.com/{owner}/{repo}.git"
    auth = base64.b64encode(f"x-access-token:{token}".encode("utf-8")).decode("ascii")
    env = {
        "GIT_CONFIG_COUNT": "2",
        "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
        "GIT_CONFIG_VALUE_0": f"Authorization: Basic {auth}",
        "GIT_CONFIG_KEY_1": "credential.helper",
        "GIT_CONFIG_VALUE_1": "",
    }
    say(f"[git]  push main + {tag} -> {url} …")
    res = git_run(
        git_exe, "push", "--porcelain", url,
        "refs/heads/main:refs/heads/main", f"refs/tags/{tag}:refs/tags/{tag}",
        check=False, env=env,
    )
    if res.returncode != 0:
        out = ((res.stdout or "") + (res.stderr or "")).replace(token, "***").replace(auth, "***")
        hint = ""
        if "rejected" in out.lower() or "non-fast-forward" in out.lower() or "fetch first" in out.lower():
            hint = "\n  Подсказка: в репозитории уже есть другая история. Скрипт не перезаписывает её (без force)."
        die(f"git push завершился с кодом {res.returncode}:\n{out}{hint}")
    say("[OK]   main и тег отправлены на GitHub")


# --- Релиз -------------------------------------------------------------------

def release_notes(owner, repo, tag, version):
    raw = f"https://raw.githubusercontent.com/{owner}/{repo}/main/install.sh"
    return "\n".join([
        f"Coreles {tag} — Local Mode (демо, все данные DEMO).",
        "",
        "Установка на Ubuntu / Debian одной командой (Docker + Caddy: домен -> HTTPS Let's Encrypt, без домена -> доступ по IP):",
        "",
        f"    curl -fsSL {raw} | sudo bash",
        "",
        "С доменом:",
        "",
        f"    curl -fsSL {raw} | sudo bash -s -- --domain vpn.example.com --email admin@example.com",
        "",
        "Свой HTTP-порт (IP):",
        "",
        f"    curl -fsSL {raw} | sudo bash -s -- --yes --port 8080",
        "",
        "Активы релиза:",
        f"- coreles-{version}-linux-amd64.tar.gz",
        f"- coreles-{version}-linux-arm64.tar.gz",
        "- SHA256SUMS.txt",
        "",
        "Local Mode: реальных серверов, подключений и движков протоколов нет; заготовки протоколов — STUB;",
        "аутентификации нет — не выставляйте панель в открытый интернет без firewall/VPN или reverse proxy с Basic Auth.",
        "",
    ])


def publish_release(token, owner, repo, tag, version, assets):
    notes = release_notes(owner, repo, tag, version)
    try:
        rel = api_json("POST", f"{API}/repos/{owner}/{repo}/releases", token, {
            "tag_name": tag,
            "name": f"Coreles {tag}",
            "body": notes,
            "draft": False,
            "prerelease": False,
        })
        say(f"[OK]   Релиз создан: {rel.get('html_url')}")
    except ApiError as e:
        if e.status != 422:
            api_die(e, "Не удалось создать GitHub Release")
        try:
            rel = api_json("GET", f"{API}/repos/{owner}/{repo}/releases/tags/{tag}", token)
            say(f"[i]    Релиз {tag} уже существует — обновляю активы")
        except ApiError as e2:
            api_die(e2, "Не удалось получить существующий GitHub Release")

    rel_id = rel["id"]
    existing = api_json(
        "GET", f"{API}/repos/{owner}/{repo}/releases/{rel_id}/assets?per_page=100", token
    ) or []
    existing_ids = {a["name"]: a["id"] for a in existing}
    for path in assets:
        if path.name in existing_ids:
            try:
                api_json("DELETE", f"{API}/repos/{owner}/{repo}/releases/assets/{existing_ids[path.name]}", token)
                say(f"[i]    Удалён старый актив {path.name}")
            except ApiError as e:
                api_die(e, f"Не удалось удалить старый актив {path.name}")
    for path in assets:
        data = path.read_bytes()
        url = (
            f"{UPLOADS}/repos/{owner}/{repo}/releases/{rel_id}/assets"
            f"?name={urllib.parse.quote(path.name)}"
        )
        say(f"[up]   Загрузка {path.name} ({len(data) / 1048576:.2f} МБ)…")
        try:
            http("POST", url, token=token, data=data, content_type="application/octet-stream", ok=(201,))
        except ApiError as e:
            api_die(e, f"Не удалось загрузить актив {path.name}")
        except ConnectionError as e:
            die(str(e))
    say("[OK]   Активы релиза загружены")
    return rel.get("html_url") or f"https://github.com/{owner}/{repo}/releases/tag/{tag}"


def check_public(owner, repo, tag, assets):
    ok = True
    raw_url = f"https://raw.githubusercontent.com/{owner}/{repo}/main/install.sh"
    text = None
    last_err = None
    for _ in range(3):
        try:
            _, raw = http("GET", raw_url, timeout=45)
            text = raw.decode("utf-8", errors="replace")
            break
        except (ApiError, ConnectionError) as e:
            last_err = e
            time.sleep(2)
    if text is None:
        say(f"[!]    Не удалось проверить {raw_url}: {last_err}")
        ok = False
    elif f"{owner}/{repo}" in text and PLACEHOLDER not in text:
        say(f"[OK]   install.sh доступен: {raw_url}")
    else:
        say(f"[!]    {raw_url} получен, но не содержит {owner}/{repo}")
        ok = False

    try:
        _, raw = http("GET", f"{API}/repos/{owner}/{repo}/releases/latest", timeout=45)
        rel = json.loads(raw.decode("utf-8"))
        names = sorted(a["name"] for a in rel.get("assets", []))
        missing = [p.name for p in assets if p.name not in names]
        if rel.get("tag_name") != tag:
            say(f"[!]    Последний релиз — {rel.get('tag_name')}, ожидался {tag}")
            ok = False
        elif missing:
            say(f"[!]    В релизе {tag} нет активов: {', '.join(missing)}")
            ok = False
        else:
            say(f"[OK]   Последний релиз: {rel.get('html_url')} · активы: {', '.join(names)}")
    except (ApiError, ConnectionError, ValueError) as e:
        say(f"[!]    Не удалось проверить релиз: {e}")
        ok = False
    return ok


# --- main --------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(
        description="Публикация Coreles на GitHub: репозиторий, push main/тега и GitHub Release с архивами."
    )
    ap.add_argument("--owner", default="", help="владелец репозитория (логин или организация); по умолчанию — логин токена")
    ap.add_argument("--repo", default="coreles", help="имя репозитория (по умолчанию coreles)")
    ap.add_argument("--version", default="0.1.0", help="версия/тег релиза (по умолчанию 0.1.0 -> v0.1.0)")
    ap.add_argument("--description", default="Coreles — панель управления сетевой инфраструктурой (Local Mode, DEMO)",
                    help="описание создаваемого репозитория")
    ap.add_argument("--private", action="store_true", help="сделать репозиторий приватным (curl-установка без токена не сработает)")
    ap.add_argument("--browser-login", action="store_true", help="войти через браузер (Git Credential Manager)")
    ap.add_argument("--local-only", action="store_true",
                    help="только локальная подготовка (подстановка owner/repo, git commit/тег) без сети")
    args = ap.parse_args()

    version = args.version.lstrip("v")
    if not VERSION_RE.match(version):
        die(f"Некорректная версия: «{args.version}». Пример: 0.1.0")
    tag = f"v{version}"
    if not REPO_RE.match(args.repo) or args.repo in (".", ".."):
        die(f"Некорректное имя репозитория: «{args.repo}»")
    if args.owner and not OWNER_RE.match(args.owner):
        die(f"Некорректный владелец: «{args.owner}»")

    global VERSION
    VERSION = version
    git_exe = find_git()

    # 1. Архивы и хэши (до обращения к GitHub).
    assets = ensure_assets(version)

    if args.local_only:
        if not args.owner:
            die("Для --local-only укажите --owner (логин GitHub).")
        substitute_repo(args.owner, args.repo)
        tag = ensure_local_git(git_exe, args.owner, args.repo, args.owner)
        raw = f"https://raw.githubusercontent.com/{args.owner}/{args.repo}/main/install.sh"
        say("\n[local-only] Локальный репозиторий подготовлен (коммит и тег %s), ничего не отправлено." % tag)
        say(f"  remote origin: https://github.com/{args.owner}/{args.repo}.git")
        say("  Дальше: python installer/publish_github.py --owner %s --repo %s --browser-login" % (args.owner, args.repo))
        say(f"  После публикации: curl -fsSL {raw} | sudo bash")
        return

    # 2. Токен и владелец.
    init_git_dir(git_exe)
    token = resolve_token(args, git_exe)
    try:
        user = api_json("GET", f"{API}/user", token)
    except ApiError as e:
        api_die(e, "Не удалось авторизоваться на GitHub")
    except ConnectionError as e:
        die(str(e))
    login = user["login"]
    owner = args.owner or login
    if not OWNER_RE.match(owner):
        die(f"Некорректный владелец: «{owner}»")
    say(f"[auth] Токен: {login}. Репозиторий: {owner}/{args.repo} ({'private' if args.private else 'public'})")

    # 3. Создание репозитория (если его нет).
    repo_url = f"https://github.com/{owner}/{args.repo}"
    create_url = f"{API}/user/repos" if owner.lower() == login.lower() else f"{API}/orgs/{owner}/repos"
    payload = {
        "name": args.repo,
        "description": args.description,
        "private": bool(args.private),
        "has_issues": True,
        "has_wiki": False,
        "auto_init": False,
    }
    repo_info = None
    try:
        repo_info = api_json("POST", create_url, token, payload)
        say(f"[OK]   Репозиторий создан: {repo_info.get('html_url') or repo_url}")
    except ApiError as e:
        if e.status == 422:
            try:
                repo_info = api_json("GET", f"{API}/repos/{owner}/{args.repo}", token)
                say(f"[i]    Репозиторий уже существует: {repo_info.get('html_url') or repo_url}")
            except ApiError:
                api_die(e, "Не удалось создать репозиторий")
        else:
            api_die(e, "Не удалось создать репозиторий")
    except ConnectionError as e:
        die(str(e))
    if repo_info and repo_info.get("private") and not args.private:
        say("[!]    Репозиторий приватный: curl-установка без токена работать не будет")

    # 4. Подстановка owner/repo, локальный git (commit + тег).
    substitute_repo(owner, args.repo)
    tag = ensure_local_git(git_exe, owner, args.repo, login)

    # 5. Push main + тег.
    push(git_exe, owner, args.repo, tag, token)

    # 6. GitHub Release + активы.
    rel_url = publish_release(token, owner, args.repo, tag, version, assets)

    # 7. Проверка публичных ссылок.
    say("\n[check] Проверка публичных ссылок…")
    public_ok = check_public(owner, args.repo, tag, assets)

    raw = f"https://raw.githubusercontent.com/{owner}/{args.repo}/main/install.sh"
    say("\n" + "=" * 72)
    say(f"Готово! Репозиторий: {repo_url}")
    say(f"Релиз:              {rel_url}")
    say(f"CI/Release:         {repo_url}/actions (.github/workflows/ci.yml, release.yml)")
    say("\nУстановка на Ubuntu/Debian-сервер одной командой:")
    say(f"  curl -fsSL {raw} | sudo bash")
    say(f"  curl -fsSL {raw} | sudo bash -s -- --domain vpn.example.com --email admin@example.com")
    say(f"  curl -fsSL {raw} | sudo bash -s -- --yes --port 8080")
    if not public_ok:
        say("\n[!] Не все публичные ссылки подтвердились сразу — подождите минуту и проверьте их вручную.")
        sys.exit(2)


VERSION = ""

if __name__ == "__main__":
    main()
