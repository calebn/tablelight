const side = 9

function thumbnail(source) {
  if (source.videoWidth) {
    const size = side * 8
    const canvas = new OffscreenCanvas(size,size)
    const context = canvas.getContext('2d')
    context.drawImage(source,0,0,size,size)
    const pixels = context.getImageData(0,0,size,size).data
    const sums = new Uint16Array(side*side*4)
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const cell = ((y>>3)*side+(x>>3))*4
      for (let channel=0;channel<4;channel++) sums[cell+channel]+=pixels[(y*size+x)*4+channel]
    }
    return Uint8ClampedArray.from(sums,value=>value/64)
  }
  const tile = new OffscreenCanvas(side,side)
  const ctx = tile.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source,0,0,side,side)
  return ctx.getImageData(0,0,side,side).data
}

async function clip(blob, sample) {
  const el = document.createElement('video')
  const url = URL.createObjectURL(blob)
  const wait = event => new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>done(Error('Media timed out')),8000)
    function done(error) {
      clearTimeout(timer)
      el['on'+event] = el.onerror = null
      if (error) reject(error)
      else resolve()
    }
    el['on'+event] = ()=>done()
    el.onerror = ()=>done(Error('Unreadable animation'))
  })
  try {
    el.muted = true
    el.preload = 'auto'
    const loaded = wait('loadeddata')
    el.src = url
    await loaded
    if (!el.videoWidth) throw Error('No visual track')
    const templates = []
    if (sample) {
      templates.push(thumbnail(el))
      if (Number.isFinite(el.duration) && el.duration>0) {
        for (const fraction of [0.33,0.66]) {
          const ready = wait('seeked')
          el.currentTime = el.duration*fraction
          try { await ready } catch { break }
          templates.push(thumbnail(el))
        }
      }
    }
    return {width:el.videoWidth,height:el.videoHeight,animated:true,templates}
  } finally {
    el.removeAttribute('src')
    el.load()
    URL.revokeObjectURL(url)
  }
}

export async function describeMedia(blob,ext,sample) {
  if (ext==='webm'||ext==='mp4') return clip(blob,sample)
  const bitmap = await createImageBitmap(blob)
  const {width,height} = bitmap
  const templates = []
  let animated = false
  try {
    if (['gif','webp','png','apng'].includes(ext)) {
      const header = new Uint8Array(await blob.slice(0,65536).arrayBuffer())
      animated = ext==='gif' || ext==='apng' ||
        (ext==='webp' && header[12]===86 && (header[20]&2)!==0) ||
        (ext==='png' && new TextDecoder('latin1').decode(header).split('IDAT')[0].includes('acTL'))
      if (animated && globalThis.ImageDecoder) {
        let decoder
        try {
          decoder = new ImageDecoder({type:'image/'+(ext==='apng'?'png':ext),data:await blob.arrayBuffer(),preferAnimation:true})
          await decoder.tracks.ready
          const track = decoder.tracks.selectedTrack
          if (ext==='gif') animated=track.animated || track.frameCount>1
          if (animated && sample) {
            for (const frameIndex of new Set([0,Math.floor(track.frameCount/3),Math.floor(2*track.frameCount/3)])) {
              const {image} = await decoder.decode({frameIndex})
              try { templates.push(thumbnail(image)) } finally { image.close() }
            }
          }
        } catch { /* Chrome may display a format without supporting ImageDecoder for it. */ }
        finally { decoder?.close() }
      }
      if (animated && sample && !templates.length) templates.push(thumbnail(bitmap))
    }
    return {width,height,animated,templates}
  } finally { bitmap.close() }
}

export function signature(tile) {
  const points = []
  for (let i=0;i<tile.length;i+=4) {
    if (tile[i+3]<220) continue
    const n=i/4
    points.push({x:n%side-4,y:Math.floor(n/side)-4,r:tile[i],g:tile[i+1],b:tile[i+2]})
  }
  if (points.length<12) return
  const distance = (a,b)=>Math.abs(a.r-b.r)+Math.abs(a.g-b.g)+Math.abs(a.b-b.b)
  const mean = {}
  for (const channel of ['r','g','b']) mean[channel]=points.reduce((sum,p)=>sum+p[channel],0)/points.length
  points.sort((a,b)=>distance(b,mean)-distance(a,mean))
  const first = points.shift()
  points.sort((a,b)=>distance(b,first)-distance(a,first))
  if (distance(points[0],first)<150) return
  return [first,...points]
}

function prepare(frame) {
  const {pixels,width,height}=frame
  const stride=(width+1)*3
  const sums=new Int32Array(stride*(height+1))
  for(let y=0;y<height;y++) {
    let r=0,g=0,b=0
    for(let x=0;x<width;x++) {
      const i=(y*width+x)*4, j=(y+1)*stride+(x+1)*3
      sums[j]=sums[j-stride]+(r+=pixels[i])
      sums[j+1]=sums[j-stride+1]+(g+=pixels[i+1])
      sums[j+2]=sums[j-stride+2]+(b+=pixels[i+2])
    }
  }
  return {sums,stride}
}

