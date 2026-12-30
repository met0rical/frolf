# Frolf

Live scoring for a friendly disc golf tournament. Friends log in on their phones, score each other hole by hole on a map of your course, and watch the leaderboard move. Closest to the pin and longest drive have their own live boards.

## Run it on your server

You need Docker with Compose.

```sh
git clone https://github.com/met0rical/frolf.git   # private repo: log in with a GitHub token when asked
cd frolf
docker compose up -d --build
docker compose logs frolf
```

The log shows a **join code**. Open `http://<your server>:3000` and sign up with it. The first person to sign up becomes the organiser, so do this before you share the link.

Then tap your disc at the top right and choose **Organise**:

- **Course**: drag tees, baskets and scenery around, or upload your own map image. The course it starts with is a placeholder.
- **Players**: copy the invite link, put people on cards, reset passwords, remove people or their scores.
- **Settings**: name, date, rounds, feet or metres, and whether scoring is open.
- **Tournaments**: set up the next one from an existing course, look back at old ones, or delete them.

### Settings

Put these in a file called `.env` next to `compose.yaml` if you need them.

| Name | What it does |
| --- | --- |
| `FROLF_PORT` | Port on your server. 3000 if left out. |
| `JOIN_CODE` | The first join code. After that, change it in the app. |
| `TRUST_PROXY` | `true` when a reverse proxy or tunnel is the only way in, so login limits count each visitor separately. |
| `TUNNEL_TOKEN` | Token for the optional Cloudflare Tunnel. |

## Track the first throw with GPS

On holes with longest drive or closest to the pin, players can tap at the tee and again where their first throw landed. Frolf works out the distance and fills in the competition.

- The browser asks for permission the first time. It needs **Precise Location**, and the site must be opened over HTTPS.
- Phones are usually within 3 to 10 metres, so GPS marks are shown as approximate. Measure close ones: a distance typed in by hand always replaces a GPS one.
- For closest to the pin, stand at the basket and mark it under **Organise > Course**. Until then GPS cannot give a closest to the pin distance. Throws already tracked are filled in when you save it.
- Location is only read when someone taps. Other players see distances, never positions, unless someone turns on **Other players' throws** on the hole map.
- On a hole map, **My past throws** draws your earlier rounds, and live wind is shown for the course. Wind comes from the nearest Bureau of Meteorology station when the course is in Australia.

## Reach it from the course

Phones out on the course need to reach your server over the internet, and over HTTPS. Scores typed in without signal are kept on the phone and sent later, and with HTTPS the app also opens without signal once it has been opened before.

- **Cloudflare Tunnel** needs a domain on Cloudflare but no open ports. Create a tunnel in the Cloudflare dashboard, point its public hostname at `http://frolf:3000`, put its token in `.env` as `TUNNEL_TOKEN`, set `TRUST_PROXY=true`, then run `docker compose --profile tunnel up -d`.
- **Your own reverse proxy** (Caddy, Traefik, nginx) works too. It must pass on `X-Forwarded-Proto` and `X-Forwarded-For`.

## Update and back up

```sh
git pull && docker compose up -d --build
```

Everything is kept in the `frolf-data` volume. To save a copy to the current folder:

```sh
docker compose stop frolf
docker compose cp frolf:/data ./frolf-backup
docker compose start frolf
```

Each push to `main` also runs the tests and publishes a container to `ghcr.io/met0rical/frolf` for Intel, AMD and ARM machines. Once your server is logged in to `ghcr.io`, `docker compose pull && docker compose up -d` updates without building.

## Work on it

Node 22.13 or later, and nothing to install.

```sh
npm run demo   # made-up players and scores; log in as Sam, password frolfer
npm run dev    # the real thing, with data in ./data
npm test
```

`server/` is a small HTTP server with SQLite. `public/` is the site, written with Preact and served as it is, with no build step. `public/js/scoring.js` holds the scoring rules.

Fonts are Bowlby One and Barlow (SIL Open Font License). Preact and htm are included in `public/vendor` (MIT and Apache 2.0).
