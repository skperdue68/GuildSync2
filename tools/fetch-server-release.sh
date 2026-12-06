#!/usr/bin/env bash
# Download, install and start a GuildSync server release without a git checkout.
#
# The archive holds the backend runtime, the bot runtime, the compiled web assets,
# the migrations and the .env.example files. It never contains .env, node_modules,
# logs, runtime data or public/downloads, so extracting it cannot overwrite live
# configuration.
#
# After extracting, the script also:
#   - copies the matching GuildSync-Setup ZIPs into the backend's public/downloads,
#     which is what makes the backend offer desktop clients an update prompt;
#   - runs npm ci in both service directories;
#   - creates missing .env files from the shipped examples (existing ones are never
#     touched) and lists the settings that are still placeholders;
#   - checks the backend's Google service-account key and reports where to copy
#     a missing key; existing credential files are never created or overwritten;
#   - applies migrations/*.sql with the backend's own mysql2 and MARIADB_* values;
#   - registers the Discord slash commands with npm run deploy;
#   - installs /etc/systemd/system/guildsync-backend.service and
#     guildsync-discord-bot.service (backing up and repairing units that point at
#     the wrong entry file) and restarts them with sudo;
#   - waits for /health/live and /health/ready.
#
# Steps whose configuration is still missing are skipped and listed at the end
# instead of failing the whole run.
#
# When the destination already holds a live install (a backend or bot .env), the
# run upgrades it in place instead of refusing: the running units are stopped, the
# new release is copied over the tree, .env files, logs, public/downloads and other
# runtime data are kept, and the restart later in the run loads the new code.
#
# Usage:
#   tools/fetch-server-release.sh [-d DEST] [-t TAG] [--prerelease] [-f] [-n] [-z ARCHIVE]
#
#   -d, --destination DIR   where the GuildSync-Server tree is extracted
#                           (default: ~/GuildSync-Server)
#   -t, --tag TAG           release tag to fetch, for example v2.2.12-beta
#                           (default: the release GitHub reports as current)
#       --prerelease        take the newest published release even if GitHub marks
#                           it as a prerelease
#   -f, --force             replace an existing extracted tree at the destination
#                           (a tree that holds .env is upgraded in place instead)
#   -n, --no-install        skip the npm ci runs in the backend and bot directories
#       --no-setup          stop after the files and dependencies are in place: no
#                           .env copies, migrations, slash commands or services
#       --no-restart        install the systemd units but do not start or restart them
#       --dry-run           print every step instead of running it
#   -z, --archive FILE      where to keep the downloaded ZIP
#                           (default: beside the destination)
#   -r, --repository NAME   owner/name to fetch from
#                           (default: skperdue68/GuildSync2)
#   -h, --help              show this help
#
# GITHUB_TOKEN is used when set. It is only needed for a private repository or to
# raise the anonymous API rate limit. The service steps use sudo.
set -euo pipefail

repo="${GUILDSYNC_REPO:-skperdue68/GuildSync2}"
token="${GITHUB_TOKEN:-}"
tag=""
prerelease=0
force=0
install=1
setup=1
restart=1
dry_run=0
upgrade=0
dest=""
archive=""

usage() {
    sed -n '2,/^set -euo pipefail$/p' "$0" | sed -e '$d' -e 's/^# \{0,1\}//'
}

die() {
    printf 'error: %s\n' "$*" >&2
    exit 1
}

note() {
    printf '  %s\n' "$*"
}

run() {
    if [ "$dry_run" -eq 1 ]; then
        printf '  [dry-run] %s\n' "$*"
        return 0
    fi
    "$@"
}

