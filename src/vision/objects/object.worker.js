import { createObjectEngine } from './object-engine.js';

let engine = null;

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      engine = await createObjectEngine(data);
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'failed', message: error?.message ?? String(error) });
    }
    return;
  }
  if (data.type !== 'look') return;
  try {
    self.postMessage({ type: 'seen', id: data.id, found: data.frames.map((frame) => engine.detect(frame)) });
  } catch (error) {
    self.postMessage({ type: 'seen', id: data.id, error: error?.message ?? String(error) });
  } finally {
    for (const frame of data.frames) frame.close();
  }
};
