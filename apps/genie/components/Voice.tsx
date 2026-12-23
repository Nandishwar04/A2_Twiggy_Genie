"use client";
import type { VoiceMode } from "@/lib/voice";
import { AlertIcon, MicIcon } from "./icons";
import { Notice } from "./ui";

const STATUS: Record<VoiceMode["state"], string> = {
  IDLE: "", STOPPING: "Turning the microphone off…", REQUESTING_PERMISSION: "Allow the microphone to start", LISTENING: "Listening…", SPEECH_DETECTED: "Speech detected…",
  PROCESSING_AUDIO: "Transcribing…", TRANSCRIBING: "Transcribing…", SUBMITTING: "Sending…", WAITING_FOR_GENIE: "Genie is responding…", NEEDS_REVIEW: "Paused: check this first", ERROR: "Paused",
};
/** Only what a screen reader should interrupt for: the rest changes with every sentence. */
export const ANNOUNCED: Partial<Record<VoiceMode["state"], string>> = { LISTENING: "Voice Mode is on", NEEDS_REVIEW: "Voice Mode is paused. Something needs your answer.", IDLE: "" };

/** Each state has its own colour, movement and words, so that none depends on just one of them. */
const LOOK: Partial<Record<VoiceMode["state"], string>> = { SPEECH_DETECTED: "bg-papaya text-on-accent", NEEDS_REVIEW: "bg-mango text-on-accent", ERROR: "bg-error text-on-error", REQUESTING_PERMISSION: "bg-sunken text-ink" };
const BUSY: VoiceMode["state"][] = ["PROCESSING_AUDIO", "TRANSCRIBING", "SUBMITTING", "WAITING_FOR_GENIE"];

export function VoicePanel({ v }: { v: VoiceMode }) {
  const { item } = v;
  return (
    <div className="space-y-2 px-4 pb-2 text-sm">
      {v.active && (
        <div role="group" aria-label="Voice Mode" className="leaf flex items-center gap-3 border border-line bg-raised p-3">
          <span aria-hidden="true" className="relative grid size-14 shrink-0 place-items-center">
            {v.state === "LISTENING" && <span className="voice-ring absolute inset-0 rounded-full bg-primary/40" />}
            <span className={`relative grid size-14 place-items-center rounded-full transition-colors duration-200 ${LOOK[v.state] ?? "bg-primary text-on-primary"} ${BUSY.includes(v.state) ? "pulse-dot" : ""}`}>{item ? <AlertIcon className="size-7" /> : <MicIcon className="size-7" />}</span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.9375rem] leading-tight font-bold" data-voice-state={v.state}>{STATUS[v.state]}</p>
            <span aria-hidden="true" className="mt-2 block h-2.5 w-full overflow-hidden rounded-full bg-sunken"><span ref={v.meter} className="block h-full origin-left scale-x-0 rounded-full bg-papaya" /></span>
          </div>
          {/* A bare v.stop would be given the click as its error message. */}
          <button type="button" autoFocus className="btn btn-danger shrink-0 !px-3" aria-label="Stop Voice Mode" onClick={() => v.stop()}><span aria-hidden="true" className="size-3 rounded-[3px] bg-current" />Stop</button>
        </div>
      )}
      {item && (
        <div className="rounded-control bg-warning-wash p-3 text-ink" role={item.error ? "alert" : undefined}>
          <p>{item.error ?? item.question}</p>
          {item.text && <p className="mt-1 text-base font-bold break-words">“{item.text}”</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {item.error ? <button type="button" className="btn btn-primary" onClick={v.retry}>Try again</button> : <button type="button" className="btn btn-primary" onClick={v.approve}>Send</button>}
            {item.text && <button type="button" className="btn btn-quiet" onClick={() => v.stop()}>Edit</button>}
            <button type="button" className="btn btn-quiet" onClick={v.discard}>Discard</button>
          </div>
        </div>
      )}
      {v.waiting.length > 0 && <p className="font-medium text-muted">Next: {v.waiting.map((t) => `“${t}”`).join(", ")}</p>}
      {v.error && <Notice>{v.error}</Notice>}
      {v.note && <p className="text-muted">{v.note}</p>}
      {v.active && !item && !v.waiting.length && !v.note && <p className="text-muted">What you say is sent when you pause. Your microphone stays on until you stop.</p>}
    </div>
  );
}
