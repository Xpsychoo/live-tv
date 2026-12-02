# Live TV

A Next.js web app that plays live TV from any M3U/IPTV playlist, the same way you would in VLC. It comes with ready-made playlists from [iptv-org](https://github.com/iptv-org/iptv), which lists publicly available free-to-air channels.

## How it works

1. **Open network stream:** the app starts by asking for a URL, like VLC's *Media → Open Network Stream*. Enter a playlist (`.m3u`) or a single stream (`.m3u8`). Recently opened URLs and a set of free iptv-org playlists are listed below the box.
2. **Watch:** the channel list appears next to the player. Use **Change source**, or the browser, phone or TV-remote Back button, to return to step 1.

The address bar stays clean (`/`) while you watch. A link like `https://your-site.netlify.app/?src=<playlist url>` still opens that playlist directly; the `?src=` part is removed from the address bar once it loads.

## Features

- **Channel health check:** a 🟢 / ⚫ dot shows whether each channel is online, and "Hide offline" removes dead ones. Checks run from your own browser first, so channels that are only blocked outside your country aren't marked dead. Results are cached for 2 hours.
- **TV-style zapping:** channel numbers, a channel banner (number, logo, now/next) on every switch, number keys to jump straight to a channel, and **L** to go back to the last channel. The app also reopens the last channel you watched ("Continue watching").
- **Picture-in-picture, quality (Auto/1080p/720p/…) and audio-language menus**, when the stream offers them
- **Installable app (PWA):** gets a home-screen icon on Android, Android TV and desktop, opens full-screen and loads instantly
- **Ambient glow:** the colours of the video softly light up the area around the player (on larger screens)
- **Grid view:** a wall of channel logos, handy on a TV
- **Program guide (EPG):** "Now / Next" with a progress bar, from free XMLTV guides (open-epg.com and epg.pw) for India, US, UK, Canada and Australia, or from the guide a playlist names in `x-tvg-url`. Channels are matched by name; about a third of iptv-org's India channels have guide data.
- Responsive on phones (portrait and landscape), tablets, laptops/PCs and TVs
- TV remote / keyboard: arrows move (list and grid) · Enter plays · 0–9 type a channel number · CH+/CH− or PgUp/PgDn · L last channel · I info · P picture-in-picture · F fullscreen · / search
- Search by name or channel number, category filter, favorites and recently watched (saved in your browser)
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
