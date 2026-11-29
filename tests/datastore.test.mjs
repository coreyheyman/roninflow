import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { createDataHandler } from '../local-api.js';

const PNG = 'data:image/png;base64,' + Buffer.from('fake-png-bytes-' + 'x'.repeat(5000)).toString('base64');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-data-'));
const filler = Array.from({ length: 60 }, (_, i) => ({ id: `f${i}`, symbol: 'MNQ', notes: 'a normal trade with a few notes' }));
const state = (shots) => ({ trades: [{ id: 't1', screenshots: shots }, { id: 't2', screenshots: [PNG] }, ...filler], accounts: [], settings: {} });

function call(h, method, url, { body, headers = {} } = {}) {
  return new Promise((resolve) => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, { method, url, headers });
    const chunks = []; const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, writeHead(c, h) { this.statusCode = c; for (const [k, v] of Object.entries(h || {})) this.setHeader(k, v); },
      end(b) { if (b) chunks.push(Buffer.from(b)); resolve({ status: this.statusCode, headers: this.headers, buf: Buffer.concat(chunks) }); } };
    h(req, res, null, { loopback: true });
  });
}
const json = (r) => JSON.parse((r.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(r.buf) : r.buf).toString());

test('screenshots already inside the journal file move out to data/images on start, as links', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'journal.json'), JSON.stringify({ version: 7, state: state([PNG, { src: PNG, orig: PNG, annot: { shapes: [1] } }]) }));
  const h = createDataHandler(dir);
  const r = json(await call(h, 'GET', '/api/data/state'));
  assert.equal(r.version, 8, 'a new version, so open windows reload');
  const [a, b] = r.state.trades[0].screenshots;
  assert.match(a, /^\/api\/data\/images\/img_s[0-9a-f]{24}$/);
  assert.equal(b.src, a, 'the same picture → the same file');
  assert.equal(b.orig, a);
  assert.deepEqual(b.annot, { shapes: [1] });
  assert.equal(r.state.trades[1].screenshots[0], a, 'copies on other accounts share it');
  assert.equal(fs.readdirSync(path.join(dir, 'images')).length, 1);
  assert.ok(!fs.readFileSync(path.join(dir, 'journal.json'), 'utf8').includes('data:image/'));
  const head = await call(h, 'HEAD', a);
  assert.equal(head.status, 200, 'served from data/images');
});

test('a save with a new inline screenshot stores the file and tells the app to reload; downloads are gzipped when asked', async () => {
  const dir = tmp();
  const h = createDataHandler(dir);
  const put = json(await call(h, 'PUT', '/api/data/state', { body: { state: state([PNG]), baseVersion: 0 } }));
  assert.equal(put.rewritten, true);
  const plain = await call(h, 'GET', '/api/data/state');
  const zipped = await call(h, 'GET', '/api/data/state', { headers: { 'accept-encoding': 'gzip, deflate, br' } });
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  assert.deepEqual(json(zipped), json(plain));
  assert.ok(!plain.buf.toString().includes('data:image/'));
  const again = json(await call(h, 'PUT', '/api/data/state', { body: { state: json(plain).state, baseVersion: put.version } }));
  assert.equal(again.rewritten, undefined, 'nothing to move the second time');
});
