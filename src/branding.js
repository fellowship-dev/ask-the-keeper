import {Buffer} from 'node:buffer'
import {isWordmark} from '../public/header.js'
import {languageBase} from '../public/format.js'
import {shipped, text} from '../public/strings.js'
import {Problem, pairs} from './store.js'

// LANGUAGES lists the site's languages, the default first. Without a usable entry the site has the one language LOCALE names.
export function languages(env) {
  const listed = [...new Set(String(env.LANGUAGES ?? '').toLowerCase().split(',').map(code => code.trim()))]
    .filter(code => shipped.includes(code))
  return listed.length ? listed : [env.LOCALE==='es'?'es':'en']
}

// A reader can choose the default language and every other one that has a live translation.
// Another language may have a name and description of its own under settings.i18n. Everything else is shared.
// Its site also counts the default language's guides it has no translation of.
export async function branding(db,env,lang) {
  const row = await db.prepare('SELECT settings FROM branding WHERE id=1').first()
  const settings = row ? JSON.parse(row.settings) : {
    name:env.SITE_NAME || 'Ask the Keeper', description:env.DESCRIPTION || '',
    accent:'#00685e', support:'', attribution:true, logo:'', favicon:'', revision:0
  }
  const configured = languages(env)
  const [first] = configured
  const links = await pairs(db,configured)
  const open = configured.filter(code => code === first || links.some(pair => pair.lang === code))
  const locale = open.includes(lang) ? lang : first
  const site = {...settings, ...settings.i18n?.[locale], locale, languages:open, default:first, base:languageBase(locale,first)}
  if (locale !== first) {
    const {total} = await db.prepare('SELECT COUNT(*) AS total FROM answers WHERE live IS NOT NULL AND id NOT IN (SELECT id FROM translations)').first()
    site.untranslated = total - links.filter(pair => pair.lang === locale).length
    // The order names topics of the originals. A translated topic takes the place of the one it translates.
    if (site.topics?.length) {
      const {results} = await db.prepare(`SELECT DISTINCT json_extract(o.live,'$.category') AS original,json_extract(a.live,'$.category') AS topic
        FROM translations t JOIN answers a ON a.id=t.id JOIN answers o ON o.id=t.origin WHERE t.lang=? AND a.live IS NOT NULL AND o.live IS NOT NULL
        ORDER BY topic`).bind(locale).all()
      // A guide without a topic is found under the general one of its language.
      site.topics = [...new Set(site.topics.flatMap(name => results.filter(row => (row.original || text(first).general) === name).map(row => row.topic || text(locale).general)))]
    }
    if (site.guides) site.guides = site.guides.flatMap(slug => links.filter(pair => pair.lang === locale && pair.original === slug).map(pair => pair.slug))
  }
  return site
}

const limits = {name:80, description:320}
// The names and descriptions of the site's other languages, as {de:{name,description}}. An empty field uses the shared one.
function overrides(value,others) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const kept = {}
  for (const [code,fields] of Object.entries(value)) {
    if (!others.includes(code) || !fields || typeof fields !== 'object' || Array.isArray(fields) ||
        Object.keys(fields).some(key => !Object.hasOwn(limits,key))) invalid()
    const entry = {}
    for (const [key,max] of Object.entries(limits)) {
      const text = fields[key] ?? ''
      if (typeof text !== 'string' || text.length > max) invalid()
      if (text.trim()) entry[key] = text.trim()
    }
    if (Object.keys(entry).length) kept[code] = entry
  }
  return Object.keys(kept).length ? kept : undefined
}

// What the home page shows first, in this order: topics named as in the guides, or the addresses of originals.
// A name no guide uses does nothing.
function ordered(names, longest) {
  if (!Array.isArray(names) || names.length > 100 || names.some(name => typeof name !== 'string' || name.length > longest)) invalid()
  return [...new Set(names.map(name => name.trim()).filter(Boolean))]
}

function invalid() { throw new Problem(400,'Check the brand fields and HTTPS support link.','badBrand') }

