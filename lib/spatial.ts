"use client";

import { useEffect } from "react";

export type Dir = "up" | "down" | "left" | "right";

const DIRS: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])';

function visible(el: HTMLElement) {
  if (!el.getClientRects().length || el.closest('[aria-hidden="true"], [inert]')) return false;
  const s = getComputedStyle(el);
  return s.visibility !== "hidden" && s.display !== "none";
}

/**
 * Focus the nearest element matching `selector` in a direction (TV remote D-pad).
 * Elements straight ahead win over ones off to the side.
 */
export function moveFocus(container: ParentNode, dir: Dir, selector = ".nav-item") {
  const cur = document.activeElement as HTMLElement | null;
  const all = [...container.querySelectorAll<HTMLElement>(selector)].filter(visible);
  if (!cur || cur === document.body) {
    // Nothing focused (e.g. after leaving fullscreen): start from the playing channel.
    const start = document.querySelector<HTMLElement>(".nav-item.active") ?? all[0];
    start?.focus();
    return Boolean(start);
  }
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === cur || el.contains(cur) || cur.contains(el)) continue;
    const b = el.getBoundingClientRect();
    // Distance from the current element's edge, so wide and narrow neighbours compare fairly.
    const primary =
      dir === "down" ? b.top - r.bottom : dir === "up" ? r.top - b.bottom : dir === "right" ? b.left - r.right : r.left - b.right;
    const centre =
      dir === "down" ? b.top + b.height / 2 - cy : dir === "up" ? cy - (b.top + b.height / 2) : dir === "right" ? b.left + b.width / 2 - cx : cx - (b.left + b.width / 2);
    if (centre <= 2 || primary < -Math.min(r.height, r.width) / 2) continue;
    // Sideways offset, 0 when the two elements overlap on the cross axis.
    const cross =
      dir === "up" || dir === "down"
        ? Math.max(0, b.left - r.right, r.left - b.right)
        : Math.max(0, b.top - r.bottom, r.top - b.bottom);
    const score = Math.max(primary, 0) + cross * 3;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (!best) return false;
  best.focus();
  return true;
}

/** Arrow keys inside a text box move the caret until it reaches the start or end. */
function caretCanMove(el: HTMLElement, dir: Dir) {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;
  if (el instanceof HTMLInputElement && el.type === "range") return dir === "left" || dir === "right";
  if (el instanceof HTMLInputElement && !["text", "search", "url", "email", "tel", "password", "number", ""].includes(el.type)) return false;
  if (dir === "up" || dir === "down") return el instanceof HTMLTextAreaElement;
  const start = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? 0;
  return dir === "left" ? start > 0 || end > 0 : end < el.value.length;
}

/**
 * Page-wide D-pad navigation for TV remotes. Runs after component handlers, so the channel
 * list's own arrow handling (which calls preventDefault) still wins inside the list.
 * Also maps the remote's play/pause button and OK on the video.
 */
export function useSpatialNav() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = document.activeElement as HTMLElement | null;

      if (e.key === "MediaPlayPause" || e.key === "MediaPlay" || e.key === "MediaPause") {
        const v = document.querySelector("video");
        if (!v) return;
        e.preventDefault();
        if (e.key === "MediaPause" || (e.key === "MediaPlayPause" && !v.paused)) v.pause();
        else v.play().catch(() => {});
        return;
      }
      if (e.key === "Enter" && t instanceof HTMLVideoElement) {
        e.preventDefault();
        if (t.paused) t.play().catch(() => {});
        else t.pause();
        return;
      }

      const dir = DIRS[e.key];
      if (!dir) return;
      if (t && t !== document.body && caretCanMove(t, dir)) return;
      // Inside an open dialog or menu, stay inside it.
      const scope = t?.closest<HTMLElement>('[role="dialog"], [role="menu"], [role="listbox"]') ?? document;
      if (moveFocus(scope, dir, FOCUSABLE)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