stop_services_for_upgrade() {
    # The release is copied over a running install, so stop its units first and let
    # the restart later in the run load the new files.
    [ "$restart" -eq 1 ] || return 0
    command -v systemctl >/dev/null 2>&1 || return 0
    for unit_file in /etc/systemd/system/guildsync*.service; do
        [ -f "$unit_file" ] || continue
        unit_name="$(basename "$unit_file")"
        systemctl is-active --quiet "$unit_name" 2>/dev/null || continue
        printf '\nStopping %s for the upgrade...\n' "$unit_name"
        run sudo systemctl stop "$unit_name" ||
            printf 'warning: could not stop %s; the files are replaced anyway\n' "$unit_name" >&2
    done
    return 0
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        -d|--destination)
            [ "$#" -ge 2 ] || die "$1 needs a directory"
            dest="$2"; shift 2 ;;
        -t|--tag)
            [ "$#" -ge 2 ] || die "$1 needs a tag"
            tag="$2"; shift 2 ;;
        -z|--archive)
            [ "$#" -ge 2 ] || die "$1 needs a file path"
            archive="$2"; shift 2 ;;
        -r|--repository)
            [ "$#" -ge 2 ] || die "$1 needs owner/name"
            repo="$2"; shift 2 ;;
        --prerelease)
            prerelease=1; shift ;;
        -f|--force)
            force=1; shift ;;
        -n|--no-install)
            install=0; shift ;;
        --no-setup)
            setup=0; shift ;;
        --no-restart)
            restart=0; shift ;;
        --dry-run)
            dry_run=1; shift ;;
        -h|--help)
            usage; exit 0 ;;
        *)
            usage >&2
            die "unknown argument: $1" ;;
    esac
done

for dependency in curl unzip; do
    command -v "$dependency" >/dev/null 2>&1 || die "$dependency is required but not installed"
done
python_bin=""
for candidate in python3 python; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import json' >/dev/null 2>&1; then
        python_bin="$candidate"
        break
    fi
done
[ -n "$python_bin" ] || die 'python3 (or python) is required to read the GitHub release metadata'

curl_flags=(-fsSL --retry 3 --retry-delay 2
    -H 'Accept: application/vnd.github+json'
    -H 'User-Agent: GuildSync-server-release-fetch')
if [ -n "$token" ]; then
    curl_flags+=(-H "Authorization: Bearer $token")
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/guildsync-server.XXXXXX")"
trap 'rm -rf "$work"' EXIT

api="https://api.github.com/repos/$repo"
if [ -n "$tag" ]; then
    release_url="$api/releases/tags/$tag"
elif [ "$prerelease" -eq 1 ]; then
    release_url="$api/releases?per_page=10"
else
    release_url="$api/releases/latest"
fi

curl "${curl_flags[@]}" "$release_url" -o "$work/release.json" ||
    die "could not read $release_url (check the tag name, and set GITHUB_TOKEN if the repository is private)"

"$python_bin" - "$work/release.json" >"$work/asset.tsv" <<'PYTHON'
import json
import re
import sys

with open(sys.argv[1], encoding='utf-8') as stream:
    data = json.load(stream)
if isinstance(data, list):
    data = next((release for release in data if not release.get('draft')), None)
    if data is None:
        sys.exit('no published release found')
if not isinstance(data, dict):
    sys.exit('unexpected GitHub release response')

tag = data.get('tag_name') or ''
assets = data.get('assets') or []
pattern = re.compile(r'^GuildSync-Server-\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?\.zip$')
server = [asset for asset in assets if pattern.match(asset.get('name') or '')]
if not server:
    names = ', '.join(asset.get('name') or '?' for asset in assets) or 'none'
    sys.exit(f'release {tag} has no GuildSync-Server-<version>.zip asset (assets: {names})')
if len(server) > 1:
    sys.exit(f'release {tag} has more than one server bundle; pin one with --tag')
asset = server[0]
url = asset.get('browser_download_url') or ''
if not url or not isinstance(asset.get('size'), int):
    sys.exit(f'release asset {asset.get("name")} is missing a download URL or size')
print('\t'.join([tag, asset['name'], str(asset['size']), url]))
PYTHON

# Windows Python writes CRLF to a redirected stdout; strip CR so field values stay clean.
IFS=$'\t' read -r release_tag asset_name asset_size asset_url < <(tr -d '\r' <"$work/asset.tsv")
[ -n "$release_tag" ] || die 'could not determine the release tag'
[ -n "$asset_size" ] || die 'could not determine the release asset size'

