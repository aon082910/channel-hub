# Channel-Hub

Turns your own media library into 24/7 live-TV channels with a real program guide. Connect Plex, Jellyfin, Emby or a plain folder of files, and Channel-Hub builds channels that everyone watches in sync, just like broadcast TV.

What stands out:

- **Channels your way.** Hand-pick shows, or set rules (genre, rating, recency) with a parental rating cap.
- **Works with your tuner apps.** It pretends to be an HDHomeRun, so Plex Live TV and similar apps can find it. It also gives you M3U and XMLTV links.
- **Schedule like a station.** Put specific shows in specific time slots, and drop in bumpers and commercial breaks.

Image: [allornothing/channel-hub](https://hub.docker.com/r/allornothing/channel-hub) · Source: [AllorNothingHQ/channel-hub](https://github.com/AllorNothingHQ/channel-hub)

## Install

**Unraid:** Docker tab → Add Container, then paste this into the Template field:
`https://raw.githubusercontent.com/AllorNothingHQ/channel-hub/master/unraid/channel-hub.xml`

**Docker Compose:** mount your media in `docker-compose.yml` and run `docker compose up -d --build`.

| Setting | Default | What it's for |
|---|---|---|
| Port | `8085` | Web UI |
| `/config` | `/mnt/user/appdata/channel-hub` | Database and settings |
| `/media` | `/mnt/user/media` | Your media (read-only is fine) |
| `PUBLIC_URL` | none | The LAN address your players will use, so links come out right |
| `HW_ENCODER` | none | Optional hardware transcoding |
| `PUID` / `PGID` | `99` / `100` | The container starts as root, fixes ownership of `/config` only, then runs as this user. `/media` is never changed, so make sure this user can read it |

To let Plex auto-discover the channels, set the network type to **Host**. In bridge mode you can still add Channel-Hub by hand as a tuner.

## Getting started

Open **Media Sources**, add your Plex, Jellyfin or Emby server (or a folder), and scan it. Then create a channel and watch it in the browser or grab the **Links** page URLs for your player. You can set an admin login (`ADMIN_USER`, `ADMIN_PASSWORD`) and a stream token (`STREAM_TOKEN`) on the container.

**Watching from outside your home:** players that reach Channel-Hub by its home address need nothing. Players elsewhere need the stream token: set `STREAM_TOKEN` and give them `https://<your address>/playlist.m3u?token=<token>`. Without it they are refused. The proxy or tunnel in front must pass on the visitor's address (`X-Forwarded-For`), or every visitor looks like a home device. A player at home that uses your public web address (`PUBLIC_URL`) or a public IPv6 address can count as outside too: set the token and load the playlist or tuner again, or add the network to `HOME_NETWORKS`.

## Help

[Open an issue](https://github.com/AllorNothingHQ/channel-hub/issues).
