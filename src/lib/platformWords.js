// What the journal calls the trader's platform on screen: the one they really use, never a fixed name.
import { platformName } from './connectors.js';

/** Platforms whose Journal Sync can hold an account to its risk rules. */
export const ENFORCERS = ['RoninFlowX', 'ATAS'];

/** @param {string|null} id the main connection (primaryConnection), @param {boolean} insideRfx running inside RoninFlowX */
export function platformWords(id, insideRfx = false) {
  const own = insideRfx ? 'roninflowx' : id && id !== 'webhook' ? id : null;
  const name = own ? platformName(own) : null;
  return { id: own, known: !!name, name: name || 'your platform', Name: name || 'Your platform', isAtas: own === 'atas' };
}

/**
 * Which platforms the risk rules page talks about: the ones reporting now, else the trader's own if it can enforce rules.
 * `names` is empty when their platform can't.
 */
export function enforcersFor(status, words, fresh = !!status) {
  const said = status ? (status.platforms?.length ? status.platforms : [status.platform || 'ATAS']) : [];
  if (said.length && (fresh || !words.known)) return [...new Set(said)];
  return ENFORCERS.includes(words.name) ? [words.name] : [];
}
