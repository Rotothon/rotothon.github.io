#!/bin/sh
# Preview the whole app locally: http://127.0.0.1:8099/  (localhost, so the mic works in the browser)
# Writes a local version.json from git (ignored by git) so the shell's version readout works.
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8098}"
python3 - <<'PY'
import json, os, subprocess
def git(*a): return subprocess.run(["git", *a], capture_output=True, text=True).stdout.strip()
teams = {}
for t in sorted(os.listdir("teams")):
    h, d = (git("log", "-1", "--format=%h %cI", "--", f"teams/{t}").split(" ") + ["", ""])[:2]
    teams[t] = {"sha": h or "local", "date": d or "0000-00-00T00:00"}
json.dump({"sha": git("rev-parse", "HEAD") or "local", "ref": "local", "teams": teams}, open("version.json", "w"), indent=1)
PY
echo "Serving on http://127.0.0.1:$PORT/  (Ctrl-C stops)"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
