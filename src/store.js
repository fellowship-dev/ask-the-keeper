import {identifySections, changedSections} from '../public/sections.js'
import {articlePath, languageBase} from '../public/format.js'

export class Problem extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code }
}

export const limits = {title:160, body:24000, product:64, category:64, keywords:300}
// Studio shows its own words for the code. An agent reads which field to change, and by how much.
function field(name, value, max, required = false) {
  const text = typeof value === 'string'
  if (!text || value.length > max || (required && !value.trim())) {
    throw new Problem(400, name+(text && value.length > max ? ' has '+value.length+' characters.' : text ? ' is empty.' : ' is not text.')+
      ' Give '+(required ? '1–' : 'up to ')+max+' characters.','badArticle')
  }
  return value.trim()
}

export function evidence(reason, sources = []) {
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 300) throw new Problem(400,'Give a reason of 1–300 characters.','badReason')
  if (!Array.isArray(sources) || sources.length > 10 || sources.some(s => typeof s !== 'string' || !s.trim() || s.length > 300)) {
    throw new Problem(400,'Give up to 10 sources of 1–300 characters each.','badSources')
  }
  return {reason:reason.trim(), sources}
}
// What a guide rests on: named sources, each at the revision that was read.
export function reliance(list, least = 0) {
  if (list === undefined) return undefined
  const text = (value,max) => typeof value === 'string' && value.trim() && value.length <= max
  if (!Array.isArray(list) || list.length < least || list.length > 20 || list.some(item => !item || typeof item !== 'object' ||
      !text(item.source,200) || !text(item.revision,100) || Object.keys(item).length !== 2)) {
    throw new Problem(400,'Give relies as '+(least ? '1 to' : 'up to')+' 20 entries, each with a source of 1–200 and a revision of 1–100 characters.')
  }
  const relies = list.map(({source,revision}) => ({source:source.trim(),revision:revision.trim()}))
  if (new Set(relies.map(item => item.source)).size < relies.length) throw new Problem(400,'Name each source once.')
  return relies
}
export function checkDays(value) {
  const days = String(value ?? '').trim() ? Number(value) : NaN
  return days >= 0 && days < Infinity ? days : 90
}

// A guide no reader ever saw. History that starts later than the guide cannot tell, so the guide is kept.
const unseen = `a.live IS NULL AND EXISTS (SELECT 1 FROM history WHERE article=a.id AND version=1 AND action='save')
  AND NOT EXISTS (SELECT 1 FROM history WHERE article=a.id AND action='publish')`
// What a draft rests on counts only while that draft waits. An older version of Keeper can publish it without clearing the list.
const waits = 'a.version IS NOT a.liveVersion'
// A reviewer answered the draft at exactly this version with a reason. Any later change moves the version on and ends it.
const answered = `(${waits} AND EXISTS (SELECT 1 FROM returned WHERE article=a.id AND version=a.version))`
const refusal = `(SELECT json_object('person',person,'reason',reason,'time',time) FROM history
  WHERE article=a.id AND version=a.version AND action<>'check' AND ${answered})`
// The latest change to the text. Sending it back is none, so an agent still finds its own reason and sources there.
const written = `CASE WHEN ${answered} THEN (SELECT MAX(version) FROM history WHERE article=a.id AND action<>'check'
  AND version NOT IN (SELECT version FROM returned WHERE article=a.id)) ELSE a.version END`
const current = `SELECT a.id,a.slug,a.draft,a.version,a.updated,a.liveVersion AS publishedVersion,a.published,
  ${unseen} AS unseen,t.lang,t.origin AS translates,json_extract(a.live,'$.basis') AS liveBasis,o.liveVersion AS originalVersion,
  ${refusal} AS refused,h.action,h.person,h.agent,h.reason,h.sources,h.time,
  (SELECT json_object('action',action,'person',person,'agent',agent,'reason',reason,'sources',sources,'time',time)
    FROM history WHERE article=a.id AND action='check' ORDER BY time DESC,rowid DESC LIMIT 1) AS checked,
  (SELECT json_group_array(json_object('source',r.source,'follows',r.follows,'drafted',CASE WHEN ${waits} THEN r.drafted END,'revision',v.revision,
      'person',v.person,'agent',v.agent,'reason',v.reason,'time',v.time))
    FROM relies r JOIN revisions v ON v.seq=(SELECT MAX(seq) FROM revisions WHERE source=r.source)
    WHERE r.article=a.id AND (r.follows IS NOT NULL OR ${waits})) AS relies
  FROM answers a LEFT JOIN history h ON h.article=a.id AND h.version=${written} AND h.action<>'check'
  LEFT JOIN translations t ON t.id=a.id LEFT JOIN answers o ON o.id=t.origin`
