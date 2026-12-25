#!/usr/bin/env python3
"""Coreles — сборка Linux-бинарников (amd64/arm64) и упаковка архивов для Ubuntu-сервера.

Использование:
    python installer/package_linux.py
    python installer/package_linux.py --version 0.1.0 --arch amd64 arm64
    python installer/package_linux.py --build-panel

Результат: release/coreles-<version>-linux-<arch>.tar.gz и release/SHA256SUMS.txt.
В архиве: install.sh, uninstall.sh, README-Ubuntu.txt, bin/coreles-core, web/ (панель).
Права в архиве: каталоги 0755, скрипты и бинарник 0755, остальные файлы 0644.

Требования: Python 3.8+ (только stdlib) и Go 1.24+ в PATH (или в C:\\Program Files\\Go\\bin).
Флаг --build-panel дополнительно требует Node.js 18+ и npm.
"""
import argparse
import gzip
import hashlib
import io
import os
import shutil
import subprocess
import sys
import tarfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CORE_DIR = ROOT / "core"
PANEL_DIR = ROOT / "panel"
PANEL_DIST = PANEL_DIR / "dist"
INSTALLER_DIR = ROOT / "installer"
RELEASE_DIR = ROOT / "release"
ARCHES = ("amd64", "arm64")


def fail(msg: str) -> "NoReturn":  # type: ignore[name-defined]
    print(f"[ОШИБКА] {msg}", file=sys.stderr)
    sys.exit(1)


def run(cmd, cwd=None, env=None):
    print("+", " ".join(str(c) for c in cmd))
    rc = subprocess.run([str(c) for c in cmd], cwd=str(cwd) if cwd else None, env=env).returncode
    if rc != 0:
        fail(f"команда завершилась с кодом {rc}: {' '.join(str(c) for c in cmd)}")


def find_go() -> str:
    exe = shutil.which("go")
    if exe:
        return exe
    for cand in (r"C:\Program Files\Go\bin\go.exe", "/usr/local/go/bin/go", "/usr/lib/go/bin/go"):
        if Path(cand).is_file():
            return cand
    fail("Go не найден. Установите Go 1.24+ (https://go.dev/dl/) и повторите.")
    return ""  # unreachable


def find_npm() -> str:
    for name in ("npm.cmd", "npm"):
        exe = shutil.which(name)
        if exe:
            return exe
    for cand in (r"C:\Program Files\nodejs\npm.cmd", "/usr/bin/npm", "/usr/local/bin/npm"):
        if Path(cand).is_file():
            return cand
    fail("npm не найден. Установите Node.js 18+ или уберите флаг --build-panel (если panel/dist уже собран).")
    return ""  # unreachable


def build_panel():
    npm = find_npm()
    if not (PANEL_DIR / "node_modules").is_dir():
        run([npm, "install", "--no-fund", "--no-audit"], cwd=PANEL_DIR)
    run([npm, "run", "build"], cwd=PANEL_DIR)


def check_lf(path: Path):
    data = path.read_bytes()
    if b"\r\n" in data:
        fail(f"{path.relative_to(ROOT)} содержит CRLF — Linux-скрипты должны быть с LF.")


def tarinfo_dir(name: str) -> tarfile.TarInfo:
    ti = tarfile.TarInfo(name)
    ti.type = tarfile.DIRTYPE
    ti.mode = 0o755
    ti.mtime = 0
    ti.uid = ti.gid = 0
    ti.uname = ti.gname = "root"
    return ti


def tarinfo_bytes(name: str, data: bytes, mode: int) -> tuple:
    ti = tarfile.TarInfo(name)
    ti.size = len(data)
    ti.mode = mode
    ti.mtime = 0
    ti.uid = ti.gid = 0
    ti.uname = ti.gname = "root"
    return ti, io.BytesIO(data)


