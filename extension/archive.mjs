import {describeMedia} from './effects.mjs'
const pattern = /^https:\/\/files\.d20\.io\/(images|marketplace)\/(\d+)\/([A-Za-z0-9_-]+)\/(max|original)\.(jpg|jpeg|png|webp|gif|webm|mp4|apng)$/;

async function read(directory, name) {
  try { return await (await directory.getFileHandle(name)).getFile(); }
  catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
}

async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}

async function fileDigest(file) {
  return file.sha256 ?? digest(await file.arrayBuffer())
}

async function write(directory, name, data) {
  const handle = await directory.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try { await stream.write(data); await stream.close(); }
  catch (error) { await stream.abort(); throw error; }
}

export async function saveAsset(directory, asset, register) {
  const match = typeof asset?.url === 'string' && pattern.exec(asset.url);
  if (!match || asset.id !== `${match[1]}-${match[2]}` || !['med', 'max', 'original'].includes(asset.variant) || typeof asset.seenAt !== 'string' || !Number.isFinite(Date.parse(asset.seenAt))) throw new TypeError('Invalid asset');
  const manifestFile = await read(directory, 'assets.json');
  let manifest = { version: 1, assets: [] };
  if (manifestFile) {
    manifest = JSON.parse(await manifestFile.text());
    if (manifest.version !== 1 || !Array.isArray(manifest.assets) || manifest.assets.some(a => !a || !/^[a-f0-9]{64}$/.test(a.sha256) || !/^[a-f0-9]{64}\.(jpg|jpeg|png|webp|gif|webm|mp4|apng)$/.test(a.filename) || !/^(images|marketplace)-\d+$/.test(a.id))) throw new Error('Invalid asset manifest');
  }
  const request = url => fetch(url, {credentials:'omit', redirect:'error', signal:AbortSignal.timeout(30000)});
  let savedVariant = match[4];
  let response = await request(asset.url);
  if (!response.ok && asset.variant==='med' && savedVariant==='max') {
    savedVariant='med';
    response = await request(asset.url.replace('/max.', '/med.'));
  }
  if (!response.ok) throw new Error('Asset request failed: '+response.status);
  const blob = await response.blob();
  const {width,height,animated,templates} = await describeMedia(blob, match[5], !!register);
  const bytes = await blob.arrayBuffer();
  const sha256 = await digest(bytes);
  const existing = manifest.assets.find(a => a.id === asset.id && a.sha256 === sha256);
  if (existing) {
    const file = await read(directory, existing.filename);
    if (file && await fileDigest(file) === sha256) {
      if (animated) register?.(existing,templates);
      return { status: 'duplicate', width, height };
    }
  }
  let filename = `${sha256}.${match[5]}`;
  const file = await read(directory, filename);
  if (file && await fileDigest(file) !== sha256) throw new Error('Asset filename already occupied');
  if (!file) await write(directory, filename, bytes);
  manifest.assets = manifest.assets.filter(a => !(a.id === asset.id && a.sha256 === sha256));
  const entry = {id:asset.id,sha256,filename,observedVariant:asset.variant,savedVariant,seenAt:asset.seenAt,width,height,animated};
  manifest.assets.push(entry);
  await write(directory, 'assets.json', JSON.stringify(manifest, null, 2) + '\n');
  if (animated) register?.(entry,templates);
  return { status: 'saved', width, height };
}
