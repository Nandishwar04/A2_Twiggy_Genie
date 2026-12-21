import type { Mic } from "./session";
import { RATE, encodeWav, toSamples } from "./wav";

/** A problem whose message is meant for the person. */
class MicError extends Error {}

export function micProblem(e: unknown): string {
  const { name, message } = (e ?? {}) as Error;
  if (e instanceof MicError) return message;
  if (name === "NotAllowedError" || name === "SecurityError") return "Twiggy can’t use the microphone. Allow it for this site in your browser’s settings, then start again. You can still type.";
  if (name === "NotFoundError") return "No microphone was found. You can still type.";
  return "The microphone could not be started. Another app may be using it. You can still type.";
}

/** Asks for the microphone, and passes on its sound 20 ms at a time until it is closed. Call it from a click. */
export async function openMic(signal: AbortSignal, on: { frame: (f: Float32Array) => void; lost: () => void }): Promise<Mic> {
  if (!window.isSecureContext) throw new MicError("Browsers only allow the microphone on https:// or localhost. You can still type.");
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") throw new MicError("This browser can’t listen continuously. You can still type.");
  // Created before the permission question, while the browser still counts this as the person's click. Nothing is played, so it needs no
  // speaker; browsers that don't know the option ignore it.
  const context = new AudioContext({ sinkId: { type: "none" } } as AudioContextOptions);
  let stream: MediaStream | undefined;
  const close = async () => { stream?.getTracks().forEach((t) => t.stop()); if (context.state !== "closed") await context.close(); };
  try {
    const module = context.audioWorklet.addModule("/voice-worklet.js");
    module.catch(() => {});
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    await module;
    if (!signal.aborted) {
      const node = new AudioWorkletNode(context, "twiggy-frames", { channelCount: 1, channelCountMode: "explicit" });
      node.port.onmessage = (e) => on.frame(e.data as Float32Array);
      context.createMediaStreamSource(stream).connect(node).connect(context.destination);
      for (const t of stream.getTracks()) t.addEventListener("ended", on.lost);
      // Not awaited: it never settles if the browser refuses. The session notices that no sound arrives.
      void context.resume().catch(() => {});
    }
  } catch (e) { await close(); throw e; }
  const tracks = stream.getTracks();
  return { rate: context.sampleRate, close, mute: (off) => { for (const t of tracks) t.enabled = !off; if (!off && context.state !== "closed") void context.resume().catch(() => {}); } };
}

export async function encode(frames: Float32Array[], rate: number): Promise<Blob> {
  const length = frames.reduce((n, f) => n + f.length, 0);
  const context = new OfflineAudioContext(1, Math.max(1, Math.round((length * RATE) / rate)), RATE);
  const buffer = context.createBuffer(1, length, rate);
  let at = 0;
  for (const f of frames) { buffer.getChannelData(0).set(f, at); at += f.length; }
  const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination); source.start();
  return new Blob([encodeWav(toSamples([(await context.startRendering()).getChannelData(0)]))], { type: "audio/wav" });
}