function unpack({draft,...meta}) {
  const {lastSectionId,...article} = JSON.parse(draft)
  return {...article,...meta}
}
function entry({sources,...row}) {
  return {...row,sources:JSON.parse(sources) ?? []}
}
const confirmed = article => Math.max(article.published,article.checked?.time ?? 0)
// The one definition of behind: the live text of a translation follows an older published version than the one its original has live.
// A check of the original changes no version. A saved draft that follows the live version is an update waiting for a reviewer.
// One a reviewer sent back waits for a corrected text instead.
function standing(article, liveBasis, originalVersion) {
  const behind = article.publishedVersion != null && originalVersion != null && (liveBasis ?? 0) < originalVersion
  return {behind, updateWaiting:behind && article.basis === originalVersion && article.version !== article.publishedVersion && !article.sentBack}
}
function described({action,person,agent,reason,sources,time,checked,relies,lang,translates,liveBasis,originalVersion,unseen,refused,...row}, days, [first,...others] = []) {
  const article = {...unpack(row),...(translates ? {lang,translates} : others.length ? {lang:first} : {}),
    change:action ? entry({action,person,agent,reason,sources,time}) : null,
    checked:checked ? entry(JSON.parse(checked)) : null}
  if (refused) article.sentBack = JSON.parse(refused)
  if (translates) Object.assign(article,standing(article,liveBasis,originalVersion))
  if (unseen) article.neverPublished = true
  article.due = !!days && article.published != null && confirmed(article) < Date.now()-days*86400000
  // The one definition of a changed source: its latest revision is not the one the live text was confirmed against.
  // Only a guide that names sources carries these fields.
  const rests = JSON.parse(relies).sort((a,b) => a.source < b.source ? -1 : 1)
  if (rests.length) article.relies = rests.map(({source,follows,drafted}) => ({source,revision:follows,...(drafted && {drafted})}))
  const moved = article.published == null ? [] : rests.filter(({follows,revision}) => follows != null && follows !== revision)
  if (moved.length) {
    article.sourceChanges = moved.map(({drafted,...change}) => ({...change,draftWaiting:drafted === change.revision && !refused}))
    article.due = true
  }
  return article
}
// One entry per guide: where each language of the site stands. Studio and the agent tools read this one summary.
// `draftWaiting` says a published text has a newer draft for a reviewer, for an original and a translation alike.
// `sentBack` says a reviewer answered the draft and it waits for a corrected one.
function summarized(articles, [first,...others]) {
  if (!others.length) return articles
  const translated = new Map()
  for (const a of articles) if (a.translates) translated.set(a.translates+' '+a.lang,a)
  const stand = a => !a ? {status:'missing'} : {id:a.id, version:a.version, updateWaiting:!!a.updateWaiting, due:a.due,
    draftWaiting:a.publishedVersion != null && a.version !== a.publishedVersion && !a.sentBack,...(a.sentBack && {sentBack:a.sentBack}),
    status:a.publishedVersion == null ? 'draft' : a.behind ? 'behind' : 'published'}
  return articles.map(a => a.translates ? a : {...a,languages:Object.fromEntries(
    [[first,stand(a)],...others.map(code => [code,stand(translated.get(a.id+' '+code))])])})
}
const initialized = new WeakSet()
export async function database(db) {
  if (!initialized.has(db)) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS team (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, invitedBy TEXT NOT NULL,
        expires INTEGER NOT NULL, accepted INTEGER, role TEXT NOT NULL DEFAULT 'reviewer')`),
      // Agent connections someone ended before their 30 days were over.
      db.prepare(`CREATE TABLE IF NOT EXISTS ended (
        person TEXT NOT NULL, connection TEXT NOT NULL, time INTEGER NOT NULL, PRIMARY KEY(person,connection)) WITHOUT ROWID`),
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
      // Every revision of a source, in the order recorded. The latest is the current one. No row is changed or removed.
      db.prepare(`CREATE TABLE IF NOT EXISTS revisions (
        seq INTEGER PRIMARY KEY, source TEXT NOT NULL, revision TEXT NOT NULL,
        person TEXT NOT NULL, agent TEXT, reason TEXT, time INTEGER NOT NULL)`),
      db.prepare('CREATE INDEX IF NOT EXISTS revisions_latest ON revisions(source,seq)'),
      // The sources of a guide: the revision its live text follows and the one its waiting draft follows.
      // It is no part of a version, so naming a source leaves the text and its translations alone.
      db.prepare(`CREATE TABLE IF NOT EXISTS relies (
        article TEXT NOT NULL, source TEXT NOT NULL, follows TEXT, drafted TEXT, PRIMARY KEY(article,source)) WITHOUT ROWID`),
      db.prepare('CREATE INDEX IF NOT EXISTS relies_source ON relies(source)'),
      // The history entries that say a reviewer sent the draft back. The draft is sent back while it is still at such a version.
      // An action of its own in history would stop the Studio of an older version from opening the guide.
      db.prepare('CREATE TABLE IF NOT EXISTS returned (article TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(article,version)) WITHOUT ROWID'),
      db.prepare(`CREATE TABLE IF NOT EXISTS pictures (
        name TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL,
        person TEXT NOT NULL, time INTEGER NOT NULL, agent TEXT, PRIMARY KEY(name,part))`),
      // A key for one unattended job. Only its hash is here, and ending it removes the row.
      db.prepare(`CREATE TABLE IF NOT EXISTS keys (
        id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, name TEXT UNIQUE NOT NULL,
        power TEXT NOT NULL, person TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS votes (
        article TEXT NOT NULL, voter TEXT NOT NULL, helpful INTEGER NOT NULL,
        PRIMARY KEY (article, voter))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS activity (
        day TEXT NOT NULL, event TEXT NOT NULL, dimension TEXT NOT NULL,
        total INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (day,event,dimension)) WITHOUT ROWID`),
      db.prepare(`CREATE INDEX IF NOT EXISTS feedback_totals
        ON activity(event,dimension,total) WHERE event IN ('yes','no')`)
    ])
    // Installations created before roles, or before named keys, keep their tables. Add each column once.
    // Two first requests can both try. The later one finds the column already there.
    for (const [table,added,type] of [['team','role',"TEXT NOT NULL DEFAULT 'reviewer'"],['pictures','agent','TEXT']]) {
      const {results} = await db.prepare(`PRAGMA table_info(${table})`).all()
      if (results.some(column => column.name === added)) continue
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${added} ${type}`).run().catch(error => {
        if (!/duplicate column/i.test(error.message)) throw error
      })
    }
    initialized.add(db)
  }
  return db
}

