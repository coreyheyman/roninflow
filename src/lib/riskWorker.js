import { simulateRisk } from './riskScenarios.js';

self.onmessage = ({data}) => {
  try {
    self.postMessage({result:simulateRisk(data.trades,data.config,data.plan)});
  } catch (error) {
    self.postMessage({error:error.message});
  }
};
