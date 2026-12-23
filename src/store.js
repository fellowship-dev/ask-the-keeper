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

const current = `SELECT a.id,a.slug,a.draft,a.version,a.updated,a.liveVersion AS publishedVersion,
  h.action,h.person,h.agent,h.reason,h.sources,h.time
  FROM answers a LEFT JOIN history h ON h.article=a.id AND h.version=a.version`
function unpack({draft,...meta}) {
  const {lastSectionId,...article} = JSON.parse(draft)
  return {...article,...meta}
}
function entry({sources,...row}) {
  return {...row,sources:JSON.parse(sources) ?? []}
}
function described({action,person,agent,reason,sources,time,...row}) {
  return {...unpack(row),change:action ? entry({action,person,agent,reason,sources,time}) : null}
}
const initialized = new WeakSet()
export async function database(db) {
  if (!initialized.has(db)) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS team (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, invitedBy TEXT NOT NULL,
        expires INTEGER NOT NULL, accepted INTEGER, role TEXT NOT NULL DEFAULT 'reviewer')`),
      db.prepare(`CREATE TABLE IF NOT EXISTS branding (
        id INTEGER PRIMARY KEY, settings TEXT NOT NULL, logo TEXT, favicon TEXT,
        revision INTEGER NOT NULL)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS answers (
        id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL,
        draft TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL,
        live TEXT, liveVersion INTEGER, published INTEGER)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS history (
        article TEXT NOT NULL, version INTEGER NOT NULL, action TEXT NOT NULL,
        person TEXT NOT NULL, agent TEXT, reason TEXT, sources TEXT, time INTEGER NOT NULL,
        snapshot TEXT, PRIMARY KEY (article, version))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS votes (
        article TEXT NOT NULL, voter TEXT NOT NULL, helpful INTEGER NOT NULL,
        PRIMARY KEY (article, voter))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS activity (
        day TEXT NOT NULL, event TEXT NOT NULL, dimension TEXT NOT NULL,
        total INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (day,event,dimension)) WITHOUT ROWID`),
      db.prepare(`CREATE INDEX IF NOT EXISTS feedback_totals
        ON activity(event,dimension,total) WHERE event IN ('yes','no')`)
    ])
    // Installations created before roles keep their team table. Add the column once.
    // Two first requests can both try. The later one finds the column already there.
    const {results} = await db.prepare('PRAGMA table_info(team)').all()
    if (!results.some(column => column.name === 'role')) {
      await db.prepare("ALTER TABLE team ADD COLUMN role TEXT NOT NULL DEFAULT 'reviewer'").run().catch(error => {
        if (!/duplicate column/i.test(error.message)) throw error
      })
    }
    initialized.add(db)
  }
  return db
}

export async function drafts(db) {
  const {results} = await db.prepare(current+' ORDER BY a.updated DESC').all()
  return results.map(described)
}

export async function history(db, article) {
  const {results} = await db.prepare(`SELECT version,action,person,agent,reason,sources,time FROM history
    WHERE article=? ORDER BY version DESC LIMIT 50`).bind(article).all()
  return results.map(entry)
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

export async function mutate(db, data, by) {
  const {action} = data
  const a = action === 'save' ? data.article : data
  if (!a || typeof a !== 'object') throw new Problem(400,'Article required.')
  let sql, args
  let previous
  let id = a.id, live = null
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
      id = crypto.randomUUID()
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
    if (action === 'publish') live = snapshot
  } else throw new Problem(400,'Unknown action.')
  // One transaction. The history row exists only when the article reached the next version.
  const [{results:[changed]},,{results:[row]}] = await db.batch([
    db.prepare(sql+' RETURNING id').bind(...args),
    db.prepare(`INSERT OR IGNORE INTO history(article,version,action,person,agent,reason,sources,time,snapshot)
      SELECT id,version,?,?,?,?,?,?,? FROM answers WHERE id=? AND version=?`)
      .bind(action,by.person,by.agent ?? null,by.reason ?? null,by.sources?.length ? JSON.stringify(by.sources) : null,
        Date.now(),live,id,a.id == null ? 1 : a.version+1),
    db.prepare(current+' WHERE a.id=?').bind(id)
  ])
  if (!changed) throw new Problem(409,'The article changed or its URL is taken. Refresh before retrying.')
  return described(row)
}
