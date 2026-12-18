import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, access} from 'node:fs/promises'

test('manifest and capture page reference packaged files and scoped permissions',async()=>{
  const root=new URL('../extension/',import.meta.url)
  const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'))
  assert.equal(manifest.manifest_version,3)
  assert.deepEqual(manifest.permissions.toSorted(),['activeTab','scripting','tabCapture'])
  assert.deepEqual(manifest.host_permissions,['https://files.d20.io/*'])
  await access(new URL(manifest.background.service_worker,root))
  assert.deepEqual(manifest.action.default_icon,manifest.icons)
  for(const size of [16,32,48,128]){
    const png=await readFile(new URL(manifest.icons[size],root))
    assert.equal(png.readUInt32BE(16),size)
    assert.equal(png.readUInt32BE(20),size)
  }
  const html=await readFile(new URL('capture.html',root),'utf8')
  for(const [,file] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    await access(new URL(file,root))
  }
})
