const pattern = /^https:\/\/files\.d20\.io\/(images|marketplace)\/(\d+)\/([A-Za-z0-9_-]+)\/max\.(jpg|jpeg|png|webp|gif)$/;

async function read(directory, name) {
  try { return await (await directory.getFileHandle(name)).getFile(); }
  catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
}

async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}

async function write(directory, name, data) {
  const handle = await directory.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try { await stream.write(data); await stream.close(); }
  catch (error) { await stream.abort(); throw error; }
}

export async function saveAsset(directory, asset) {
  const match = typeof asset?.url === 'string' && pattern.exec(asset.url);
  if (!match || asset.id !== `${match[1]}-${match[2]}` || !['med', 'max'].includes(asset.variant) || typeof asset.seenAt !== 'string' || !Number.isFinite(Date.parse(asset.seenAt))) throw new TypeError('Invalid asset');
  const manifestFile = await read(directory, 'assets.json');
  let manifest = { version: 1, assets: [] };
  if (manifestFile) {
    manifest = JSON.parse(await manifestFile.text());
    if (manifest.version !== 1 || !Array.isArray(manifest.assets) || manifest.assets.some(a => !a || !/^[a-f0-9]{64}$/.test(a.sha256) || !/^[a-f0-9]{64}\.(jpg|jpeg|png|webp|gif)$/.test(a.filename) || !/^(images|marketplace)-\d+$/.test(a.id))) throw new Error('Invalid asset manifest');
  }
  const response = await fetch(asset.url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Image request failed: ${response.status}`);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  bitmap.close();
  const bytes = await blob.arrayBuffer();
  const sha256 = await digest(bytes);
  const existing = manifest.assets.find(a => a.id === asset.id && a.sha256 === sha256);
  if (existing) {
    const file = await read(directory, existing.filename);
    if (file && await digest(await file.arrayBuffer()) === sha256) return { status: 'duplicate', width, height };
  }
  let filename = `${sha256}.${match[4]}`;
  const file = await read(directory, filename);
  if (file && await digest(await file.arrayBuffer()) !== sha256) throw new Error('Asset filename already occupied');
  if (!file) await write(directory, filename, bytes);
  manifest.assets = manifest.assets.filter(a => !(a.id === asset.id && a.sha256 === sha256));
  manifest.assets.push({ id: asset.id, sha256, filename, observedVariant: asset.variant, savedVariant: 'max', seenAt: asset.seenAt, width, height });
  await write(directory, 'assets.json', JSON.stringify(manifest, null, 2) + '\n');
  return { status: 'saved', width, height };
}
