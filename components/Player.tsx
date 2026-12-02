"use client";

import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { proxied, type Channel } from "@/lib/m3u";

/** Fullscreen the player; on iPhone the <video> has to go fullscreen itself. */
export function toggleFullscreen() {
  const box = document.getElementById("tv-player");
  const video = box?.querySelector("video") as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
  if (!box || !video) return;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (box.requestFullscreen) {
    box.requestFullscreen().catch(() => {});
  } else {
    video.webkitEnterFullscreen?.();
  }
}

type Status ={ kind: "idle" | "loading" | "playing" | "error"; message?: string; viaProxy?: boolean };

export default function Player({ channel, alwaysProxy }: { channel: Channel | null; alwaysProxy: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !channel) return;

    let cancelled = false;
    let hls: Hls | null = null;
    let triedProxy = false;
    let triedNative = false;
    let mediaRecoveries = 0;
    let usingProxy = false;

    const mixedContent = typeof window !== "undefined" && location.protocol === "https:" && channel.url.startsWith("http:");
    const needsHeaders = Boolean(channel.referrer || channel.userAgent);

    const fail = (message: string) => !cancelled && setStatus({ kind: "error", message, viaProxy: usingProxy });

    const teardown = () => {
      hls?.destroy();
      hls = null;
      video.removeAttribute("src");
      video.load();
    };

    const playNative = (src: string) => {
      teardown();
      video.src = src;
      video.play().catch(() => {});
    };

    const start = async (useProxy: boolean) => {
      usingProxy = useProxy;
      if (useProxy) triedProxy = true;
      setStatus({ kind: "loading", viaProxy: useProxy });
      const src = useProxy ? proxied(channel.url, channel) : channel.url;

      const HlsLib = (await import("hls.js")).default;
      if (cancelled) return;
      teardown();

      if (!HlsLib.isSupported()) {
        // iOS Safari plays HLS natively.
        playNative(src);
        return;
      }

      hls = new HlsLib({ enableWorker: true, lowLatencyMode: true, backBufferLength: 30 });
      hls.on(HlsLib.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      hls.on(HlsLib.Events.ERROR, (_e, data) => {
        if (!data.fatal || cancelled) return;

        if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
          mediaRecoveries++;
          hls?.recoverMediaError();
          return;
        }
        if (data.details === HlsLib.ErrorDetails.MANIFEST_PARSING_ERROR && !triedNative) {
          // Not HLS (e.g. MP4 or a progressive stream); let the <video> element try.
          triedNative = true;
          playNative(src);
          return;
        }
        if (data.type === HlsLib.ErrorTypes.NETWORK_ERROR && !triedProxy) {
          // Usually CORS or geo-blocking; retry through the server.
          start(true);
          return;
        }
        const code = data.response?.code;
        fail(
          code === 403 || code === 451
            ? "The stream refused the connection (it may be geo-blocked)."
            : code === 404
              ? "This stream is offline (404)."
              : "This channel can't be played right now. It may be offline or blocked in your region."
        );
      });

      hls.loadSource(src);
      hls.attachMedia(video);
    };

    const onPlaying = () => !cancelled && setStatus({ kind: "playing", viaProxy: usingProxy });
    const onVideoError = () => {
      if (cancelled || hls) return;
      if (!triedProxy) start(true);
      else fail("This channel can't be played in the browser.");
    };
    video.addEventListener("playing", onPlaying);
    video.addEventListener("error", onVideoError);

    start(alwaysProxy || mixedContent || needsHeaders);

    return () => {
      cancelled = true;
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("error", onVideoError);
      teardown();
    };
  }, [channel, alwaysProxy, retryKey]);

  return (
    <div className="player" id="tv-player" onDoubleClick={toggleFullscreen}>
      <video ref={videoRef} controls playsInline autoPlay className="video" />
      {!channel && (
        <div className="overlay">
          <div className="overlay-icon">📺</div>
          <p>Pick a channel to start watching</p>
        </div>
      )}
      {channel && status.kind === "loading" && (
        <div className="overlay subtle">
          <div className="spinner" />
          <p>Tuning in{status.viaProxy ? " (via proxy)" : ""}…</p>
        </div>
      )}
      {channel && status.kind === "error" && (
        <div className="overlay">
          <div className="overlay-icon">⚠️</div>
          <p>{status.message}</p>
          <button className="btn" onClick={() => setRetryKey((k) => k + 1)}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
