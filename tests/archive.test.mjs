import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { saveAsset } from '../extension/archive.mjs';

globalThis.crypto ??= webcrypto;
globalThis.createImageBitmap = async () => ({ width: 4, height: 3, close() {} });
const asset = { id: 'images-123', url: 'https://files.d20.io/images/123/opaque/max.png', variant: 'max', seenAt: '2026-12-17T00:00:00Z' };
function directory() {
  const files = new Map();
  return { files, async getFileHandle(name, options) {
    if (!files.has(name) && !options?.create) throw Object.assign(new Error(), { name: 'NotFoundError' });
    return { async getFile() { return new Blob([files.get(name)]); }, async createWritable() { return { async write(data) { this.data = data; }, async close() { files.set(name, this.data); }, async abort() {} }; } };
  } };
}
test('saves, verifies repeats, and rejects invalid URLs', async () => {
  const dir = directory();
  globalThis.fetch = async (url, options) => { assert.equal(options.credentials,'omit'); assert.equal(options.redirect,'error'); assert.ok(options.signal); return new Response('image'); };
  assert.deepEqual(await saveAsset(dir, asset), { status: 'saved', width: 4, height: 3 });
  assert.equal((await saveAsset(dir, asset)).status, 'duplicate');
  const manifest = JSON.parse(dir.files.get('assets.json'));
  assert.ok(!JSON.stringify(manifest).includes('https:'));
  dir.files.set(manifest.assets[0].filename, 'changed');
  await assert.rejects(saveAsset(dir, asset));
  await assert.rejects(saveAsset(dir, { ...asset, url: asset.url + '?x=1' }), TypeError);
});

test('saves the requested animated variant if max fails and deduplicates original bytes',async()=>{
  const dir=directory()
  const payload=new Uint8Array(50)
  payload.set([86,80,56,88],12)
  payload[20]=2
  const calls=[]
  globalThis.fetch=async url=>{
    calls.push(url)
    return url.endsWith('max.webp') ? new Response(null,{status:404}) : new Response(payload)
  }
  const item={...asset,variant:'med',url:asset.url.replace('.png','.webp')}
  await saveAsset(dir,item)
  assert.equal((await saveAsset(dir,item)).status,'duplicate')
  const data=JSON.parse(dir.files.get('assets.json'))
  assert.equal(data.assets.length,1)
  const [entry]=data.assets
  assert.equal(entry.animated,true)
  assert.equal(entry.savedVariant,'med')
  assert.equal(calls[1],item.url.replace('max.','med.'))
  assert.deepEqual(new Uint8Array(dir.files.get(entry.filename)),payload)
})
