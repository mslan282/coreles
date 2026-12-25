Coreles — сборка для Ubuntu / Debian (Local Mode, DEMO)
========================================================

Что это: ядро Coreles Core (Go, REST + WebSocket), собранная панель (React) и
заготовки протоколов (YAML, STUB / не применяются). Установка — ОДНОЙ командой:
установщик сам ставит Docker (если его нет), поднимает контейнеры Coreles и
Caddy и настраивает доступ:
  • указан домен  → https://<домен>/  (Caddy сам получает сертификат Let's Encrypt, порты 80/443);
  • домена нет    → http://<IP-сервера>/  (HTTP, порт 80 или --port).

Установка
---------
  tar -xzf coreles-<версия>-linux-<arch>.tar.gz
  cd coreles-<версия>-linux-<arch>
  sudo bash install.sh

Установщик спросит домен (Enter — доступ по IP). Неинтерактивно:
  sudo bash install.sh --domain vpn.example.com --email admin@example.com
  sudo bash install.sh --yes                              # IP, HTTP, порт 80
  sudo bash install.sh --yes --port 8080                  # IP, http://IP:8080/
  sudo bash install.sh --native --port 8080               # без Docker: systemd-сервис

Опции install.sh:
  --domain DOMAIN     домен для HTTPS (A/AAAA-запись домена → IP сервера)
  --email EMAIL       email для Let's Encrypt (необязательно)
  --port N            порт в режиме IP (по умолчанию 80); в --native — порт панели (8080)
  --open-firewall     открыть нужные порты в UFW (если UFW активен)
  --yes, -y           без вопросов (домен не спрашивать)
  --docker / --native режим установки (по умолчанию docker; при обновлении сохраняется)
  --no-start          установить файлы и конфигурацию, но не запускать
  --prefix PATH       каталог установки (по умолчанию /opt/coreles)
  --data-dir PATH     каталог данных (по умолчанию /var/lib/coreles)
  -h, --help          справка

Управление (Docker-режим)
-------------------------
  coreles url        адрес панели
  coreles status     состояние контейнеров и API
  coreles logs       журнал в реальном времени
  coreles restart    перезапуск
  coreles doctor     диагностика: Docker, контейнеры, API, DNS/HTTPS, firewall
  cd /opt/coreles && docker compose ps
  cd /opt/coreles && docker compose logs caddy

Файлы
-----
  /opt/coreles/compose.yml, Caddyfile, Dockerfile   конфигурация стека
  /opt/coreles/coreles-core, web/, protocols/       бинарник, панель, заготовки протоколов
  /var/lib/coreles/coreles-data.json                данные (серверы, клиенты, темы, журнал)
  /var/lib/coreles/caddy-data, caddy-config         сертификаты Caddy
  /etc/coreles/install.conf                         параметры установки
  /usr/local/bin/coreles                            CLI управления

Обновление и удаление
---------------------
  sudo bash install.sh              обновление; данные, домен и порты сохраняются
  sudo bash install.sh --domain new.example.com   смена домена (или --domain "" → режим IP)
  sudo bash uninstall.sh            остановить и удалить контейнеры/файлы, данные сохранить
  sudo bash uninstall.sh --purge    удалить всё, включая данные и сертификаты
                                    (при неинтерактивном запуске добавьте --yes)
  Docker и образ caddy:2-alpine при удалении не удаляются.

--native (без Docker)
---------------------
  systemd-сервис coreles: /etc/systemd/system/coreles.service, пользователь coreles.
  sudo systemctl status coreles | restart | stop ; sudo journalctl -u coreles -f
  В native-режиме домена/Caddy нет: панель слушает указанный порт (--port, по умолчанию 8080),
  для HTTPS ставьте reverse proxy сами. Переходы install.sh и install.sh --native
  переключают режимы; прежние данные сохраняются.

Безопасность (важно)
--------------------
  Local Mode — демонстрационная сборка: нет аутентификации, реальных сетевых
  подключений, движков и проверок доступности. Caddy даёт HTTPS по домену, но
  собственной авторизации у панели нет. Не публикуйте панель в интернете без
  firewall, VPN или reverse proxy с TLS и аутентификацией (пример с Basic Auth:
  deploy/nginx-coreles.conf.example в репозитории). В облаке откройте порты
  (80/443 или выбранный порт) в security group.

Проверка после установки
------------------------
  curl -fsS http://127.0.0.1:<LOCAL_PORT>/api/v1/health   # {"status":"ok",...}
  curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:<LOCAL_PORT>/
  coreles doctor
