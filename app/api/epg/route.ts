import { NextRequest } from "next/server";
import { gunzipSync } from "node:zlib";
import { parseXmltv, type Guide, type Programme } from "@/lib/epg";
import { isPrivateHost } from "@/lib/net";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/** Free XMLTV guides per country (iptv-org playlist codes). Earlier entries take priority. */
const SOURCES: Record<string, string[]> = {
  in: [
    "https://www.open-epg.com/files/india1.xml",
    "https://www.open-epg.com/files/india2.xml",
    "https://www.open-epg.com/files/india3.xml",
    "https://epg.pw/xmltv/epg_IN.xml",
  ],
  us: ["https://www.open-epg.com/files/unitedstates1.xml"],
  uk: ["https://epg.pw/xmltv/epg_GB.xml"],
  ca: ["https://epg.pw/xmltv/epg_CA.xml"],
  au: ["https://epg.pw/xmltv/epg_AU.xml"],
};

/**
 * epg.pw's India guide labels most channels' times as UTC when they are really UTC+8
 * (checked against shows like "Lunch Break" and "Prime Time @ 9"). The affected channels
 * are the newer ones, id 576900 and up.
 */
const TIME_FIXES: Record<string, (id: string) => number> = {
  "https://epg.pw/xmltv/epg_IN.xml": (id) => (Number(id) >= 576900 ? -8 * 3600 : 0),
};

const WINDOW_BEFORE = 30 * 60;
const WINDOW_AFTER = 8 * 3600;
const MAX_BYTES = 60 * 1024 * 1024;
const TTL = 30 * 60 * 1000;
const DEADLINE_MS = 6500;

// Warm serverless instances reuse parsed guides instead of downloading them again.
const memo = new Map<string, { at: number; text: Promise<string | null> }>();

function loadXml(url: string): Promise<string | null> {
  const hit = memo.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.text;
  const text = (async () => {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 LiveTV-EPG", "Accept-Encoding": "gzip" },
        signal: AbortSignal.timeout(20000),
        cache: "no-store",
      });
      if (!res.ok) return null;
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > MAX_BYTES) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) return null;
      // .xml.gz guides: gzip magic bytes 1f 8b
      const raw = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
      return raw.toString("utf8");
    } catch {
      return null;
    }
  })();
  memo.set(url, { at: Date.now(), text });
  // Don't remember failures: the next request retries.
  text.then((t) => {
    if (t === null && memo.get(url)?.text === text) memo.delete(url);
  });
  return text;
}

/**
 * GET /api/epg?c=in,uk&url=<xmltv url>
 * Returns a compact guide: programmes from 30 min ago to 8 h ahead, keyed by normalized channel name.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const countries = (params.get("c") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((c) => SOURCES[c]);

  const urls: string[] = [];
  const custom = params.get("url");
  if (custom) {
    try {
      const u = new URL(custom);
      if ((u.protocol === "http:" || u.protocol === "https:") && !isPrivateHost(u.hostname)) urls.push(u.href);
    } catch {}
  }
  for (const c of countries) urls.push(...SOURCES[c]);
  if (!urls.length) return Response.json({ generated: Date.now() / 1000, channels: {} } satisfies Guide);

  // Serverless functions time out after ~10 s: answer with whatever has loaded by the deadline.
  // Slow sources keep downloading in the background and are ready for the next request.
  let complete = true;
  const deadline = new Promise<null>((r) => setTimeout(() => r(null), DEADLINE_MS));
  const unique = [...new Set(urls)];
  const texts = await Promise.all(
    unique.map((u) => Promise.race([loadXml(u), deadline.then(() => ((complete = false), null))]))
  );
  const now = Math.floor(Date.now() / 1000);
  const channels: Record<string, Programme[]> = {};
  texts.forEach((t, i) => {
    if (t) parseXmltv(t, now - WINDOW_BEFORE, now + WINDOW_AFTER, channels, TIME_FIXES[unique[i]]);
  });

  return Response.json({ generated: now, channels, partial: !complete } satisfies Guide, {
    headers: {
      "Cache-Control": complete
        ? "public, max-age=600, s-maxage=1800, stale-while-revalidate=3600"
        : "public, max-age=60, s-maxage=60",
    },
  });
}
