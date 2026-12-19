function checkedName(name) {
  if (typeof name !== 'string' || !/^[\w.-]+$/.test(name) || name==='.' || name==='..') throw new TypeError('Invalid file name')
  return name
}

function notFound(name) {
  return new DOMException('File not found: '+name,'NotFoundError')
}

function waitForDownload(downloads,id) {
  return new Promise((resolve,reject)=>{
    function finish(state,error) {
      if (state==='complete') {
        downloads.onChanged.removeListener(changed)
        resolve()
      } else if (state==='interrupted') {
        downloads.onChanged.removeListener(changed)
        reject(new Error('Download interrupted: '+(error||'unknown error')))
      }
    }
    function changed(delta) {
      if (delta.id===id) finish(delta.state?.current,delta.error?.current)
    }
    downloads.onChanged.addListener(changed)
    downloads.search({id}).then(items=>{
      const item=items[0]
      if (item) finish(item.state,item.error)
      else throw Error('Download not found')
    }).catch(error=>{
      downloads.onChanged.removeListener(changed)
      reject(error)
    })
  })
}

async function downloadFile(downloads,path,blob) {
  const url=URL.createObjectURL(blob)
  try {
    const id=await downloads.download({url,filename:path,saveAs:false,conflictAction:'overwrite'})
    await waitForDownload(downloads,id)
    return id
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function digest(blob) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),byte=>byte.toString(16).padStart(2,'0')).join('')
}

function directory(downloads,path) {
  const files=new Map(), folders=new Map(), activeLogs=new Map()
  return {
    name:path.split('/').at(-1),path,
    async getDirectoryHandle(name,{create=false}={}) {
      checkedName(name)
      if (!folders.has(name)) {
        if (!create) throw notFound(name)
        folders.set(name,directory(downloads,path+'/'+name))
      }
      return folders.get(name)
    },
    async getFileHandle(name,{create=false}={}) {
      checkedName(name)
      if (!create && !files.has(name)) throw notFound(name)
      return {
        async getFile() {
          const file=files.get(name)
          if (!file) throw notFound(name)
          if (file.blob) return file.blob
          const [item]=await downloads.search({id:file.id})
          if (!item || item.exists===false || item.state!=='complete') throw notFound(name)
          return {size:file.size,sha256:file.sha256}
        },
        async createWritable({keepExistingData=false}={}) {
          const prior=files.get(name)
          if (keepExistingData && prior && !prior.blob) throw new Error('Cannot append to this file')
          let blob=keepExistingData && prior ? prior.blob : new Blob()
          let position=0
          return {
            async seek(offset) {
              if (offset!==blob.size) throw new Error('Only appending is supported')
              position=offset
            },
            async write(data) {
              blob=new Blob([blob.slice(0,position),data])
              position=blob.size
            },
            async close() {
              const retained=/\.jsonl?$/.test(name)
              const sha256=/^[a-f0-9]{64}\./.test(name)?await digest(blob):undefined
              const id=await downloadFile(downloads,path+'/'+name,blob)
              const log=/^(.*?)(?:-\d{6})?\.jsonl$/.exec(name)
              if (log) {
                const previous=activeLogs.get(log[1])
                if (previous && previous!==name) files.delete(previous)
                activeLogs.set(log[1],name)
              }
              if (retained || sha256) files.set(name,{id,size:blob.size,sha256,blob:retained?blob:undefined})
              blob=null
            },
            async abort() { blob=null }
          }
        }
      }
    }
  }
}

export async function firefoxDirectory() {
  return directory(browser.downloads,'Tablelight/'+crypto.randomUUID())
}
