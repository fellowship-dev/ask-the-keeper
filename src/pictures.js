import {Buffer} from 'node:buffer'
import {Problem} from './store.js'

export const largest = 500*1024
const daily = 50
// Base64 text in parts, so that every row fits one statement of a D1 backup, like the images of the branding.
const part = 64000
const kinds = [['png','image/png',/^\x89PNG\r\n\x1a\n/],['jpg','image/jpeg',/^\xff\xd8\xff/],['webp','image/webp',/^RIFF[^]{4}WEBP/]]

// The address is a digest of the picture. It is public from the start, and nobody can guess it. The name of the file stays out
// of it: people put customers and tickets in those.
export async function savePicture(db,bytes,{person,agent = null}) {
  const kind = kinds.find(([,,start]) => start.test(String.fromCharCode(...bytes.subarray(0,16))))
  if (!kind) throw new Problem(400,'Send a PNG, JPEG or WebP image.')
  const name = Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex',0,16)+'.'+kind[0]
  const text = Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength).toString('base64')
  const time = Date.now()
  // A lost key, or a job that takes a slightly different screenshot each time, must not fill the database. The first part
  // is counted in the statement that stores it, so uploads sent together cannot pass the limit. The others follow it.
  // Every named key adds as 'agent-key' too, so more keys do not raise the limit.
  const [first,...rest] = Array.from({length:Math.ceil(text.length/part)},(_,i) => text.slice(i*part,(i+1)*part))
  const stored = 'SELECT 1 FROM pictures WHERE name=? AND part=0'
  const outcome = await db.batch([
    db.prepare(`INSERT INTO pictures(name,part,data,person,time,agent) SELECT ?,0,?,?,?,? WHERE ?<>'agent-key'
      OR (SELECT COUNT(*) FROM pictures WHERE part=0 AND person='agent-key' AND time>?)<? ON CONFLICT DO NOTHING`)
      .bind(name,first,person,time,agent,person,time-86400000,daily),
    ...rest.map((data,i) => db.prepare(`INSERT INTO pictures(name,part,data,person,time) SELECT ?,?,?,?,? WHERE EXISTS (${stored}) ON CONFLICT DO NOTHING`)
      .bind(name,i+1,data,person,time,name)),
    db.prepare(stored).bind(name)
  ])
  if (!outcome.at(-1).results.length) throw new Problem(429,`Agent keys added ${daily} pictures in one day. Add this one in Studio, or wait.`)
  return '/media/'+name
}

export async function picture(db,path) {
  const {results} = await db.prepare('SELECT data FROM pictures WHERE name=? ORDER BY part').bind(path.slice('/media/'.length)).all()
  if (!results.length) throw new Problem(404,'Image unavailable.')
  const [,type] = kinds.find(([end]) => path.endsWith('.'+end))
  // Each view runs this. Buffer decodes a large picture well within the CPU time of a free plan, and atob does not.
  return new Response(Buffer.from(results.map(row => row.data).join(''),'base64'),
    {headers:{'Content-Type':type,'Content-Security-Policy':"default-src 'none'; sandbox"}})
}

// Newest first, each with the guides that show it, to readers or in a draft.
export async function pictures(db) {
  const [{results},{results:guides}] = await db.batch([
    db.prepare('SELECT name,person,agent,time FROM pictures WHERE part=0 ORDER BY time DESC,name'),
    db.prepare("SELECT json_extract(draft,'$.title') AS title,draft||COALESCE(live,'') AS text FROM answers WHERE instr(draft,'/media/') OR instr(live,'/media/')")
  ])
  const shown = new Map()
  for (const {title,text} of guides) {
    for (const path of new Set(text.match(/\/media\/[0-9a-f]{32}\.\w+/g))) {
      shown.set(path,[...shown.get(path) ?? [],title])
    }
  }
  return results.map(({name,agent,...row}) => ({path:'/media/'+name,...row,...(agent && {agent}),guides:shown.get('/media/'+name) ?? []}))
}

export async function removePicture(db,path) {
  if (typeof path !== 'string') throw new Problem(400,'Name the picture to remove.')
  const {results} = await db.prepare('DELETE FROM pictures WHERE name=? RETURNING part').bind(path.replace(/^\/media\//,'')).all()
  if (!results.length) throw new Problem(404,'Image unavailable.','pictureGone')
}
