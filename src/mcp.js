import {report} from './analytics.js'
import {rank} from '../public/search.js'
import {articlePath, compared, languageBase} from '../public/format.js'
import {behindTranslations, drafts, dueArticles, evidence, firstDraft, languageOf, mutate, published, recordCheck, recordSource, sourceList, Problem} from './store.js'

const string = {type:'string'}
function tool(name,description,properties,required=[]) {
  return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}}
}
const reason = {type:'string',minLength:1,maxLength:300}
const sources = {type:'array',maxItems:10,items:{type:'string',minLength:1,maxLength:300}}
const source = {type:'string',minLength:1,maxLength:200}
const revision = {type:'string',minLength:1,maxLength:100}
const relies = {type:'array',maxItems:20,items:{type:'object',properties:{source,revision},required:['source','revision'],additionalProperties:false},
  description:'Every source the text rests on, each at the revision you read: for a file, `app:src/tickets.js` and its Git blob hash. When a source is later recorded at another revision, this guide is due and no guide that leaves the source out is. In save_draft the list replaces the earlier one. In record_check it includes every source the article names. Originals only.'}
const slug = {type:'string',minLength:1,maxLength:80,description:'For a new guide only: its address, such as `change-sailing` for /a/change-sailing. Choose it when guides you draft together link to each other. It never changes. Without it the address is made from the title.'}
// A site with one language never needs `lang`. A site with several requires it with every `id`.
const lang = {type:'string',description:'A language code of this site. On a site with several languages it is required with `id`: the language of the text you hold.'}
const tools = [
  tool('search','Find published answers. Optionally filter by exact product name. With `lang`, search that language. Without it, the default language.',
    {query:string,product:string,lang},['query']),
  tool('usefulness_report','Anonymous search gaps, article views, reading, copies and feedback. Last 7 UTC days by default.',
    {days:{type:'integer',minimum:1,maximum:90}}),
  tool('list_drafts','Read internal drafts, including IDs, versions and the latest change to each. On a site with several languages each has its `lang`, a translation names its original under `translates` and says whether it is `behind`, and `lang` filters the list. A draft with `sentBack` was refused by a reviewer: it has the `person`, the `reason` and the `time`. Answer the reason with a corrected draft through save_draft, or leave the draft alone. Saving the same text again is refused. `change` stays the last change to the text.',{lang}),
  tool('save_draft','Create a private draft or replace it with all fields using id and version. Give the reason for the change and the sources it rests on. Both are recorded with the person who connected you, or as the key you use. Name what the text rests on in `relies`; without it the sources stay as they were. A reviewer publishes in Studio. To create a translation give `translates` (the id of the original), `lang` and `basis` (the published version of the original you translated), without id and version. To update one give its id and version, `lang`, and `basis` when the text now follows the live original. An id in another language than `lang` is refused and the error names the right id. The id of an original with the language of the original as `lang` edits the original itself, so a translation is never saved that way: pass the `save` arguments list_behind gives for it.',
    {id:string,version:{type:'integer'},slug,title:string,body:string,product:string,category:string,keywords:string,
      translates:string,lang,basis:{type:'integer'},reason,sources,relies},
    ['title','body','reason']),
  tool('list_due','Published articles due for a check, the longest wait first. An article is due when a source it relies on has changed, or when the newer of its last publish and its last check is older than REVIEW_DAYS days. Those with a changed source come first and list them under `sourceChanges`: the `source`, the revision the text `follows`, the latest `revision`, why it changed, and `draftWaiting`, true when a saved draft already follows it and only needs a reviewer. An article whose draft a reviewer refused has `sentBack`, as in list_drafts. They also have `check`: the id and the `relies` to give record_check, or save_draft with the correction, once you have compared the article with every source in it. Each has its public URL, when it was published and its last check under `checked`. Compare each with the real product, then call record_check or save_draft. `lang` filters the list.',{lang}),
  tool('list_behind','Translations to write on a site with several languages: for each published original, every language where the translation is missing, or is published from an older version of the original. Each has `save`, the arguments to pass to save_draft for that translation beside its text, reason and sources: `translates`, `lang` and `basis` for a missing one, its own `id`, `version`, `lang` and `basis` for an existing one. Each also has the live `original` to translate from, with its id as `originalId`, and `translation`: null when it is missing, otherwise its id, version and basis, `updateWaiting` when a saved draft only needs a reviewer, and `sentBack` when a reviewer refused that draft, as in list_drafts. A behind one also has `changed`, the headings of the sections of the original that changed or were added since the version the translation followed, `removed`, the headings that are gone, and `fields`, what else changed among title, product, category, keywords, opening (the text before the first heading) and order (the sequence of the sections). Translate only those and save with save_draft and the `save` arguments: `originalId` is the article in the default language and never the place for a translation. `lang` filters the list.',{lang}),
  tool('record_check','Record that you compared a published article with the real product and it is still correct. Give what you compared as the reason and add the sources you used. Both are recorded with the person who connected you, or as the key you use. A check changes no text and publishes nothing. `relies` sets the sources the article rests on, without touching the text. When one of them changed it is required: read each at its latest revision, then pass the list from `check` in list_due. If the article is wrong, use save_draft instead. An id in another language than `lang` is refused.',
    {id:string,lang,reason,sources,relies},['id','reason']),
  tool('list_sources','Every source a published or draft guide relies on, at its latest recorded revision, with the guides that name it and the revision each follows. Compare with the real sources, then call record_source for each one that changed.',{}),
  tool('record_source','Record that a source changed: its name as list_sources gives it, its new revision and what changed as the reason. Returns the guides that are now due because of it and no others. Recording the same revision again changes nothing. A source no guide relies on is not recorded. Going back to an earlier revision is a change, and settles the guides that still follow it. This edits and publishes nothing.',
    {source,revision,reason},['source','revision','reason'])
]
// What a key that only reports changed sources can call.
const sourceTools = tools.filter(({name}) => name==='list_sources' || name==='record_source')