export async function drafts(db, days, languages = []) {
  const {results} = await db.prepare(current+' ORDER BY a.updated DESC').all()
  return summarized(results.map(row => described(row,days,languages)),languages)
}

export async function dueArticles(db, days, languages) {
  return (await drafts(db,days,languages)).filter(article => article.due)
    .sort((a,b) => !!b.sourceChanges-!!a.sourceChanges || confirmed(a)-confirmed(b))
}

// Every translation an agent could write now: missing or behind, of an original that is live.
// `changed` names the sections of the live original that differ from the version the translation followed.
// `save` holds the arguments that write this translation and no other text. The id of the original is never among them.
// Three statements however many guides there are: the list, the live originals and what each behind translation followed.
export async function behindTranslations(db, days, languages, lang) {
  const tasks = []
  for (const guide of await drafts(db,days,languages)) {
    if (!guide.languages || guide.publishedVersion == null) continue
    for (const [code,{id,version,status,updateWaiting,sentBack}] of Object.entries(guide.languages).slice(1)) {
      if ((lang !== undefined && code !== lang) || (status !== 'missing' && status !== 'behind')) continue
      tasks.push({guide,code,id,version,updateWaiting,sentBack})
    }
  }
  if (!tasks.length) return []
  const among = ids => JSON.stringify([...new Set(ids)])
  const [{results:originals},{results:followed}] = await db.batch([
    db.prepare('SELECT id,live FROM answers WHERE id IN (SELECT value FROM json_each(?))').bind(among(tasks.map(task => task.guide.id))),
    db.prepare(`SELECT a.id,json_extract(a.live,'$.basis') AS basis,h.snapshot FROM answers a JOIN translations t ON t.id=a.id
      LEFT JOIN history h ON h.article=t.origin AND h.version=json_extract(a.live,'$.basis') AND h.action<>'check'
      WHERE a.id IN (SELECT value FROM json_each(?))`).bind(among(tasks.flatMap(task => task.id ?? [])))
  ])
  const lives = new Map(originals.map(row => [row.id,JSON.parse(row.live)]))
  const bases = new Map(followed.map(row => [row.id,row]))
  return tasks.map(({guide,code,id,version,updateWaiting,sentBack}) => {
    const live = lives.get(guide.id)
    const {sectionIds,lastSectionId,...fields} = live
    const basis = guide.publishedVersion
    const item = {lang:code,original:{originalId:guide.id,slug:guide.slug,version:basis,...fields},translation:null,changed:null,
      save:id ? {id,version,lang:code,basis} : {translates:guide.id,lang:code,basis}}
    if (id) {
      const {basis:followedVersion,snapshot} = bases.get(id)
      item.translation = {id,version,basis:followedVersion,updateWaiting,...(sentBack && {sentBack})}
      if (snapshot) Object.assign(item,changedSections(JSON.parse(snapshot),live))
    }
    return item
  })
}

// The published texts someone can take up again. One of a translation that followed another version of its original than the
// draft does is left out: saved now, it would count as saying what the current original says.
const kept = `h.action='publish' AND h.snapshot IS NOT NULL AND json_extract(h.snapshot,'$.basis') IS json_extract(a.draft,'$.basis')`
// The latest 50 entries, and the latest 50 published texts however many checks came after them.
const newest = 'SELECT rowid FROM history WHERE article=? ORDER BY time DESC,rowid DESC LIMIT 50'
export async function history(db, article) {
  const {results} = await db.prepare(`SELECT h.version,h.action,h.person,h.agent,h.reason,h.sources,h.time,${kept} AS kept,
      EXISTS (SELECT 1 FROM returned WHERE article=h.article AND version=h.version) AS sentBack
    FROM history h JOIN answers a ON a.id=h.article WHERE h.article=? AND (h.rowid IN (${newest})
      OR h.rowid IN (${newest.replace('WHERE',"WHERE action='publish' AND")})) ORDER BY h.time DESC,h.rowid DESC`).bind(article,article,article).all()
  return results.map(({sentBack,...row}) => ({...entry(row),kept:!!row.kept,...(sentBack && {sentBack:true})}))
}

export async function publishedText(db, article, version) {
  const row = await db.prepare(`SELECT h.snapshot FROM history h JOIN answers a ON a.id=h.article
    WHERE h.article=? AND h.version=? AND ${kept}`).bind(article,version).first()
  if (!row) throw new Problem(404,'That text is not available. Reload to see the current history.','textGone')
  const text = JSON.parse(row.snapshot)
  return Object.fromEntries(Object.keys(limits).map(key => [key,text[key] ?? '']))
}
const same = (a, b) => [...Object.keys(limits),'basis'].every(key => (a[key] ?? '') === (b[key] ?? ''))

