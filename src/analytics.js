import {topics} from '../public/topics.js'
import {Problem} from './store.js'

const articleEvents = ['view','read','copy','yes','no','first_open','result_open']
const searchEvents = ['search','miss']
const day = timestamp => new Date(timestamp).toISOString().slice(0,10)

// A search on another language's pages names that language, and its counter is kept apart as `de:billing`.
// The default language sends none, so a site with one language stores what it always did.
export async function record(db,data,[,...others] = []) {
  const {event,id,topic,lang} = data
  const search = searchEvents.includes(event)
  const named = search && others.includes(lang)
  if (Object.keys(data).length !== (named ? 3 : 2) || (search
    ? !topics.includes(topic)
    : !articleEvents.includes(event) || typeof id !== 'string' || id.length > 64)) {
    throw new Problem(400,'Invalid event.')
  }
  // SQL checks publication in the same statement as the increment. A visitor
  // cannot choose a date, an arbitrary counter name or a new dimension.
  const source = search ? 'SELECT ?,?,? WHERE 1' :
    'SELECT ?,?,id FROM answers WHERE id=? AND live IS NOT NULL'
  const row = await db.prepare(`INSERT INTO activity(day,event,dimension) ${source}
    ON CONFLICT(day,event,dimension) DO UPDATE SET total=total+1 RETURNING event`)
    .bind(day(Date.now()),event,search ? (named ? lang+':' : '')+topic : id).first()
  if (!row) throw new Problem(404,'Article unavailable.')
  return {ok:true}
}

function empty() {
  return Object.fromEntries([...articleEvents,...searchEvents].map(key=>[key,0]))
}
const ratio = (count,base) => base ? count/base : null
function summary(counts) {
  const {search,miss,first_open,result_open,...rest} = counts
  return {
    ...rest, searches:search+miss, matchedSearches:search, misses:miss,
    searchesWithOpen:first_open, resultOpens:first_open+result_open,
    missRate:ratio(miss,search+miss), openRate:ratio(first_open,search+miss),
    helpfulRate:ratio(counts.yes,counts.yes+counts.no),
    readRate:ratio(counts.read,counts.view)
  }
}

export async function report(db,days=7) {
  if (!Number.isInteger(days) || days<1 || days>90) throw new Problem(400,'Days must be between 1 and 90.')
  const now = Date.now()
  const from = day(now-(days-1)*86400000)
  const through = day(now)
  const {results} = await db.prepare(`SELECT day,event,dimension,total
    FROM activity WHERE day BETWEEN ? AND ? ORDER BY day`).bind(from,through).all()
  const totals = empty()
  const daily = new Map()
  const queries = new Map()
  const guides = new Map()
  for (const {day,event,dimension,total} of results) {
    if (!daily.has(day)) daily.set(day,empty())
    const groups = searchEvents.includes(event) ? queries : guides
    if (!groups.has(dimension)) groups.set(dimension,empty())
    for (const counters of [totals,daily.get(day),groups.get(dimension)]) counters[event] += total
  }
  const {results:articles} = await db.prepare(
    `SELECT id,slug,live IS NOT NULL AS published,(SELECT lang FROM translations WHERE id=answers.id) AS lang
      FROM answers WHERE published IS NOT NULL OR id IN (SELECT dimension FROM activity WHERE day BETWEEN ? AND ?)`
  ).bind(from,through).all()
  const byTopic = Array.from(queries,([dimension,{search,miss}])=>{
    const [topic,lang] = dimension.split(':').reverse()
    return {topic, ...(lang && {lang}), searches:search+miss, misses:miss, missRate:ratio(miss,search+miss)}
  }).sort((a,b)=>b.misses-a.misses || b.searches-a.searches)
  return {
    period:{from,through,days,timezone:'UTC'}, totals:summary(totals),
    daily:Array.from(daily,([day,counts])=>({day,...summary(counts)})),
    topics:byTopic,
    gaps:byTopic.filter(t=>t.misses>0).map(t=>(t.lang ? t.lang+':' : '')+t.topic),
    articles:articles.map(({id,slug,published,lang})=>{
      const {view,read,copy,yes,no,first_open,result_open} = guides.get(id) || empty()
      return {slug,...(lang && {lang}),published:Boolean(published),view,read,copy,yes,no,resultOpens:first_open+result_open,
        readRate:ratio(read,view),helpfulRate:ratio(yes,yes+no)}
    }).sort((a,b)=>b.no-a.no || b.view-a.view),
    notes:[
      'Anonymous browser events, not unique visitors or prevented tickets. Repeat visits and votes count. Earlier cookie-based votes are excluded.',
      'Searches settle after 1.5 seconds or on submission or selection. Topic labels are estimates. Miss and first-open rates divide by all searches.',
      'A read means 15 seconds with the tab visible and guide open. Read rate divides by views. Helpful rate divides yes votes by all votes.',
      'Rates are fractions or null without a denominator. Lost events, bots or date boundaries may distort them. Daily rows omit inactive dates.'
    ]
  }
}
