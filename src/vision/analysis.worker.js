import { createAnalyzer } from './frame-analysis.js';

const analyzer = createAnalyzer();

self.onmessage = ({ data }) => {
  if (data.type === 'reset') {
    analyzer.reset();
    return;
  }
  if (data.type !== 'analyze') return;
  try {
    const result = analyzer.analyze(new Uint8ClampedArray(data.buffer), data.width, data.height);
    self.postMessage({ id: data.id, result });
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