// Whether a draft just saved is the first that waits since its article was created, published, withdrawn, put back or sent back.
export async function firstDraft(db, {id,version,publishedVersion}) {
  if (version === publishedVersion) return false
  const before = await db.prepare(`SELECT action,snapshot IS NOT NULL
    OR EXISTS (SELECT 1 FROM returned WHERE article=history.article AND version=history.version) AS settled FROM history WHERE article=? AND version<? AND action<>'check'
    ORDER BY version DESC LIMIT 1`).bind(id,version).first()
  return before?.action !== 'save' || !!before.settled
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

// A published text is kept with the revisions its sources had, for whoever takes it up again.
function log(db, action, by, snapshot, version, state, ...args) {
  const kept = action !== 'publish' ? '?' :
    "json_set(?,'$.follows',json((SELECT json_group_object(source,follows) FROM relies WHERE article=answers.id AND follows IS NOT NULL)))"
  return db.prepare(`INSERT OR IGNORE INTO history(article,version,action,person,agent,reason,sources,time,snapshot)
    SELECT id,${version},?,?,?,?,?,?,${kept} FROM answers WHERE id=? AND ${state} RETURNING article`)
    .bind(action,by.person,by.agent ?? null,by.reason ?? null,by.sources?.length ? JSON.stringify(by.sources) : null,
      Date.now(),snapshot,...args)
}

// A row never changes its language. A caller that names the language of the text it holds gets that row,
// or a refusal that names the right one.
async function guard(db, id, lang, translates, [first,...others] = []) {
  if (lang == null && translates == null) return
  if (lang != null && lang !== first && !others.includes(lang)) throw new Problem(400,'Name one of the languages of this site.')
  const row = await db.prepare('SELECT t.origin,t.lang FROM answers a LEFT JOIN translations t ON t.id=a.id WHERE a.id=?').bind(id).first()
  if (!row) return
  const own = row.lang ?? first
  if (translates != null && translates !== row.origin) {
    throw new Problem(409,'This id is not a translation of that guide. Read the drafts again.','wrongLanguage')
  }
  if (lang == null || lang === own) return
  const origin = row.origin ?? id
  const right = await (lang === first ? db.prepare('SELECT id,version FROM answers WHERE id=?').bind(origin) :
    db.prepare('SELECT a.id,a.version FROM translations t JOIN answers a ON a.id=t.id WHERE t.origin=? AND t.lang=?').bind(origin,lang)).first()
  throw new Problem(409,'This id is the '+own+' text of the guide. '+(right ? 'Its '+lang+' text is '+right.id+' at version '+right.version+'.' :
    'It has no '+lang+' translation yet. Create one with translates, lang and basis.'),'wrongLanguage')
}

// The language an article is written in and whether it is an original, or nothing for an unknown id.
export async function languageOf(db, id, first) {
  const row = await db.prepare('SELECT t.lang FROM answers a LEFT JOIN translations t ON t.id=a.id WHERE a.id=?').bind(id).first()
  return row && {lang:row.lang ?? first, original:!row.lang}
}

// A revision enters the record through record_source, or from a guide that names a source no other guide names.
// So one guide's draft cannot quietly move a source forward for the others, or back to what an agent read earlier.
async function unmoved(db, relies) {
  const {results} = await db.prepare(`SELECT source,revision FROM revisions WHERE seq IN
    (SELECT MAX(seq) FROM revisions WHERE source IN (SELECT source FROM relies WHERE source IN (SELECT value FROM json_each(?))) GROUP BY source)`)
    .bind(JSON.stringify(relies.map(item => item.source))).all()
  for (const {source,revision} of results) {
    if (relies.find(item => item.source === source).revision !== revision) {
      throw new Problem(409,source+' is recorded at revision '+revision+'. Read it again, or call record_source with its new revision first.','sourceMoved')
    }
  }
}
const cited = (by, relies) => relies?.length ? {...by,sources:[...by.sources ?? [],...relies.map(item => item.source+' @ '+item.revision)]} : by
// Statements that replace the sources of an article's live text or of its draft, under the condition of the change they belong to.
function rest(db, article, relies, column, by, state, ...args) {
  const list = JSON.stringify(relies.map(item => item.source))
  // A source the check of a live text adds holds for the draft made from that text too, if the draft has a list.
  const other = column === 'follows' ? '(SELECT ? WHERE EXISTS (SELECT 1 FROM relies WHERE article=? AND drafted IS NOT NULL))' : 'NULL'
  return [
    ...relies.map(item => db.prepare(`INSERT INTO revisions(source,revision,person,agent,reason,time) SELECT ?,?,?,?,?,? WHERE ${state}
      AND NOT EXISTS (SELECT 1 FROM relies WHERE source=?) AND ? IS NOT (SELECT revision FROM revisions WHERE source=? ORDER BY seq DESC LIMIT 1)`)
      .bind(item.source,item.revision,by.person,by.agent ?? null,by.reason ?? null,Date.now(),...args,item.source,item.revision,item.source)),
    ...relies.map(item => db.prepare(`INSERT INTO relies(article,source,${column},${column === 'follows' ? 'drafted' : 'follows'})
      SELECT ?,?,?,${other} WHERE ${state} ON CONFLICT(article,source) DO UPDATE SET ${column}=excluded.${column}`)
      .bind(article,item.source,item.revision,...(column === 'follows' ? [item.revision,article] : []),...args)),
    db.prepare(`UPDATE relies SET ${column}=NULL WHERE article=? AND source NOT IN (SELECT value FROM json_each(?)) AND ${state}`).bind(article,list,...args),
    db.prepare(`DELETE FROM relies WHERE article=? AND follows IS NULL AND drafted IS NULL AND ${state}`).bind(article,...args)
  ]
}

// Every source a guide names, at its latest revision, with the guides that name it. A withdrawn guide has no live text to follow it.
export async function sourceList(db) {
  const {results} = await db.prepare(`SELECT r.source,v.revision,v.person,v.agent,v.reason,v.time,
    json_group_array(json_object('id',a.id,'slug',a.slug,'title',json_extract(COALESCE(a.live,a.draft),'$.title'),
      'revision',CASE WHEN a.live IS NULL THEN NULL ELSE r.follows END,'drafted',CASE WHEN ${waits} THEN r.drafted END)) AS guides
    FROM relies r JOIN answers a ON a.id=r.article JOIN revisions v ON v.seq=(SELECT MAX(seq) FROM revisions WHERE source=r.source)
    WHERE r.follows IS NOT NULL OR ${waits} GROUP BY r.source ORDER BY r.source`).all()
  return results.map(({guides,...row}) => ({...row,guides:JSON.parse(guides).sort((a,b) => a.slug < b.slug ? -1 : 1)}))
}

// The same revision twice in a row, or a source no guide names, records nothing. An earlier revision after
// another one is a change like any other: that is a revert.
export async function recordSource(db, item, by, days, languages) {
  const [{source,revision}] = reliance([item])
  const {results} = await db.prepare(`INSERT INTO revisions(source,revision,person,agent,reason,time) SELECT ?,?,?,?,?,?
    WHERE EXISTS (SELECT 1 FROM relies WHERE source=?) AND ? IS NOT (SELECT revision FROM revisions WHERE source=? ORDER BY seq DESC LIMIT 1)
    RETURNING seq`).bind(source,revision,by.person,by.agent ?? null,by.reason,Date.now(),source,revision,source).all()
  const due = (await dueArticles(db,days,languages)).filter(a => a.sourceChanges?.some(change => change.source === source))
  return {source,revision,recorded:results.length > 0,guides:due}
}

export async function recordCheck(db, id, by, days, languages, lang, list) {
  const relies = reliance(list)
  if (typeof id !== 'string') throw new Problem(400,'ID required.')
  await guard(db,id,lang,null,languages)
  if (relies) await originalOnly(db,id)
  if (relies) await unmoved(db,relies)
  const named = JSON.stringify(relies?.map(item => item.source) ?? [])
  if (relies?.length) {
    // A source this check adds goes to a waiting draft that has a list of its own too.
    const {drafted,added} = await db.prepare(`SELECT (SELECT COUNT(*) FROM relies WHERE article=? AND drafted IS NOT NULL) AS drafted,
      (SELECT COUNT(*) FROM json_each(?) WHERE value NOT IN (SELECT source FROM relies WHERE article=?)) AS added`).bind(id,named,id).first()
    if (drafted && added && drafted+added > 20) throw new Problem(400,'The waiting draft of this guide names '+drafted+' sources and can have 20. Add fewer, or have the draft published first.')
  }
  // Only the revisions someone compared settle a changed source, never whatever is recorded by now.
  if (!relies && (await db.prepare(current+' WHERE a.id=?').bind(id).all()).results.some(row => described(row,days,languages).sourceChanges)) {
    throw new Problem(409,'A source of this guide changed. Give relies: every source it rests on, each at the revision you compared.','sourceMoved')
  }
  // A page or an agent that read the guide before a source was added must not take that source away. An empty list says so on purpose.
  const left = 'SELECT source FROM relies WHERE article=? AND follows IS NOT NULL AND source NOT IN (SELECT value FROM json_each(?))'
  const [complete,...rests] = relies?.length ? [' AND NOT EXISTS ('+left+')',id,named] : ['']
  const live = 'EXISTS (SELECT 1 FROM answers WHERE id=? AND live IS NOT NULL)'+complete
  const results = await db.batch([
    log(db,'check',cited(by,relies),null,'liveVersion','live IS NOT NULL'+complete,id,...rests),
    ...(relies ? rest(db,id,relies,'follows',by,live,id,...rests) : []),
    db.prepare(current+' WHERE a.id=?').bind(id)
  ])
  const written = results[0].results[0], row = results.at(-1).results[0]
  if (row?.publishedVersion == null) throw new Problem(409,'Only a published article can be checked.')
  const kept = !written && relies?.length && await db.prepare(left+' ORDER BY source').bind(id,named).first()
  if (kept) throw new Problem(409,'This guide also names '+kept.source+'. Add it at the revision you compared. To remove a source, record a check with an empty list first.','sourceMoved')
  if (!written) throw new Problem(500,'The check was not recorded. Try again.')
  return described(row,days,languages)
}

async function originalOnly(db, id) {
  if (await db.prepare('SELECT 1 FROM translations WHERE id=?').bind(id).first()) {
    throw new Problem(400,'Only an original names its sources. A translation follows its original.')
  }
}

// The address of a guide never changes, so it says what the guide says. The second, for when that one is taken, ends in characters of the id.
function addresses(title, id) {
  const words = title.toLowerCase().replace(/['’]/g,'').replaceAll('ß','ss').normalize('NFD').replace(/\p{M}/gu,'').match(/[a-z0-9]+/g) ?? ['article']
  const within = max => {
    let kept = words[0].slice(0,max)
    for (const word of words.slice(1)) {
      if (kept.length+1+word.length > max) break
      kept += '-'+word
    }
    return kept
  }
  return [within(80),within(71)+'-'+id.slice(0,8)]
}

// A translation whose original is not live.
const waiting = 'SELECT 1 FROM translations t JOIN answers o ON o.id=t.origin WHERE t.id=? AND o.live IS NULL'

export async function mutate(db, data, by, days, languages = []) {
  const [first,...others] = languages
  const {action} = data
  const a = action === 'save' ? data.article : data
  if (!a || typeof a !== 'object') throw new Problem(400,'Article required.')
  let sql, args
  let previous, stored
  let id = a.id, live = null, link = []
  // The sources of an earlier published text someone took up again, each at the revision that text followed.
  let taken = null
  // Set when a save puts the draft back to the text readers see: the published version that text had.
  let settled = null
  // Beside the article, never inside it: an entry read from the list can be sent back as it is.
  const relies = action === 'save' ? reliance(data.relies,1) : undefined
  if (relies) {
    if (a.translates != null) throw new Problem(400,'Only an original names its sources. A translation follows its original.')
    if (a.id != null) await originalOnly(db,a.id)
    // A refused save must leave its sources unwritten.
    if (a.basis != null) throw new Problem(400,'Only a translation has a basis.')
    await unmoved(db,relies)
  }
  if (action !== 'save' || a.id != null) {
    if (!Number.isSafeInteger(a.version) || typeof a.id !== 'string') throw new Problem(400,'ID and version required.')
    await guard(db,a.id,a.lang,a.translates,languages)
    // Read and write against the same version. A concurrent edit fails the UPDATE.
    const row = await db.prepare(`SELECT a.draft,a.live,a.liveVersion,${refusal} AS refused FROM answers a WHERE a.id=? AND a.version=?`).bind(a.id,a.version).first()
    if (!row) throw new Problem(409,'The article changed. Refresh before retrying.')
    previous = JSON.parse(row.draft)
    stored = row
    if (!previous.sectionIds) Object.assign(previous,identifySections(previous.body,JSON.parse(row.live)))
  }
  if (action === 'save') {
    const draft = Object.fromEntries(Object.entries(limits).map(([key,max]) =>
      [key,field(key,a[key] ?? '',max,key === 'title' || key === 'body')]))
    Object.assign(draft,identifySections(draft.body,previous))
    if (a.id == null) {
      id = crypto.randomUUID()
      const [slug,other] = a.slug == null ? addresses(draft.title,id) : [a.slug,a.slug]
      if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug)) throw new Problem(400,'Invalid slug. Use up to 80 lowercase letters a–z, digits and hyphens.')
      // Chosen while it is written, so two people saving the same title at once both keep their guide.
      const free = 'CASE WHEN EXISTS (SELECT 1 FROM answers WHERE slug=?) THEN ? ELSE ? END'
      sql = `INSERT INTO answers(id,slug,draft,version,updated) VALUES(?,${free},?,1,?) ON CONFLICT DO NOTHING`
      args = [id,slug,other,slug,JSON.stringify(draft),Date.now()]
      if (a.translates != null) {
        if (typeof a.translates !== 'string' || !others.includes(a.lang) || !Number.isSafeInteger(a.basis)) {
          throw new Problem(400,'A translation names the original, one of the other languages of this site and the published version it follows.')
        }
        // The link is written first and only for a live original at that version with no translation in this language.
        // The article exists only if its link does.
        link = [db.prepare(`INSERT INTO translations(id,origin,lang) SELECT ?,id,? FROM answers
          WHERE id=? AND liveVersion=? AND id NOT IN (SELECT id FROM translations)
            AND NOT EXISTS (SELECT 1 FROM answers WHERE slug=?) ON CONFLICT DO NOTHING`).bind(id,a.lang,a.translates,a.basis,other)]
        sql = `INSERT INTO answers(id,slug,draft,version,updated) SELECT ?,${free},?,1,? FROM translations WHERE id=? ON CONFLICT DO NOTHING`
        args = [id,slug,other,slug,JSON.stringify({...draft,basis:a.basis}),Date.now(),id]
      } else if ((a.lang ?? first) !== first || a.basis != null) {
        throw new Problem(400,'A new guide is written in the default language. A translation names its original with translates, lang and basis.')
      }
    } else {
      if (previous.basis != null) draft.basis = previous.basis
      if (a.product === undefined) draft.product = previous.product ?? ''
      if (a.basis != null && !Number.isSafeInteger(a.basis)) throw new Problem(400,'The basis is the published version of the original.')
      if (a.basis != null) draft.basis = a.basis
      // A version is sent back when it is made and stays so. The write below holds only at this version, so no refusal slips in between.
      if (data.agent && stored.refused && same(draft,previous)) {
        throw new Problem(409,'A reviewer sent this draft back: '+JSON.parse(stored.refused).reason+' The text is still the same, so nothing was saved. Answer the reason with a corrected text, or leave the draft alone.')
      }
      const open = !relies && stored.live && JSON.parse(stored.live)
      if (open && same(draft,open)) {
        settled = stored.liveVersion
        live = stored.live
      }
      else if (data.taken != null) {
        if (relies) throw new Problem(400,'A text brought back keeps the sources it had. Send taken without relies.')
        const from = Number.isSafeInteger(data.taken) && await db.prepare("SELECT snapshot FROM history WHERE article=? AND version=? AND action='publish'")
          .bind(id,data.taken).first()
        if (!from) throw new Problem(400,'Name the published version this text comes from.')
        const text = JSON.parse(from.snapshot)
        // The text readers see now has not gone back to anything: only what the draft it replaces rested on goes.
        taken = open && same(text,open) ? 'live' : JSON.stringify(text.follows ?? {})
      }
      // With nothing left to review, the published version moves along, so that it still equals the version.
      sql = settled == null ? 'UPDATE answers SET draft=?, updated=?, version=version+1 WHERE id=? AND version=?' :
        'UPDATE answers SET draft=?, updated=?, version=version+1, liveVersion=version+1 WHERE id=? AND version=?'
      args = [live ?? JSON.stringify(draft),Date.now(),a.id,a.version]
      if (a.basis != null) {
        // The draft follows that version only if it is still the live one when the draft is written.
        sql += ' AND EXISTS (SELECT 1 FROM translations t JOIN answers o ON o.id=t.origin WHERE t.id=? AND o.liveVersion=?)'
        args.push(a.id,a.basis)
      }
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
  // The sources of an existing article are written just before it, while it is still at the version this change expects.
  const held = 'EXISTS (SELECT 1 FROM answers WHERE id=? AND version=?)'
  // What the dropped draft rested on goes with it. A translation that followed the published text follows it under its new number.
  const follow = column => db.prepare(`UPDATE answers SET ${column}=json_set(${column},'$.basis',?) WHERE id IN (SELECT id FROM translations WHERE origin=?)
    AND json_extract(${column},'$.basis')=? AND ${held}`).bind(a.version+1,id,settled,id,a.version)
  // A source only one of the two texts names counts as changed, until someone checks the guide against it. Nobody may have
  // recorded what happened to a source since the guide stopped naming it.
  const earlier = () => taken === 'live' ? rest(db,id,[],'drafted',by,held,id,a.version) : [
    db.prepare(`DELETE FROM relies WHERE article=? AND follows IS NULL AND ${held}`).bind(id,id,a.version),
    db.prepare(`UPDATE relies SET drafted=COALESCE((SELECT value FROM json_each(?) WHERE key=relies.source),'unrecorded')
      WHERE article=? AND follows IS NOT NULL AND ${held}`).bind(taken,id,id,a.version),
    db.prepare(`INSERT INTO relies(article,source,drafted) SELECT ?,key,'unrecorded' FROM json_each(?) WHERE ${held} ON CONFLICT(article,source) DO NOTHING`)
      .bind(id,taken,id,a.version)
  ]
  const rests = taken != null ? earlier() : settled != null ? [...rest(db,id,[],'drafted',by,held,id,a.version),follow('draft'),follow('live'),
    db.prepare(`UPDATE history SET snapshot=json_set(snapshot,'$.basis',?) WHERE action='publish' AND article IN (SELECT id FROM translations WHERE origin=?)
      AND json_extract(snapshot,'$.basis')=? AND ${held}`).bind(a.version+1,id,settled,id,a.version)] :
    relies ? rest(db,id,relies,'drafted',by,held,id,a.id == null ? 1 : a.version) : action !== 'publish' ? [] : [
    // Publishing moves the live text to the revisions its draft names. A draft that names none leaves them alone.
    db.prepare(`DELETE FROM relies WHERE article=? AND drafted IS NULL AND ${held}
      AND EXISTS (SELECT 1 FROM relies d WHERE d.article=? AND d.drafted IS NOT NULL)`).bind(id,id,a.version,id),
    db.prepare(`UPDATE relies SET follows=drafted,drafted=NULL WHERE article=? AND drafted IS NOT NULL AND ${held}`).bind(id,id,a.version)
  ]
  // The text that waits from here on starts from the published one, so it takes over no list an older version left.
  const left = a.id == null ? [] : ['DELETE FROM relies WHERE follows IS NULL','UPDATE relies SET drafted=NULL WHERE drafted IS NOT NULL'].map(start =>
    db.prepare(start+' AND article=? AND EXISTS (SELECT 1 FROM answers WHERE id=? AND version=? AND version=liveVersion)').bind(id,id,a.version))
  const before = [...link,...left,...(a.id == null ? [] : rests)]
  const results = await db.batch([
    ...before,
    db.prepare(sql+' RETURNING id').bind(...args),
    log(db,action,cited(by,relies),live,'version','version=?',id,a.id == null ? 1 : a.version+1),
    ...(a.id == null ? rests : []),
    db.prepare(current+' WHERE a.id=?').bind(id)
  ])
  const changed = results[before.length].results[0], row = results.at(-1).results[0]
  if (changed) return described(row,days,languages)
  if (link.length) {
    const existing = await db.prepare(`SELECT t.id,a.version FROM translations t JOIN answers a ON a.id=t.id
      WHERE t.origin=? AND t.lang=?`).bind(a.translates,a.lang).first()
    if (existing) throw new Problem(409,'This guide already has a translation in '+a.lang+': '+existing.id+' at version '+existing.version+'.','translationExists')
  }
  if (a.id == null && a.slug && await db.prepare('SELECT 1 FROM answers WHERE slug=?').bind(a.slug).first()) {
    throw new Problem(409,'The address '+a.slug+' is taken. Choose another, or edit the guide that has it.')
  }
  if (link.length) throw new Problem(409,'The original is not published at that version. Refresh before retrying.')
  if (action === 'save' && a.basis != null && row) {
    const original = await db.prepare('SELECT o.liveVersion AS version FROM translations t JOIN answers o ON o.id=t.origin WHERE t.id=?').bind(a.id).first()
    if (!original) throw new Problem(400,'Only a translation has a basis.')
    if (original.version == null) throw new Problem(409,'The original is not published. A translation can follow only a published version.','originalFirst')
    if (original.version !== a.basis) {
      throw new Problem(409,'The original is now published at version '+original.version+'. Read it again and save with that basis.','originalMoved')
    }
  }
  if (action === 'publish' && await db.prepare(waiting).bind(a.id).first()) {
    throw new Problem(409,'Publish the original before its translation.','originalFirst')
  }
  throw new Problem(409,'The article changed or its URL is taken. Refresh before retrying.')
}

// A reviewer answers a waiting draft with a reason. The text, its sources and what readers see stay as they are.
// A second refusal corrects the reason: the newest counts and history keeps both. A text a reviewer withdrew is no draft to answer.
export async function sendBack(db, {id,version,lang}, by, days, languages) {
  if (!Number.isSafeInteger(version) || typeof id !== 'string') throw new Problem(400,'ID and version required.')
  await guard(db,id,lang,null,languages)
  const open = `a.id=? AND a.version=? AND ${waits}
    AND NOT EXISTS (SELECT 1 FROM history WHERE article=a.id AND version=a.version AND action='unpublish')`
  // One transaction, and the marker is written while the draft is still at the version the reviewer saw. Like the history entry
  // it can never land on a version somebody else wrote.
  const [marked,,,{results:[row]}] = await db.batch([
    db.prepare(`INSERT INTO returned(article,version) SELECT a.id,a.version+1 FROM answers a WHERE ${open}
      ON CONFLICT(article,version) DO UPDATE SET version=excluded.version RETURNING article`).bind(id,version),
    db.prepare('UPDATE answers SET version=version+1 WHERE id=? AND version=? AND EXISTS (SELECT 1 FROM returned WHERE article=? AND version=?)')
      .bind(id,version,id,version+1),
    log(db,'save',by,null,'version','version=? AND EXISTS (SELECT 1 FROM returned WHERE article=? AND version=?)',id,version+1,id,version+1),
    db.prepare(current+' WHERE a.id=?').bind(id)
  ])
  if (!marked.results.length) throw new Problem(409,'Only a draft that waits for a reviewer can be sent back, at its latest version. Refresh before retrying.')
  return described(row,days,languages)
}

// A proposal a reviewer turns down for good goes with its history. What readers have seen can only be unpublished.
export async function discard(db, {id,version}) {
  if (!Number.isSafeInteger(version) || typeof id !== 'string') throw new Problem(400,'ID and version required.')
  const [{results}] = await db.batch([
    db.prepare(`DELETE FROM answers AS a WHERE id=? AND version=? AND ${unseen} RETURNING id`).bind(id,version),
    ...['relies','translations','history','returned'].map(table => db.prepare(`DELETE FROM ${table} WHERE ${table === 'translations' ? 'id' : 'article'}=?
      AND NOT EXISTS (SELECT 1 FROM answers WHERE id=?)`).bind(id,id))
  ])
  if (!results.length) throw new Problem(409,'Only a guide that was never published can be deleted, at its latest version. Refresh before retrying.')
}

// For an edit of the original that changed no meaning: the same text, now following the live original, published at once.
export async function matchOriginal(db, {id,version,lang}, by, days, languages) {
  if (!Number.isSafeInteger(version) || typeof id !== 'string') throw new Problem(400,'ID and version required.')
  const row = await db.prepare(current+' WHERE a.id=?').bind(id).first()
  const article = row && described(row,days,languages)
  if (!article?.behind || article.version !== version || version !== article.publishedVersion) {
    throw new Problem(409,'Only a published translation that is behind, with no draft waiting, can be marked as matching. Refresh before retrying.')
  }
  const saved = await mutate(db,{action:'save',article:{...article,lang:lang ?? article.lang,basis:row.originalVersion}},by,days,languages)
  return mutate(db,{action:'publish',id,version:saved.version},by,days,languages)
}
