#!/data/data/com.termux/files/usr/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node is missing. Run: pkg install nodejs"; exit 1; }
command -v termux-wake-lock >/dev/null && termux-wake-lock
trap 'command -v termux-wake-unlock >/dev/null && termux-wake-unlock' EXIT
(sleep 2; command -v termux-open-url >/dev/null && termux-open-url http://127.0.0.1:4317) &
# Restart after a crash (not after Ctrl+C or a normal stop), at most 5 times. Open tasks are restored.
n=0
while :; do
  node server.js
  code=$?
  [ "$code" -eq 0 ] || [ "$code" -eq 130 ] && break
  n=$((n+1)); [ "$n" -ge 5 ] && break
  echo "AI Agent stopped (code $code). Restarting..."; sleep 2
done
