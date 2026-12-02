"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
type RecognitionCtor = new () => Recognition;

function getRecognition(): RecognitionCtor | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** Voice search through the browser's speech recognition (Chrome, Edge, Safari). */
export function useVoice(onText: (text: string) => void, onError?: (message: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const textRef = useRef(onText);
  const errorRef = useRef(onError);
  textRef.current = onText;
  errorRef.current = onError;

  // Android WebView (our TV app adds "LiveTVApp" to its user agent) exposes the API but it never works.
  useEffect(() => setSupported(Boolean(getRecognition()) && !/LiveTVApp|; wv\)/.test(navigator.userAgent)), []);

  const toggle = useCallback(() => {
    if (recRef.current) {
      recRef.current.stop();
      return;
    }
    const Ctor = getRecognition();
    if (!Ctor) return;
    const rec = new Ctor();
    // Indian English recognises channel names like "Aaj Tak" or "Zee News" well.
    rec.lang = navigator.language?.startsWith("en") ? navigator.language : "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const text = e.results[0]?.[0]?.transcript?.trim();
      if (text) textRef.current(text);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") errorRef.current?.("Microphone access is blocked");
      else if (e.error === "no-speech") errorRef.current?.("Didn't catch that. Try again");
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
    };
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
    }
  }, []);

  return { supported, listening, toggle };
}
