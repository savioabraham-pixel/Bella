#!/usr/bin/env bash
# Runs Bella on a server. infra/server/README.md explains each step.
#
#   bella.sh deploy           install Bella, or update her to the code in this folder
#   bella.sh backup           make a backup now, on top of the daily one
#   bella.sh restore <file>   replace everything with a backup
#   bella.sh <anything else>  goes to docker compose: ps, logs -f api, stop, up -d
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
SETTINGS=.env.prod
# Docker doesn't notice a change inside these files, so compose.prod.yaml puts this on the
# containers that use them. A new value makes an update replace them.
SERVER_FILES=$(cat infra/server/Caddyfile infra/server/backup.sh | sha256sum | cut -c1-12)
export SERVER_FILES

say() { printf '\n→ %s\n' "$*"; }
die() { printf '\n%s\n' "$*" >&2; exit 1; }
compose() { docker compose --env-file "$SETTINGS" -f compose.prod.yaml "$@"; }
# As the database's administrator, from inside its container.
sql() { compose exec -T postgres psql -U bella -v ON_ERROR_STOP=1 -qtA "$@" </dev/null; }

# ask <variable> <question> <pattern the answer has to match> [read options]
ask() {
    local answer
    while true; do
        read -r ${4:+"$4"} -p "$2: " answer || die "No answer, so nothing was installed."
        [ -z "${4:-}" ] || echo
        [[ $answer =~ ^($3)$ ]] && break
        echo "  That doesn't look right. Try again."
    done
    printf -v "$1" '%s' "$answer"
}

make_settings() {
    [ ! -f "$SETTINGS" ] || return 0
    ! docker volume inspect bella-prod_postgres-data >/dev/null 2>&1 ||
        die "There is a database, but $SETTINGS with its passwords is gone. Put the file back."

    local domain project web_key llm_key
    echo "First time here. Four questions, and the answers go into $SETTINGS on this computer."
    ask domain 'Domain, without https://' '([a-z0-9-]+\.)+[a-z]{2,}|localhost'
    ask project 'Firebase project ID' '[a-z0-9-]+'
    ask web_key 'Firebase web API key' '[A-Za-z0-9_-]+'
    ask llm_key 'Gemini API key (stays hidden)' '[A-Za-z0-9_.-]+' -s

    (
        umask 077
        cat >"$SETTINGS.new" <<EOF
# Made by infra/server/bella.sh. Never commit or share this file.
# After a change, run: infra/server/bella.sh deploy
DOMAIN=$domain
FIREBASE_PROJECT_ID=$project
FIREBASE_API_KEY=$web_key
LLM_API_KEY=$llm_key

# Where feedback is mailed. Empty means that it is only stored.
# Gmail: smtp.gmail.com, port 587, your address, and an app password in 'single quotes'.
FEEDBACK_EMAIL=
SMTP_HOST=
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=

# Changing this signs everybody out.
JWT_SECRET=$(openssl rand -hex 32)

# The database was created with these. Don't change them here.
POSTGRES_PASSWORD=$(openssl rand -hex 24)
BELLA_MIGRATOR_PASSWORD=$(openssl rand -hex 24)
BELLA_APP_PASSWORD=$(openssl rand -hex 24)
EOF
    )
    mv "$SETTINGS.new" "$SETTINGS"
}

domain() { sed -n 's/^DOMAIN=//p' "$SETTINGS"; }

# Let's Encrypt blocks a domain for an hour after a few failed tries, so look before asking.
check_domain() {
    local name points_to
    name=$(domain)
    [ "$name" != localhost ] || return 0
    points_to=$(getent ahostsv4 "$name" | awk '{print $1; exit}' || true)
    [ -n "$points_to" ] ||
        die "$name has no address yet. Add an A record that points to this server, wait a few minutes and try again."
    [[ " $(hostname -I) " == *" $points_to "* ]] ||
        die "$name points to $points_to, which is not this server ($(hostname -I | cut -d' ' -f1)). Correct its A record. At Cloudflare, set it to \"DNS only\"."
}

# One page from the web app, and a refusal from the API because nobody is signed in.
check_site() {
    local url options=(-s -o /dev/null --max-time 10 -w '%{http_code}')
    url="https://$(domain)"
    [ "$url" != https://localhost ] || options+=(--insecure)
    for _ in $(seq 40); do
        if [ "$(curl "${options[@]}" "$url/")" = 200 ] &&
            [ "$(curl "${options[@]}" "$url/api/v1/auth/sessions")" = 401 ]; then
            say "Bella is running at $url"
            return
        fi
        sleep 3
    done
    die "Bella started, but $url doesn't answer as it should. Look at: infra/server/bella.sh logs caddy web api"
}

backup() {
    mkdir -p -m 700 backups
    compose run --rm -T backup "$1" </dev/null
}

deploy() {
    make_settings
    check_domain
    mkdir -p -m 700 backups

    say "Building"
    compose build --pull

    say "Starting the database"
    compose up -d --wait postgres redis
    if [ "$(sql -d bella -c "SELECT to_regclass('alembic_version') IS NOT NULL")" = t ]; then
        backup before-update
    fi
    compose run --rm -T migrate </dev/null

    say "Starting Bella"
    compose up -d --wait --remove-orphans
    compose exec -T api curl -fsS -o /dev/null http://localhost:8000/health/ready ||
        die "The API can't reach its database or Redis. Look at: infra/server/bella.sh logs api"
    check_site
    docker image prune -f --filter label=com.docker.compose.project=bella-prod >/dev/null
}

# The backup goes into a database of its own first. Bella's is replaced only once that has worked.
restore() {
    local file=${1:-} answer
    [ -f "$file" ] || die "Which backup? $(ls -1t backups/*.dump 2>/dev/null || echo 'There are none in backups/.')"
    [ -f "$SETTINGS" ] || die "Run infra/server/bella.sh deploy first."
    echo "This replaces everything in Bella with $file."
    echo "Whatever people wrote or deleted after that backup was made is undone."
    read -r -p "Type yes to go on: " answer || true
    [ "${answer:-}" = yes ] || die "Nothing was changed."

    compose up -d --wait postgres redis
    say "Saving what is there now"
    backup before-restore

    say "Reading the backup"
    sql -d postgres -c 'DROP DATABASE IF EXISTS bella_restore WITH (FORCE)' \
        -c 'CREATE DATABASE bella_restore TEMPLATE template0'
    if ! { compose exec -T postgres pg_restore -U bella -d bella_restore --exit-on-error <"$file" &&
        MIGRATE_DATABASE=bella_restore compose run --rm -T migrate </dev/null; }; then
        sql -d postgres -c 'DROP DATABASE bella_restore WITH (FORCE)'
        die "That backup can't be used: it is damaged, or made by a newer version of Bella. Nothing was changed."
    fi

    say "Switching over"
    compose stop api backup
    sql -d postgres -1 -c 'ALTER DATABASE bella RENAME TO bella_replaced' \
        -c 'ALTER DATABASE bella_restore RENAME TO bella' || {
        compose up -d --wait
        die "The switch failed. Bella runs as before, with the data she had."
    }
    sql -d postgres -c 'DROP DATABASE bella_replaced WITH (FORCE)'
    compose up -d --wait
    check_site
}

case ${1:-} in
    deploy) deploy ;;
    backup) backup manual ;;
    restore) restore "${2:-}" ;;
    '') sed -n '2,8s/^# \{0,1\}//p' "${BASH_SOURCE[0]}" ;;
    *) compose "$@" ;;
esac
