"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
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

/** Phones and tablets. Some TV WebViews report a coarse pointer too, but no touch points. */
export const isTouchScreen = () => matchMedia("(pointer: coarse)").matches && navigator.maxTouchPoints > 0;

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };

/**
 * Phones: turn to landscape while the player is fullscreen (our button or the video's own),
 * and back afterwards. Browsers only allow the lock in fullscreen; the Android app rotates natively.
 */
export function useLandscapeFullscreen() {
  useEffect(() => {
    const o = screen.orientation as LockableOrientation | undefined;
    if (!o?.lock || !isTouchScreen() || /LiveTVApp/.test(navigator.userAgent)) return;
    const onChange = () => {
      if (document.fullscreenElement) o.lock?.("landscape").catch(() => {});
      else o.unlock?.();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
}

export type TrackOption = { index: number; label: string };
/** level / audio: selected index; level -1 = automatic. playingLevel: what Auto is currently showing. */
export type Tracks = { levels: TrackOption[]; level: number; playingLevel: number; audio: TrackOption[]; audioTrack: number };
export type PlayerHandle = {
  setLevel: (i: number) => void;
  setAudio: (i: number) => void;
  togglePip: () => void;
  showAirPlay: () => void;
};
export type PlayResult = "ok" | "down" | "blocked";

type WebkitVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
};

export const EMPTY_TRACKS: Tracks = { levels: [], level: -1, playingLevel: -1, audio: [], audioTrack: 0 };

export function pipSupported() {
  if (typeof document === "undefined") return false;
  if (document.pictureInPictureEnabled) return true;
  const v = document.createElement("video") as WebkitVideo;
  return Boolean(v.webkitSupportsPresentationMode?.("picture-in-picture"));
}

type Status = { kind: "idle" | "loading" | "playing" | "error"; message?: string; viaProxy?: boolean };

type Props = {
  channel: Channel | null;
  alwaysProxy: boolean;
  ambient: boolean;
  /** Lighter playback for slow devices: small buffers, quality capped to the player size. */
  lite?: boolean;
  /** Name of the TV we're casting to; local playback stops while set. */
  castingTo?: string | null;
  onStopCast?: () => void;
  /** Compact floating mini-player (phones): hides the native controls. */
  mini?: boolean;
  onTracks?: (t: Tracks) => void;
  onResult?: (url: string, r: PlayResult) => void;
  onAirPlay?: (available: boolean) => void;
  children?: React.ReactNode;
  ref?: React.Ref<PlayerHandle>;
};

type AirPlayVideo = HTMLVideoElement & { webkitShowPlaybackTargetPicker?: () => void };

/** Safari: play HLS natively, which is what AirPlay needs (it can't send hls.js/MSE video). */
function preferNativeHls(video: HTMLVideoElement) {
  return "WebKitPlaybackTargetAvailabilityEvent" in window && Boolean(video.canPlayType("application/vnd.apple.mpegurl"));
}

export default function Player({
  channel,
  alwaysProxy,
  ambient,
  lite,
  castingTo,
  onStopCast,
  mini,
  onTracks,
  onResult,
  onAirPlay,
  children,
  ref,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [retryKey, setRetryKey] = useState(0);
  const onAirPlayRef = useRef(onAirPlay);
  onAirPlayRef.current = onAirPlay;

  // AirPlay (Safari): show our button only when an Apple TV / AirPlay speaker is around.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !("WebKitPlaybackTargetAvailabilityEvent" in window)) return;
    const onAvail = (e: Event) => onAirPlayRef.current?.((e as Event & { availability: string }).availability === "available");
    video.addEventListener("webkitplaybacktargetavailabilitychanged", onAvail);
    return () => video.removeEventListener("webkitplaybacktargetavailabilitychanged", onAvail);
  }, []);

  // Keep the latest callbacks without restarting playback when they change.
  const onTracksRef = useRef(onTracks);
  const onResultRef = useRef(onResult);
  onTracksRef.current = onTracks;
  onResultRef.current = onResult;

  useImperativeHandle(
    ref,
    () => ({
      setLevel(i) {
        const hls = hlsRef.current;
        if (!hls) return;
        hls.currentLevel = i; // -1 = auto
        emitTracks(hls);
      },
      setAudio(i) {
        const hls = hlsRef.current;
        if (hls) hls.audioTrack = i;
      },
      togglePip() {
        const v = videoRef.current as WebkitVideo | null;
        if (!v) return;
        if (document.pictureInPictureElement) {
          document.exitPictureInPicture().catch(() => {});
        } else if (document.pictureInPictureEnabled) {
          v.requestPictureInPicture().catch(() => {});
        } else if (v.webkitSupportsPresentationMode?.("picture-in-picture")) {
          v.webkitSetPresentationMode?.(v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
        }
      },
      showAirPlay() {
        (videoRef.current as AirPlayVideo | null)?.webkitShowPlaybackTargetPicker?.();
      },
    }),
    []
  );

  function emitTracks(hls: Hls) {
    const levels = hls.levels.map((l, index) => ({
      index,
      label: l.height ? `${l.height}p` : l.bitrate ? `${Math.round(l.bitrate / 1000)} kbps` : `Level ${index + 1}`,
    }));
    // Highest quality first, and drop duplicate labels (some streams repeat a resolution).
    const seen = new Set<string>();
    const unique = levels
      .sort((a, b) => (hls.levels[b.index].height || hls.levels[b.index].bitrate) - (hls.levels[a.index].height || hls.levels[a.index].bitrate))
      .filter((l) => (seen.has(l.label) ? false : (seen.add(l.label), true)));
    const audio = hls.audioTracks.map((t, index) => ({ index, label: t.name || t.lang || `Track ${index + 1}` }));
    onTracksRef.current?.({
      levels: unique,
      level: hls.autoLevelEnabled ? -1 : hls.currentLevel,
      playingLevel: hls.currentLevel,
      audio,
      audioTrack: hls.audioTrack,
    });
  }

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !channel || castingTo) return;

    let cancelled = false;
    let triedProxy = false;
    let triedNative = false;
    let mediaRecoveries = 0;
    let usingProxy = false;
    let reported = false;

    const mixedContent = location.protocol === "https:" && channel.url.startsWith("http:");
    const needsHeaders = Boolean(channel.referrer || channel.userAgent);
    onTracksRef.current?.(EMPTY_TRACKS);

    const report = (r: PlayResult) => {
      if (reported || cancelled) return;
      reported = true;
      onResultRef.current?.(channel.url, r);
    };
    const fail = (message: string, r: PlayResult) => {
      if (cancelled) return;
      setStatus({ kind: "error", message, viaProxy: usingProxy });
      report(r);
    };

    const teardown = () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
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

      // iOS has no MSE; on Safari, native HLS also enables AirPlay.
      if (!HlsLib.isSupported() || preferNativeHls(video)) {
        playNative(src);
        return;
      }

      const hls = new HlsLib(
        lite
          ? {
              // A 0.5 GB TV can't hold a minute of 1080p video in memory, and decoding more
              // pixels than the player shows wastes CPU. Keep ~10 s ahead, drop what's played.
              enableWorker: true,
              lowLatencyMode: false,
              maxBufferLength: 10,
              maxMaxBufferLength: 20,
              maxBufferSize: 20 * 1000 * 1000,
              backBufferLength: 0,
              capLevelToPlayerSize: true,
            }
          : { enableWorker: true, lowLatencyMode: true, backBufferLength: 30 }
      );
      hlsRef.current = hls;
      hls.on(HlsLib.Events.MANIFEST_PARSED, () => {
        if (lite) {
          // Slow TVs drop frames above ~540p. Auto stays at or below it; the quality menu can still go higher.
          let cap = -1;
          hls.levels.forEach((l, i) => {
            if (l.height && l.height <= 540 && (cap < 0 || l.height >= hls.levels[cap].height)) cap = i;
          });
          if (cap >= 0) hls.autoLevelCapping = cap;
        }
        emitTracks(hls);
        video.play().catch(() => {});
      });
      hls.on(HlsLib.Events.LEVEL_SWITCHED, () => emitTracks(hls));
      hls.on(HlsLib.Events.AUDIO_TRACKS_UPDATED, () => emitTracks(hls));
      hls.on(HlsLib.Events.AUDIO_TRACK_SWITCHED, () => emitTracks(hls));
      hls.on(HlsLib.Events.ERROR, (_e, data) => {
        if (!data.fatal || cancelled) return;

        if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
          mediaRecoveries++;
          hls.recoverMediaError();
          return;
        }
        if (data.details === HlsLib.ErrorDetails.MANIFEST_PARSING_ERROR && !triedNative) {
          // Not HLS (e.g. MP4 or a progressive stream); let the <video> element try.
          triedNative = true;
          playNative(src);
          return;
        }
        if (data.type === HlsLib.ErrorTypes.NETWORK_ERROR && !triedProxy) {
          start(true); // Usually CORS or geo-blocking; retry through the server.
          return;
        }
        const code = data.response?.code;
        if (code === 401 || code === 403 || code === 451) {
          fail("The stream refused the connection (it may be geo-blocked).", "blocked");
        } else if (code === 404) {
          fail("This stream is offline (404).", "down");
        } else {
          fail("This channel can't be played right now. It may be offline or blocked in your region.", "down");
        }
      });

      hls.loadSource(src);
      hls.attachMedia(video);
    };

    const onPlaying = () => {
      if (cancelled) return;
      setStatus({ kind: "playing", viaProxy: usingProxy });
      report("ok");
    };
    const onVideoError = () => {
      if (cancelled || hlsRef.current) return;
      if (!triedProxy) start(true);
      else fail("This channel can't be played in the browser.", "down");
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, alwaysProxy, retryKey, castingTo, lite]);

  // Ambient glow: paint a tiny, blurred copy of the picture behind the player.
  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!ambient || !canvas || !video) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const wide = window.matchMedia("(min-width: 960px)");
    const id = window.setInterval(() => {
      if (!wide.matches || video.paused || video.readyState < 2 || document.hidden) return;
      ctx.globalAlpha = 0.3; // blend with the previous frame for a smooth fade
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {}
    }, 200);
    return () => window.clearInterval(id);
  }, [ambient, channel]);

  return (
    <div className="player-shell">
      {ambient && <canvas ref={canvasRef} className="ambient" width={32} height={18} aria-hidden />}
      <div className="player" id="tv-player" onDoubleClick={toggleFullscreen}>
        <video ref={videoRef} controls={!mini} playsInline autoPlay className="video" x-webkit-airplay="allow" />
        {children}
        {castingTo ? (
          <div className="overlay cast-overlay">
            <div className="overlay-icon">📡</div>
            <p>
              Casting <b>{channel?.name ?? "Live TV"}</b> to <b>{castingTo}</b>
            </p>
            <button className="btn" onClick={onStopCast}>
              Stop casting
            </button>
          </div>
        ) : null}
        {!castingTo && !channel && (
          <div className="overlay">
            <div className="overlay-icon">📺</div>
            <p>Pick a channel to start watching</p>
          </div>
        )}
        {!castingTo && channel && status.kind === "loading" && (
          <div className="overlay subtle">
            <div className="spinner" />
            <p>Tuning in{status.viaProxy ? " (via proxy)" : ""}…</p>
          </div>
        )}
        {!castingTo && channel && status.kind === "error" && (
          <div className="overlay">
            <div className="overlay-icon">⚠️</div>
            <p>{status.message}</p>
            <button className="btn" onClick={() => setRetryKey((k) => k + 1)}>
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
