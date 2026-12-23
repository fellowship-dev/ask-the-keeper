import {identifySections} from '../public/sections.js'
import {articlePath, languageBase} from '../public/format.js'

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

export function evidence(reason, sources = []) {
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 300) throw new Problem(400,'Give a reason of 1–300 characters.')
  if (!Array.isArray(sources) || sources.length > 10 || sources.some(s => typeof s !== 'string' || !s.trim() || s.length > 300)) {
    throw new Problem(400,'Give up to 10 sources of 1–300 characters each.')
  }
  return {reason:reason.trim(), sources}
}
export function checkDays(value) {
  const days = String(value ?? '').trim() ? Number(value) : NaN
  return days >= 0 && days < Infinity ? days : 90
}

const current = `SELECT a.id,a.slug,a.draft,a.version,a.updated,a.liveVersion AS publishedVersion,a.published,
  t.lang,t.origin AS translates,h.action,h.person,h.agent,h.reason,h.sources,h.time,
  (SELECT json_object('action',action,'person',person,'agent',agent,'reason',reason,'sources',sources,'time',time)
    FROM history WHERE article=a.id AND action='check' ORDER BY time DESC,rowid DESC LIMIT 1) AS checked
  FROM answers a LEFT JOIN history h ON h.article=a.id AND h.version=a.version AND h.action<>'check'
  LEFT JOIN translations t ON t.id=a.id`
