#!/usr/bin/env bash
# Runs in the backup container of compose.prod.yaml.
#
#   backup.sh           one backup a day, for ever
#   backup.sh <name>    one backup now, called <name>-<time>.dump
set -euo pipefail

umask 077
cd /backups

# Joined with && because bash ignores `set -e` in a function called from `if` or `||`.
dump() {
    pg_dump --format=custom --file="$1.partial" &&
        pg_restore --list "$1.partial" >/dev/null &&
        mv "$1.partial" "$1" &&
        echo "backup written: backups/$1" &&
        # Only after a good one, so that old backups stay when new ones fail. The privacy
        # notice says how long a backup is kept.
        find . -name '*.dump*' -mmin +$((14 * 24 * 60)) -delete
}

if [ $# -gt 0 ]; then
    dump "$1-$(date -u +%Y%m%d-%H%M%S).dump"
    exit
fi

while true; do
    today="daily-$(date -u +%Y%m%d).dump"
    [ -e "$today" ] || dump "$today" || echo "backup failed, trying again in 10 minutes" >&2
    sleep 600
done
