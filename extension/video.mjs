export function sessionVideo(folder,started,onError) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  let feed,active,closed=false,failed=false,pending=0
  let writes=Promise.resolve()
  function fail() {
    if (failed) return
    failed=true
    closed=true
    onError('Video interrupted. Check storage and browser encoding.')
    if (active?.state==='recording') active.stop()
    feed?.getTracks().forEach(track=>track.stop())
  }
  function enqueue(operation) {
    writes=writes.then(operation).catch(fail)
  }
  function begin() {
    const start=Date.now()
    const name='map-'+(start-Date.parse(started))+'.webm'
    const recorder=new MediaRecorder(feed,{mimeType:'video/webm',videoBitsPerSecond:1500000})
    let file
    const done=new Promise(resolve=>{
      recorder.onerror=fail
      recorder.ondataavailable=event=>{
        if (!failed && event.data.size) {
          const data=event.data
          pending+=data.size
          enqueue(async()=>{
            try {
              if (!file) file=await (await folder.getFileHandle(name,{create:true})).createWritable()
              await file.write(data)
            } finally { pending-=data.size }
          })
          if (pending>16*1024*1024) fail()
        }
        if (Date.now()-start>=300000 && recorder.state==='recording') recorder.stop()
      }
      recorder.onstop=()=>{
        enqueue(async()=>{if (file) await file.close()})
        active=null
        if (!closed) {
          try { begin() } catch { fail() }
        }
        resolve()
      }
    })
    recorder.start(1000)
    recorder.finished=done
    active=recorder
  }
  return {
    draw(frame) {
      if (closed) return
      try {
        if (!feed) {
          const scale=Math.min(1,1280/frame.width,960/frame.height)
          canvas.width=Math.max(2,2*Math.floor(frame.width*scale/2))
          canvas.height=Math.max(2,2*Math.floor(frame.height*scale/2))
          feed=canvas.captureStream(5)
          begin()
        }
        const scale=Math.min(canvas.width/frame.width,canvas.height/frame.height)
        const w=frame.width*scale,h=frame.height*scale
        ctx.fillRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(frame,(canvas.width-w)/2,(canvas.height-h)/2,w,h)
      } catch { fail() }
    },
    async close() {
      closed=true
      const recorder=active
      if (recorder?.state==='recording') recorder.stop()
      await recorder?.finished
      feed?.getTracks().forEach(track=>track.stop())
      await writes
    }
  }
}
