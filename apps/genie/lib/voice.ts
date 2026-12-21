import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActionError, errorText, http } from "./client";
import { encode, micProblem, openMic } from "./microphone";
import { VoiceSession, type Heard, type Sent } from "./session";

/** Connects a voice session to the page. `send` must be what sends typed messages. */
export function useVoiceMode(page: { send: (text: string, id: string, accepted: () => void) => Promise<Sent>; leftover: (text: string) => void; busy: boolean }) {
  const latest = useRef(page);
  useEffect(() => { latest.current = page; });
  /** Moves many times a second, so it is drawn directly instead of through React. */
  const meter = useRef<HTMLSpanElement>(null);
  const [session] = useState(() => new VoiceSession({
    openMic, encode: (...a) => encode(...a).catch(() => { throw new ActionError("AUDIO", "This recording could not be prepared."); }), now: () => performance.now(),
    transcribe: (audio, signal) => http<Heard>("POST", "/api/transcribe", audio, signal),
    send: (...a) => latest.current.send(...a), leftover: (t) => latest.current.leftover(t),
    level: (v) => { if (meter.current) meter.current.style.transform = `scaleX(${v})`; },
    problem: (e) => (e instanceof ActionError ? errorText(e) : micProblem(e)),
  }));
  useEffect(() => session.setBusy(page.busy), [session, page.busy]);
  useEffect(() => {
    const seen = () => session.setHidden(document.hidden);
    document.addEventListener("visibilitychange", seen);
    return () => { document.removeEventListener("visibilitychange", seen); session.stop(); };
  }, [session]);
  const { start, stop, retry, approve, discard } = session;
  return { ...useSyncExternalStore(session.subscribe, session.snapshot, session.initial), meter, start, stop, retry, approve, discard };
}
export type VoiceMode = ReturnType<typeof useVoiceMode>;
