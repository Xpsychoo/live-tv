export type Channel = {
  id: string;
  name: string;
  url: string;
  logo?: string;
  groups: string[];
  tvgId?: string;
  referrer?: string;
  userAgent?: string;
};

const ATTR_RE = /([\w-]+)="([^"]*)"/g;

/** Parse an extended M3U playlist (the format VLC and iptv-org use). */
export function parseM3U(text: string): Channel[] {
  const lines = text.split(/\r?\n/);
  const channels: Channel[] = [];
  let pending: Partial<Channel> | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith("#EXTINF")) {
      const attrs: Record<string, string> = {};
      // Attributes come before the first comma that is outside quotes.
      const commaIdx = findTitleComma(line);
      const head = commaIdx >= 0 ? line.slice(0, commaIdx) : line;
      const title = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : "";
      for (const m of head.matchAll(ATTR_RE)) attrs[m[1].toLowerCase()] = m[2];

      const group = attrs["group-title"] ?? "";
      pending = {
        name: title || attrs["tvg-name"] || "Unknown channel",
        logo: attrs["tvg-logo"] || undefined,
        tvgId: attrs["tvg-id"] || undefined,
        groups: group
          .split(";")
          .map((g) => g.trim())
          .filter(Boolean),
        referrer: attrs["http-referrer"] || undefined,
        userAgent: attrs["http-user-agent"] || undefined,
      };
      continue;
    }

    if (line.startsWith("#EXTVLCOPT:")) {
      if (!pending) pending = { groups: [] };
      const opt = line.slice("#EXTVLCOPT:".length);
      const eq = opt.indexOf("=");
      if (eq > 0) {
        const key = opt.slice(0, eq).toLowerCase();
        const value = opt.slice(eq + 1);
        if (key === "http-referrer") pending.referrer = value;
        if (key === "http-user-agent") pending.userAgent = value;
      }
      continue;
    }

    if (line.startsWith("#EXTGRP:")) {
      if (!pending) pending = { groups: [] };
      pending.groups = [...(pending.groups ?? []), line.slice(8).trim()];
      continue;
    }

    if (line.startsWith("#")) continue;

    // A URL line closes the current entry.
    const url = line;
    channels.push({
      id: `${channels.length}:${url}`,
      name: pending?.name ?? url,
      url,
      logo: pending?.logo,
      groups: pending?.groups?.length ? pending.groups : ["Uncategorized"],
      tvgId: pending?.tvgId,
      referrer: pending?.referrer,
      userAgent: pending?.userAgent,
    });
    pending = null;
  }

  return channels;
}

function findTitleComma(line: string): number {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === "," && !inQuotes) return i;
  }
  return -1;
}

export function proxied(url: string, opts?: { referrer?: string; userAgent?: string }) {
  const params = new URLSearchParams({ url });
  if (opts?.referrer) params.set("ref", opts.referrer);
  if (opts?.userAgent) params.set("ua", opts.userAgent);
  return `/api/proxy?${params.toString()}`;
}
