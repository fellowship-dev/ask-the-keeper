import {identifySections} from '../public/sections.js'

export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status }
}

export const limits = {title:160, body:24000, product:64, category:64, keywords:300}
function field(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw new Problem(400, 'Check the article fields and length limits.')
  }
  return value.trim()
}

const columns = 'id,slug,draft,version,updated,liveVersion AS publishedVersion'
function unpack({draft,...meta}) {
  const {lastSectionId,...article} = JSON.parse(draft)
  return {...article,...meta}
}
const initialized = new WeakSet()
export async function database(db) {
  if (!initialized.has(db)) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS team (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, invitedBy TEXT NOT NULL,
        expires INTEGER NOT NULL, accepted INTEGER)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS branding (
        id INTEGER PRIMARY KEY, settings TEXT NOT NULL, logo TEXT, favicon TEXT,
        revision INTEGER NOT NULL)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS answers (
        id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL,
        draft TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL,
        live TEXT, liveVersion INTEGER, published INTEGER)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS votes (
        article TEXT NOT NULL, voter TEXT NOT NULL, helpful INTEGER NOT NULL,
        PRIMARY KEY (article, voter))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS activity (
        day TEXT NOT NULL, event TEXT NOT NULL, dimension TEXT NOT NULL,
        total INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (day,event,dimension)) WITHOUT ROWID`),
      db.prepare(`CREATE INDEX IF NOT EXISTS feedback_totals
        ON activity(event,dimension,total) WHERE event IN ('yes','no')`)
    ])
    initialized.add(db)
  }
  return db
}

export async function drafts(db) {
  const {results} = await db.prepare('SELECT '+columns+' FROM answers ORDER BY updated DESC').all()
  return results.map(unpack)
}

export async function published(db) {
  const {results} = await db.prepare(`SELECT a.id, a.slug, a.live, a.published AS updated,
      COALESCE(SUM(v.helpful),0)+COALESCE(f.yes,0) AS yes,
      COUNT(v.voter)-COALESCE(SUM(v.helpful),0)+COALESCE(f.no,0) AS no
    FROM answers a LEFT JOIN votes v ON a.id=v.article
    LEFT JOIN (
      SELECT dimension, SUM(CASE WHEN event='yes' THEN total ELSE 0 END) AS yes,
        SUM(CASE WHEN event='no' THEN total ELSE 0 END) AS no
      FROM activity WHERE event IN ('yes','no') GROUP BY dimension
    ) f ON f.dimension=a.id
    WHERE a.live IS NOT NULL GROUP BY a.id ORDER BY a.published DESC, a.id`).all()
  const signals = Object.create(null)
  const articles = results.map(({live,yes,no,...row}) => {
    signals[row.id] = {yes,no}
    return unpack({draft:live,...row})
  })
  return {articles,signals}
}

export async function mutate(db, data) {
  const {action} = data
  const a = action === 'save' ? data.article : data
  if (!a || typeof a !== 'object') throw new Problem(400,'Article required.')
  let sql, args
  let previous
  if (action !== 'save' || a.id != null) {
    if (!Number.isSafeInteger(a.version) || typeof a.id !== 'string') throw new Problem(400,'ID and version required.')
    // Read and write against the same version. A concurrent edit fails the UPDATE.
    const row = await db.prepare('SELECT draft,live FROM answers WHERE id=? AND version=?').bind(a.id,a.version).first()
    if (!row) throw new Problem(409,'The article changed. Refresh before retrying.')
    previous = JSON.parse(row.draft)
    if (!previous.sectionIds) Object.assign(previous,identifySections(previous.body,JSON.parse(row.live)))
  }
  if (action === 'save') {
    const draft = Object.fromEntries(Object.entries(limits).map(([key,max]) =>
      [key,field(a[key] ?? '',max,key === 'title' || key === 'body')]))
    Object.assign(draft,identifySections(draft.body,previous))
    if (a.id == null) {
      const id = crypto.randomUUID()
      const base = draft.title.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
        .replace(/[^a-z0-9]+/g,'-').slice(0,68).replace(/^-|-$/g,'') || 'article'
      const slug = a.slug || base+'-'+id.slice(0,8)
      if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug)) throw new Problem(400,'Invalid slug.')
      sql = 'INSERT INTO answers(id,slug,draft,version,updated) VALUES(?,?,?,1,?) ON CONFLICT DO NOTHING'
      args = [id,slug,JSON.stringify(draft),Date.now()]
    } else {
      if (a.product === undefined) draft.product = previous.product ?? ''
      sql = 'UPDATE answers SET draft=?, updated=?, version=version+1 WHERE id=? AND version=?'
      args = [JSON.stringify(draft),Date.now(),a.id,a.version]
    }
  } else if (action === 'publish' || action === 'unpublish') {
    const snapshot = JSON.stringify(previous)
    const next = action === 'publish' ? 'live=?, liveVersion=version+1, published=?' : 'live=NULL, liveVersion=NULL, published=NULL'
    sql = 'UPDATE answers SET draft=?, '+next+', version=version+1 WHERE id=? AND version=?'
    args = [snapshot,...(action === 'publish' ? [snapshot,Date.now()] : []),a.id,a.version]
  } else throw new Problem(400,'Unknown action.')
  const row = await db.prepare(sql+' RETURNING '+columns).bind(...args).first()
  if (!row) throw new Problem(409,'The article changed or its URL is taken. Refresh before retrying.')
  return unpack(row)
}
