import {Problem} from './store.js'

export const largest = 500*1024
// Base64 text in parts, so that every row fits one statement of a D1 backup, like the images of the branding.
const part = 64000
const kinds = [['png','image/png',/^\x89PNG\r\n\x1a\n/],['jpg','image/jpeg',/^\xff\xd8\xff/],['webp','image/webp',/^RIFF[^]{4}WEBP/]]

// The address holds a digest of the picture. It is public from the start, and nobody can guess it.
export async function savePicture(db,label,bytes,person) {
  const kind = kinds.find(([,,start]) => start.test(String.fromCharCode(...bytes.subarray(0,16))))
  if (!kind) throw new Problem(400,'Send a PNG, JPEG or WebP image.')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).slice(0,16)
  const words = String(label ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,40).replace(/^-|-$/g,'')
  const name = (words || 'picture')+'-'+Array.from(digest,byte => byte.toString(16).padStart(2,'0')).join('')+'.'+kind[0]
  let text = ''
  for (let at = 0; at < bytes.length; at += 30000) text += btoa(String.fromCharCode(...bytes.subarray(at,at+30000)))
  const time = Date.now()
  await db.batch(Array.from({length:Math.ceil(text.length/part)},(_,i) =>
    db.prepare('INSERT INTO pictures(name,part,data,person,time) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING').bind(name,i,text.slice(i*part,(i+1)*part),person,time)))
  return '/media/'+name
}

export async function picture(db,path) {
  const {results} = await db.prepare('SELECT data FROM pictures WHERE name=? ORDER BY part').bind(path.slice('/media/'.length)).all()
  if (!results.length) throw new Problem(404,'Image unavailable.')
  const [,type] = kinds.find(([end]) => path.endsWith('.'+end))
  return new Response(Uint8Array.from(atob(results.map(row => row.data).join('')),c => c.charCodeAt(0)),
    {headers:{'Content-Type':type,'Content-Security-Policy':"default-src 'none'; sandbox"}})
}

// Newest first, each with the guides that show it, to readers or in a draft.
export async function pictures(db) {
  const {results} = await db.prepare(`SELECT name,person,time,(SELECT json_group_array(json_extract(draft,'$.title')) FROM answers
    WHERE instr(draft,'/media/'||name) OR instr(live,'/media/'||name)) AS guides FROM pictures WHERE part=0 ORDER BY time DESC,name`).all()
  return results.map(({name,guides,...row}) => ({path:'/media/'+name,...row,guides:JSON.parse(guides)}))
}

export async function removePicture(db,path) {
  if (typeof path !== 'string') throw new Problem(400,'Name the picture to remove.')
  const {results} = await db.prepare('DELETE FROM pictures WHERE name=? RETURNING part').bind(path.replace(/^\/media\//,'')).all()
  if (!results.length) throw new Problem(404,'Image unavailable.')
}
