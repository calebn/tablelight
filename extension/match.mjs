import {effectTracker} from './effects.mjs'

const tracker=effectTracker(rows=>postMessage({rows}),status=>postMessage({status}))
self.onmessage=({data})=>{
  if (data.finish) return postMessage({finished:true})
  if (data.entry) return tracker.register(data.entry,data.tiles)
  const {pixels,width,height,crop,ms}=data.frame
  tracker.observe(pixels,width,height,crop,ms)
  postMessage({checked:true})
}