function unpack({draft,...meta}) {
  const {lastSectionId,...article} = JSON.parse(draft)
  return {...article,...meta}
}
function entry({sources,...row}) {
  return {...row,sources:JSON.parse(sources) ?? []}
}
const confirmed = article => Math.max(article.published,article.checked?.time ?? 0)
function described({action,person,agent,reason,sources,time,checked,lang,translates,...row}, days) {
  const article = {...unpack(row),...(translates ? {lang,translates} : {}),change:action ? entry({action,person,agent,reason,sources,time}) : null,
    checked:checked ? entry(JSON.parse(checked)) : null}
  article.due = !!days && article.published != null && confirmed(article) < Date.now()-days*86400000
  return article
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
      // A check repeats the published version. Every other action owns its version.
      db.prepare(`CREATE TABLE IF NOT EXISTS history (
        article TEXT NOT NULL, version INTEGER NOT NULL, action TEXT NOT NULL,
        person TEXT NOT NULL, agent TEXT, reason TEXT, sources TEXT, time INTEGER NOT NULL, snapshot TEXT)`),
      db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS history_versions ON history(article,version) WHERE action<>'check'"),
      db.prepare('CREATE INDEX IF NOT EXISTS history_times ON history(article,time)'),
      // A translation is its own article. One without a row here is an original in the default language.
      db.prepare(`CREATE TABLE IF NOT EXISTS translations (
        id TEXT PRIMARY KEY, origin TEXT NOT NULL, lang TEXT NOT NULL, UNIQUE(origin,lang))`),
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

export async function drafts(db, days) {
  const {results} = await db.prepare(current+' ORDER BY a.updated DESC').all()
  return results.map(row => described(row,days))
}

export async function dueArticles(db, days) {
  return (await drafts(db,days)).filter(article => article.due).sort((a,b) => confirmed(a)-confirmed(b))
}

export async function history(db, article) {
  const {results} = await db.prepare(`SELECT version,action,person,agent,reason,sources,time FROM history
    WHERE article=? ORDER BY time DESC,rowid DESC LIMIT 50`).bind(article).all()
  return results.map(entry)
}

// Live pairs of an original and a translation in a configured language. A translation counts only while its original is live.
export async function pairs(db, [,...others]) {
  if (!others.length) return []
  const {results} = await db.prepare(`SELECT t.origin, o.slug AS original, t.lang, a.slug FROM translations t
    JOIN answers a ON a.id=t.id AND a.live IS NOT NULL JOIN answers o ON o.id=t.origin AND o.live IS NOT NULL`).all()
  return results.filter(pair => others.includes(pair.lang))
}

// One language per call. The first language is the default and holds the originals.
export async function published(db, languages, lang = languages[0]) {
  const [first] = languages
  const translated = lang !== first
  const query = db.prepare(`SELECT a.id, a.slug, a.live, a.published AS updated,${translated ? ' t.origin AS translates,' : ''}
      COALESCE(SUM(v.helpful),0)+COALESCE(f.yes,0) AS yes,
      COUNT(v.voter)-COALESCE(SUM(v.helpful),0)+COALESCE(f.no,0) AS no
    FROM answers a LEFT JOIN votes v ON a.id=v.article
    LEFT JOIN (
      SELECT dimension, SUM(CASE WHEN event='yes' THEN total ELSE 0 END) AS yes,
        SUM(CASE WHEN event='no' THEN total ELSE 0 END) AS no
      FROM activity WHERE event IN ('yes','no') GROUP BY dimension
    ) f ON f.dimension=a.id
    ${translated ? 'JOIN translations t ON t.id=a.id AND t.lang=? JOIN answers o ON o.id=t.origin AND o.live IS NOT NULL' : ''}
    WHERE a.live IS NOT NULL ${translated ? '' : 'AND a.id NOT IN (SELECT id FROM translations)'}
    GROUP BY a.id ORDER BY a.published DESC, a.id`)
  const {results} = await (translated ? query.bind(lang) : query).all()
  const links = await pairs(db,languages)
  const signals = Object.create(null)
  const articles = results.map(({live,yes,no,...row}) => {
    signals[row.id] = {yes,no}
    const alternates = {}
    for (const link of links) {
      if (link.origin !== (row.translates ?? row.id)) continue
      if (translated) alternates[first] = articlePath(link.original)
      if (link.lang !== lang) alternates[link.lang] = articlePath(link.slug,languageBase(link.lang,first))
    }
    return {...unpack({draft:live,...row}),lang,alternates}
  })
  return {articles,signals}
}

function log(db, action, by, snapshot, version, state, ...args) {
  return db.prepare(`INSERT OR IGNORE INTO history(article,version,action,person,agent,reason,sources,time,snapshot)
    SELECT id,${version},?,?,?,?,?,?,? FROM answers WHERE id=? AND ${state} RETURNING article`)
    .bind(action,by.person,by.agent ?? null,by.reason ?? null,by.sources?.length ? JSON.stringify(by.sources) : null,
      Date.now(),snapshot,...args)
}

export async function recordCheck(db, id, by, days) {
  if (typeof id !== 'string') throw new Problem(400,'ID required.')
  const [{results:[written]},{results:[row]}] = await db.batch([
    log(db,'check',by,null,'liveVersion','live IS NOT NULL',id),
    db.prepare(current+' WHERE a.id=?').bind(id)
  ])
  if (row?.publishedVersion == null) throw new Problem(409,'Only a published article can be checked.')
  if (!written) throw new Problem(500,'The check was not recorded. Try again.')
  return described(row,days)
}

// A translation whose original is not live.
const waiting = 'SELECT 1 FROM translations t JOIN answers o ON o.id=t.origin WHERE t.id=? AND o.live IS NULL'

export async function mutate(db, data, by, days, [,...others] = []) {
  const {action} = data
  const a = action === 'save' ? data.article : data
  if (!a || typeof a !== 'object') throw new Problem(400,'Article required.')
  let sql, args
  let previous
  let id = a.id, live = null, link = []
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
      if (a.translates != null) {
        if (typeof a.translates !== 'string' || !others.includes(a.lang) || !Number.isSafeInteger(a.basis)) {
          throw new Problem(400,'A translation names the original, one of the other languages of this site and the published version it follows.')
        }
        // The link is written first and only for a live original at that version with no translation in this language.
        // The article exists only if its link does.
        link = [db.prepare(`INSERT INTO translations(id,origin,lang) SELECT ?,id,? FROM answers
          WHERE id=? AND liveVersion=? AND id NOT IN (SELECT id FROM translations)
            AND NOT EXISTS (SELECT 1 FROM answers WHERE slug=?) ON CONFLICT DO NOTHING`).bind(id,a.lang,a.translates,a.basis,slug)]
        sql = 'INSERT INTO answers(id,slug,draft,version,updated) SELECT ?,?,?,1,? FROM translations WHERE id=? ON CONFLICT DO NOTHING'
        args = [id,slug,JSON.stringify({...draft,basis:a.basis}),Date.now(),id]
      }
    } else {
      if (previous.basis != null) draft.basis = previous.basis
      if (a.product === undefined) draft.product = previous.product ?? ''
      sql = 'UPDATE answers SET draft=?, updated=?, version=version+1 WHERE id=? AND version=?'
      args = [JSON.stringify(draft),Date.now(),a.id,a.version]
    }
  } else if (action === 'publish' || action === 'unpublish') {
    const snapshot = JSON.stringify(previous)
    const next = action === 'publish' ? 'live=?, liveVersion=version+1, published=?' : 'live=NULL, liveVersion=NULL, published=NULL'
    sql = 'UPDATE answers SET draft=?, '+next+', version=version+1 WHERE id=? AND version=?'
    args = [snapshot,...(action === 'publish' ? [snapshot,Date.now()] : []),a.id,a.version]
    if (action === 'publish') {
      live = snapshot
      sql += ' AND NOT EXISTS ('+waiting+')'
      args.push(a.id)
    }
  } else throw new Problem(400,'Unknown action.')
  // One transaction. The history row exists only when the article reached the next version.
  const [{results:[changed]},,{results:[row]}] = (await db.batch([
    ...link,
    db.prepare(sql+' RETURNING id').bind(...args),
    log(db,action,by,live,'version','version=?',id,a.id == null ? 1 : a.version+1),
    db.prepare(current+' WHERE a.id=?').bind(id)
  ])).slice(link.length)
  if (changed) return described(row,days)
  if (link.length) {
    const existing = await db.prepare(`SELECT t.id,a.version FROM translations t JOIN answers a ON a.id=t.id
      WHERE t.origin=? AND t.lang=?`).bind(a.translates,a.lang).first()
    throw new Problem(409,existing ? 'This guide already has a translation in '+a.lang+': '+existing.id+' at version '+existing.version+'.' :
      'The original is not published at that version or the URL is taken. Refresh before retrying.')
  }
  if (action === 'publish' && await db.prepare(waiting).bind(a.id).first()) {
    throw new Problem(409,'Publish the original before its translation.')
  }
  throw new Problem(409,'The article changed or its URL is taken. Refresh before retrying.')
}