const png = 'data:image/png;base64,'
// Both images are stored in one row, and a D1 backup writes a row as one statement. D1 loads none above 100,000 bytes.
const largest = {logo:44*1024, icon:24*1024}
function image(value,previous,icon) {
  if (!value) return ''
  if (value === previous) return null // preserve stored bytes
  if (typeof value !== 'string' || !value.startsWith(png)) invalid()
  const encoded = value.slice(png.length)
  let raw
  try {raw = atob(encoded)} catch { invalid() }
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
  const header = new DataView(bytes.buffer)
  if (bytes.length < 57 || bytes.length > (icon ? largest.icon : largest.logo) ||
      header.getUint32(0)!==0x89504e47 || header.getUint32(4)!==0x0d0a1a0a ||
      header.getUint32(8)!==13 || raw.slice(12,16)!=='IHDR' ||
      !header.getUint32(16) || header.getUint32(16)>(icon?256:1600) ||
      !header.getUint32(20) || header.getUint32(20)>(icon?256:800) ||
      raw.slice(-8,-4)!=='IEND') {
    throw new Problem(400,'Choose a smaller PNG image.')
  }
  return {encoded,wide:isWordmark(header.getUint32(16),header.getUint32(20))}
}

export async function saveBranding(db,env,site) {
  const previous = await branding(db,env)
  if (!site || typeof site.name!=='string' || !site.name.trim() || site.name.length>limits.name ||
      typeof site.description!=='string' || site.description.length>limits.description ||
      typeof site.attribution!=='boolean' || typeof site.support!=='string' || site.support.length>500 ||
      typeof site.accent!=='string' || !/^#[0-9a-f]{6}$/i.test(site.accent) ||
      typeof site.logo!=='string' || typeof site.favicon!=='string') invalid()
  if (site.support) {
    let url
    try {url = new URL(site.support)} catch { invalid() }
    if (!/^https:\/\//i.test(site.support) || url.username || url.password || /[\s\\]/.test(site.support)) invalid()
  }
  const conflict = () => {throw new Problem(409,'Settings changed. Reload before publishing.')}
  if (site.revision !== previous.revision) conflict()
  const topics = site.topics === undefined ? previous.topics : ordered(site.topics,64)
  const guides = site.guides === undefined ? previous.guides : ordered(site.guides,200)
  const logo = image(site.logo,previous.logo,false)
  const favicon = image(site.favicon,previous.favicon,true)
  const revision = previous.revision + 1
  // A request without i18n keeps the stored names and descriptions of the other languages. One that names them replaces
  // those of the site's languages and keeps the texts of a language that is no longer configured.
  const others = languages(env).slice(1)
  const stored = Object.entries(previous.i18n ?? {})
  const named = site.i18n === undefined ? stored : [...stored.filter(([code]) => !others.includes(code)),...Object.entries(overrides(site.i18n,others) ?? {})]
  const i18n = named.length ? Object.fromEntries(named) : undefined
  const settings = {
    name:site.name.trim(), description:site.description.trim(), support:site.support,
    accent:site.accent, attribution:site.attribution, revision,
    coast:typeof site.coast==="boolean" ? site.coast : previous.coast ?? !site.logo,
    wordmark:logo===null ? !!previous.wordmark : !!logo.wide,
    logo:site.logo?'/brand/logo.png?v='+revision:'',
    favicon:site.favicon?'/brand/favicon.png?v='+revision:'',
    ...(i18n && {i18n}), ...(topics?.length && {topics}), ...(guides?.length && {guides})
  }
  const row = await db.prepare(`INSERT INTO branding (id,settings,logo,favicon,revision)
    VALUES (1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET settings=excluded.settings,
    logo=COALESCE(excluded.logo,branding.logo),favicon=COALESCE(excluded.favicon,branding.favicon),
    revision=excluded.revision WHERE branding.revision=? RETURNING revision`)
    .bind(JSON.stringify(settings),logo?.encoded ?? logo,favicon?.encoded ?? favicon,revision,previous.revision).first()
  if (!row) conflict()
  const {locale,languages:offered,default:first,base} = previous
  return {...settings,locale,languages:offered,default:first,base}
}

export async function brandImage(db,path) {
  const column = path==='/brand/logo.png' ? 'logo' : 'favicon'
  const row = await db.prepare('SELECT '+column+' AS encoded FROM branding WHERE id=1').first()
  if (!row?.encoded) throw new Problem(404,'Image unavailable.')
  return new Response(Buffer.from(row.encoded,'base64'),{
    headers:{'Content-Type':'image/png','Content-Security-Policy':"default-src 'none'; sandbox"}
  })
}

export function brandCSS({accent}) {
  const [r,g,b] = accent.slice(1).match(/../g).map(pair=>{
    const x = parseInt(pair,16)/255
    return x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4
  })
  const ink = .2126*r+.7152*g+.0722*b > .18 ? '#000' : '#fff'
  return new Response(':root{--accent:'+accent+';--on-accent:'+ink+'}',{
    headers:{'Content-Type':'text/css; charset=utf-8'}
  })
}
