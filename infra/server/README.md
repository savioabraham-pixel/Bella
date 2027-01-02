# Bella on a server

One server runs everything: the web app, the API, the database, and Caddy, which handles HTTPS. `compose.prod.yaml` describes them, and `bella.sh` installs, updates, backs up and restores them.

The commands below run on your own computer. They assume that `ssh bella` logs in to the server as root, and that Bella goes into `/opt/bella`.

## Before you start

You need:

- a server with Ubuntu, Docker with Compose, Git, and the ports 80 and 443 open
- a domain with an `A` record that points to the server. If its DNS is at Cloudflare, set the record to **DNS only**, because Caddy has to answer for the domain itself
- the Firebase project that signs people in. Add the domain in its console under **Authentication → Settings → Authorised domains**. [DEVELOPMENT.md](../../DEVELOPMENT.md#codes-by-text-message) lists what the codes by text message need
- a Gemini API key

Anyone with a Gmail address and a mobile number can create an account. Each account has a daily limit on model use, but there is no limit on the number of accounts, and Google bills you for the model and for the text messages. Set a budget alert in the Google Cloud console before you share the address.

## Install

```bash
ssh -t bella 'git clone -b beta https://github.com/savioabraham-pixel/Bella.git /opt/bella && /opt/bella/infra/server/bella.sh deploy'
```

It asks for the domain, the two Firebase values and the Gemini key. It makes up the passwords itself and keeps everything in `/opt/bella/.env.prod`, which only root can read. Then it builds Bella, starts her and gets the HTTPS certificate. It is done when it says `Bella is running at https://…`.

If it stops with an error, correct the cause and run the last part again:

```bash
ssh -t bella '/opt/bella/infra/server/bella.sh deploy'
```

## Update

```bash
ssh bella 'cd /opt/bella && git pull --ff-only && infra/server/bella.sh deploy'
```

This makes a backup, applies the database migrations and replaces only what changed. A page that is opened while a part restarts waits for it. When a migration fails, the old version keeps running.

## Look after it

| | Command on the server, in `/opt/bella` |
|---|---|
| Is everything running? | `infra/server/bella.sh ps` |
| What does the API say? | `infra/server/bella.sh logs --tail 100 api` |
| Change a setting | edit `.env.prod`, then `infra/server/bella.sh deploy` |
| Stop Bella and keep her data | `infra/server/bella.sh stop` |
| Start her again | `infra/server/bella.sh up -d` |

Bella starts by herself when the server restarts.

To get feedback by email, fill in `FEEDBACK_EMAIL` and the `SMTP_` lines in `.env.prod`. Until then it is only stored.

## Backups

The `backup` container copies the database into `/opt/bella/backups` once a day, soon after midnight UTC. Each update and each restore makes a copy first. Copies older than 14 days are deleted, but only after a new one has succeeded. When the last daily copy is more than 26 hours old, `bella.sh ps` shows the container as `unhealthy`.

To make one now and list them all:

```bash
ssh bella 'cd /opt/bella && infra/server/bella.sh backup && ls -lh backups'
```

To put one back, with the name of a file from that list:

```bash
ssh -t bella 'cd /opt/bella && infra/server/bella.sh restore backups/daily-20270102.dump'
```

The backup is read into a second database first, so a damaged file changes nothing. Bella is away for some seconds while the two are swapped. Afterwards, what people wrote since the backup is gone, and what they deleted since then is back. Tell them, so that they can delete it again.

**The backups are on the same disk as the database.** They help after a mistake or a bad update, but not when the server itself is lost. For that, copies have to go somewhere else, and nothing does that yet. They contain everybody's conversations, so choose the place with care and add it to the privacy notice, which now says that backups stay on the server.

A new server needs only a backup file: install Bella there, copy the file into `backups` and restore it. The old `.env.prod` isn't needed, but without its `JWT_SECRET` people may have to sign in again.

## When something is wrong

| What you see | What to do |
|---|---|
| `… has no address yet` or `… which is not this server` | Correct the domain's `A` record. A change can take a while to be visible everywhere. |
| `Bella started, but https://… doesn't answer` | Run `bella.sh logs caddy`. Usually the certificate is missing because the ports 80 and 443 are closed. |
| `There is a database, but .env.prod … is gone` | Put the file back. Its passwords belong to the existing database. |
| Google's window says that the domain isn't authorised | Add the domain in the Firebase console, as above. |
| An update made things worse | Restore the `before-update` backup if the data is affected, and correct the code. Older code can't run on a newer database. |
