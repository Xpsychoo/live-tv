"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Player, { EMPTY_TRACKS, pipSupported, toggleFullscreen, useLandscapeFullscreen, isTouchScreen, type PlayerHandle, type Tracks } from "./Player";
import StartScreen, { type RecentSource } from "./StartScreen";
import Credit from "./Credit";
import { parseM3U, playlistGuideUrl, proxied, type Channel } from "@/lib/m3u";
import { PRESETS } from "@/lib/presets";
import { fmtRange, fmtTime, normName, nowNext, type Guide } from "@/lib/epg";
import { useHealth, type Health } from "@/lib/health";
import { useCast } from "@/lib/cast";
import { useVoice } from "@/lib/voice";
import { isLowEndDevice, logoThumb } from "@/lib/perf";
import { moveFocus, useSpatialNav, useStaleKeyGuard, type Dir } from "@/lib/spatial";
import { AirPlayIcon, CastIcon, MicIcon, ShareIcon } from "./Icons";

type Tab = "all" | "favorites" | "recent";
type View = "list" | "grid";
type Saved = { name: string; url: string; logo?: string; groups: string[]; tvgId?: string; referrer?: string; userAgent?: string };
export type LastWatched = { source: string; sourceLabel: string; channel: Saved };

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const PAGE = 120;
/** Lite mode renders fewer rows at a time: each row holds a logo image. */
const LITE_PAGE = 40;
/** Channel up/down tunes this long after the last press (see `step`). */
const ZAP_DELAY_MS = 700;
const INDIAN_LANGS = ["hin", "tam", "tel", "ben", "pan", "mar", "guj", "kan", "mal", "urd", "ori"];

const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};

async function fetchText(url: string) {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.text();
}

const toSaved = (c: Channel): Saved => ({
  name: c.name,
  url: c.url,
  logo: c.logo,
  groups: c.groups,
  tvgId: c.tvgId,
  referrer: c.referrer,
  userAgent: c.userAgent,
});
const fromSaved = (s: Saved): Channel => ({ ...s, id: `saved:${s.url}` });

function labelFor(url: string) {
  const preset = PRESETS.find((p) => p.url === url);
  if (preset) return preset.label;
  try {
    const u = new URL(url);
    const file = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
    return file ? `${u.hostname} · ${file}` : u.hostname;
  } catch {
    return url;
  }
}

/** Which free guides to load for a playlist URL. */
function guideCountries(url: string) {
  const country = url.match(/\/countries\/([a-z]{2})\.m3u/i)?.[1]?.toLowerCase();
  if (country) return [country];
  const lang = url.match(/\/languages\/([a-z]{3})\.m3u/i)?.[1]?.toLowerCase();
  if (lang && INDIAN_LANGS.includes(lang)) return ["in"];
  return ["in", "us", "uk"];
}

const HEALTH_LABEL: Record<Health, string> = {
  ok: "Online",
  down: "Offline",
  blocked: "Refused, possibly geo-blocked",
  checking: "Checking…",
};

