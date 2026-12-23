#!/data/data/com.termux/files/usr/bin/bash
# Adds a Termux:Widget home screen shortcut. Run once from this folder: bash termux-shortcut.sh
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME/.shortcuts"
printf '#!/data/data/com.termux/files/usr/bin/bash\nbash "%s/start-termux.sh"\n' "$here" > "$HOME/.shortcuts/AI Agent"
chmod +x "$HOME/.shortcuts/AI Agent"
echo "Shortcut created. Add the Termux:Widget widget to your home screen."
