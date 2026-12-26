#!/bin/sh
# 监听 cloudflared 容器日志：Quick Tunnel 公网地址变化时发送通知。
# 通知渠道（二选一或都填，写在项目根目录 .env 里）：
#   NTFY_TOPIC         ntfy 推送（手机装 ntfy app 订阅该 topic）
#   NOTIFY_WEBHOOK_URL 通用 webhook，地址变化时 POST JSON {"url": "...", "text": "..."}
# 都不填时只把新地址打到本容器日志（docker logs hsk-tunnel-notify）。
set -u

CONTAINER="${CLOUDFLARED_CONTAINER:-hsk-cloudflared}"
STATE_FILE="${STATE_FILE:-/state/last_url}"
mkdir -p "$(dirname "$STATE_FILE")"

send_notify() {
  url="$1"
  msg="HSK 外网地址已更新：$url"
  echo "[tunnel-notify] $msg"
  if [ -n "${NTFY_TOPIC:-}" ]; then
    curl -fsS -m 15 \
      -H "Title: HSK 外网地址更新" \
      -H "Tags: globe_with_meridians" \
      -d "$url" \
      "${NTFY_SERVER:-https://ntfy.sh}/$NTFY_TOPIC" >/dev/null \
      || echo "[tunnel-notify] ntfy 发送失败"
  fi
  if [ -n "${NOTIFY_WEBHOOK_URL:-}" ]; then
    curl -fsS -m 15 \
      -H "Content-Type: application/json" \
      -d "{\"url\":\"$url\",\"text\":\"$msg\"}" \
      "$NOTIFY_WEBHOOK_URL" >/dev/null \
      || echo "[tunnel-notify] webhook 发送失败"
  fi
}

while true; do
  # 跟随 cloudflared 日志提取 trycloudflare 地址；容器重启后日志流会断，外层循环重连。
  # --tail 50 让本容器启动时也能拿到当前地址；与上次相同则不重复通知。
  docker logs -f --tail 50 "$CONTAINER" 2>/dev/null | \
  grep --line-buffered -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' | \
  while read -r url; do
    last="$(cat "$STATE_FILE" 2>/dev/null || true)"
    if [ "$url" != "$last" ]; then
      echo "$url" > "$STATE_FILE"
      send_notify "$url"
    fi
  done
  echo "[tunnel-notify] 日志流中断，5 秒后重连…"
  sleep 5
done
