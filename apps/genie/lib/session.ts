import { isExplicitConfirmation } from "@twiggy/agent/guard";
import { SpeechDetector, loudness, type Segment } from "./detector";

export type VoiceState =
  | "IDLE" | "REQUESTING_PERMISSION" | "LISTENING" | "SPEECH_DETECTED" | "PROCESSING_AUDIO" | "TRANSCRIBING" | "SUBMITTING" | "WAITING_FOR_GENIE"
  /** Something was heard that a person has to approve before it is sent. */
  | "NEEDS_REVIEW" | "ERROR" | "STOPPING";

export interface Heard { text: string; unsure: boolean; seconds: number; cost_usd: number }
/**
 * How sending ended. `failed`: Genie got the message but could not finish. `unsent`: it never got it. `unknown`: nobody can tell.
 * `busy`: another message was being answered, so nothing was sent.
 */
export type Sent = "done" | "failed" | "unsent" | "unknown" | "busy";
export interface Mic { rate: number; mute(on: boolean): void; close(): Promise<void> }
export interface VoiceDeps {
  openMic(signal: AbortSignal, on: { frame: (f: Float32Array) => void; lost: () => void }): Promise<Mic>;
  /** 16 kHz WAV of these frames. */
  encode(frames: Float32Array[], rate: number): Promise<Blob>;
  transcribe(audio: Blob, signal: AbortSignal): Promise<Heard>;
  /** Exactly what sends typed text. The server accepts each id once, so sending again with the same one cannot send twice. */
  send(text: string, id: string, accepted: () => void): Promise<Sent>;
  /** Gets what was heard but not sent when the session ends. */
  leftover(text: string): void;
  level(value: number): void;
  problem(e: unknown): string;
  now(): number;
}

interface Utterance { id: string; startedAt: number; long: boolean; frames?: Float32Array[]; audio?: Blob; text?: string; unsure?: boolean; question?: string; approved?: boolean; error?: string; sent?: boolean }
export interface VoiceView {
  state: VoiceState; active: boolean; /** Why it stopped. */ error: string; /** Something worth knowing that needs no answer. */ note: string;
  /** What the session is waiting for the person to decide. */
  item: { text?: string; question?: string; error?: string } | null;
  /** Heard and waiting for their turn. */
  waiting: string[]; seconds: number; costUsd: number;
}
const OFF: VoiceView = { state: "IDLE", active: false, error: "", note: "", item: null, waiting: [], seconds: 0, costUsd: 0 };
/** Beyond this it stops listening until it has caught up, so that memory stays bounded. */
export const MAX_WAITING = 5;

/**
 * One hands-free conversation: listens, cuts speech into utterances, has them transcribed one at a time and sends them one at a time, in order.
 * It knows nothing about carts or orders. Everything it does belongs to one `run`; once that is aborted, late callbacks do nothing.
 */
export class VoiceSession {
  private run: AbortController | null = null;
  private mic: Mic | null = null;
  private detector: SpeechDetector | null = null;
  private queue: Utterance[] = [];
  private stage: "PROCESSING_AUDIO" | "TRANSCRIBING" | null = null;
  private sending: "no" | "sent" | "accepted" = "no";
  /** Genie is answering something, spoken or typed. */
  private busy = false;
  /** When Genie last finished. Whatever was said earlier was said without having seen that reply. */
  private settledAt = -Infinity;
  private closing = false; private hidden = false; private heardAny = false; private silent = 0;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private error = ""; private note = ""; private seconds = 0; private costUsd = 0;
  private view = OFF; private readonly listeners = new Set<() => void>();
  constructor(private readonly deps: VoiceDeps) {}

  readonly subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  readonly snapshot = () => this.view;
  readonly initial = () => OFF;

