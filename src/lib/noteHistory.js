// Earlier versions of a notebook note. One is kept when you come back to a note after a break, every half hour while
// you write, and before a big deletion. Pictures aren't copied: a version points at the note's own picture, and only
// a picture you took out of the note is stored apart, up to a limit.
import { uid } from './stats.js';

export const MAX_VERSIONS = 30;
const MAX_TEXT = 400e3, MAX_PICS = 3e6;
const BREAK = 10 * 60e3, EVERY = 30 * 60e3, BIG_CUT = 200;
const PICTURE = /data:image\/[^"'\s)]+/g;

export const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function hash(s) {
  let a = 5381, b = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${s.length.toString(36)}`;
}
const pictures = (html) => new Map((String(html || '').match(PICTURE) || []).map((d) => [hash(d), d]));
const pack = (html) => String(html || '').replace(PICTURE, (d) => `note-pic:${hash(d)}`);

const newestFirst = (revs) => [...(revs || [])].sort((a, b) => String(b.at).localeCompare(String(a.at)));
/** The versions of a note, newest first. */
export const versionsOf = (note) => newestFirst(note?.revs);

/** A version's text with its pictures back in. A picture that was over the limit shows as a line of text. */
export function versionBody(note, rev) {
  const have = pictures(note.body);
  return String(rev.body || '').replace(/<img[^>]*?note-pic:([a-z0-9]+)[^>]*>|note-pic:([a-z0-9]+)/g, (all, a, b) => {
    const d = have.get(a || b) || note.pics?.[a || b];
    return d ? all.replace(/note-pic:[a-z0-9]+/, d) : a ? '<em>[picture no longer kept]</em>' : '';
  });
}

function keep(note, at) {
  const body = pack(note.body), last = versionsOf(note)[0];
  if ((!plain(body) && !body.includes('note-pic:')) || (last && last.body === body && last.title === note.title)) return note;
  let room = MAX_TEXT;
  const revs = newestFirst([...(note.revs || []), { id: uid('v'), at, title: note.title, body }]).slice(0, MAX_VERSIONS).filter((r, i) => { room -= r.body.length; return i === 0 || room > 0; });
  return { ...note, revs };
}

/** Pictures only the versions still use, newest version first, within the limit. */
function keepPictures(before, note) {
  if (!note.revs?.length) return note;
  const known = new Map([...Object.entries(note.pics || {}), ...pictures(before.body)]), now = pictures(note.body);
  const pics = {}; let room = MAX_PICS;
  for (const r of versionsOf(note)) for (const [, id] of r.body.matchAll(/note-pic:([a-z0-9]+)/g)) {
    const d = known.get(id);
    if (!d || pics[id] || now.has(id) || d.length > room) continue;
    pics[id] = d; room -= d.length;
  }
  const { pics: _old, ...rest } = note;
  return Object.keys(pics).length ? { ...rest, pics } : rest;
}

/** A note after an edit, with the text from before it kept when it's worth going back to. */
export function editNote(note, patch, now = Date.now()) {
  const last = versionsOf(note)[0], touched = Date.parse(note.updatedAt) || 0;
  const cut = patch.body !== undefined && plain(note.body).length - plain(patch.body).length > BIG_CUT;
  const count = (html) => String(html || '').split('data:image/').length;
  const lost = patch.body !== undefined && count(patch.body) < count(note.body);
  const due = now - touched > BREAK || (last && now - Date.parse(last.at) > EVERY) || (!last && now - (Date.parse(note.createdAt) || now) > EVERY);
  const base = cut || lost || due ? keep(note, new Date(cut || lost ? now : touched || now).toISOString()) : note;
  const next = { ...base, ...patch, updatedAt: new Date(now).toISOString() };
  return base !== note || lost ? keepPictures(note, next) : next; // pictures are big: only look at them when it matters
}

/** Go back to a version. What the note says now is kept as a version first. */
export function restoreVersion(note, revId, now = Date.now()) {
  const rev = (note.revs || []).find((r) => r.id === revId);
  if (!rev) return note;
  const body = versionBody(note, rev), kept = keep(note, new Date(now).toISOString());
  return keepPictures(note, { ...kept, title: rev.title, body, updatedAt: new Date(now).toISOString() });
}