version="${asset_name#GuildSync-Server-}"
version="${version%.zip}"
if [ "$version" != "${release_tag#v}" ]; then
    printf 'warning: asset version %s does not match release tag %s\n' "$version" "$release_tag" >&2
fi

if [ -z "$dest" ]; then
    [ -n "${HOME:-}" ] || die 'HOME is not set; pass --destination'
    dest="$HOME/GuildSync-Server"
fi
[ "$dest" = "/" ] && die 'refusing to use / as the destination'
case "$dest" in
    */.|*/..|.|..) die "refusing to use $dest as the destination" ;;
esac
dest_parent="$(dirname "$dest")"
[ -d "$dest_parent" ] || mkdir -p "$dest_parent"

if [ -e "$dest" ] && { [ ! -d "$dest" ] || [ -n "$(ls -A "$dest" 2>/dev/null || true)" ]; }; then
    [ -d "$dest" ] || die "destination exists and is not a directory: $dest"
    if [ -f "$dest/NodeJS/GuildSync-Backend-Server/.env" ] || [ -f "$dest/NodeJS/GuildSync-Discord-Bot/.env" ] ||
       [ -e "$dest/NodeJS/GuildSync-Backend-Server/guildsync-service-account.json" ] ||
       [ -L "$dest/NodeJS/GuildSync-Backend-Server/guildsync-service-account.json" ] ||
       [ -e "$dest/NodeJS/GuildSync-Backend-Server/service-account.json" ] ||
       [ -L "$dest/NodeJS/GuildSync-Backend-Server/service-account.json" ]; then
        upgrade=1
    else
        [ "$force" -eq 1 ] || die "destination already exists: $dest (pass --force to replace an earlier extraction, or choose another --destination)"
    fi
fi

[ -n "$archive" ] || archive="$(dirname "$dest")/$asset_name"
archive_parent="$(dirname "$archive")"
[ -d "$archive_parent" ] || mkdir -p "$archive_parent"
[ -w "$archive_parent" ] || die "cannot write the archive to $archive_parent"

printf 'Release : %s\n' "$release_tag"
printf 'Asset   : %s (%s.%s MB)\n' "$asset_name" \
    "$((asset_size / 1048576))" "$(( (asset_size % 1048576) * 100 / 1048576 ))"
printf 'Archive : %s\n' "$archive"
printf 'Target  : %s\n' "$dest"
if [ "$upgrade" -eq 1 ]; then
    printf 'Mode    : upgrade in place (keeps .env, logs, downloads and data)\n'
else
    printf 'Mode    : fresh install\n'
fi

download_flags=(-fL --retry 3 --retry-delay 2 -H 'Accept: application/octet-stream')
if [ -n "$token" ]; then
    download_flags+=(-H "Authorization: Bearer $token")
fi
curl "${download_flags[@]}" "$asset_url" -o "$archive" ||
    die "download failed: $asset_url"

downloaded_size="$(stat -c %s "$archive" 2>/dev/null || stat -f %z "$archive")"
[ "$downloaded_size" = "$asset_size" ] ||
    die "downloaded size $downloaded_size does not match the release asset size $asset_size; download again"
[ "$(head -c 2 "$archive")" = "PK" ] || die "downloaded file is not a ZIP archive: $archive"

mkdir -p "$work/extract"
unzip -q "$archive" -d "$work/extract" || die "could not extract $archive"

inner="$work/extract/GuildSync-Server"
if [ ! -d "$inner" ]; then
    single="$(find "$work/extract" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
    [ -n "$single" ] && [ "$(find "$work/extract" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')" = "1" ] ||
        die 'unexpected archive layout: no single GuildSync-Server folder at the archive root'
    inner="$single"
fi

for required in \
    VERSION \
    NodeJS/GuildSync-Backend-Server/package.json \
    NodeJS/GuildSync-Backend-Server/package-lock.json \
    NodeJS/GuildSync-Backend-Server/public/index.html \
    NodeJS/GuildSync-Backend-Server/migrations \
    NodeJS/GuildSync-Discord-Bot/package.json; do
    [ -e "$inner/$required" ] || die "archive is incomplete: missing $required"
