/** Program guide (XMLTV) helpers, shared by the /api/epg route and the browser. */

/** [startSec, stopSec, title] */
export type Programme = [number, number, string];
/** partial: some guide sources were still downloading; ask again shortly for the full guide. */
export type Guide = { generated: number; channels: Record<string, Programme[]>; partial?: boolean };

/** Turn a channel name or tvg-id into a loose key, so "Aaj Tak HD", "AajTak.in@SD" and "Aaj Tak.in" all match. */
export function normName(s: string) {
  return s
    .toLowerCase()
    .replace(/@.*$/, "")
    .replace(/\.(in|us|uk|gb|ca|au|pk|bd|ae|np|lk)$/, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/&/g, " and ")
    .replace(/\b(hd|sd|fhd|uhd|4k|tv)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .trim();

/** "20261201183000 +0000" → epoch seconds */
function xmltvTime(s: string) {
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
  if (!m) return NaN;
  const [, y, mo, d, h, mi, se = "00", tz = "+0000"] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se) / 1000;
  const sign = tz[0] === "-" ? -1 : 1;
  const off = sign * (Number(tz.slice(1, 3)) * 3600 + Number(tz.slice(3, 5)) * 60);
  return utc - off;
}

/**
 * Parse an XMLTV document and keep only programmes overlapping [from, to] (epoch seconds).
 * Every display-name and the channel id become lookup keys. Existing keys in `into` win,
 * so the first source passed takes priority.
 */
export function parseXmltv(
  xml: string,
  from: number,
  to: number,
  into: Record<string, Programme[]> = {},
  /** Seconds to add to a channel's times, for guides that mislabel their time zone. */
  shift?: (channelId: string) => number
) {
  const byId = new Map<string, Programme[]>();
  const prRe = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  for (const m of xml.matchAll(prRe)) {
    const attrs = m[1];
    const ch = attrs.match(/channel="([^"]+)"/)?.[1];
    if (!ch) continue;
    const id = decode(ch);
    const fix = shift?.(id) ?? 0;
    const start = xmltvTime(attrs.match(/start="([^"]+)"/)?.[1] ?? "") + fix;
    const stop = xmltvTime(attrs.match(/stop="([^"]+)"/)?.[1] ?? "") + fix;
    if (!(stop > from) || !(start < to)) continue;
    const title = decode(m[2].match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "");
    if (!title) continue;
    let list = byId.get(id);
    if (!list) byId.set(id, (list = []));
    list.push([start, stop, title]);
  }

  const chRe = /<channel\b[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/channel>/g;
  for (const m of xml.matchAll(chRe)) {
    const id = decode(m[1]);
    const progs = byId.get(id);
    if (!progs?.length) continue;
    progs.sort((a, b) => a[0] - b[0]);
    // Some guides give a programme a stop time past the next one's start: end it there instead.
    for (let i = 0; i < progs.length - 1; i++) {
      if (progs[i][1] > progs[i + 1][0]) progs[i][1] = progs[i + 1][0];
    }
    const names = [id, ...[...m[2].matchAll(/<display-name[^>]*>([^<]*)<\/display-name>/g)].map((d) => decode(d[1]))];
    for (const n of names) {
      const key = normName(n);
      if (key && !into[key]) into[key] = progs;
    }
  }
  return into;
}

/** Current and next programme for a channel, or null when the guide has nothing for it. */
export function nowNext(guide: Guide | null, name: string, tvgId?: string, at = Date.now() / 1000) {
  if (!guide) return null;
  const progs = guide.channels[normName(name)] ?? (tvgId ? guide.channels[normName(tvgId)] : undefined);
  if (!progs) return null;
  const idx = progs.findIndex((p) => p[0] <= at && at < p[1]);
  if (idx < 0) {
    const upcoming = progs.find((p) => p[0] > at);
    return upcoming ? { now: null, next: upcoming, progress: null } : null;
  }
  const now = progs[idx];
  // Over 6 h usually means a broken stop time in the source: show only when it started.
  const openEnded = now[1] - now[0] > LONGEST_SHOW;
  return {
    now,
    next: progs[idx + 1] ?? null,
    progress: openEnded ? null : (at - now[0]) / (now[1] - now[0]),
  };
}

const LONGEST_SHOW = 6 * 3600;

/** "9:30 PM – 10:00 PM", or "from 10:00 PM" when the end time isn't trustworthy. */
export function fmtRange(p: Programme, progress: number | null) {
  return progress === null ? `from ${fmtTime(p[0])}` : `${fmtTime(p[0])}–${fmtTime(p[1])}`;
}

export const fmtTime = (sec: number) =>
  new Date(sec * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
