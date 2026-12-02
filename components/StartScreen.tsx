"use client";

import { useEffect, useRef, useState } from "react";
import { PRESETS } from "@/lib/presets";
import Credit from "./Credit";

export type RecentSource = { url: string; label: string; count: number; at: number };

type Resume = { label: string; source: string; channel: { name: string; logo?: string } };

type Props = {
  loading: boolean;
  error: string | null;
  recent: RecentSource[];
  resume: Resume | null;
  onOpen: (url: string, label?: string) => void;
  onForget: (url: string) => void;
  onInstall?: () => void;
};

export default function StartScreen({ loading, error, recent, resume, onOpen, onForget, onInstall }: Props) {
  const [url, setUrl] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const sections = [...new Set(PRESETS.map((p) => p.section))];

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div className="start">
      <div className="start-card">
        <div className="start-head">
          <div className="brand big">
            <span className="brand-dot" />
            Live TV
          </div>
          {onInstall && (
            <button className="ghost-btn" onClick={onInstall}>
              ⤓ Install app
            </button>
          )}
        </div>
        <h1 className="start-title">Open network stream</h1>
        <p className="start-sub">
          Enter a playlist URL (<code>.m3u</code>) to browse its channels, or a single stream URL (<code>.m3u8</code>) to play it
          right away.
        </p>

        <form
          className="start-form"
          onSubmit={(e) => {
            e.preventDefault();
            onOpen(url);
          }}
        >
          <input
            ref={inputRef}
            className="input start-input"
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="https://iptv-org.github.io/iptv/index.m3u"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={loading}
            aria-label="Playlist or stream URL"
          />
          <button className="btn start-btn" type="submit" disabled={loading || !url.trim()}>
            {loading ? <span className="spinner small" /> : "Open"}
          </button>
        </form>

        {loading && <div className="start-status">Loading channels…</div>}
        {error && <div className="start-status error">{error}</div>}

        {resume && (
          <button className="resume" onClick={() => onOpen(resume.source, resume.label)} disabled={loading}>
            <span className="resume-logo">
              {resume.channel.logo ? (
                <img src={resume.channel.logo} alt="" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
              ) : (
                <span>▶</span>
              )}
            </span>
            <span className="resume-text">
              <span className="resume-kicker">Continue watching</span>
              <span className="resume-name">{resume.channel.name}</span>
              <span className="resume-meta">{resume.label}</span>
            </span>
            <span className="resume-play" aria-hidden>
              ▶
            </span>
          </button>
        )}

        {recent.length > 0 && (
          <section className="start-section">
            <h2>Recent</h2>
            <ul className="recent">
              {recent.map((r) => (
                <li key={r.url}>
                  <button className="recent-open" onClick={() => onOpen(r.url, r.label)} disabled={loading}>
                    <span className="recent-label">{r.label}</span>
                    <span className="recent-meta">
                      {r.count > 1 ? `${r.count} channels · ` : ""}
                      {r.url}
                    </span>
                  </button>
                  <button className="icon-btn" onClick={() => onForget(r.url)} aria-label={`Remove ${r.label}`}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="start-section">
          <h2>No URL? Try a free playlist</h2>
          {sections.map((s) => (
            <div key={s} className="chips-group">
              <div className="chips-label">{s}</div>
              <div className="chips">
                {PRESETS.filter((p) => p.section === s).map((p) => (
                  <button key={p.url} className="chip" onClick={() => onOpen(p.url, p.label)} disabled={loading}>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="start-note">
            Free playlists come from{" "}
            <a href="https://github.com/iptv-org/iptv" target="_blank" rel="noreferrer">
              iptv-org
            </a>
            , which lists publicly available channels.
          </p>
        </section>

        <Credit className="start-credit" />
      </div>
    </div>
  );
}
