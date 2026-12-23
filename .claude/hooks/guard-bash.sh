#!/usr/bin/env bash
input=$(cat)
if printf '%s' "$input" | grep -Eq 'rm +-[a-zA-Z]*(rf|fr)|git +push[^"]*(--force| -f)|\.env([^a-zA-Z]|$)|data/\.token'; then
  echo "Blocked by guard-bash" >&2
  exit 2
fi
exit 0
