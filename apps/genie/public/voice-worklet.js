/** Runs on the browser's audio thread. Hands the microphone's sound to the page in 20 ms pieces, and decides nothing. */
registerProcessor("twiggy-frames", class extends AudioWorkletProcessor {
  constructor() { super(); this.size = Math.round(sampleRate / 50); this.frame = new Float32Array(this.size); this.filled = 0; }
  process([input]) {
    // No input means no microphone. Sending nothing lets the page notice.
    for (const sample of input[0] ?? []) {
      this.frame[this.filled++] = sample;
      if (this.filled === this.size) { this.port.postMessage(this.frame, [this.frame.buffer]); this.frame = new Float32Array(this.size); this.filled = 0; }
    }
    return true;
  }
});
