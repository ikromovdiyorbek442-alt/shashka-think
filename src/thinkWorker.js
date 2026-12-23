import { findThinkPlan, reviewRecordedGame } from './thinkEngine.js';

self.onmessage = ({ data }) => {
  try {
    if (data.type === 'review') {
      const review = reviewRecordedGame(data.records, data.thinkSide, data.style);
      self.postMessage({ requestId: data.requestId, review });
      return;
    }
    const plan = findThinkPlan(data.board, data.color, data.onlyFrom, data.timeLimitMs, data.style);
    self.postMessage({ requestId: data.requestId, plan });
  } catch (error) {
    self.postMessage({ requestId: data.requestId, error: error instanceof Error ? error.message : 'Think xatosi' });
  }
};
