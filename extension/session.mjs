export async function writeFile(folder,name,data,append=false) {
  const handle = await folder.getFileHandle(name,{create:true})
  const file = await handle.createWritable({keepExistingData:append})
  try {
    if (append) await file.seek((await handle.getFile()).size)
    await file.write(data)
    await file.close()
  } catch (error) {
    await file.abort().catch(()=>{})
    throw error
  }
}

// File System Access copies the existing file on each append. Bound the copy per write.
function log(folder,base) {
  let part=0, rows=0
  return async entries=>{
    const name=part ? base+'-'+String(part).padStart(6,'0')+'.jsonl' : base+'.jsonl'
    await writeFile(folder,name,entries.map(row=>JSON.stringify(row)+'\n').join(''),rows>0)
    rows+=entries.length
    if (rows>=256) { rows=0; part++ }
  }
}

export async function createSession(parent) {
  const started = new Date().toISOString()
  const folder = await parent.getDirectoryHandle('Tablelight-'+started.replace(/[:.]/g,'-'),{create:true})
  const frames = await folder.getDirectoryHandle('frames',{create:true})
  const metadata = {version:1,started,ended:null,gaps:[]}
  const persist = () => writeFile(folder,'session.json',JSON.stringify(metadata,null,2))
  await persist()
  await writeFile(folder,'chat.jsonl','')
  await writeFile(folder,'effects.jsonl','')
  await writeFile(folder,'timeline.jsonl','')
  await writeFile(folder,'assets.json',JSON.stringify({version:1,assets:[]}))
  const counts = {frames:0,messages:0,bytes:0}
  const timeline=log(folder,'timeline'),chat=log(folder,'chat')
  const effects=log(folder,'effects')
  const seen = new Set()
  let lastFrame
  let writes = Promise.resolve()
  function enqueue(task) {
    const result = writes.then(task)
    writes = result.catch(()=>{})
    return result
  }
  return {
    folder,started,counts,metadata,
    frame(entry,image) {
      return enqueue(async()=>{
        if (image) {
          const blob = await image
          if (!blob) throw Error('Unsafe crop or encoding failure')
          const name = entry.ms+'.webp'
          await writeFile(frames,name,blob)
          lastFrame = 'frames/'+name
          counts.frames++
          counts.bytes+=blob.size
        }
        await timeline([{...entry,frame:lastFrame||null}])
      })
    },
    chat(messages) {
      return enqueue(async()=>{
        const fresh = messages.filter(row=>!seen.has(row.id))
        if (!fresh.length) return
        await chat(fresh)
        for (const row of fresh) seen.add(row.id)
        counts.messages = seen.size
      })
    },
    effects(rows) {
      return enqueue(()=>effects(rows))
    },
    gap(reason) {
      const last=metadata.gaps.at(-1)
      if (last?.reason===reason) {
        last.repeats=(last.repeats||0)+1
        last.lastAt=new Date().toISOString()
      } else metadata.gaps.push({at:new Date().toISOString(),reason})
      return enqueue(persist)
    },
    close(ended) {
      return enqueue(async()=>{
        metadata.ended = ended
        await persist()
      })
    }
  }
}
