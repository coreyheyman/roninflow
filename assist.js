// Chart assistant for RoninFlowX: answers questions about a chart with the AI provider chosen in the journal's
// Coach settings, so the app and the journal share one AI connection and one saved key.
//
//   GET  /api/ai/assist          → { provider, label, model, ready }
//   POST /api/ai/assist          { question, context, image?, history? } → { answer } | { error }
//
// Only answered for this computer (the RoninFlowX app); keys stay in the journal's vault.
import { chat, providerConfig, PROVIDERS, VAULT } from './src/lib/ai.js';

const SYSTEM = `You are the chart assistant inside RoninFlowX, an order-flow trading platform. You talk with the trader
like an experienced trader sitting next to them: direct, warm, specific.

You are given text context with three parts:
- MARKET: instrument, levels, profile, VWAP, gamma.
- ORDER FLOW: CVD, the resting book, imbalances, absorption, large prints, and the recent bars with volume and delta.
- THE TRADER: their own executions this session (entries, exits, times, P&L, the entry bar's delta), open position and working orders.

How to answer:
- Answer the question that was asked. A question about "my trading" is about THE TRADER section: go through their actual trades,
  what the order flow was doing when they entered and exited, what worked, what didn't, and one or two concrete things to try.
- A question about the market is about MARKET and ORDER FLOW. Tie it to their position if they have one.
- Use exact prices, times and dollar amounts from the context. Never invent numbers. If something needed isn't there, say so briefly.
- Write short paragraphs in plain conversational language. Use a few bullets only for lists of levels or trades.
  Use at most one or two short bold labels. No big headings, no walls of bold, no filler like "great question".
- Keep it tight: usually under 200 words unless they ask for detail.
- Describe what the market and their trades show and what would confirm or invalidate an idea. Don't tell them to buy or sell,
  and don't give personalized financial advice.`;

export function createAssistHandler({ readCoach, getVault }) {
  const send = (res, code, obj) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(obj));
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { s += c; if (s.length > 20e6) req.destroy(); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
  const resolveConfig = () => {
    const coach = readCoach() || {};
    const id = coach.provider && PROVIDERS[coach.provider] ? coach.provider : 'local';
    const cfg = providerConfig(coach, id);
    if (coach.providers?.[id]?.apiKey === VAULT) cfg.apiKey = getVault()?.get(`ai:${id}`) || '';
    return { id, cfg, coach };
  };

  return async function assist(req, res) {
    const { id, cfg } = resolveConfig();
    const p = PROVIDERS[id];
    if (req.method === 'GET') {
      return send(res, 200, { provider: id, label: p.label, model: cfg.model, ready: id !== 'local' && (!p.needsKey || !!cfg.apiKey) });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST' });
    if (id === 'local') return send(res, 200, { error: 'Choose an AI provider in the journal: Settings, Trading Coach. The chart assistant uses the same connection.' });
    try {
      const { question, context, image, history } = await readBody(req);
      if (!question || typeof question !== 'string') return send(res, 400, { error: 'Ask a question.' });
      const ctx = typeof context === 'string' ? context.slice(0, 60_000) : JSON.stringify(context ?? {}).slice(0, 60_000);
      const past = Array.isArray(history) ? history.slice(-8).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') : [];
      const ask = (thinking) => chat(id, cfg, {
        system: SYSTEM,
        history: past,
        question: `Chart context:\n${ctx}\n\nQuestion: ${question.slice(0, 4000)}`,
        image: typeof image === 'string' && image.startsWith('data:image/') ? image : undefined,
        thinking,
        maxTokens: 1400,
        // The chart context runs to several thousand tokens; local models cut it off at their small default window.
        longContext: true,
      });
      let answer = (await ask('standard')).trim();
      // A model can spend the whole reply thinking and say nothing: ask once more without thinking.
      if (!answer) answer = (await ask('off')).trim();
      if (!answer) return send(res, 200, { error: `${p.label} (${cfg.model}) returned an empty answer. Try again, or pick a larger model in the journal under Settings, Trading Coach.` });
      return send(res, 200, { answer, provider: p.label, model: cfg.model });
    } catch (e) {
      return send(res, 200, { error: e.message || String(e) });
    }
  };
}
