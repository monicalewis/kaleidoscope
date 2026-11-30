# Kaleidoscoping analytics

First-party usage analytics, built like Hueprint's: the `kaleidoscope` Worker serves the site and records small events in the `kaleidoscoping-analytics` D1 database.

- Dashboard: https://pattern.gorarebit.com/stats.html (needs the `STATS_KEY` secret; the page remembers it per browser)
- Code: `public/analytics.js` (browser), `worker.js` (`/api/events`, `/api/stats`, daily cleanup), `migrations/0001_analytics.sql` (schema)

## Privacy

Kaleidoscoping is made for kids, so tracking is kept light and anonymous:

- No cookies, accounts, names or emails.
- **Browser ID:** a random ID kept in the browser's localStorage, so the stats can count users and returning users. It isn't tied to a person; the server stores only a hash of it. Clearing site data or using another browser makes a new one.
- **Visit (session) ID:** random per browser tab, resets after 30 idle minutes.
- No drawings, coordinates, IP addresses, full URLs or raw user agents are stored. Country comes from Cloudflare, device is mobile/desktop, platform is a broad category, and the referrer is a hostname only.
- Events are deleted after 180 days by a daily cron.
- Localhost never sends events. The "Don't count my visits from this browser" box on the stats page turns tracking off for that browser.

Counts are browser telemetry, not proof of people: one person on two devices counts as two users, blockers reduce counts, and bots can inflate them.

## What the stats page shows

- **Users** (distinct browser IDs), split into new and returning; **visits** and visits per user; users who came back on 2+ days.
- **Visit length:** time the app was open and on screen, as a median, an average and a breakdown (under 30 s up to 30 min+). It is summed every minute while the app is open and when it's hidden or closed; visits under about 5 seconds count as 0.
- **What app visits did:** opened the app, painted, opened a drawer, tried another pattern, saved.
- **Features used,** with the share of visits and total uses, and average tool taps per visit.
- Patterns, paints and sizes picked; patterns saved; zoom and save methods; strokes per visit; the About page; glitches and autosave restores; countries, devices, platforms and referrers.

Events are sent in bundles (every few seconds, and when the page is hidden or closed), so a classroom sharing one internet address stays well under the request limit (600 requests a minute per address).

## Events

Every app event also records `grp`, the pattern in use at the time.

| Event | Value | When |
|---|---|---|
| page_view | | A load of the app (`page=app`) or About page (`page=about`) |
| first_stroke | | The first stroke after a page load (the "painted" count) |
| activity | `num` = strokes, `duration_ms` = visible time | Sent every minute while the app is on screen and when it's hidden or closed; sums since the last send |
| drawer_open | pattern, color, size | Opening a footer drawer |
| pattern_change | pattern id (p1…p6m) | Picking a different pattern |
| color_change | paint name, or custom | Picking a paint, or one of the person's own colors |
| color_add | | Adding a new color with the + in the Color drawer |
| size_change | thin, medium, thick | Picking a brush size |
| tile_toggle | on, off | The "show one tile" button |
| zoom | in, out, pinch, wheel | Zoom buttons each tap; pinch and wheel once per gesture burst |
| undo, redo, clear | | Undo, Redo and Start over |
| save | share, download | Share sheet opened (phones, tablets) or PNG downloaded |
| save_cancel | | Share sheet closed without saving |
| replay | watched, stopped; `num` = strokes, `duration_ms` = time watched | Instant replay played to the end, or was stopped early |
| replay_save | share, download | The replay video was shared (phones, tablets) or downloaded |
| about_link | logo, help, drawer | Ways from the app to About |
| restore | `num` = strokes | Autosave brought back a drawing when the app reopened |
| glitch | context_lost, palm_ignored, stale_touch | The phone dropped canvas memory (the app redraws); a resting palm was ignored; a finger whose lift was never reported was cleared |
| how_view | | The How it works section scrolled into view |
| demo_end | canvas, tool, key; `duration_ms` = how long it played | The landing animation was stopped by tapping the canvas, a button (or zooming), or a key |
| cta_click | header, bottom | "Start painting" on About |
| contact_click | email, linkedin | Contact links on About |

## Setup (one time)

1. Connect the `kaleidoscope` Worker to this repo: Workers & Pages → kaleidoscope → Settings → Build → Connect, pick `monicalewis/kaleidoscope`, branch `main`, no build command, deploy command `npx wrangler deploy`. Each push to `main` then deploys.
2. Add the secret: kaleidoscope → Settings → Variables and Secrets → Add → type Secret, name `STATS_KEY`, value: any long passphrase. Use the same passphrase on the stats page.

The database and tables already exist (`migrations/0001` and `0002` are applied). For schema changes, add a numbered file in `migrations/` and run `npx wrangler d1 migrations apply kaleidoscoping-analytics --remote`.

## Ad-hoc questions

Run SQL in the dashboard (D1 → kaleidoscoping-analytics → Console), for example visits per day in Pacific time:

```sql
SELECT date(created_at / 1000 - 8 * 3600, 'unixepoch') AS day, COUNT(DISTINCT session_id) AS visits
FROM k_events GROUP BY day ORDER BY day DESC LIMIT 30;
```