def main():
    ap = argparse.ArgumentParser(description="Сборка и упаковка Coreles для Ubuntu-сервера")
    ap.add_argument("--version", default="0.1.0", help="версия сборки (по умолчанию 0.1.0)")
    ap.add_argument("--arch", nargs="+", choices=ARCHES, default=list(ARCHES), help="целевые архитектуры")
    ap.add_argument("--build-panel", action="store_true", help="пересобрать панель перед упаковкой")
    args = ap.parse_args()

    version = args.version
    go = find_go()

    if args.build_panel:
        build_panel()

    if not (PANEL_DIST / "index.html").is_file():
        fail("Не найдена собранная панель panel/dist/index.html. Соберите её (npm.cmd run build в panel) или добавьте --build-panel.")

    scripts = {
        "install.sh": 0o755,
        "uninstall.sh": 0o755,
        "coreles-cli.sh.in": 0o755,
        "README-Ubuntu.txt": 0o644,
    }
    for name in scripts:
        p = INSTALLER_DIR / name
        if not p.is_file():
            fail(f"Не найден файл installer/{name}")
        check_lf(p)

    RELEASE_DIR.mkdir(parents=True, exist_ok=True)
    sums = []

    for arch in args.arch:
        env = os.environ.copy()
        env.update({"GOOS": "linux", "GOARCH": arch, "CGO_ENABLED": "0"})
        bin_out = CORE_DIR / f"coreles-core-linux-{arch}"
        print(f"[CORE] linux/{arch} -> core/{bin_out.name}")
        run(
            [
                go, "build", "-trimpath", "-buildvcs=false",
                "-ldflags", f"-s -w -X main.version={version}",
                "-o", str(bin_out), "./cmd/coreles-core",
            ],
            cwd=CORE_DIR,
            env=env,
        )

        top = f"coreles-{version}-linux-{arch}"
        tar_path = RELEASE_DIR / f"{top}.tar.gz"
        with open(tar_path, "wb") as raw, \
                gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=9) as gz, \
                tarfile.open(fileobj=gz, mode="w", format=tarfile.PAX_FORMAT) as tf:
            tf.addfile(tarinfo_dir(top))
            for name, mode in scripts.items():
                ti, bio = tarinfo_bytes(f"{top}/{name}", (INSTALLER_DIR / name).read_bytes(), mode)
                tf.addfile(ti, bio)
            tf.addfile(tarinfo_dir(f"{top}/bin"))
            ti, bio = tarinfo_bytes(f"{top}/bin/coreles-core", bin_out.read_bytes(), 0o755)
            tf.addfile(ti, bio)
            tf.addfile(tarinfo_dir(f"{top}/protocols"))
            for yml in sorted((CORE_DIR / "internal" / "protocols" / "templates").glob("*.yaml")):
                ti, bio = tarinfo_bytes(f"{top}/protocols/{yml.name}", yml.read_bytes(), 0o644)
                tf.addfile(ti, bio)
            tf.addfile(tarinfo_dir(f"{top}/web"))
            for p in sorted(PANEL_DIST.rglob("*")):
                rel = p.relative_to(PANEL_DIST)
                arc = f"{top}/web/{rel.as_posix()}"
                if p.is_dir():
                    tf.addfile(tarinfo_dir(arc))
                elif p.is_file():
                    ti, bio = tarinfo_bytes(arc, p.read_bytes(), 0o644)
                    tf.addfile(ti, bio)

        sha = hashlib.sha256(tar_path.read_bytes()).hexdigest()
        size_mb = tar_path.stat().st_size / 1048576
        sums.append(f"{sha}  {tar_path.name}")
        print(f"[PKG]  release/{tar_path.name}  ({size_mb:.2f} MB)  sha256={sha}")

    (RELEASE_DIR / "SHA256SUMS.txt").write_text("\n".join(sums) + "\n", encoding="utf-8", newline="\n")
    print("[OK]   release/SHA256SUMS.txt")
    print("\nУстановка на Ubuntu-сервере:")
    for arch in args.arch:
        print(f"  scp release/coreles-{version}-linux-{arch}.tar.gz user@SERVER:/tmp/")
        print(f"  ssh user@SERVER 'cd /tmp && tar -xzf coreles-{version}-linux-{arch}.tar.gz && cd coreles-{version}-linux-{arch} && sudo bash install.sh'")


if __name__ == "__main__":
    main()