  readonly start = async () => {
    if (this.run) return;
    const run = new AbortController(); this.run = run;
    this.error = ""; this.note = ""; this.seconds = 0; this.costUsd = 0; this.silent = 0; this.queue = []; this.stage = null; this.sending = "no";
    this.emit();
    try {
      const mic = await this.deps.openMic(run.signal, {
        frame: (f) => { if (!run.signal.aborted) this.frame(f); },
        lost: () => { if (!run.signal.aborted) this.stop("The microphone was turned off or unplugged."); },
      });
      if (run.signal.aborted) return void mic.close();
      this.mic = mic; this.detector = new SpeechDetector(mic.rate); mic.mute(this.hidden);
      this.watchdog = setInterval(() => this.check(), 1000);
      this.emit();
    } catch (e) { if (!run.signal.aborted) this.stop(this.deps.problem(e)); }
  };

  /** The microphone goes off at once and nothing more is sent. What had been heard is handed back, not lost. */
  readonly stop = (error = "") => {
    const run = this.run;
    if (!run) return;
    const unused = this.queue.some((u) => u.text === undefined) || !!this.detector?.speaking;
    const texts = this.queue.flatMap((u) => (u.text !== undefined && !u.sent ? [u.text] : []));
    run.abort(); this.run = null; clearInterval(this.watchdog);
    const mic = this.mic; this.mic = null; this.detector = null; this.queue = []; this.stage = null; this.sending = "no";
    this.error = error;
    this.note = [texts.length ? "What you said last was not sent. It is in the message box." : "", unused ? "Some speech had not been turned into text and was dropped." : ""].filter(Boolean).join(" ");
    this.deps.level(0);
    if (texts.length) this.deps.leftover(texts.join(" "));
    if (mic) { this.closing = true; void mic.close().catch(() => {}).then(() => { this.closing = false; this.emit(); }); }
    this.emit();
  };

  /** Told by the page whenever Genie starts or finishes answering. */
  readonly setBusy = (busy: boolean) => {
    if (this.busy && !busy) this.settledAt = this.deps.now();
    this.busy = busy;
    // What was left to say about the last session has been dealt with.
    if (busy && !this.run) { this.note = ""; this.error = ""; }
    this.step();
  };
  /** Nobody can see what is sent from a hidden page, so it does not listen there. What had been said is still handled. */
  readonly setHidden = (hidden: boolean) => {
    if (hidden === this.hidden) return;
    this.hidden = hidden; this.silent = 0; this.mic?.mute(hidden);
    if (!this.run || !this.detector) return;
    if (hidden) { this.add(this.detector.finish()); this.note = "Voice Mode paused while this page was hidden."; } else this.detector.reset();
    this.step();
  };

  readonly retry = () => { const u = this.blocked(); if (u?.error) { u.error = undefined; u.approved = u.text !== undefined; this.step(); } };
  readonly approve = () => { const u = this.blocked(); if (u?.question) { u.question = undefined; u.approved = true; this.step(); } };
  readonly discard = () => { const u = this.blocked(); if (u) { this.queue = this.queue.filter((x) => x !== u); this.step(); } };

  private blocked = () => this.queue.find((u) => u.error || u.question);
  private frame(f: Float32Array) {
    this.heardAny = true;
    const d = this.detector;
    if (!d || this.hidden) return;
    // Speech already under way is finished; nothing new is begun while the person has a decision to make or too much is waiting.
    const was = d.speaking;
    if (!was && (this.blocked() || this.queue.length >= MAX_WAITING)) { d.reset(); this.deps.level(0); return; }
    this.deps.level(Math.max(0, Math.min(1, (loudness(f) + 60) / 45)));
    this.add(d.push(f, this.deps.now()));
    if (d.speaking !== was) { if (d.speaking) this.note = ""; this.step(); }
  }
  private add(s: Segment | null) { if (s) this.queue.push({ id: crypto.randomUUID(), startedAt: s.startedAt, long: s.long, frames: s.frames }); }
  /** A browser can stop delivering sound without saying so. */
  private check() {
    this.silent = this.heardAny || this.hidden ? 0 : this.silent + 1;
    this.heardAny = false;
    if (this.silent >= 3) this.stop("Your browser stopped sending sound from the microphone. Start Voice Mode again.");
  }