done

if [ "$upgrade" -eq 1 ]; then
    stop_services_for_upgrade
    if [ "$dry_run" -eq 1 ]; then
        printf '\n[dry-run] copy %s over %s, keeping .env, logs, public/downloads and data\n' \
            "$release_tag" "$dest"
    else
        printf '\nUpgrading the existing installation in %s...\n' "$dest"
        cp -a "$inner/." "$dest/" || die "could not copy the new release over $dest"
        rm -rf "$work/extract"
        note '.env files, logs, public/downloads and runtime data were kept'
    fi
else
    if [ -e "$dest" ]; then
        rm -rf -- "$dest"
    fi
    mv "$inner" "$dest"
fi

# A dry run leaves a live install untouched, so describe and download into the
# copy staged in the temp folder instead of the tree that is already running.
stage="$dest"
if [ "$dry_run" -eq 1 ] && [ "$upgrade" -eq 1 ]; then
    stage="$inner"
fi

backend_dir="$dest/NodeJS/GuildSync-Backend-Server"
bot_dir="$dest/NodeJS/GuildSync-Discord-Bot"

# The backend only advertises a desktop update when public/downloads holds the
# installer whose name matches its own version, and the release bundle ships no
# downloads directory. Fetch the release's setup ZIPs so a script install prompts
# desktop clients like a git checkout does.
"$python_bin" - "$work/release.json" "$release_tag" "$version" >"$work/installers.tsv" <<'PYTHON'
import json
import re
import sys

with open(sys.argv[1], encoding='utf-8') as stream:
    data = json.load(stream)
tag, version = sys.argv[2], sys.argv[3]
if isinstance(data, list):
    published = [release for release in data if not release.get('draft')]
    release = next((release for release in published if release.get('tag_name') == tag), None)
    if release is None and published:
        release = published[0]
else:
    release = data
if not isinstance(release, dict):
    sys.exit('unexpected GitHub release response')

platforms = ('Windows', 'macOS', 'Linux-x86_64')
pattern = re.compile(r'^GuildSync-Setup-' + re.escape(version) + r'-(Windows|macOS|Linux-x86_64)\.zip$')
found = []
for asset in release.get('assets') or []:
    match = pattern.match(asset.get('name') or '')
    if match and isinstance(asset.get('size'), int) and asset.get('browser_download_url'):
        found.append((platforms.index(match.group(1)), asset))
for _, asset in sorted(found, key=lambda item: item[0]):
    print('\t'.join([asset['name'], str(asset['size']), asset['browser_download_url']]))
PYTHON

installer_count=0
if [ -s "$work/installers.tsv" ]; then
    downloads_dir="$stage/NodeJS/GuildSync-Backend-Server/public/downloads"
    mkdir -p "$downloads_dir"
    printf '\nDownloading desktop installers into public/downloads...\n'
    while IFS=$'\t' read -r installer_name installer_size installer_url; do
        [ -n "$installer_name" ] || continue
        installer_path="$downloads_dir/$installer_name"
        printf '  %s (%s.%s MB)\n' "$installer_name" \
            "$((installer_size / 1048576))" "$(( (installer_size % 1048576) * 100 / 1048576 ))"
        curl "${download_flags[@]}" "$installer_url" -o "$installer_path" ||
            die "download failed: $installer_url"
        installer_downloaded="$(stat -c %s "$installer_path" 2>/dev/null || stat -f %z "$installer_path")"
        [ "$installer_downloaded" = "$installer_size" ] ||
            die "downloaded size $installer_downloaded does not match $installer_name ($installer_size); download again"
        [ "$(head -c 2 "$installer_path")" = "PK" ] ||
            die "downloaded file is not a ZIP archive: $installer_path"
        installer_count=$((installer_count + 1))
    done < <(tr -d '\r' <"$work/installers.tsv")
else
    printf '\nwarning: release %s has no GuildSync-Setup-%s-*.zip assets, so desktop clients will not be offered an update\n' \
        "$release_tag" "$version" >&2
