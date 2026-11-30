# Kaleidoscoping

![Kaleidoscoping](public/social-card.png)

Paint once, see it everywhere. Pick a color, a brush size and one of the 17 symmetry patterns, then draw. Every stroke is copied, flipped and turned across the whole screen, like wallpaper or a kaleidoscope.

Built for kids (roughly 6 to 10), and inspired by the PolyPaint exhibit at the National Museum of Mathematics (MoMath) in New York.

## Features

- All 17 wallpaper groups, from simple slides (p1) to the snowflake (p6m)
- A landing animation on a blank canvas: the app paints a few strokes and switches through Pinwheel, Snowflake and Mirror, so people see what it does; any touch, click, key or scroll stops it (reduced-motion users get a still picture)
- Starts on Pinwheel, a calm four-way turn; the other 16 patterns (Snowflake first) are in the Pattern drawer
- 12 paint colors plus "Your colors": a + in the Color drawer opens the device's color picker; the 5 newest picks are remembered on the device
- 3 brush sizes (Color and Size in the footer)
- Hand-painted strokes: each one tapers in and gently swells and thins as it goes; a stylus (Apple Pencil and similar) adds real pressure
- Zoom with a pinch, a scroll or the +/− buttons, for detailed work on a single tile
- "Show one tile" button: highlights the single tile that everything else is copied from
- Instant replay: the play button by the zoom controls redraws the picture stroke by stroke (4 to 12 seconds) and records it as a video (MP4 where supported, otherwise WebM) to share or download, ending on a "Made with Kaleidoscoping" card
- Undo and Redo (also Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y), Start over, and Save picture: on phones and tablets the share sheet opens, so "Save Image" puts it in Photos; on computers it downloads a PNG
- Autosave on the device: the drawing, undo history, pattern, paint, size and zoom come back after leaving the page (no account)
- Light by default, with dark mode following the device setting
- Works on phones, tablets and desktops; one self-contained file with no build step
- An About page (`public/about.html`) with a How it works guide, linked from the logo, the "?" button and the Pattern drawer

## How it works

Every repeating flat pattern follows exactly one of 17 symmetry groups. Each group is a list of "moves" (turns, mirror flips and glides) plus a tile shape (lattice).

The app never draws the whole pattern. Each bit of a stroke is drawn once per move into a single offscreen tile, and that tile is then repeated across the screen as a pattern fill along its two lattice vectors. Changing pattern or pressing Undo clears the tile and replays the saved strokes through the new moves, so one drawing can be seen all 17 ways.

All of the painting lives in `public/index.html`: the `GROUPS` table holds the 17 groups, and the `Engine` does the copying and tiling.

| Lattice | Groups |
| --- | --- |
| Oblique | p1, p2 |
| Rectangular | pm, pg, pmm, pmg, pgg |
| Centred rectangular | cm, cmm |
| Square | p4, p4m, p4g |
| Hexagonal | p3, p3m1, p31m, p6, p6m |

## Analytics

The site runs as a Cloudflare Worker (`worker.js`) that serves `public/` and records anonymous usage events (no cookies, no drawings) in a D1 database. A private dashboard lives at `/stats.html`. See [ANALYTICS.md](ANALYTICS.md) for the events, privacy notes and setup.

## Run it locally

Open `public/index.html` in a browser. That's it.

## Deploy to Cloudflare Workers

`wrangler.jsonc` serves the `public/` folder as static assets on a Worker named `rarebit-pattern`.

```sh
npx wrangler deploy
```

Or connect this repo to the Worker with Cloudflare's Git integration (Workers Builds) so every push to `main` deploys automatically, then add a custom domain in the Worker's settings.

## License

MIT. See [LICENSE](LICENSE). You're welcome to use, change and share it.
