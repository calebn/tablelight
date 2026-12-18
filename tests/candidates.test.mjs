import test from 'node:test'
import assert from 'node:assert/strict'
import {candidate,selection} from '../extension/candidates.mjs'
test('group variants by namespace and ID, strip query, request max only',()=>{
 const prefix='https://files.d20.io/images/123/a_B-1/'
 const url=prefix+'med.webp?temporary=1'
 assert.equal(candidate(url).url,prefix+'max.webp')
 assert.deepEqual([...selection(url+', images-123 marketplace-123')],['images-123','marketplace-123'])
 for(const other of ['thumb.webp','med.svg','med.webp/extra']) assert.equal(candidate(prefix+other),undefined)
 assert.equal(candidate(url.replace('io/','io.example/')),undefined)
 assert.throws(()=>selection('123'))
})
