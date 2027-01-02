# Bella

Bella is a personal AI companion for a small circle of family and friends. She knows what to call you and keeps your conversations.

This repository holds two versions of her:

| Branch | What it is | State |
|---|---|---|
| `main` | The original app, a single `index.html` | Live at https://savioabraham-pixel.github.io/Bella/ |
| `beta` | The rewrite: a web app, an API and a database | In development, runs on your own computer |

This page describes the rewrite. The original has [a section at the end](#the-original-app).

## Run it on your computer

You need Git, `make`, and Docker with Compose v2. Docker brings everything else, including Python, Node and the database.

| System | Install |
|---|---|
| Linux | Docker Engine with the Compose plugin, Git and `make` |
| macOS | Docker Desktop or [Colima](#colima-on-a-mac), and Apple's command line tools (`xcode-select --install`) for Git and `make` |
| Windows | Docker Desktop and WSL2, with Git and `make` inside WSL2. Run every command there. |

The setup has been tested on Linux, and on a Mac with Colima. Docker has to be running before you start: open Docker Desktop, or run `colima start`.

```bash
git clone -b beta https://github.com/savioabraham-pixel/Bella.git
cd Bella
make bootstrap
docker compose ps
```

Keep the `-b beta`. Without it you get `main`, where these commands don't exist.

`docker compose ps` should list five services, all `healthy` after a minute or so. If one can't start because a port is in use, free it: Bella uses 1025, 3000, 5432, 6379, 8000 and 8025.

If `make bootstrap` stops with `failed to connect to the docker API`, Docker isn't running. Start it and run `make bootstrap` again.

If the page shows `Module not found`, this computer probably had Bella before, and Docker is still using the old packages, even in a new clone. The commands in [Get the latest version](#get-the-latest-version) replace them.

### Colima on a Mac

Colima is a free alternative to Docker Desktop that you run from the terminal. Install it with [Homebrew](https://brew.sh), and link the two plugins so that Docker finds them:

```bash
brew install colima docker docker-compose docker-buildx
mkdir -p ~/.docker/cli-plugins
ln -sfn "$(brew --prefix)/lib/docker/cli-plugins/docker-compose" ~/.docker/cli-plugins/docker-compose
ln -sfn "$(brew --prefix)/lib/docker/cli-plugins/docker-buildx" ~/.docker/cli-plugins/docker-buildx
colima start --cpu 4 --memory 6
docker info
```

`docker info` should end without a connection error. Then clone Bella into your home folder and run `make bootstrap` as above. Folders outside your home look empty to the containers.

Without `--cpu` and `--memory`, Colima gets 2 CPUs and 2 GB of memory. To change them later, run `colima stop` and start it again with new numbers. Run `colima start` again each time you restart the Mac.

### Sign in

Open http://localhost:3000.

1. Choose **Continue with Google**. This makes a test account on your machine and doesn't contact Google.
2. Fill in the form. Invented details are fine, but the phone number has to look like a real mobile number. `+1 650 555 3434` works.
3. Enter the code `123456`.

To use your own Google account instead, [switch on real sign-in](DEVELOPMENT.md#use-real-google-sign-in). Bella then checks your mobile number with [a code by text message](DEVELOPMENT.md#codes-by-text-message).

Bella will repeat your messages back to you. The replies come from a built-in test model, so you need no API key and nothing is billed. To get real answers, [connect Gemini](DEVELOPMENT.md#use-the-real-model).

### Everyday commands

| Command | What it does |
|---|---|
| `make up` | Start Bella |
| `make down` | Stop her and keep your data |
| `make logs` | Follow the logs |
| `make check` | Run the linters, type checks and tests |
| `make nuke` | Stop everything and delete all local data (asks first) |
| `make help` | List every command |

### Get the latest version

In the `Bella` folder:

```bash
git pull
make down
docker volume rm bella_api-venv bella_web-node-modules bella_web-next-cache
make bootstrap
docker compose ps
```

The third line removes the installed packages, because old ones would hide the new ones. `make bootstrap` installs them again. Your accounts, conversations and settings stay.

## What works

You can hold several conversations, and rename, delete, search or summarise them. Replies appear word by word. You can stop one or try the newest again, and a dropped connection picks up where it left off. Bella names each conversation herself and condenses the older part of a long one. She also remembers what matters about you from one conversation to the next. The button with the globe, under her newest reply, sets the language she answers in: English, Bengali, Hindi, Marathi, or whichever you write in. The test model ignores it. Each person has a daily limit on model use.

A cell in the top bar turns between the weather, your location and the date, with its arrows or a swipe. Tap the weather for the air quality and the coming week, hour by hour. It works for where you are or for any town you search for. The forecast comes from [Open-Meteo](https://open-meteo.com/) and needs no key. Bella doesn't know it when you ask her in a conversation yet.

My Account, at the top right, has:

- My Profile, where you can correct your name, gender and date of birth
- My Memory, which shows everything Bella remembers and lets you correct it, delete it or stop her
- a form for feedback, which goes to whoever runs Bella by email. On your own computer [a test mailbox catches it](DEVELOPMENT.md#where-feedback-goes)
- a download of everything Bella holds about you, and a button that deletes your account

The API can also store the people in your life and a few more preferences, but there is no screen for them yet.

Still to come:

- reading documents
- voice
- the converter and other tools

## How it fits together

```
Browser → web (Next.js) → api (FastAPI) ─┬─ Postgres   people, conversations, messages
                                         ├─ Redis      replies while they are being written
                                         └─ Gemini, or the built-in test model
```

The browser never holds the model's API key. Postgres itself checks whose row is being read, so if the API's code forgets a check, the query returns nothing instead of somebody else's conversation.

## Putting it on a server

Don't use `make` for this: it starts the development version, with passwords that are public. [infra/server/README.md](infra/server/README.md) explains the real installation. One script sets up HTTPS, random passwords and a daily backup, and also updates and restores Bella. You need a server with Docker, a domain, a Firebase project for the Google sign-in and a Gemini key.

## Documentation

| Document | Read it for |
|---|---|
| [DEVELOPMENT.md](DEVELOPMENT.md) | Working on the code: tests, migrations, updating, known traps |
| [infra/server/README.md](infra/server/README.md) | Running Bella on a server: install, update, backups, restore |
| [docs/README.md](docs/README.md) | The design: architecture, data model, API, security, roadmap |
| [docs/10-decision-log.md](docs/10-decision-log.md) | Why each technology was chosen |
| [docs/11-status.md](docs/11-status.md) | Progress against the roadmap, as of August 2026 |

## The original app

`main` is what people use today. It is one HTML file without a build step, and GitHub Pages publishes every push to `main` within about a minute. [The README on `main`](https://github.com/savioabraham-pixel/Bella/blob/main/README.md) describes its features and backend.
