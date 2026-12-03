# Live TV

A Next.js web app that plays live TV from any M3U/IPTV playlist. It comes with ready-made playlists from [iptv-org](https://github.com/iptv-org/iptv), which lists publicly available free-to-air channels.

## How it works

1. **Open network stream:** the app starts by asking for a URL. Enter a playlist (`.m3u`) or a single stream (`.m3u8`). Recently opened URLs and a set of free iptv-org playlists are listed below the box.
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
  - streams that need a specific Referer or User-Agent (set by the playlist)

  HLS manifests are rewritten so that segments also go through the proxy. Playback tries a direct connection first and falls back to the proxy automatically.

## Run locally

```bash
npm install
npm run dev
# open http://localhost:3000
```

## Deploy to Vercel

1. Go to [vercel.com/new](https://vercel.com/new) and import the GitHub repository.
2. Vercel detects Next.js on its own. Click **Deploy**.

Every push to `main` then redeploys automatically. `vercel.json` runs the server routes (`/api/proxy`, `/api/epg`) in Mumbai (`bom1`), so channels that only allow viewers in India can still play through the proxy.

## Android TV app

`android/` holds a small app that opens the site full screen and works with the TV remote. It appears in the Android TV launcher with its own banner, and it also installs on Android phones. The app loads the live site, so updates to the site reach it without reinstalling.

Build it with JDK 17+ and the Android SDK (build-tools 34.0.0, platform android-34). No Gradle is needed:

```bash
bash android/build.sh
```

The script writes `android/build/live-tv.apk` and copies it to `public/live-tv.apk`, so after a push it downloads from `https://live-tvxaj.vercel.app/live-tv.apk`.

The first build creates a signing key in `android/keystore/`. That folder is git-ignored. Back it up, because later versions must be signed with the same key to install as updates.

To install it on the TV:

1. Install **Downloader** (by AFTVnews) from the TV's Play Store.
2. Allow Downloader to install unknown apps. On most TVs this is in Settings → Device Preferences → Security & restrictions → Unknown sources.
3. In Downloader, enter `https://live-tvxaj.vercel.app/live-tv.apk`, then install.

Voice search and casting are hidden inside the app because Android's WebView doesn't support them.

### Budget and older TVs

Many smart TVs have about 0.5 GB of RAM and a built-in browser engine from around 2018 (Chrome 66 on Android 9) that can't be updated. The site supports them in three ways:

- **Older JavaScript:** `browserslist` in `package.json` converts newer syntax for older engines. Production builds use webpack (`next build --webpack`), because Turbopack's chunk loader needs `globalThis`, which these engines lack.
- **Missing features:** [app/legacy-script.ts](app/legacy-script.ts) adds the browser functions these engines lack. [app/legacy.css](app/legacy.css) adds layout fallbacks that apply only on those engines.
- **Lite mode:** it turns on by itself on devices with 2 GB of RAM or less, or with an old engine, and can be switched in the settings under the player. It keeps about 10 seconds of video buffered and caps automatic quality at 540p. It also turns off the ambient glow and animations, checks fewer channels at a time, and loads channel logos as small thumbnails through [wsrv.nl](https://wsrv.nl). On a 0.5 GB Android 9 TV, this cut dropped video frames from 39% to about 3%.

## Limitations

- Many free streams go offline or are geo-blocked. When a stream is played through the proxy, it reaches the stream from the server region (Mumbai), not from your location.
- Every proxied stream uses your Vercel bandwidth and function time. Live video is heavy, so keep "Always use proxy" off unless you need it.
- Only add playlists you have the right to watch.