export default function TvApp() {
  const [phase, setPhase] = useState<"start" | "browse">("start");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceLabel, setSourceLabel] = useState("");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [group, setGroup] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [visible, setVisible] = useState(PAGE);

  const [current, setCurrent] = useState<Channel | null>(null);
  const previousRef = useRef<Channel | null>(null);
  const [favorites, setFavorites] = useState<Saved[]>([]);
  const [recent, setRecent] = useState<Saved[]>([]);
  const [sources, setSources] = useState<RecentSource[]>([]);
  const [lastWatched, setLastWatched] = useState<LastWatched | null>(null);

  // Settings
  const [alwaysProxy, setAlwaysProxy] = useState(false);
  const [ambient, setAmbient] = useState(true);
  const [lite, setLite] = useState(false);
  const page = lite ? LITE_PAGE : PAGE;
  const [hideOffline, setHideOffline] = useState(false);
  const [view, setView] = useState<View>("list");

  const [guide, setGuide] = useState<Guide | null>(null);
  const [, setClock] = useState(0);
  const [tracks, setTracks] = useState<Tracks>(EMPTY_TRACKS);
  const [canPip, setCanPip] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  // On-screen display: channel banner + typed channel number.
  const [osdVisible, setOsdVisible] = useState(false);
  const [digits, setDigits] = useState("");
  const [osdMessage, setOsdMessage] = useState<string | null>(null);
  const osdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const digitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const playerRef = useRef<PlayerHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  // Lite mode checks 2 streams at a time instead of 6, leaving the CPU to the video.
  const { health, check, record, clearQueue } = useHealth(lite ? 2 : 6);
  const cast = useCast();
  const [airplay, setAirplay] = useState(false);
  const [mini, setMini] = useState(false);

  // Short status messages ("Link copied", voice results…).
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    setFavorites(store.get("tv:favorites", []));
    setRecent(store.get("tv:recent", []));
    setSources(store.get("tv:sources", []));
    setLastWatched(store.get("tv:last", null));
    setAlwaysProxy(store.get("tv:alwaysProxy", false));
    setAmbient(store.get("tv:ambient", true));
    setLite(store.get("tv:lite", isLowEndDevice()));
    setHideOffline(store.get("tv:hideOffline", false));
    setView(store.get("tv:view", "list"));
    setCanPip(pipSupported());
  }, []);

  // Installable app: service worker + the browser's install prompt.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice.catch(() => null);
    setInstallEvent(null);
  }, [installEvent]);

  // Refresh "now playing" in the guide every 30 s.
  useEffect(() => {
    const id = setInterval(() => setClock((n) => n + 1), 30000);
    return () => clearInterval(id);
  }, []);

  const setting = <T,>(key: string, setter: (v: T) => void) => (v: T) => {
    setter(v);
    store.set(key, v);
  };

  const rememberSource = useCallback((src: RecentSource) => {
    setSources((prev) => {
      const next = [src, ...prev.filter((p) => p.url !== src.url)].slice(0, 8);
      store.set("tv:sources", next);
      return next;
    });
  }, []);

  const forgetSource = useCallback((url: string) => {
    setSources((prev) => {
      const next = prev.filter((p) => p.url !== url);
      store.set("tv:sources", next);
      return next;
    });
  }, []);

  const sourceRef = useRef({ url: "", label: "" });
  sourceRef.current = { url: sourceUrl, label: sourceLabel };

  const playChannel = useCallback((c: Channel) => {
    setCurrent((prev) => {
      if (prev && prev.url !== c.url) previousRef.current = prev;
      return c;
    });
    setRecent((prev) => {
      const next = [toSaved(c), ...prev.filter((p) => p.url !== c.url)].slice(0, 30);
      store.set("tv:recent", next);
      return next;
    });
    const last: LastWatched = { source: sourceRef.current.url, sourceLabel: sourceRef.current.label, channel: toSaved(c) };
    store.set("tv:last", last);
    setLastWatched(last);
  }, []);

  /** Step 1 → 2: load what the user typed, then show the channel screen. */
  const openSource = useCallback(
    /** channelUrl: start this channel (from a shared link) instead of the last-watched one. */
    async (rawUrl: string, label?: string, channelUrl?: string) => {
      const url = rawUrl.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) {
        setError("Please enter a full URL starting with http:// or https://");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        let list: Channel[] = [];
        let single = false;
        let tvgUrl: string | undefined;

        if (/\.(mp4|ts|mkv|webm|mpd)($|\?)/i.test(url)) {
          single = true;
        } else {
          let text: string;
          try {
            text = await fetchText(url);
          } catch {
            // No CORS, or an http:// URL on the https:// site: fetch it through our server.
            text = await fetchText(proxied(url));
          }
          // A URL with #EXT-X- tags is one HLS stream, not a channel list.
          single = text.includes("#EXT-X-");
          if (!single) {
            list = parseM3U(text);
            tvgUrl = playlistGuideUrl(text);
            if (!list.length) throw new Error("no channels were found at this URL");
          }
        }

        const finalLabel = label ?? labelFor(url);
        sourceRef.current = { url, label: finalLabel };
        setSourceUrl(url);
        setSourceLabel(finalLabel);
        clearQueue();
        previousRef.current = null;

        if (single) {
          const ch: Channel = { id: `stream:${url}`, name: finalLabel, url, groups: ["Network stream"] };
          list = [ch];
          playChannel(ch);
          setGuide(null);
        } else {
          // A shared link's channel, otherwise the one you were last watching from this playlist.
          const last = store.get<LastWatched | null>("tv:last", null);
          const wanted = channelUrl ?? (last?.source === url ? last.channel.url : undefined);
          const resume = wanted ? list.find((c) => c.url === wanted) : undefined;
          setCurrent(resume ?? null);

          setGuide(null);
          const params = new URLSearchParams({ c: guideCountries(url).join(",") });
          if (tvgUrl) params.set("url", tvgUrl);
          const loadGuide = (retry: boolean) =>
            // The retry uses a different URL so it isn't served the CDN's cached partial copy.
            fetch(`/api/epg?${params}${retry ? "" : "&full=1"}`)
              .then((r) => (r.ok ? r.json() : null))
              .then((g: Guide | null) => {
                if (!g || sourceRef.current.url !== url) return;
                setGuide(g);
                // Slow guide sources finish downloading on the server meanwhile.
                if (g.partial && retry) setTimeout(() => loadGuide(false), 20000);
              })
              .catch(() => {});
          loadGuide(true);
        }

        setChannels(list);
        setGroup("");
        setQuery("");
        setTab("all");
        rememberSource({ url, label: finalLabel, count: list.length, at: Date.now() });
        setPhase("browse");
        // New history entry so Back returns to the URL screen; the address bar stays clean.
        history.pushState({ tv: "browse" }, "", location.pathname);
      } catch (e) {
        setError(`Couldn't open this URL: ${(e as Error).message}.`);
      } finally {
        setLoading(false);
      }
    },
    [rememberSource, playChannel, clearQueue]
  );

  // A link with ?src=<playlist url>[&ch=<channel url>] skips the URL screen (shared links).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const src = params.get("src");
    if (src) {
      history.replaceState(null, "", location.pathname);
      openSource(src, undefined, params.get("ch") ?? undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The browser, phone or TV-remote Back button returns to the URL screen.
  useEffect(() => {
    const onPop = () => setPhase("start");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const goBack = () => {
    if (history.state?.tv === "browse") history.back();
    else setPhase("start");
  };

  const favSet = useMemo(() => new Set(favorites.map((f) => f.url)), [favorites]);
  const toggleFavorite = useCallback((c: Channel) => {
    setFavorites((prev) => {
      const next = prev.some((p) => p.url === c.url) ? prev.filter((p) => p.url !== c.url) : [toSaved(c), ...prev];
      store.set("tv:favorites", next);
      return next;
    });
  }, []);

  /** Channel numbers follow the playlist order, like a TV's channel list. */
  const numberOf = useMemo(() => new Map(channels.map((c, i) => [c.url, i + 1])), [channels]);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of channels) for (const g of c.groups) counts.set(g, (counts.get(g) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [channels]);

  const listSource = useMemo<Channel[]>(() => {
    if (tab === "favorites") return favorites.map(fromSaved);
    if (tab === "recent") return recent.map(fromSaved);
    return channels;
  }, [tab, channels, favorites, recent]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const num = /^\d+$/.test(q) ? Number(q) : null;
    return listSource.filter(
      (c) =>
        (!group || tab !== "all" || c.groups.includes(group)) &&
        (!q || c.name.toLowerCase().includes(q) || (num !== null && numberOf.get(c.url) === num)) &&
        (!hideOffline || health[c.url] !== "down")
    );
  }, [listSource, deferredQuery, group, tab, hideOffline, health, numberOf]);

  useEffect(() => setVisible(page), [deferredQuery, group, tab, channels, page]);

  // CSS in app/lite.css switches off animations and effects that slow TVs struggle to paint.
  useEffect(() => {
    document.documentElement.classList.toggle("lite", lite);
  }, [lite]);

  // Check the channels that are on screen (more get checked as you scroll).
  const shown = useMemo(() => filtered.slice(0, visible), [filtered, visible]);
  useEffect(() => {
    if (phase === "browse") check(shown);
  }, [phase, shown, check]);

  const healthStats = useMemo(() => {
    let ok = 0;
    let down = 0;
    let pending = 0;
    for (const c of channels) {
      const h = health[c.url];
      if (h === "ok") ok++;
      else if (h === "down") down++;
      else if (h === "checking") pending++;
    }
    return { ok, down, pending };
  }, [channels, health]);

  // Render more rows as the list scrolls (playlists can have 10,000+ channels).
  const sentinel = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setVisible((v) => v + page);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [filtered, visible, phase, view, page]);

  // Show the channel banner whenever the channel changes.
  const showOsd = useCallback((ms = 4000) => {
    setOsdVisible(true);
    if (osdTimer.current) clearTimeout(osdTimer.current);
    osdTimer.current = setTimeout(() => {
      setOsdVisible(false);
      setOsdMessage(null);
    }, ms);
  }, []);
  useEffect(() => {
    if (current) showOsd();
  }, [current, showOsd]);

  const tuneTo = useCallback(
    (n: number) => {
      const c = channels[n - 1];
      setDigits("");
      if (c) playChannel(c);
      else {
        setOsdMessage(`No channel ${n}`);
        showOsd(2000);
      }
    },
    [channels, playChannel, showOsd]
  );

  const lastChannel = useCallback(() => {
    if (previousRef.current) playChannel(previousRef.current);
  }, [playChannel]);

  /** Share sheet on phones; copies the link where sharing isn't available. */
  const shareChannel = useCallback(
    async (c: Channel) => {
      const params = new URLSearchParams({ src: sourceRef.current.url || c.url });
      if (c.url !== sourceRef.current.url) params.set("ch", c.url);
      const url = `${location.origin}/?${params}`;
      if (navigator.share) {
        try {
          await navigator.share({ title: `${c.name} · Live TV`, text: `Watch ${c.name} live`, url });
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return; // user closed the share sheet
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        notify("Link copied. Paste it anywhere to share");
      } catch {
        notify("Couldn't copy the link");
      }
    },
    [notify]
  );

  /** Voice: "channel 12" tunes by number; a name searches and plays the best match. */
  const onVoice = useCallback(
    (raw: string) => {
      const text = raw.trim().replace(/[.?!]+$/, "");
      const num = text.match(/^(?:channel|number|ch\.?)?\s*(\d{1,5})$/i);
      if (num) {
        tuneTo(Number(num[1]));
        return;
      }
      setTab("all");
      setGroup("");
      setQuery(text);
      const key = normName(text);
      const best =
        key &&
        (channels.find((c) => normName(c.name) === key) ?? channels.find((c) => normName(c.name).startsWith(key)));
      if (best) {
        playChannel(best);
        notify(`🎤 “${text}” → ${best.name}`);
      } else {
        notify(`🎤 Searching “${text}”`);
      }
    },
    [channels, playChannel, tuneTo, notify]
  );
  const voice = useVoice(onVoice, notify);
  useSpatialNav();
  useStaleKeyGuard();
  useLandscapeFullscreen();

  // Casting: send the current channel to the TV whenever it changes.
  const castDevice = cast.device;
  const castLoad = cast.load;
  useEffect(() => {
    if (!castDevice || !current) return;
    castLoad(current).then((ok) => {
      if (!ok) notify("This channel couldn't be cast");
    });
  }, [castDevice, current, castLoad, notify]);

  // Phones: when the player scrolls out of view, float it as a mini-player.
  useEffect(() => {
    const slot = slotRef.current;
    if (phase !== "browse" || !slot) return;
    const narrow = window.matchMedia("(max-width: 959px)");
    const io = new IntersectionObserver(
      ([e]) => setMini(narrow.matches && e.intersectionRatio < 0.4 && e.boundingClientRect.top < 0),
      { threshold: [0, 0.4, 1] }
    );
    io.observe(slot);
    return () => io.disconnect();
  }, [phase]);

  // Keyboard and TV-remote shortcuts on the channel screen.
  const digitsRef = useRef("");
  digitsRef.current = digits;
  const [zap, setZap] = useState<Channel | null>(null);
  const zapRef = useRef<Channel | null>(null);
  const zapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (phase !== "browse") return;
    // Channel up/down only moves a preview in the on-screen banner; the channel tunes once you
    // stop pressing. Tuning is heavy on slow TVs: one tune per press queued presses up and kept
    // switching channels for seconds after the last press.
    const step = (dir: 1 | -1) => {
      if (!filtered.length) return;
      const base = zapRef.current ?? current;
      const idx = base ? filtered.findIndex((c) => c.url === base.url) : -1;
      const target = filtered[(idx + dir + filtered.length) % filtered.length];
      zapRef.current = target;
      setZap(target);
      if (zapTimer.current) clearTimeout(zapTimer.current);
      zapTimer.current = setTimeout(() => {
        zapRef.current = null;
        setZap(null);
        playChannel(target);
      }, ZAP_DELAY_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA";
      if (typing) {
        if (e.key === "Escape") t.blur();
        return;
      }
      if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const next = (digitsRef.current + e.key).slice(0, 5);
        setDigits(next);
        setOsdMessage(null);
        showOsd(2500);
        if (digitTimer.current) clearTimeout(digitTimer.current);
        digitTimer.current = setTimeout(() => tuneTo(Number(next)), 1500);
        return;
      }
      if (e.key === "Enter" && digitsRef.current) {
        e.preventDefault();
        if (digitTimer.current) clearTimeout(digitTimer.current);
        tuneTo(Number(digitsRef.current));
        return;
      }
      if (e.key === "PageUp" || e.key === "ChannelUp") {
        e.preventDefault();
        step(-1);
      } else if (e.key === "PageDown" || e.key === "ChannelDown") {
        e.preventDefault();
        step(1);
      } else if (e.key === "f" || e.key === "F") {
        toggleFullscreen();
      } else if (e.key === "l" || e.key === "L") {
        lastChannel();
      } else if (e.key === "i" || e.key === "I") {
        showOsd(6000);
      } else if (e.key === "p" || e.key === "P") {
        playerRef.current?.togglePip();
      } else if ((e.key === "v" || e.key === "V") && voice.supported) {
        voice.toggle();
      } else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, filtered, current, playChannel, tuneTo, lastChannel, showOsd, voice]);

  // Arrow-key / D-pad movement through the list or grid.
  const onListKey = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const dirs: Record<string, Dir> = {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
    };
    const dir = dirs[e.key];
    if (!dir || !listRef.current) return;
    // At the edge of the list, leave the key to the page-wide navigation (lib/spatial.ts).
    if (moveFocus(listRef.current, dir)) e.preventDefault();
  };

  // On opening the channel page, put focus in the list so the first remote press lands there.
  const hasChannels = channels.length > 0;
  useEffect(() => {
    // Skip on touch screens: focusing would scroll the phone page away from the player.
    if (phase !== "browse" || !hasChannels || isTouchScreen()) return;
    const id = requestAnimationFrame(() => {
      const a = document.activeElement;
      if (a && a !== document.body) return;
      const row = listRef.current?.querySelector<HTMLElement>(".nav-item.active") ?? listRef.current?.querySelector<HTMLElement>(".nav-item");
      row?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [phase, hasChannels]);

  const onPlayResult = useCallback((url: string, r: "ok" | "down" | "blocked") => record(url, r), [record]);

  const resume =
    lastWatched && lastWatched.source ? { label: lastWatched.sourceLabel, channel: lastWatched.channel, source: lastWatched.source } : null;

  if (phase === "start") {
    return (
      <StartScreen
        loading={loading}
        error={error}
        recent={sources}
        resume={resume}
        onOpen={openSource}
        onForget={forgetSource}
        onInstall={installEvent ? install : undefined}
      />
    );
  }

  const epg = current ? nowNext(guide, current.name, current.tvgId) : null;
  const currentNumber = current ? numberOf.get(current.url) : undefined;
  const levelLabel = (i: number) => tracks.levels.find((l) => l.index === i)?.label;

  return (
    <div className="app">
      <header className="topbar">
        <button className="back-btn" onClick={goBack} aria-label="Change source">
          <span aria-hidden>←</span>
          <span className="back-text">Change source</span>
        </button>
        <div className="source">
          <span className="brand-dot" />
          <span className="source-label" title={sourceLabel}>
            {sourceLabel}
          </span>
        </div>
        {installEvent && (
          <button className="ghost-btn install-btn" onClick={install}>
            ⤓ Install app
          </button>
        )}
      </header>

      <main className={`layout ${view === "grid" ? "grid-mode" : ""}`}>
        <section className="stage">
          <div ref={slotRef} className={`player-slot ${mini && current ? "mini" : ""}`}>
          <Player
            ref={playerRef}
            channel={current}
            alwaysProxy={alwaysProxy}
            ambient={ambient && !lite}
            lite={lite}
            castingTo={cast.device}
            onStopCast={cast.stop}
            mini={mini && Boolean(current)}
            onTracks={setTracks}
            onResult={onPlayResult}
            onAirPlay={setAirplay}
          >
            {mini && current && (
              <div className="mini-controls">
                <button
                  className="mini-expand"
                  onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                  aria-label="Back to the full player"
                />
                <button className="mini-close" onClick={() => setCurrent(null)} aria-label="Stop and close">
                  ✕
                </button>
              </div>
            )}
            {(osdVisible || digits || zap) && (
              <div className="osd" aria-live="polite">
                {digits ? (
                  <div className="osd-digits">
                    {digits}
                    <span className="osd-caret">_</span>
                  </div>
                ) : zap ? (
                  <div className="osd-banner">
                    {numberOf.get(zap.url) && <div className="osd-num">{numberOf.get(zap.url)}</div>}
                    {zap.logo && <img className="osd-logo" src={lite ? logoThumb(zap.logo) : zap.logo} alt="" onError={hideImg} />}
                    <div className="osd-text">
                      <div className="osd-name">{zap.name}</div>
                    </div>
                  </div>
                ) : osdMessage ? (
                  <div className="osd-banner">
                    <div className="osd-name">{osdMessage}</div>
                  </div>
                ) : current ? (
                  <div className="osd-banner">
                    {currentNumber && <div className="osd-num">{currentNumber}</div>}
                    {current.logo && <img className="osd-logo" src={current.logo} alt="" onError={hideImg} />}
                    <div className="osd-text">
                      <div className="osd-name">{current.name}</div>
                      {epg?.now ? (
                        <div className="osd-epg">
                          <span>
                            {fmtRange(epg.now, epg.progress)} · {epg.now[2]}
                          </span>
                          {epg.next && (
                            <span className="osd-next">
                              Next {fmtTime(epg.next[0])} · {epg.next[2]}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="osd-epg">{current.groups.join(" · ")}</div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </Player>
          </div>

          <div className="now">
            {current ? (
              <>
                <div className="now-main">
                  {current.logo && <img className="now-logo" src={current.logo} alt="" onError={hideImg} />}
                  <div className="now-text">
                    <div className="now-title">
                      {currentNumber && <span className="ch-num">{currentNumber}</span>}
                      {current.name}
                    </div>
                    {epg ? (
                      <div className="epg">
                        {epg.now && (
                          <div className="epg-now">
                            <span className="epg-label">Now</span>
                            <span className="epg-title">{epg.now[2]}</span>
                            <span className="epg-time">{fmtRange(epg.now, epg.progress)}</span>
                          </div>
                        )}
                        {epg.now && epg.progress !== null && (
                          <div className="epg-bar">
                            <span style={{ width: `${Math.min(100, Math.max(0, epg.progress * 100))}%` }} />
                          </div>
                        )}
                        {epg.next && (
                          <div className="epg-next">
                            <span className="epg-label">Next</span>
                            <span className="epg-title">{epg.next[2]}</span>
                            <span className="epg-time">{fmtTime(epg.next[0])}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="now-meta">{current.groups.join(" · ")}</div>
                    )}
                  </div>
                </div>
                <div className="now-actions">
                  {tracks.levels.length > 1 && (
                    <select
                      className="mini-select"
                      value={tracks.level}
                      onChange={(e) => playerRef.current?.setLevel(Number(e.target.value))}
                      aria-label="Quality"
                      title="Quality"
                    >
                      <option value={-1}>
                        Auto{tracks.level === -1 && levelLabel(tracks.playingLevel) ? ` (${levelLabel(tracks.playingLevel)})` : ""}
                      </option>
                      {tracks.levels.map((l) => (
                        <option key={l.index} value={l.index}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {tracks.audio.length > 1 && (
                    <select
                      className="mini-select"
                      value={tracks.audioTrack}
                      onChange={(e) => playerRef.current?.setAudio(Number(e.target.value))}
                      aria-label="Audio language"
                      title="Audio language"
                    >
                      {tracks.audio.map((a) => (
                        <option key={a.index} value={a.index}>
                          🔊 {a.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {previousRef.current && (
                    <button className="icon-btn" onClick={lastChannel} aria-label="Last channel" title="Last channel (L)">
                      ⇄
                    </button>
                  )}
                  {canPip && (
                    <button
                      className="icon-btn"
                      onClick={() => playerRef.current?.togglePip()}
                      aria-label="Picture in picture"
                      title="Picture in picture (P)"
                    >
                      ⧉
                    </button>
                  )}
                  {(cast.available || cast.device) && (
                    <button
                      className={`icon-btn ${cast.device ? "on" : ""}`}
                      onClick={cast.device ? cast.stop : cast.start}
                      aria-label={cast.device ? `Stop casting to ${cast.device}` : "Cast to TV"}
                      title={cast.device ? `Casting to ${cast.device}` : "Cast to TV"}
                    >
                      <CastIcon />
                    </button>
                  )}
                  {airplay && (
                    <button className="icon-btn" onClick={() => playerRef.current?.showAirPlay()} aria-label="AirPlay" title="AirPlay">
                      <AirPlayIcon />
                    </button>
                  )}
                  <button className="icon-btn" onClick={() => shareChannel(current)} aria-label="Share channel" title="Share">
                    <ShareIcon />
                  </button>
                  <button
                    className={`star ${favSet.has(current.url) ? "on" : ""}`}
                    onClick={() => toggleFavorite(current)}
                    aria-label="Toggle favorite"
                    title="Favorite"
                  >
                    ★
                  </button>
                  <button className="icon-btn" onClick={toggleFullscreen} aria-label="Fullscreen" title="Fullscreen (F)">
                    ⛶
                  </button>
                </div>
              </>
            ) : (
              <div className="now-meta">Choose a channel from the list, or type its number</div>
            )}
          </div>

          <div className="settings">
            <label className="toggle">
              <input type="checkbox" checked={lite} onChange={(e) => setting("tv:lite", setLite)(e.target.checked)} />
              Lite mode (smoother on slow TVs)
            </label>
            {!lite && (
              <label className="toggle">
                <input type="checkbox" checked={ambient} onChange={(e) => setting("tv:ambient", setAmbient)(e.target.checked)} />
                Ambient glow
              </label>
            )}
            <label className="toggle">
              <input
                type="checkbox"
                checked={alwaysProxy}
                onChange={(e) => setting("tv:alwaysProxy", setAlwaysProxy)(e.target.checked)}
              />
              Always play through the proxy (helps with blocked streams, but uses server bandwidth)
            </label>
          </div>
          <p className="hint">
            Keys: arrows move · Enter plays · 0–9 type a channel number · CH+/CH− or PgUp/PgDn · L last channel · I info · P
            picture-in-picture · F fullscreen · / search{voice.supported ? " · V voice" : ""}
          </p>
          <Credit className="stage-credit" />
        </section>

        <aside className="sidebar">
          <div className="tabs" role="tablist">
            {(
              [
                ["all", `Channels (${channels.length})`],
                ["favorites", `Favorites (${favorites.length})`],
                ["recent", "Recent"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                className={`tab ${tab === key ? "active" : ""}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="filters">
            <div className="filter-row">
              <input
                ref={searchRef}
                className="input"
                type="search"
                placeholder={voice.listening ? "Listening… say a channel name or number" : "Search name or number…"}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    listRef.current?.querySelector<HTMLElement>(".nav-item")?.focus();
                  }
                }}
              />
              {voice.supported && (
                <button
                  className={`mic-btn ${voice.listening ? "listening" : ""}`}
                  onClick={voice.toggle}
                  aria-label={voice.listening ? "Stop listening" : "Voice search"}
                  title="Voice search (V)"
                >
                  <MicIcon />
                </button>
              )}
              <div className="view-toggle" role="group" aria-label="Layout">
                <button className={view === "list" ? "on" : ""} onClick={() => setting("tv:view", setView)("list")} aria-label="List view" title="List">
                  ☰
                </button>
                <button className={view === "grid" ? "on" : ""} onClick={() => setting("tv:view", setView)("grid")} aria-label="Grid view" title="Grid">
                  ▦
                </button>
              </div>
            </div>
            <div className="filter-row">
              {tab === "all" && groups.length > 1 && (
                <select className="input" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Category">
                  <option value="">All categories</option>
                  {groups.map(([g, n]) => (
                    <option key={g} value={g}>
                      {g} ({n})
                    </option>
                  ))}
                </select>
              )}
              <label className="chip-toggle" title="Hide channels found to be offline">
                <input
                  type="checkbox"
                  checked={hideOffline}
                  onChange={(e) => setting("tv:hideOffline", setHideOffline)(e.target.checked)}
                />
                Hide offline
              </label>
            </div>
            <div className="health-stats">
              <span>
                <i className="dot ok" /> {healthStats.ok} online
              </span>
              <span>
                <i className="dot down" /> {healthStats.down} offline
              </span>
              {healthStats.pending > 0 && <span className="checking-text">checking…</span>}
            </div>
          </div>

          {filtered.length === 0 && (
            <div className="notice">{tab === "favorites" ? "Tap ★ on a channel to save it here." : "No channels match."}</div>
          )}

          <ul className={`list ${view === "grid" ? "grid" : ""}`} ref={listRef} onKeyDown={onListKey}>
            {shown.map((c) => {
              const h = health[c.url];
              const num = numberOf.get(c.url);
              const prog = guide ? nowNext(guide, c.name, c.tvgId) : null;
              const active = current?.url === c.url;
              const dot = h ? <i className={`dot ${h}`} title={HEALTH_LABEL[h]} /> : null;
              return view === "grid" ? (
                <li key={c.id} className="tile-li">
                  <button className={`tile nav-item ${active ? "active" : ""} ${h === "down" ? "dim" : ""}`} onClick={() => playChannel(c)}>
                    <span className="tile-logo">
                      {c.logo ? <img src={lite ? logoThumb(c.logo) : c.logo} alt="" loading="lazy" onError={hideImg} /> : <span>{c.name.charAt(0)}</span>}
                    </span>
                    <span className="tile-name">{c.name}</span>
                    {prog?.now && <span className="tile-now">{prog.now[2]}</span>}
                    {num && <span className="tile-num">{num}</span>}
                    {dot}
                  </button>
                  <button
                    className={`star tile-star ${favSet.has(c.url) ? "on" : ""}`}
                    onClick={() => toggleFavorite(c)}
                    aria-label={`Favorite ${c.name}`}
                    tabIndex={-1}
                  >
                    ★
                  </button>
                </li>
              ) : (
                <li key={c.id}>
                  <button className={`row nav-item ${active ? "active" : ""} ${h === "down" ? "dim" : ""}`} onClick={() => playChannel(c)}>
                    {num && <span className="row-num">{num}</span>}
                    <span className="logo">
                      {c.logo ? <img src={lite ? logoThumb(c.logo) : c.logo} alt="" loading="lazy" onError={hideImg} /> : <span>{c.name.charAt(0)}</span>}
                      {dot}
                    </span>
                    <span className="row-text">
                      <span className="row-title">{c.name}</span>
                      <span className="row-meta">{prog?.now ? `▶ ${prog.now[2]}` : c.groups.join(", ")}</span>
                    </span>
                    {active && <span className="live-badge">LIVE</span>}
                  </button>
                  <button
                    className={`star small nav-item ${favSet.has(c.url) ? "on" : ""}`}
                    onClick={() => toggleFavorite(c)}
                    aria-label={`Favorite ${c.name}`}
                  >
                    ★
                  </button>
                </li>
              );
            })}
            {visible < filtered.length ? (
              <li ref={sentinel} className="sentinel" />
            ) : (
              <li className="list-credit">
                <Credit />
              </li>
            )}
          </ul>
        </aside>
      </main>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function hideImg(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.visibility = "hidden";
}