  /** Starts whatever can be done next. */
  private step() {
    const run = this.run;
    if (run) {
      const next = this.queue.find((u) => u.text === undefined);
      if (next && !this.stage && !this.blocked()) void this.hear(next, run);
      const head = this.queue[0];
      if (head?.text !== undefined && !head.error && !head.question && this.sending === "no" && !this.busy) {
        head.question = head.approved ? undefined : this.doubt(head, head.text);
        if (!head.question) void this.submit(head, head.text, run);
      }
    }
    this.emit();
  }

  private doubt(u: Utterance, text: string): string | undefined {
    // Otherwise a yes to one thing could be delivered as the answer to a preview that appeared after it was said.
    if (u.startedAt < this.settledAt && isExplicitConfirmation(text)) return "You said this before Genie had finished. Read Genie’s reply first. Is it still what you want?";
    if (u.long) return "This went on for a long time without a pause. Was it meant for Genie?";
    if (u.unsure) return "I’m not sure I heard this right.";
    return undefined;
  }

  private async hear(u: Utterance, run: AbortController) {
    this.stage = "PROCESSING_AUDIO";
    try {
      u.audio ??= await this.deps.encode(u.frames!, this.mic!.rate);
      u.frames = undefined;
      if (run.signal.aborted) return;
      this.stage = "TRANSCRIBING"; this.emit();
      const h = await this.deps.transcribe(u.audio, run.signal);
      if (run.signal.aborted) return;
      u.audio = undefined; this.seconds += h.seconds; this.costUsd += h.cost_usd;
      if (h.text) { u.text = h.text; u.unsure = h.unsure; } else { this.queue = this.queue.filter((x) => x !== u); this.note = "I didn’t catch any words. Please say it again."; }
    } catch (e) {
      // Never repeated by itself: each request may be billed.
      if (!run.signal.aborted) u.error = this.deps.problem(e);
    } finally { if (!run.signal.aborted) { this.stage = null; this.step(); } }
  }

  private async submit(u: Utterance, text: string, run: AbortController) {
    this.sending = "sent"; u.sent = true;
    const how = await this.deps.send(text, u.id, () => { if (!run.signal.aborted) { this.sending = "accepted"; this.emit(); } }).catch((): Sent => "unknown");
    if (run.signal.aborted) return;
    this.sending = "no"; u.sent = false;
    // The page says when that other message is finished.
    if (how === "busy") this.busy = true;
    else {
      this.settledAt = this.deps.now();
      if (how === "done") this.queue = this.queue.filter((x) => x !== u);
      else {
        // The server has used up the id of a message that it received.
        if (how === "failed") u.id = crypto.randomUUID();
        u.error = how === "failed" ? "Genie could not finish answering this. Check your cart and orders before you try again."
          : how === "unsent" ? "This did not reach Genie." : "The connection was lost, so this may not have reached Genie. Trying again will not send it twice.";
      }
    }
    this.step();
  }

  private emit() {
    const b = this.blocked();
    const state: VoiceState = !this.run ? (this.closing ? "STOPPING" : this.error ? "ERROR" : "IDLE") : !this.mic ? "REQUESTING_PERMISSION" : b ? (b.error ? "ERROR" : "NEEDS_REVIEW")
      : this.detector?.speaking ? "SPEECH_DETECTED" : this.stage ?? (this.sending === "sent" ? "SUBMITTING" : this.sending === "accepted" || this.busy ? "WAITING_FOR_GENIE" : "LISTENING");
    this.view = {
      state, active: this.run !== null, error: this.error, note: this.note, item: b ? { text: b.text, question: b.question, error: b.error } : null,
      waiting: this.queue.flatMap((u) => (u.text !== undefined && !u.sent && u !== b ? [u.text] : [])), seconds: this.seconds, costUsd: this.costUsd,
    };
    for (const f of this.listeners) f();
  }
}
