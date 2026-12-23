import {report} from './analytics.js'
import {rank} from '../public/search.js'
import {articlePath, languageBase} from '../public/format.js'
import {behindTranslations, drafts, dueArticles, evidence, languageOf, mutate, published, recordCheck, Problem} from './store.js'

const string = {type:'string'}
function tool(name,description,properties,required=[]) {
  return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}}
}
const reason = {type:'string',minLength:1,maxLength:300}
const sources = {type:'array',maxItems:10,items:{type:'string',minLength:1,maxLength:300}}
// A site with one language never needs `lang`. A site with several requires it with every `id`.
const lang = {type:'string',description:'A language code of this site. On a site with several languages it is required with `id`: the language of the text you hold.'}
const tools = [
  tool('search','Find published answers. Optionally filter by exact product name. With `lang`, search that language. Without it, the default language.',
    {query:string,product:string,lang},['query']),
  tool('usefulness_report','Anonymous search gaps, article views, reading, copies and feedback. Last 7 UTC days by default.',
    {days:{type:'integer',minimum:1,maximum:90}}),
  tool('list_drafts','Read internal drafts, including IDs, versions and the latest change to each. On a site with several languages each has its `lang`, a translation names its original under `translates` and says whether it is `behind`, and `lang` filters the list.',{lang}),
  tool('save_draft','Create a private draft or replace it with all fields using id and version. Give the reason for the change and the sources it rests on. Both are recorded with the person who connected you, or as the agent key when you use it. A reviewer publishes in Studio. To create a translation give `translates` (the id of the original), `lang` and `basis` (the published version of the original you translated), without id and version. To update one give its id and version, `lang`, and `basis` when the text now follows the live original. An id in another language than `lang` is refused and the error names the right id. The id of an original with the language of the original as `lang` edits the original itself, so a translation is never saved that way: pass the `save` arguments list_behind gives for it.',
    {id:string,version:{type:'integer'},title:string,body:string,product:string,category:string,keywords:string,
      translates:string,lang,basis:{type:'integer'},reason,sources},
    ['title','body','reason']),
  tool('list_due','Published articles due for a check, the longest wait first. An article is due when the newer of its last publish and its last check is older than REVIEW_DAYS days. Each has its public URL, when it was published and its last check under `checked`. Compare each with the real product, then call record_check or save_draft. `lang` filters the list.',{lang}),
  tool('list_behind','Translations to write on a site with several languages: for each published original, every language where the translation is missing, or is published from an older version of the original. Each has `save`, the arguments to pass to save_draft for that translation beside its text, reason and sources: `translates`, `lang` and `basis` for a missing one, its own `id`, `version`, `lang` and `basis` for an existing one. Each also has the live `original` to translate from, with its id as `originalId`, and `translation`: null when it is missing, otherwise its id, version and basis. A behind one also has `changed`, the headings of the sections of the original that changed or were added since the version the translation followed, `removed`, the headings that are gone, and `fields`, what else changed among title, product, category, keywords, opening (the text before the first heading) and order (the sequence of the sections). Translate only those and save with save_draft and the `save` arguments: `originalId` is the article in the default language and never the place for a translation. `lang` filters the list.',{lang}),
  tool('record_check','Record that you compared a published article with the real product and it is still correct. Give what you compared as the reason and add the sources you used. Both are recorded with the person who connected you, or as the agent key when you use it. A check changes no text and publishes nothing. If the article is wrong, use save_draft instead. An id in another language than `lang` is refused.',
    {id:string,lang,reason,sources},['id','reason'])
]
export async function rpc(db,msg,origin,by,days,languages) {
  const {id,method,params={}} = msg
  const reply = data => Response.json({jsonrpc:'2.0',id:id??null,...data})
  const fail = (code,message) => reply({error:{code,message}})
  if (msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600,'Invalid request')
  if (id === undefined) return new Response(null,{status:202})
  if (method==='initialize') return reply({result:{
    protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(params?.protocolVersion) ? params.protocolVersion : '2025-06-18',
    capabilities:{tools:{}},serverInfo:{name:'ask-the-keeper',version:'1.0.0'}
  }})
  if (method==='ping') return reply({result:{}})
  if (method==='tools/list') return reply({result:{tools}})
  if (method!=='tools/call') return fail(-32601,'Unknown method')
  const spec = tools.find(t=>t.name===params?.name)
  const args = params?.arguments ?? {}
  if (!spec || typeof args!=='object' || Array.isArray(args) ||
      Object.keys(args).some(k=>!Object.hasOwn(spec.inputSchema.properties,k))) return fail(-32602,'Invalid tool or arguments')
  for (const [key,value] of Object.entries(args)) {
    const type = spec.inputSchema.properties[key].type
    if (type==='integer' ? !Number.isSafeInteger(value) : type==='array' ? !Array.isArray(value) : typeof value!==type) return fail(-32602,'Invalid field type')
  }
  if (spec.inputSchema.properties.version && ('id' in args)!==('version' in args)) return fail(-32602,'Supply id and version together')
  if (args.lang!==undefined && !languages.includes(args.lang)) return fail(-32602,'Unknown language. This site has '+languages.join(', '))
  const content = (text,isError=false) => reply({result:{content:[{type:'text',text}],isError}})
  const [first] = languages
  const url = (slug,code)=>origin+articlePath(slug,languageBase(code ?? first,first))
  const spoken = list=>args.lang===undefined ? list : list.filter(a=>(a.lang ?? first)===args.lang)
  try {
    let value
    // Without `lang` nothing says which language the text is in, and the id of an original would take its translation's text.
    if (languages.length>1 && args.id!==undefined && args.lang===undefined) {
      const own = await languageOf(db,args.id,first)
      throw new Problem(400,'This site has several languages. '+(!own ? 'Send lang with id.' : !own.original ?
        'This id is the '+own.lang+' translation of its guide. Send lang '+own.lang+' with it.' : spec.name==='record_check' ?
        'This id is the '+own.lang+' original of its guide. Send lang '+own.lang+' with it to check the original.' :
        'This id is the '+own.lang+' original of its guide. With lang '+own.lang+' it edits the original itself. A translation is saved with translates, lang and basis, or with the id of the translation: take the `save` arguments of its list_behind entry.'))
    }
    if (spec.name==='search') {
      if (typeof args.query!=='string' || !args.query.trim() || args.query.length>160) return fail(-32602,'Enter a query of 1–160 characters')
      const {articles,signals} = await published(db,languages,args.lang)
      const scope = args.product === undefined ? articles : articles.filter(a=>(a.product || '')===args.product)
      value = rank(scope,args.query,signals,args.lang ?? first).slice(0,5).map(a=>({...a,url:url(a.slug,a.lang)}))
    } else if (spec.name==='usefulness_report') value = await report(db,args.days)
    else if (spec.name==='list_drafts') value = spoken(await drafts(db,days,languages))
    else if (spec.name==='list_due') value = spoken(await dueArticles(db,days,languages)).map(({id,slug,title,published,checked,lang})=>
      ({id,slug,title,...(lang && {lang}),url:url(slug,lang),published,checked}))
    else if (spec.name==='list_behind') value = (await behindTranslations(db,days,languages,args.lang)).map(({original:{slug,...original},...item})=>
      ({...item,original:{...original,url:url(slug)}}))
    else {
      const {reason,sources,...article} = args
      let actor
      try { actor = {...by,...evidence(reason,sources)} } catch (error) { return fail(-32602,error.message) }
      value = spec.name==='record_check' ? await recordCheck(db,article.id,actor,days,languages,article.lang) :
        await mutate(db,{action:'save',article},actor,days,languages)
    }
    return content(JSON.stringify(value))
  } catch (error) {
    if (error instanceof Problem) return content(error.message,true)
    throw error
  }
}
