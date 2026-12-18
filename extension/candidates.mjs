export function candidate(name, seenAt) {
  let url
  try { url = new URL(name) } catch { return }
  if (url.origin !== 'https://files.d20.io' || url.username || url.password) return
  const match = url.pathname.match(/^\/(images|marketplace)\/(\d+)\/([\w-]+)\/(med|max|original)\.(jpe?g|webp|png|gif|webm|mp4|apng)$/)
  if (!match) return
  const [,group,id,key,variant,ext] = match
  const base = url.origin+'/'+group+'/'+id+'/'+key+'/'
  return {id:group+'-'+id, variant, seenAt, ext, url:base+(variant==='original'?'original':'max')+'.'+ext}
}

export function selection(input) {
  const ids = new Set()
  for (const token of input.trim().split(/[\s,]+/)) {
    const id = candidate(token)?.id || token
    if (!/^(images|marketplace)-\d+$/.test(id)) throw Error('Enter IDs like images-123 or paste med or max links.')
    ids.add(id)
  }
  return ids
}
