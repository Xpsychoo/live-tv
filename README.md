# Live TV

A Next.js web app that plays live TV from any M3U/IPTV playlist, the same way you would in VLC. It comes with ready-made playlists from [iptv-org](https://github.com/iptv-org/iptv), which lists publicly available free-to-air channels.

## How it works

1. **Open network stream:** the app starts by asking for a URL, like VLC's *Media → Open Network Stream*. Enter a playlist (`.m3u`) or a single stream (`.m3u8`). Recently opened URLs and a set of free iptv-org playlists are listed below the box.
2. **Watch:** the channel list appears next to the player. Use **Change source**, or the browser, phone or TV-remote Back button, to return to step 1.

Links like `https://your-site.netlify.app/?src=<playlist url>` skip step 1, so you can bookmark a playlist on a TV or share it.

## Features

- Responsive on phones (portrait and landscape), tablets, laptops/PCs and TVs
- TV remote / keyboard support: ↑ ↓ move through the list, Enter plays, PgUp/PgDn or CH+/CH− change channel, F toggles fullscreen, / jumps to search
- Search, category filter, favorites and recently watched (saved in your browser)
- HLS playback through hls.js (native HLS on iOS Safari)
- `/api/proxy` server route that makes more channels playable in the browser:
  - `http://` streams on the `https://` site (browsers block mixed content)
  - stream servers that don't send CORS headers
  - streams that need a specific Referer or User-Agent (`#EXTVLCOPT` lines)

  HLS manifests are rewritten so that segments also go through the proxy. Playback tries a direct connection first and falls back to the proxy automatically.

## Run locally

```bash
npm install
npm run dev
# open http://localhost:3000
```

## Deploy to Netlify

Option A, from Git (recommended):
1. Push this folder to a GitHub repository.
2. In Netlify, go to **Add new site → Import an existing project** and pick the repository.
3. Netlify detects Next.js on its own (build: `npm run build`). Click **Deploy**.

Option B, from the CLI:
```bash
npm install -g netlify-cli
netlify login
netlify deploy --build --prod
```

Netlify Drop (drag and drop) does **not** work, because the proxy needs Netlify Functions.

## Limitations

- Many free streams go offline or are geo-blocked. When a stream is played through the proxy, it reaches the stream from Netlify's server region (US by default), not from your location.
- Every proxied stream uses your Netlify bandwidth and function invocations. Live video is heavy, so keep "Always use proxy" off unless you need it.
- Only add playlists you have the right to watch.
