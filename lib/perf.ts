/**
 * Lite mode: a lighter app for slow devices, such as budget smart TVs with 0.5–2 GB of RAM
 * and an old built-in browser engine. On by default there; users can switch it either way.
 */
export function isLowEndDevice() {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (mem !== undefined && mem <= 2) return true;
  // Set by app/legacy-script.ts on engines too old for modern CSS (usually old TV WebViews).
  return document.documentElement.classList.contains("legacy");
}

/**
 * A small thumbnail of a channel logo from wsrv.nl, a free image-resizing CDN. Some playlist
 * logos are 1000px+ images that take megabytes of memory each once decoded; a slow TV can't
 * afford 100 of those.
 */
export function logoThumb(url: string, w = 96, h = 64) {
  if (!/^https?:\/\//.test(url)) return url;
  return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=${w}&h=${h}&fit=contain&output=webp`;
}
