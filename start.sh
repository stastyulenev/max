#!/bin/zsh
# Запуск планера: сервер + публичный туннель Cloudflare
cd "$(dirname "$0")"

# подгружаем секреты (MAX_BOT_TOKEN и т.п.) из .env
if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

# поднимаем сервер, если он не запущен
if ! lsof -ti tcp:8000 > /dev/null; then
  .venv/bin/uvicorn backend.main:app --host 0.0.0.0 --port 8000 > server.log 2>&1 &!
  sleep 2
  echo "Сервер запущен: http://127.0.0.1:8000"
else
  echo "Сервер уже работает"
fi

# перезапускаем туннель: старый URL мог протухнуть
pkill -f "cloudflared tunnel --url http://127.0.0.1:8000" 2>/dev/null
: > tunnel.log
./bin/cloudflared tunnel --url http://127.0.0.1:8000 > tunnel.log 2>&1 &!

# ждём появления публичного URL (до 20 секунд)
URL=""
for i in {1..20}; do
  sleep 1
  URL=$(grep -o "https://[a-z0-9-]*\.trycloudflare\.com" tunnel.log | head -1)
  [ -n "$URL" ] && break
done

if [ -n "$URL" ]; then
  echo "Публичный адрес: $URL"
else
  echo "Туннель ещё поднимается, URL будет в tunnel.log"
fi