fi

if [ "$install" -eq 1 ]; then
    if [ "$dry_run" -eq 1 ]; then
        printf '\n[dry-run] npm ci in %s and %s\n' "$backend_dir" "$bot_dir"
    else
        command -v npm >/dev/null 2>&1 || die 'npm is required to install dependencies; rerun with --no-install to skip it'
        printf '\nInstalling dependencies with npm ci...\n'
        ( cd "$backend_dir" && npm ci ) || die "npm ci failed in $backend_dir"
        ( cd "$bot_dir" && npm ci ) || die "npm ci failed in $bot_dir"
    fi
fi

file_count="$(find "$stage" -type f | wc -l | tr -d ' ')"
migration_count="$(find "$stage/NodeJS/GuildSync-Backend-Server/migrations" -name '*.sql' -type f | wc -l | tr -d ' ')"
version_file="$(tr -d '\r\n' <"$stage/VERSION")"
backend_version="$("$python_bin" -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$stage/NodeJS/GuildSync-Backend-Server/package.json")"
bot_version="$("$python_bin" -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$stage/NodeJS/GuildSync-Discord-Bot/package.json")"

printf '\nInstalled %s\n' "$release_tag"
printf '  files      : %s\n' "$file_count"
printf '  VERSION    : %s\n' "$version_file"
printf '  backend    : %s\n' "$backend_version"
printf '  bot        : %s\n' "$bot_version"
printf '  migrations : %s\n' "$migration_count"
printf '  downloads  : %s installer(s) in public/downloads\n' "$installer_count"
printf '  tree       : %s\n' "$dest"
printf '  archive    : %s\n' "$archive"
if [ "$dry_run" -eq 1 ]; then
    printf '  npm ci     : skipped (--dry-run)\n'
elif [ "$install" -eq 1 ]; then
    printf '  npm ci     : installed\n'
else
    printf '  npm ci     : skipped (--no-install)\n'
fi

if [ "$version_file" != "$backend_version" ] || [ "$version_file" != "$bot_version" ]; then
    printf 'warning: VERSION and the package.json versions disagree; check the release before deploying\n' >&2
fi
case "$release_tag" in
    *-beta*|*-Beta*|*-BETA*)
        if [ -z "$tag" ] && [ "$prerelease" -eq 0 ]; then
            printf 'warning: GitHub reports %s as the current release, but its tag is a beta; pass --tag vX.Y.Z to pin a specific build\n' "$release_tag" >&2
        fi ;;
esac

env_value() {
    # Value of KEY in a dotenv file, with surrounding quotes and a trailing CR removed.
    sed -n "s/^[[:space:]]*$2[[:space:]]*=[[:space:]]*//p" "$1" 2>/dev/null | tail -n 1 |
        tr -d '\r' | sed -e 's/[[:space:]]*$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

is_placeholder() {
    case "$1" in
        ""|YOUR_*|REPLACE_WITH_*|MATCH_THE_*|123456789012345678*) return 0 ;;
    esac
    return 1
}

env_ready() {
    # 0 when every named key has a non-placeholder value; otherwise prints the misses.
    file="$1"; shift
    ready=0
    for key in "$@"; do
        if is_placeholder "$(env_value "$file" "$key")"; then
            note "$(basename "$(dirname "$file")")/$(basename "$file") still needs $key"
            ready=1
        fi
    done
    return "$ready"
}

copy_env() {
    for dir in "$backend_dir" "$bot_dir"; do
        if [ -e "$dir/.env" ]; then
            note "$(basename "$dir")/.env exists, left untouched"
            continue
        fi
        if [ "$dry_run" -eq 1 ]; then
            printf '  [dry-run] copy %s/.env.example to %s/.env\n' "$dir" "$dir"
            continue
        fi
        cp "$dir/.env.example" "$dir/.env"
        note "$(basename "$dir")/.env created from .env.example"
    done
}

