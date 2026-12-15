/*
 * English Unit: microphone capture on the audio thread.
 *
 * Samples are collected here, away from the page's own work, so that nothing
 * the screen draws can cost a sample of a student's answer. The page gets
 * them in blocks, and a level reading about twenty times a second for the
 * microphone meter (also when nothing is being recorded).
 */
class EuRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.size = 4096;
    this.block = new Float32Array(this.size);
    this.fill = 0;
    this.levelSum = 0;
    this.levelCount = 0;
    // Each recording has an id, sent back with its blocks: a block of a recording that was dropped can never land in the next one.
    this.id = 0;
    this.port.onmessage = (event) => {
      const message = event.data;
      if (message && message.type === "start") {
        this.id = message.id;
        this.fill = 0;
        this.recording = true;
      } else if (message && message.type === "stop") {
        this.recording = false;
        this.flush(true);
      }
    };
  }

  flush(last) {
    const samples = this.block.slice(0, this.fill);
    this.fill = 0;
    this.port.postMessage({ type: "chunk", id: this.id, samples, last }, [samples.buffer]);
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;

    let sum = 0;
    for (let i = 0; i < channel.length; i++) sum += channel[i] * channel[i];
    this.levelSum += sum;
    this.levelCount += channel.length;
    if (this.levelCount >= 2048) {
      this.port.postMessage({ type: "level", rms: Math.sqrt(this.levelSum / this.levelCount) });
      this.levelSum = 0;
      this.levelCount = 0;
    }

    if (this.recording) {
      let offset = 0;
      while (offset < channel.length) {
        const take = Math.min(this.size - this.fill, channel.length - offset);
        this.block.set(channel.subarray(offset, offset + take), this.fill);
        this.fill += take;
        offset += take;
        if (this.fill === this.size) this.flush(false);
      }
    }
    return true;
  }
}

registerProcessor("eu-recorder", EuRecorderProcessor);
