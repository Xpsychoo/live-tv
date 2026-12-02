import { NextRequest } from "next/server";
import { isPrivateHost } from "@/lib/net";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Seconds a single proxied request may run (long video segments on slow servers).
export const maxDuration = 60;

const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

/**
 * Stream proxy. It lets the browser play streams it would otherwise block:
 *  - http:// streams on an https:// site (mixed content)
 *  - servers without CORS headers
 *  - streams that need a specific Referer / User-Agent (set by the playlist)
 * HLS manifests are rewritten so every segment and sub-playlist also goes through here.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const target = params.get("url");
  const ref = params.get("ref") ?? undefined;
  const ua = params.get("ua") ?? undefined;

  // Only serve this app's own pages, so other sites can't hotlink the proxy.
  // Exception: Google's Chromecast receiver (served from gstatic.com) when casting.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none" && !isCastReceiver(req.headers.get("origin"))) {
    return text("Forbidden", 403);
  }

  if (!target) return text("Missing ?url=", 400);

  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return text("Invalid url", 400);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return text("Only http(s) urls", 400);
  if (isPrivateHost(url.hostname)) return text("Host not allowed", 403);

  const headers: Record<string, string> = { "User-Agent": ua || DEFAULT_UA, Accept: "*/*" };
  if (ref) {
    headers["Referer"] = ref;
    try {
      headers["Origin"] = new URL(ref).origin;
    } catch {}
  }
  const range = req.headers.get("range");
  if (range) headers["Range"] = range;

  // ?check=1: health check only. Answers {ok, status} without streaming any video.
  if (params.get("check")) return checkStream(url, headers);

  let upstream: Response;
  try {
    upstream = await fetch(url, { headers, redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(20000) });
  } catch (err) {
    return text(`Upstream fetch failed: ${(err as Error).message}`, 502);
  }

  const finalUrl = upstream.url || url.href;
  const contentType = upstream.headers.get("content-type") ?? "";
  const maybeManifest =
    /mpegurl|m3u/i.test(contentType) || /\.m3u8?($|\?)/i.test(new URL(finalUrl).pathname + new URL(finalUrl).search);

  if (maybeManifest && upstream.ok) {
    const body = await upstream.text();
    const isHls = body.includes("#EXT-X-");
    return new Response(isHls ? rewriteManifest(body, finalUrl, ref, ua) : body, {
      status: upstream.status,
      headers: {
        ...CORS,
        "Content-Type": isHls ? "application/vnd.apple.mpegurl" : "audio/x-mpegurl; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const out = new Headers(CORS);
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set("Cache-Control", upstream.ok ? "public, max-age=30" : "no-store");
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

function isCastReceiver(origin: string | null) {
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname;
    return host === "www.gstatic.com" || host.endsWith(".gstatic.com");
  } catch {
    return false;
  }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

function rewriteManifest(body: string, base: string, ref?: string, ua?: string) {
  const wrap = (u: string) => {
    const abs = new URL(u, base).href;
    const p = new URLSearchParams({ url: abs });
    if (ref) p.set("ref", ref);
    if (ua) p.set("ua", ua);
    return `/api/proxy?${p.toString()}`;
  };
  return body
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith("#")) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${wrap(u)}"`);
      return wrap(t);
    })
    .join("\n");
}

/**
 * ok: the stream answered with a playable manifest or media.
 * status: upstream HTTP status, or 0 when the server could not be reached at all.
 */
async function checkStream(url: URL, headers: Record<string, string>) {
  let status = 0;
  let ok = false;
  try {
    const res = await fetch(url, { headers, redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(8000) });
    status = res.status;
    if (res.ok) {
      const type = res.headers.get("content-type") ?? "";
      const looksText = /mpegurl|m3u|text|octet-stream/i.test(type) || /\.m3u8?($|\?)/i.test(res.url || url.href);
      if (looksText && !/video|audio\/(mp4|aac|mpeg)/i.test(type)) {
        const head = (await readHead(res, 4096)).trimStart();
        ok = head.startsWith("#EXTM3U") || head.startsWith("#EXT");
      } else {
        ok = true;
        await res.body?.cancel();
      }
    } else {
      await res.body?.cancel();
    }
  } catch {
    status = 0;
  }
  return Response.json({ ok, status }, { headers: { ...CORS, "Cache-Control": "public, max-age=300, s-maxage=300" } });
}

async function readHead(res: Response, limit: number) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, limit));
}

function text(msg: string, status: number) {
  return new Response(msg, { status, headers: { ...CORS, "Content-Type": "text/plain" } });
}
