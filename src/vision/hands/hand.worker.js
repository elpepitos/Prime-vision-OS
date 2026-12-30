import { createHandEngine } from './hand-engine.js';

let engine = null;

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      engine = await createHandEngine(data);
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'failed', message: error?.message ?? String(error) });
    }
    return;
  }
  if (data.type !== 'detect') return;
  try {
    await engine.setHands(data.count);
    const began = performance.now();
    const hands = engine.detect(data.frame, data.time);
    self.postMessage({ type: 'hands', id: data.id, hands, ms: performance.now() - began });
  } catch (error) {
    self.postMessage({ type: 'hands', id: data.id, error: error?.message ?? String(error) });
  } finally {
    data.frame.close();
  }
};
