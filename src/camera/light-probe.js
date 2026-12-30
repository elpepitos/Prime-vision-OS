const SIZE = { w: 16, h: 9 };

/**
 * Cuánta luz hay, con 144 píxeles y de vez en cuando. Decide dos cosas: si merece
 * la pena pedir 60 imágenes por segundo, que obligan a la cámara a exponer la mitad
 * de tiempo, y si hay que avisar de que la mano puede fallar.
 */
export class LightProbe {
  #video;
  #canvas = null;
  #context = null;

  constructor(video) {
    this.#video = video;
  }

  /** @returns {number|null} de 0, negro, a 1, blanco */
  read() {
    if (this.#video.readyState < 2 || !this.#video.videoWidth) return null;
    if (this.#video.refresh) {
      // Se usa el último cuadro y se pide el siguiente.
      this.#video.refresh();
      if (!this.#video.painted) return null;
    }
    if (!this.#canvas) {
      this.#canvas = Object.assign(document.createElement('canvas'), { width: SIZE.w, height: SIZE.h });
      this.#context = this.#canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    }
    this.#context.drawImage(this.#video, 0, 0, SIZE.w, SIZE.h);
    const { data } = this.#context.getImageData(0, 0, SIZE.w, SIZE.h);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    return sum / (SIZE.w * SIZE.h) / 255;
  }
}
