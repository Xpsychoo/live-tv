"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { proxied, type Channel } from "./m3u";

/** ok = playable · down = offline/dead · blocked = refused (often geo-blocked) · checking = in progress */
export type Health = "ok" | "down" | "blocked" | "checking";

const KEY = "tv:health";
const TTL = 2 * 60 * 60 * 1000;
const CONCURRENCY = 6;

type Cache = Record<string, [Exclude<Health, "checking">, number]>;

function loadCache(): Cache {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Cache;
    const now = Date.now();
    for (const k of Object.keys(raw)) if (now - raw[k][1] > TTL) delete raw[k];
    return raw;
  } catch {
    return {};
  }
}

async function readHead(res: Response, limit = 2048) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  let text = "";
  const dec = new TextDecoder();
  while (text.length < limit) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    text += dec.decode(value, { stream: true });
  }
  reader.cancel().catch(() => {});
  return text;
}

async function checkOne(c: Channel): Promise<Exclude<Health, "checking">> {
  const mixed = location.protocol === "https:" && c.url.startsWith("http:");
  // 1) From the viewer's own browser: their real location, so geo-locked channels aren't mislabeled.
  if (!mixed && !c.referrer && !c.userAgent) {
    try {
      const res = await fetch(c.url, { cache: "no-store", signal: AbortSignal.timeout(7000) });
      if (res.status === 404 || res.status === 410) return "down";
      if (res.status === 401 || res.status === 403 || res.status === 451) return "blocked";
      if (res.ok) {
        const type = res.headers.get("content-type") ?? "";
        if (/video|audio/i.test(type) && !/mpegurl/i.test(type)) {
          res.body?.cancel().catch(() => {});
          return "ok";
        }
        return (await readHead(res)).trimStart().startsWith("#EXT") ? "ok" : "down";
      }
    } catch {
      // CORS-protected or unreachable from the browser: ask the server instead.
    }
  }
  // 2) Through our server.
  try {
    const res = await fetch(`${proxied(c.url, c)}&check=1`, { signal: AbortSignal.timeout(12000) });
    const { ok, status } = (await res.json()) as { ok: boolean; status: number };
    if (ok) return "ok";
    if (status === 401 || status === 403 || status === 451) return "blocked";
    return "down";
  } catch {
    return "down";
  }
}

/** Background stream checker with a small worker pool and a 2-hour cache in localStorage. */
export function useHealth(concurrency = CONCURRENCY) {
  const [health, setHealth] = useState<Record<string, Health>>({});
  const limit = useRef(concurrency);
  limit.current = concurrency;
  const cache = useRef<Cache>({});
  const queue = useRef<Channel[]>([]);
  const queued = useRef(new Set<string>());
  const running = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Record<string, Health>>({});
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    cache.current = loadCache();
    const initial: Record<string, Health> = {};
    for (const [url, [h]] of Object.entries(cache.current)) initial[url] = h;
    setHealth(initial);
  }, []);

  const record = useCallback((url: string, h: Health) => {
    if (h !== "checking") {
      cache.current[url] = [h, Date.now()];
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        try {
          localStorage.setItem(KEY, JSON.stringify(cache.current));
        } catch {}
      }, 1000);
    }
    // Apply results in one batch per second: each update re-renders the channel list, and on a
    // slow TV a re-render per check keeps the CPU busy enough to delay remote key presses.
    pending.current[url] = h;
    if (flushTimer.current) return;
    flushTimer.current = setTimeout(() => {
      const batch = pending.current;
      pending.current = {};
      flushTimer.current = null;
      setHealth((prev) => {
        let next = prev;
        for (const [u, v] of Object.entries(batch)) {
          if (next[u] === v) continue;
          if (next === prev) next = { ...prev };
          next[u] = v;
        }
        return next;
      });
    }, 1000);
  }, []);

  const pump = useCallback(() => {
    while (running.current < limit.current && queue.current.length) {
      const c = queue.current.shift()!;
      running.current++;
      record(c.url, "checking");
      checkOne(c)
        .then((h) => record(c.url, h))
        .finally(() => {
          running.current--;
          queued.current.delete(c.url);
          pump();
        });
    }
  }, [record]);

  /** Queue channels that have no fresh result yet. */
  const check = useCallback(
    (channels: Channel[]) => {
      const now = Date.now();
      for (const c of channels) {
        const hit = cache.current[c.url];
        if ((hit && now - hit[1] < TTL) || queued.current.has(c.url)) continue;
        queued.current.add(c.url);
        queue.current.push(c);
      }
      pump();
    },
    [pump]
  );

  /** Drop pending checks (e.g. when switching playlists). */
  const clearQueue = useCallback(() => {
    for (const c of queue.current) queued.current.delete(c.url);
    queue.current = [];
  }, []);

  return { health, check, record, clearQueue };
}
