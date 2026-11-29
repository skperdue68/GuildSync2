"""Run GuildSyncChat Lua lifecycle tests, rejecting Fengari's zero-exit errors."""
import argparse
import os
import subprocess
import sys
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--cli', help='Optional local fengari-node-cli src/lua-cli.js path')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
runner = ['node', str(Path(args.cli).resolve())] if args.cli else [
    'npx.cmd' if os.name == 'nt' else 'npx', '--yes', '--package', 'fengari-node-cli@0.1.0', 'fengari'
]
for filename, marker in [
    ('ESO/tests/guild-chat.lua', 'GuildSyncChat: the saved log never holds more than 1000 messages'),
    ('ESO/tests/guild-chat-sessions.lua', 'GuildSyncChat: recorder sessions, saved logout, zoning, reload and character switches passed'),
]:
    result = subprocess.run(runner + [filename], cwd=root, capture_output=True, text=True, timeout=120)
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    if result.returncode or marker not in result.stdout:
        raise SystemExit(result.returncode or 1)
