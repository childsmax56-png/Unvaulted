#!/usr/bin/env bash
# Refresh the committed backup of The Ultimate Yedits Tracker
# (public/yedits-tracker/<tab>.json, served when the live sheet can't be read;
# see functions/api/yedits-tracker.ts).
#
#   scripts/snapshot-yedits-tracker.sh [base-url]
#
# base-url defaults to http://localhost:8788 (npx wrangler pages dev dist).
# Against the live site, ?fresh=1 is honoured only for a yedits admin: set
# UNVAULTED_TOKEN to an admin's login token, or the cached copy is saved.
set -euo pipefail
BASE="${1:-http://localhost:8788}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/public/yedits-tracker"
mkdir -p "$OUT"
for tab in kanye others additional; do
  tmp="$(mktemp)"
  auth=()
  [[ -n "${UNVAULTED_TOKEN:-}" ]] && auth=(-H "Authorization: Bearer $UNVAULTED_TOKEN")
  curl -fsS ${auth[@]+"${auth[@]}"} "$BASE/api/yedits-tracker?tab=$tab&fresh=1" -o "$tmp"
  # Only keep a live read: never overwrite the snapshot with an archived copy.
  if python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); sys.exit(0 if d.get("comps") and not d.get("archived") else 1)' "$tmp"; then
    python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); json.dump(d, open(sys.argv[2],"w"), ensure_ascii=False, separators=(",",":"))' "$tmp" "$OUT/$tab.json"
    echo "$tab: $(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["comps"]))' "$OUT/$tab.json") comps"
  else
    echo "$tab: live read failed, snapshot left as is" >&2
  fi
  rm -f "$tmp"
done
