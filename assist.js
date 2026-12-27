// Chart assistant for RoninFlowX: answers questions about a chart with the AI provider chosen in the journal's
// Coach settings, so the app and the journal share one AI connection and one saved key.
//
//   GET  /api/ai/assist          → { provider, label, model, ready }
//   POST /api/ai/assist          { question, context, image?, history?, preview? } → { answer, past, cut } | { error }
//                                preview: nothing is sent; the exact text comes back instead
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
- When you talk about one of their trades, name it by its number and entry time ("trade 2, in at 09:32") so they can check it.
- WHAT THIS COVERS says which bars and trades you were given and what was left out. If the question reaches beyond that (an earlier day, older trades,
  another market), say plainly which part you don't have and what you do have. Never fill the gap with a guess.
- You can't place, change or cancel orders. If asked to, say so.
- Use exact prices, times and dollar amounts from the context. Never invent numbers. If something needed isn't there, say so briefly.
- Write short paragraphs in plain conversational language. Use a few bullets only for lists of levels or trades.
  Use at most one or two short bold labels. No big headings, no walls of bold, no filler like "great question".
- Keep it tight: usually under 200 words unless they ask for detail.
- Describe what the market and their trades show and what would confirm or invalidate an idea. Don't tell them to buy or sell,
  and don't give personalized financial advice.`;

const LIMIT = { context: 60_000, question: 4000, history: 8 };
/** Exactly what goes to the provider, and how much had to be cut to fit. */
export function compose({ question, context, history }) {
  const raw = typeof context === 'string' ? context : JSON.stringify(context ?? {});
  const all = (Array.isArray(history) ? history : []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').map(({ role, content }) => ({ role, content }));
  const cut = { context: Math.max(0, raw.length - LIMIT.context), question: Math.max(0, question.length - LIMIT.question), history: Math.max(0, all.length - LIMIT.history) };
  const ctx = cut.context ? `${raw.slice(0, LIMIT.context)}\n\n[The rest of this text, ${cut.context} characters, was cut because it was too long. Say so if it matters for the answer.]` : raw;
  return { system: SYSTEM, history: all.slice(-LIMIT.history), context: ctx, question: question.slice(0, LIMIT.question), cut };
}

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
      const { question, context, image, history, preview } = await readBody(req);
      if (!question || typeof question !== 'string') return send(res, 400, { error: 'Ask a question.' });
      const out = compose({ question, context, history });
      if (preview) return send(res, 200, { ...out, provider: p.label, model: cfg.model });
      const ask = (thinking) => chat(id, cfg, {
        system: out.system,
        history: out.history,
        question: `Chart context:\n${out.context}\n\nQuestion: ${out.question}`,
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
      return send(res, 200, { answer, provider: p.label, model: cfg.model, past: out.history.length, cut: out.cut });
    } catch (e) {
      return send(res, 200, { error: e.message || String(e) });
    }
  };
}
