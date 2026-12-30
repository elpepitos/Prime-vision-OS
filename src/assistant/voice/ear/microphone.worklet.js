/**
 * Del micrófono a trozos de 20 ms a 16 kHz, que es lo que entiende el reconocedor.
 * Corre en el hilo de audio: aquí solo se filtra y se copia, nada se guarda.
 */
const RATE = 16_000;
const FRAME = 320;
const HALF = 24;

class Microphone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / RATE;
    // Filtro para que lo agudo no se doble sobre la voz al bajar de ritmo.
    const cut = Math.min(1, RATE / sampleRate) * 0.92;
    this.tap = (d) => {
      const x = d / HALF;
      if (Math.abs(x) >= 1) return 0;
      const wave = d === 0 ? cut : Math.sin(Math.PI * d * cut) / (Math.PI * d);
      return wave * (0.5 + 0.5 * Math.cos(Math.PI * x));
    };
    this.past = new Float32Array(HALF * 2 + 128);
    this.at = HALF;
    this.out = new Float32Array(FRAME);
    this.count = 0;
  }

  process([input]) {
    const channel = input?.[0];
    if (!channel) return true;
    if (this.past.length !== HALF * 2 + channel.length) this.past = new Float32Array(HALF * 2 + channel.length);
    this.past.copyWithin(0, channel.length);
    this.past.set(channel, HALF * 2);
    while (this.at < HALF + channel.length) {
      const base = Math.floor(this.at);
      let sum = 0;
      for (let i = base - HALF + 1; i <= base + HALF; i += 1) sum += (this.past[i] ?? 0) * this.tap(i - this.at);
      this.out[this.count] = sum;
      this.count += 1;
      if (this.count === FRAME) {
        const frame = this.out;
        this.port.postMessage(frame, [frame.buffer]);
        this.out = new Float32Array(FRAME);
        this.count = 0;
      }
      this.at += this.step;
    }
    this.at -= channel.length;
    return true;
  }
}

registerProcessor('microfono', Microphone);
