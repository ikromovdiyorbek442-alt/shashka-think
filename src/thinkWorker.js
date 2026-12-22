import { findThinkPlan } from './thinkEngine.js';

self.onmessage = ({ data }) => {
  try {
    const plan = findThinkPlan(data.board, data.color, data.onlyFrom, data.timeLimitMs, data.style);
    self.postMessage({ requestId: data.requestId, plan });
  } catch (error) {
    self.postMessage({ requestId: data.requestId, error: error instanceof Error ? error.message : 'Think xatosi' });
  }
};
