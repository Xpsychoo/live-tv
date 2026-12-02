"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Player, { toggleFullscreen } from "./Player";
import StartScreen, { type RecentSource } from "./StartScreen";
import { parseM3U, proxied, type Channel } from "@/lib/m3u";
import { PRESETS } from "@/lib/presets";

type Tab = "all" | "favorites" | "recent";
type Saved = { name: string; url: string; logo?: string; groups: string[]; referrer?: string; userAgent?: string };

const PAGE = 120;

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

export default function TvApp() {
  const [phase, setPhase] = useState<"start" | "browse">("start");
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
  const [favorites, setFavorites] = useState<Saved[]>([]);
  const [recent, setRecent] = useState<Saved[]>([]);
  const [sources, setSources] = useState<RecentSource[]>([]);
  const [alwaysProxy, setAlwaysProxy] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setFavorites(store.get("tv:favorites", []));
    setRecent(store.get("tv:recent", []));
    setSources(store.get("tv:sources", []));
    setAlwaysProxy(store.get("tv:alwaysProxy", false));
  }, []);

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

  const addRecent = useCallback((c: Channel) => {
    setRecent((prev) => {
      const next = [toSaved(c), ...prev.filter((p) => p.url !== c.url)].slice(0, 30);
      store.set("tv:recent", next);
      return next;
    });
  }, []);

  /** Step 1 → 2: load what the user typed, then show the channel screen. */
  const openSource = useCallback(
    async (rawUrl: string, label?: string) => {
      const url = rawUrl.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) {
        setError("Please enter a full URL starting with http:// or https://");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        let list: Channel[];
        let single = false;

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
          list = single ? [] : parseM3U(text);
          if (!single && !list.length) throw new Error("no channels were found at this URL");
        }

        const finalLabel = label ?? labelFor(url);
        if (single) {
          const ch: Channel = { id: `stream:${url}`, name: finalLabel, url, groups: ["Network stream"] };
          list = [ch];
          setCurrent(ch);
          addRecent(ch);
        } else {
          setCurrent(null);
        }

        setChannels(list!);
        setGroup("");
        setQuery("");
        setTab("all");
        setSourceLabel(finalLabel);
        rememberSource({ url, label: finalLabel, count: list!.length, at: Date.now() });
        setPhase("browse");
        // The address bar now holds a bookmarkable link to this source.
        history.pushState({ tv: "browse" }, "", `?src=${encodeURIComponent(url)}`);
      } catch (e) {
        setError(`Couldn't open this URL: ${(e as Error).message}.`);
      } finally {
        setLoading(false);
      }
    },
    [addRecent, rememberSource]
  );

  // A bookmarked link (?src=<playlist url>) skips the URL screen.
  useEffect(() => {
    const src = new URLSearchParams(location.search).get("src");
    if (src) {
      history.replaceState(null, "", location.pathname);
      openSource(src);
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

  const playChannel = useCallback(
    (c: Channel) => {
      setCurrent(c);
      addRecent(c);
    },
    [addRecent]
  );

  const favSet = useMemo(() => new Set(favorites.map((f) => f.url)), [favorites]);
  const toggleFavorite = useCallback((c: Channel) => {
    setFavorites((prev) => {
      const next = prev.some((p) => p.url === c.url) ? prev.filter((p) => p.url !== c.url) : [toSaved(c), ...prev];
      store.set("tv:favorites", next);
      return next;
    });
  }, []);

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
    return listSource.filter(
      (c) => (!group || tab !== "all" || c.groups.includes(group)) && (!q || c.name.toLowerCase().includes(q))
    );
  }, [listSource, deferredQuery, group, tab]);

  useEffect(() => setVisible(PAGE), [deferredQuery, group, tab, channels]);

  // Render more rows as the list scrolls (playlists can have 10,000+ channels).
  const sentinel = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setVisible((v) => v + PAGE);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [filtered, visible, phase]);

  // Keyboard and TV-remote shortcuts on the channel screen.
  useEffect(() => {
    if (phase !== "browse") return;
    const step = (dir: 1 | -1) => {
      if (!filtered.length) return;
      const idx = current ? filtered.findIndex((c) => c.url === current.url) : -1;
      const next = filtered[(idx + dir + filtered.length) % filtered.length];
      playChannel(next);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA";
      if (typing) {
        if (e.key === "Escape") t.blur();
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
      } else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, filtered, current, playChannel]);

  // Arrow-key / D-pad movement through the channel list.
  const onListKey = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const active = document.activeElement as HTMLElement | null;
    const li = active?.closest("li");
    if (!li || !listRef.current) return;
    const items = [...listRef.current.querySelectorAll<HTMLLIElement>("li:not(.sentinel)")];
    const idx = items.indexOf(li as HTMLLIElement);
    const onStar = active!.classList.contains("star");
    const focusRow = (i: number) => items[i]?.querySelector<HTMLButtonElement>(onStar ? ".star" : ".row")?.focus();

    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusRow(idx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (idx === 0) searchRef.current?.focus();
      else focusRow(idx - 1);
    } else if (e.key === "ArrowRight" && !onStar) {
      e.preventDefault();
      li.querySelector<HTMLButtonElement>(".star")?.focus();
    } else if (e.key === "ArrowLeft" && onStar) {
      e.preventDefault();
      li.querySelector<HTMLButtonElement>(".row")?.focus();
    }
  };

  if (phase === "start") {
    return (
      <StartScreen
        loading={loading}
        error={error}
        recent={sources}
        onOpen={openSource}
        onForget={forgetSource}
      />
    );
  }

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
      </header>

      <main className="layout">
        <section className="stage">
          <Player channel={current} alwaysProxy={alwaysProxy} />
          <div className="now">
            {current ? (
              <>
                {current.logo && <img className="now-logo" src={current.logo} alt="" onError={hideImg} />}
                <div className="now-text">
                  <div className="now-title">{current.name}</div>
                  <div className="now-meta">{current.groups.join(" · ")}</div>
                </div>
                <button
                  className={`star ${favSet.has(current.url) ? "on" : ""}`}
                  onClick={() => toggleFavorite(current)}
                  aria-label="Toggle favorite"
                >
                  ★
                </button>
                <button className="icon-btn" onClick={toggleFullscreen} aria-label="Fullscreen" title="Fullscreen (F)">
                  ⛶
                </button>
              </>
            ) : (
              <div className="now-meta">Choose a channel from the list</div>
            )}
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              checked={alwaysProxy}
              onChange={(e) => {
                setAlwaysProxy(e.target.checked);
                store.set("tv:alwaysProxy", e.target.checked);
              }}
            />
            Always play through the proxy (helps with blocked streams, but uses server bandwidth)
          </label>
          <p className="hint">
            Keys: ↑ ↓ move through the list · Enter plays · PgUp / PgDn or CH+ / CH− change channel · F fullscreen · / search
          </p>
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
            <input
              ref={searchRef}
              className="input"
              type="search"
              placeholder="Search channels…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  listRef.current?.querySelector<HTMLButtonElement>(".row")?.focus();
                }
              }}
            />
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
          </div>

          {filtered.length === 0 && (
            <div className="notice">{tab === "favorites" ? "Tap ★ on a channel to save it here." : "No channels match."}</div>
          )}

          <ul className="list" ref={listRef} onKeyDown={onListKey}>
            {filtered.slice(0, visible).map((c) => (
              <li key={c.id}>
                <button className={`row ${current?.url === c.url ? "active" : ""}`} onClick={() => playChannel(c)}>
                  <span className="logo">
                    {c.logo ? <img src={c.logo} alt="" loading="lazy" onError={hideImg} /> : <span>{c.name.charAt(0)}</span>}
                  </span>
                  <span className="row-text">
                    <span className="row-title">{c.name}</span>
                    <span className="row-meta">{c.groups.join(", ")}</span>
                  </span>
                  {current?.url === c.url && <span className="live-badge">LIVE</span>}
                </button>
                <button
                  className={`star small ${favSet.has(c.url) ? "on" : ""}`}
                  onClick={() => toggleFavorite(c)}
                  aria-label={`Favorite ${c.name}`}
                >
                  ★
                </button>
              </li>
            ))}
            {visible < filtered.length && <li ref={sentinel} className="sentinel" />}
          </ul>
        </aside>
      </main>
    </div>
  );
}

function hideImg(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.visibility = "hidden";
}