export function locate(points,aspect,frame) {
  const {width,height,crop}=frame
  const {sums,stride}=frame.integral??=prepare(frame)
  const hits=[]
  for(let w=side;w<=width;w*=1.1) {
    const h=w/aspect
    if(h>height) break
    if(h<side) continue
    const offsets=points.map(p=>{
      const x=Math.round((p.x+4)*w/side), y=Math.round((p.y+4)*h/side)
      const right=Math.round((p.x+5)*w/side), bottom=Math.round((p.y+5)*h/side)
      return {tl:y*stride+x*3,tr:y*stride+right*3,bl:bottom*stride+x*3,br:bottom*stride+right*3,
        area:(right-x)*(bottom-y),r:p.r,g:p.g,b:p.b}
    })
    const dx=Math.max(1,Math.floor(w/22)), dy=Math.max(1,Math.floor(h/22))
    for(let y=0;y<=height-Math.round(h);y+=dy) {
      for(let x=0;x<=width-Math.round(w);x+=dx) {
        let total=0
        const base=y*stride+x*3
        for(let k=0;k<offsets.length;k++) {
          const p=offsets[k]
          const a=base+p.tl,b=base+p.tr,c=base+p.bl,d=base+p.br
          const diff=Math.abs((sums[d]-sums[b]-sums[c]+sums[a])/p.area-p.r)+
            Math.abs((sums[d+1]-sums[b+1]-sums[c+1]+sums[a+1])/p.area-p.g)+
            Math.abs((sums[d+2]-sums[b+2]-sums[c+2]+sums[a+2])/p.area-p.b)
          total+=diff
          if(total>85*(k+1)+30) { total=Infinity; break }
        }
        const score=total/offsets.length
        if(score>54) continue
        const cx=x+w/2,cy=y+h/2
        const prior=hits.find(hit=>Math.abs(hit.cx-cx)<w*.45 && Math.abs(hit.cy-cy)<h*.45)
        if(prior && prior.score<=score) continue
        const box=[x,y,w,h].map((v,n)=>Math.round(v*(n%2?crop[3]/height:crop[2]/width)))
        const hit={cx,cy,box,score}
        if(prior) Object.assign(prior,hit)
        else hits.push(hit)
        if(hits.length>12) return []
      }
    }
  }
  return hits
}


export function effectTracker(save,report) {
  const assets=new Map(), recent=[]
  let matches=0
  const update=()=>report(assets.size+' animated files · '+matches+' estimated appearances')
  function check(frame,asset) {
    for (const pattern of asset.patterns) {
      const hits=locate(pattern,asset.aspect,frame)
      if (!hits.length) continue
      const rows=hits.map(({box})=>({
        ms:frame.ms,frame:'frames/'+frame.ms+'.webp',id:asset.id,filename:asset.filename,
        method:'visual-estimate',boxXYWH:box,cropXYWH:frame.crop
      }))
      save(rows)
      matches+=rows.length
      update()
      break
    }
  }
  return {
    register(entry,tiles) {
      if (assets.has(entry.filename)) return
      const asset={...entry,aspect:entry.width/entry.height,patterns:tiles.map(signature).filter(Boolean)}
      assets.set(entry.filename,asset)
      for (const frame of recent) {
        check(frame,asset)
        delete frame.integral
      }
      update()
    },
    observe(pixels,width,height,crop,ms) {
      const frame={pixels,width,height,crop,ms}
      recent.push(frame)
      if (recent.length>6) recent.shift()
      for (const asset of assets.values()) check(frame,asset)
      delete frame.integral
    }
  }
}


export function observeEffects(session,report,gap) {
  let worker, pending=0, done, failed=false
  const drained=new Promise(resolve=>{done=resolve})
  const recent=[]
  function fail() {
    if (failed) return
    failed=true
    worker?.terminate()
    gap('Animation matching interrupted')
    done()
  }
  function send(frame) {
    if (pending>=6) {
      gap('Animation matching fell behind')
      return
    }
    pending++
    worker.postMessage({frame})
  }
  return {
    register(entry,tiles) {
      if (failed) return
      try {
        if (!worker) {
          worker=new Worker(new URL('./match.mjs',import.meta.url),{type:'module'})
          worker.onerror=fail
          worker.onmessage=({data})=>{
            if (data.rows) session.effects(data.rows).catch(()=>gap('Animation log write failed'))
            if (data.status) report(data.status)
            if (data.checked) pending--
            if (data.finished) done()
          }
          for (const frame of recent) send(frame)
          recent.length=0
        }
        worker.postMessage({entry,tiles})
      } catch { fail() }
    },
    observe(pixels,width,height,crop,ms) {
      if (failed) return
      const frame={pixels,width,height,crop,ms}
      if (worker) send(frame)
      else {
        recent.push(frame)
        if (recent.length>6) recent.shift()
      }
    },
    async finish() {
      if (!worker || failed) return
      worker.postMessage({finish:true})
      const timeout=setTimeout(fail,15000)
      await drained
      clearTimeout(timeout)
      worker.terminate()
    }
  }
}