// What the source check needs, and all such a key gets: no person, no reason and no title that readers cannot see.
const bare = ({source,revision,guides}) => ({source,revision,
  guides:guides.filter(guide => guide.revision).map(({id,slug,title,revision}) => ({id,slug,title,revision}))})

export async function rpc(db,msg,origin,by,days,languages,tell) {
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
  const full = (by.power ?? 'all')==='all'
  const own = full ? tools : sourceTools
  if (method==='tools/list') return reply({result:{tools:own}})
  if (method!=='tools/call') return fail(-32601,'Unknown method')
  const spec = tools.find(t=>t.name===params?.name)
  const args = params?.arguments ?? {}
  const content = (text,isError=false) => reply({result:{content:[{type:'text',text}],isError}})
  if (spec && !own.includes(spec)) return content('This key can only report changed sources, with list_sources and record_source.',true)
  if (!spec || typeof args!=='object' || Array.isArray(args) ||
      Object.keys(args).some(k=>!Object.hasOwn(spec.inputSchema.properties,k))) return fail(-32602,'Invalid tool or arguments')
  for (const [key,value] of Object.entries(args)) {
    const type = spec.inputSchema.properties[key].type
    if (type==='integer' ? !Number.isSafeInteger(value) : type==='array' ? !Array.isArray(value) : typeof value!==type) return fail(-32602,'Invalid field type')
  }
  if (spec.inputSchema.properties.version && ('id' in args)!==('version' in args)) return fail(-32602,'Supply id and version together')
  if (args.lang!==undefined && !languages.includes(args.lang)) return fail(-32602,'Unknown language. This site has '+languages.join(', '))
  const [first] = languages
  const url = (slug,code)=>origin+articlePath(slug,languageBase(code ?? first,first))
  const spoken = list=>args.lang===undefined ? list : list.filter(a=>(a.lang ?? first)===args.lang)
  const listed = ({id,slug,title,published,checked,lang,sentBack,sourceChanges,relies})=>
    ({id,slug,title,...(lang && {lang}),url:url(slug,lang),published,checked,...(sentBack && {sentBack}),
      ...(sourceChanges && {sourceChanges,check:{id,...(lang && {lang}),relies:compared(relies,sourceChanges)}})})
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
    else if (spec.name==='list_due') value = spoken(await dueArticles(db,days,languages)).map(listed)
    else if (spec.name==='list_sources') value = full ? await sourceList(db) : (await sourceList(db)).map(bare)
    else if (spec.name==='list_behind') value = (await behindTranslations(db,days,languages,args.lang)).map(({original:{slug,...original},...item})=>
      ({...item,original:{...original,url:url(slug)}}))
    else {
      const {reason,sources,relies,...article} = args
      let actor
      try { actor = {...by,...evidence(reason,sources)} } catch (error) { return fail(-32602,error.message) }
      // An app a person approved has its name there too, but only a key is said to be one.
      const keyName = by.person==='agent-key' ? by.agent : undefined
      if (spec.name==='record_source') {
        // A guide with a changed source was announced then. One that was due only for its age never was.
        const before = tell && new Set((await dueArticles(db,days,languages)).filter(a=>a.sourceChanges).map(a=>a.id))
        value = await recordSource(db,article,actor,days,languages)
        const guides = tell && value.recorded ? value.guides.filter(a=>!before.has(a.id)) : []
        if (guides.length) await tell(()=>({source:value.source,guides,reason:actor.reason,key:keyName}))
        if (full) value.guides = value.guides.map(listed)
        else {
          const due = new Set(value.guides.map(a=>a.id))
          const named = (await sourceList(db)).filter(item=>item.source===value.source).flatMap(item=>bare(item).guides)
          value.guides = named.filter(guide=>due.has(guide.id)).map(({id,slug,title})=>({id,slug,title}))
        }
      } else if (article.id!==undefined && article.slug!==undefined) {
        throw new Problem(400,'The address of a guide never changes. Leave out slug.')
      } else if (spec.name==='record_check') value = await recordCheck(db,article.id,actor,days,languages,article.lang,relies)
      else {
        value = await mutate(db,{action:'save',article,relies,agent:true},actor,days,languages)
        if (tell) await tell(async ()=>await firstDraft(db,value) && {draft:value,reason:actor.reason,key:keyName})
      }
    }
    return content(JSON.stringify(value))
  } catch (error) {
    if (error instanceof Problem) return content(error.message,true)
    throw error
  }
}
