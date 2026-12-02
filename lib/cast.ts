"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { proxied, type Channel } from "./m3u";

/* Minimal typings for the parts of the Google Cast sender SDK we use. */
type CastSession = {
  getCastDevice: () => { friendlyName: string };
  loadMedia: (req: unknown) => Promise<unknown>;
};
type CastContext = {
  setOptions: (o: Record<string, unknown>) => void;
  getCastState: () => string;
  getCurrentSession: () => CastSession | null;
  requestSession: () => Promise<unknown>;
  endCurrentSession: (stopCasting: boolean) => void;
  addEventListener: (type: string, fn: () => void) => void;
};
type CastGlobal = {
  framework: {
    CastContext: { getInstance: () => CastContext };
    CastContextEventType: { CAST_STATE_CHANGED: string; SESSION_STATE_CHANGED: string };
    CastState: { NO_DEVICES_AVAILABLE: string };
  };
};
type ChromeCast = {
  cast: {
    AutoJoinPolicy: { ORIGIN_SCOPED: string };
    Image: new (url: string) => unknown;
    media: {
      DEFAULT_MEDIA_RECEIVER_APP_ID: string;
      StreamType: { LIVE: string };
      HlsSegmentFormat: { TS: string };
      HlsVideoSegmentFormat: { TS: string };
      MediaInfo: new (url: string, type: string) => Record<string, unknown>;
      GenericMediaMetadata: new () => Record<string, unknown>;
      LoadRequest: new (info: unknown) => Record<string, unknown>;
    };
  };
};
type CastWindow = Window & { __onGCastApiAvailable?: (ok: boolean) => void; cast?: CastGlobal; chrome?: ChromeCast };

const SDK = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";

/**
 * The URL a Chromecast should load. Cast receivers need HTTPS and CORS headers, which many free
 * streams lack, so casting always goes through our proxy (as an absolute URL the TV can reach).
 */
export function castUrl(c: Channel) {
  return location.origin + proxied(c.url, c);
}

/** Chromecast support (Chrome / Edge on desktop and Android). */
export function useCast() {
  const [available, setAvailable] = useState(false);
  const [device, setDevice] = useState<string | null>(null);
  const ctxRef = useRef<CastContext | null>(null);

  useEffect(() => {
    const w = window as CastWindow;
    if (!("chrome" in w)) return; // the Cast SDK only works in Chromium browsers

    const init = (ok: boolean) => {
      if (!ok || !w.cast || !w.chrome?.cast) return;
      const ctx = w.cast.framework.CastContext.getInstance();
      ctxRef.current = ctx;
      ctx.setOptions({
        receiverApplicationId: w.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: w.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
      });
      const update = () => {
        setAvailable(ctx.getCastState() !== w.cast!.framework.CastState.NO_DEVICES_AVAILABLE);
        setDevice(ctx.getCurrentSession()?.getCastDevice().friendlyName ?? null);
      };
      const types = w.cast.framework.CastContextEventType;
      ctx.addEventListener(types.CAST_STATE_CHANGED, update);
      ctx.addEventListener(types.SESSION_STATE_CHANGED, update);
      update();
    };

    if (w.cast?.framework) {
      init(true);
      return;
    }
    w.__onGCastApiAvailable = init;
    if (!document.querySelector(`script[src="${SDK}"]`)) {
      const s = document.createElement("script");
      s.src = SDK;
      s.async = true;
      document.head.appendChild(s);
    }
  }, []);

  const start = useCallback(() => {
    ctxRef.current?.requestSession().catch(() => {});
  }, []);

  const stop = useCallback(() => {
    ctxRef.current?.endCurrentSession(true);
  }, []);

  /** Play a channel on the connected TV. */
  const load = useCallback(async (c: Channel) => {
    const w = window as CastWindow;
    const session = ctxRef.current?.getCurrentSession();
    const media = w.chrome?.cast.media;
    if (!session || !media) return false;
    const info = new media.MediaInfo(castUrl(c), "application/x-mpegURL");
    info.streamType = media.StreamType.LIVE;
    // Most IPTV streams use MPEG-TS segments.
    info.hlsSegmentFormat = media.HlsSegmentFormat.TS;
    info.hlsVideoSegmentFormat = media.HlsVideoSegmentFormat.TS;
    const meta = new media.GenericMediaMetadata();
    meta.title = c.name;
    meta.subtitle = c.groups.join(" · ");
    if (c.logo) meta.images = [new w.chrome!.cast.Image(c.logo)];
    info.metadata = meta;
    const req = new media.LoadRequest(info);
    req.autoplay = true;
    try {
      await session.loadMedia(req);
      return true;
    } catch {
      return false;
    }
  }, []);

  return { available, device, start, stop, load };
}