check_google_service_account() {
    google_account_pending=0
    if [ "$dry_run" -eq 1 ]; then
        note '[dry-run] check the configured Google service-account file; preserve any existing key'
        return
    fi
    # The generated services read this persisted .env, not the installer's shell.
    local inline=""
    local configured=""
    if [ -f "$backend_dir/.env" ]; then
        inline="$(env_value "$backend_dir/.env" GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_JSON)"
        configured="$(env_value "$backend_dir/.env" GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_FILE)"
    fi
    if [ -n "$inline" ]; then
        note 'Google Sheets uses inline service-account JSON; no credential file is required (value not displayed)'
        return
    fi
    local key_path="$backend_dir/guildsync-service-account.json"
    if [ -n "$configured" ]; then
        case "$configured" in
            /*) key_path="$configured" ;;
            *) key_path="$backend_dir/${configured#./}" ;;
        esac
    fi
    if [ -n "$configured" ] && [ -f "$key_path" ] && [ -r "$key_path" ] && [ -s "$key_path" ]; then
        note "Google service-account file exists and is readable; left untouched: $key_path"
        return
    fi
    google_account_pending=1
    printf '\nGoogle Sheets credential setup required (core server setup can continue):\n'
    if [ -e "$key_path" ] || [ -L "$key_path" ]; then
        note "Existing path left untouched; check that it is a readable, nonempty Google service-account JSON file: $key_path"
    else
        note "Copy your existing Google service-account JSON key to: $key_path"
        note 'If no key exists, create/download a JSON key for your Google service account in Google Cloud; do not create an empty placeholder.'
    fi
    note "Set GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_FILE in $backend_dir/.env to that absolute path."
    note 'Keep the key private and readable by the backend service user. Never commit it or include it in a release.'
    note 'After supplying the key, restart the backend and retry pending Google Sheets exports in GuildSync.'
}

apply_migrations() {
    if [ ! -d "$backend_dir/migrations" ]; then
        return 0
    fi
    if [ "$dry_run" -eq 1 ]; then
        printf '  [dry-run] apply %s migrations/*.sql to the database named in the backend .env\n' \
            "$(find "$backend_dir/migrations" -name '*.sql' -type f | wc -l | tr -d ' ')"
        return 0
    fi
    command -v node >/dev/null 2>&1 || die 'node is required to apply migrations'
    ( cd "$backend_dir" && node --input-type=module - ) <<'NODE' || die 'migrations failed; check the MARIADB_* values and grants in the backend .env'
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';

const connection = await mysql.createConnection({
  host: process.env.MARIADB_HOST || '127.0.0.1',
  port: Number(process.env.MARIADB_PORT || 3306),
  user: process.env.MARIADB_USER,
  password: process.env.MARIADB_PASSWORD,
  database: process.env.MARIADB_DATABASE,
  multipleStatements: true
});

try {
  const files = (await fs.readdir('migrations')).filter(name => name.endsWith('.sql')).sort();
  for (const file of files) {
    await connection.query(await fs.readFile(path.join('migrations', file), 'utf8'));
    console.log(`  applied ${file}`);
  }
} finally {
  await connection.end();
}
NODE
}

deploy_commands() {
    if [ "$dry_run" -eq 1 ]; then
        printf '  [dry-run] npm run deploy in %s\n' "$bot_dir"
        return 0
    fi
    ( cd "$bot_dir" && npm run deploy ) || die 'slash command deployment failed'
}

unit_file_for_entry() {
    # Units that already run the given entry file, so a differently named unit is kept.
    entry="$1"; shift
    for file in /etc/systemd/system/guildsync*.service; do
        [ -f "$file" ] || continue
        name="$(basename "$file")"
        skip=0
        for excluded in "$@"; do
            [ "$name" = "$excluded" ] && skip=1
        done
        [ "$skip" -eq 1 ] && continue
        grep -q -- "$entry" "$file" && { printf '%s' "${name%.service}"; return 0; }
    done
    return 1
}

write_unit() {
    # name, entry file, unit body on stdin
    name="$1"; entry="$2"
    unit_path="/etc/systemd/system/$name.service"
    body="$(cat)"

    if [ -f "$unit_path" ] && grep -q -- "$entry" "$unit_path"; then
        note "$name.service already starts $entry; left as is"
        return 0
    fi

    if [ "$dry_run" -eq 1 ]; then
        printf '  [dry-run] write %s\n' "$unit_path"
        printf '%s\n' "$body" | sed -e 's/^/      /'
        return 0
    fi

    if [ -f "$unit_path" ]; then
        backup="$unit_path.bak-$(date +%Y%m%d%H%M%S)"
        sudo cp -p "$unit_path" "$backup" || die "could not back up $unit_path"
        note "backed up the previous unit to $backup"
    fi
    printf '%s\n' "$body" | sudo tee "$unit_path" >/dev/null || die "could not write $unit_path"
    note "wrote $unit_path"
}

install_services() {
    if [ "$dry_run" -eq 0 ] && ! command -v systemctl >/dev/null 2>&1; then
        printf 'warning: systemctl is not available, so the systemd units were not installed\n' >&2
        return 1
    fi

    node_bin="$(command -v node || true)"
    [ -n "$node_bin" ] || die 'node is required for the systemd units'

    backend_unit="$(unit_file_for_entry guildsync-backend-server.js || printf 'guildsync-backend')"
    bot_unit="$(unit_file_for_entry 'src/guildsync-discord-bot.js' "$backend_unit.service" || printf 'guildsync-discord-bot')"
    bot_service="$bot_unit.service"

    write_unit "$backend_unit" guildsync-backend-server.js <<UNIT
[Unit]
Description=GuildSync backend
After=network-online.target mariadb.service
Wants=network-online.target

[Service]
Type=simple
User=$(id -un)
WorkingDirectory=$backend_dir
ExecStart=$node_bin guildsync-backend-server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT

    write_unit "$bot_unit" 'src/guildsync-discord-bot.js' <<UNIT
[Unit]
Description=GuildSync Discord bot
After=network-online.target $backend_unit.service
Wants=network-online.target

[Service]
Type=simple
User=$(id -un)
WorkingDirectory=$bot_dir
ExecStart=$node_bin src/guildsync-discord-bot.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT

    run sudo systemctl daemon-reload || die 'systemctl daemon-reload failed'
    run sudo systemctl enable "$backend_unit.service" >/dev/null 2>&1 || true
    if [ "$restart" -eq 1 ]; then
        run sudo systemctl restart "$backend_unit.service" || die "could not start $backend_unit.service"
        [ "$dry_run" -eq 1 ] || note "$backend_unit.service restarted"
    else
        note "$backend_unit.service left stopped (--no-restart)"
    fi
    return 0
}

start_bot_service() {
    service="${bot_service:-guildsync-discord-bot.service}"
    run sudo systemctl enable "$service" >/dev/null 2>&1 || true
    if [ "$restart" -eq 1 ]; then
        run sudo systemctl restart "$service" || die "could not start $service"
        [ "$dry_run" -eq 1 ] || note "$service restarted"
    else
        note "$service left stopped (--no-restart)"
    fi
}

wait_for_health() {
    port="$(env_value "$backend_dir/.env" PORT)"
    [ -n "$port" ] || port=3001
    if [ "$dry_run" -eq 1 ]; then
        printf '  [dry-run] poll http://127.0.0.1:%s/health/live and /health/ready\n' "$port"
        return 0
    fi
    attempt=0
    while [ "$attempt" -lt 30 ]; do
        if curl -fsS "http://127.0.0.1:$port/health/live" >/dev/null 2>&1 &&
            curl -fsS "http://127.0.0.1:$port/health/ready" >/dev/null 2>&1; then
            note "backend healthy on port $port"
            return 0
        fi
        attempt=$((attempt + 1))
        sleep 2
    done
    printf 'warning: /health/live or /health/ready did not answer on port %s within 60s; check journalctl -u guildsync-backend\n' "$port" >&2
    return 1
}

migrations_done=0
deploy_done=0
services_done=0
health_ok=0
pending=0

if [ "$setup" -eq 1 ]; then
    printf '\nFinishing the installation...\n'
    copy_env
    check_google_service_account

    backend_keys='DISCORD_CLIENT_ID DISCORD_CLIENT_SECRET GUILDSYNC_JWT_SECRET GUILDSYNC_BOT_SOCKET_KEY MARIADB_USER MARIADB_PASSWORD MARIADB_DATABASE'
    bot_keys='DISCORD_TOKEN DISCORD_CLIENT_ID DISCORD_GUILD_ID GUILDSYNC_BOT_KEY'

    backend_ready=0
    bot_ready=0
    if [ "$dry_run" -eq 0 ]; then
        env_ready "$backend_dir/.env" $backend_keys || backend_ready=1
        env_ready "$bot_dir/.env" $bot_keys || bot_ready=1
        if is_placeholder "$(env_value "$backend_dir/.env" GUILDSYNC_ESO_GUILD_ID)"; then
            note 'GUILDSYNC_ESO_GUILD_ID is unset, so the backend starts in legacy ESO guild mode'
        fi
    fi

    if [ "$backend_ready" -eq 0 ]; then
        printf '\nApplying migrations...\n'
        apply_migrations
        migrations_done=1
    else
        note 'migrations skipped until the backend .env is filled in'
    fi

    if [ "$bot_ready" -eq 0 ]; then
        printf '\nRegistering the Discord slash commands...\n'
        deploy_commands
        deploy_done=1
    else
        note 'slash command deployment skipped until the bot .env is filled in'
    fi

    if [ "$backend_ready" -eq 0 ] && [ "$bot_ready" -eq 0 ]; then
        printf '\nInstalling and starting the services with sudo...\n'
        if install_services; then
            services_done=1
            if [ "$restart" -eq 1 ]; then
                start_bot_service
                wait_for_health && health_ok=1
            fi
        fi
    elif [ "$backend_ready" -eq 0 ]; then
        printf '\nInstalling and starting the backend unit only; the bot .env is incomplete...\n'
        if install_services; then
            services_done=1
            if [ "$restart" -eq 1 ]; then
                wait_for_health && health_ok=1
            fi
        fi
    else
        note 'services skipped until both .env files are filled in'
    fi
fi

if [ "$setup" -eq 0 ]; then check_google_service_account; fi

printf '\nRemaining manual steps:\n'
if [ "$dry_run" -eq 1 ]; then
    printf '  Nothing (dry run): %s would be installed and started; no file, database, unit or Discord change was made.\n' "$release_tag"
else
    [ "$setup" -eq 1 ] || printf '  (--no-setup: .env files, migrations, slash commands and services were skipped)\n'
    [ "$migrations_done" -eq 1 ] && printf '  1. migrations were applied by this run\n' || { printf '  1. fill in both .env files, then re-run this script to apply migrations/*.sql\n'; pending=1; }
    [ "$deploy_done" -eq 1 ] && printf '  2. slash commands were registered by this run\n' || { printf '  2. cd %s && npm run deploy   # registers the slash commands\n' "$bot_dir"; pending=1; }
    [ "$services_done" -eq 1 ] && printf '  3. systemd units are installed\n' || { printf '  3. systemd units: docs/GuildSync-1.2.7.md (re-run this script with sudo available to install them)\n'; pending=1; }
    [ "$health_ok" -eq 1 ] && printf '  4. /health/live and /health/ready answered\n' || { printf '  4. check /health/live and /health/ready once the backend is running\n'; pending=1; }
    if [ "$google_account_pending" -eq 1 ]; then
        printf '  5. Google Sheets: supply/check the service-account key at the path printed above, set GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_FILE in the backend .env, then restart the backend. Existing keys were left untouched.\n'
        pending=1
    fi
    if [ "$pending" -eq 0 ] && [ "$upgrade" -eq 1 ]; then
        printf '  Nothing: %s is installed and running; .env, downloads and data from the previous install were kept.\n' "$release_tag"
    elif [ "$pending" -eq 0 ]; then
        printf '  Nothing: %s is installed and running. Keep .env and public/downloads on upgrades.\n' "$release_tag"
    fi
fi
