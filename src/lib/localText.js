// Dates, times and numbers in your language. The app writes them the English way ("Dec 21, 2026", "2:05 PM",
// "1,234.50"); this changes them as they reach the screen, so files, imports and what the coach reads stay the same.
const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const D = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TAGS = { zh: 'zh-CN', pt: 'pt-BR' };
export const localeTag = (lang) => TAGS[lang] || lang || 'en';

/** How numbers can be written: [value, example]. 'lang' follows the language. */
export const NUMBER_STYLES = [['lang', 'Same as the language'], ['en', '1,234.50'], ['de', '1.234,50'], ['fr', '1 234,50']];
const SEPARATORS = { en: [',', '.'], de: ['.', ','], fr: ['\u202f', ','] };
function separators(lang, style) {
  if (SEPARATORS[style]) return SEPARATORS[style];
  const p = new Intl.NumberFormat(localeTag(lang)).formatToParts(1234567.5);
  const of = (type) => p.find((x) => x.type === type)?.value;
  return [of('group') ?? ',', of('decimal') ?? '.'];
}

const MON = `(${M.map((m) => (m.length > 3 ? `${m}|${m.slice(0, 3)}` : m)).join('|')})`;
const DAY = `(${D.map((d) => `${d}|${d.slice(0, 3)}`).join('|')})`;
const RANGE = new RegExp(`\\b${MON} (\\d{1,2})\\s?[–-]\\s?(\\d{1,2}), (\\d{4})\\b`, 'g');
const FULL = new RegExp(`\\b(?:${DAY}, )?${MON} (\\d{1,2})(?:, (\\d{4}))?(?![\\d:.])`, 'g');
const MONTH_YEAR = new RegExp(`\\b${MON} (\\d{4})\\b`, 'g');
const ALONE = new RegExp(`^(\\s*)(?:${DAY}|${MON})(,?\\s*)$`);
const CLOCK = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?(?::([0-5]\d))? ?(AM|PM)\b/g;
// A number on its own: not part of a version, a file name, a time or an id.
const NUMBER = /(?<![\w.,/:#])(?<!\w-)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+)(?![\d]|[.,/:]\d)/g;

const monthOf = (s) => M.findIndex((m) => m.slice(0, 3) === s.slice(0, 3));
const dayOf = (s) => D.findIndex((d) => d.slice(0, 3) === s.slice(0, 3));
const longWord = (s) => s.length > 3;

/** A function that rewrites the dates, times and numbers in one text, or null when nothing would change. */
export function makeLocalizer(lang = 'en', style = 'lang') {
  const [group, decimal] = separators(lang, style);
  const numbers = group !== ',' || decimal !== '.';
  const dates = lang !== 'en';
  if (!numbers && !dates) return null;
  const tag = localeTag(lang), made = new Map();
  const fmt = (o) => { const k = JSON.stringify(o); if (!made.has(k)) made.set(k, new Intl.DateTimeFormat(tag, { ...o, timeZone: 'UTC' })); return made.get(k); };
  const at = (y, m, d) => new Date(Date.UTC(y, m, d, 12));
  const date = (_, wd, mon, d, y) => {
    const m = monthOf(mon), month = longWord(mon) ? 'long' : 'short';
    // Without a year the weekday is written by itself, because the year it belongs to isn't known here.
    const day = fmt({ month, day: 'numeric', ...(y ? { year: 'numeric' } : {}) }).format(at(+(y || 2024), m, +d));
    return wd ? `${weekday(wd)}, ${day}` : day;
  };
  const weekday = (s) => fmt({ weekday: longWord(s) ? 'long' : 'short' }).format(at(2024, 8, 1 + dayOf(s))); // 1 September 2024 was a Sunday
  const month = (s) => fmt({ month: longWord(s) ? 'long' : 'short' }).format(at(2024, monthOf(s), 1));
  const clock = (_, h, min, sec, ap) => fmt({ hour: 'numeric', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) })
    .format(new Date(Date.UTC(2024, 0, 1, (+h % 12) + (ap === 'PM' ? 12 : 0), +(min || 0), +(sec || 0))));
  return (text) => {
    let s = String(text);
    if (dates && /[A-Z]/.test(s)) {
      const alone = ALONE.exec(s);
      if (alone) return alone[1] + (alone[2] ? weekday(alone[2]) : month(alone[3])) + alone[4];
      s = s.replace(RANGE, (_, mon, a, b, y) => fmt({ month: longWord(mon) ? 'long' : 'short', day: 'numeric', year: 'numeric' }).formatRange(at(+y, monthOf(mon), +a), at(+y, monthOf(mon), +b)))
        .replace(MONTH_YEAR, (_, mon, y) => fmt({ month: longWord(mon) ? 'long' : 'short', year: 'numeric' }).format(at(+y, monthOf(mon), 1)))
        .replace(FULL, date).replace(CLOCK, clock);
    }
    if (numbers && /\d[.,]\d/.test(s)) s = s.replace(NUMBER, (n) => n.replace(/[.,]/g, (c) => (c === ',' ? group : decimal)));
    return s;
  };
}
