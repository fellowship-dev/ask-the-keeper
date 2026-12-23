import {report} from './analytics.js'
import {rank} from '../public/search.js'
import {drafts, mutate, published, Problem} from './store.js'

const string = {type:'string'}
function tool(name,description,properties,required=[]) {
  return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}}
}
const tools = [
  tool('search','Find published answers. Optionally filter by exact product name.',{query:string,product:string},['query']),
  tool('usefulness_report','Anonymous search gaps, article views, reading, copies and feedback. Last 7 UTC days by default.',
    {days:{type:'integer',minimum:1,maximum:90}}),
  tool('list_drafts','Read internal drafts, including IDs, versions and the latest change to each.',{}),
  tool('save_draft','Create a private draft or replace it with all fields using id and version. Give the reason for the change and the sources it rests on. Both are recorded with the person who connected you. A reviewer publishes in Studio.',
    {id:string,version:{type:'integer'},title:string,body:string,product:string,category:string,keywords:string,
      reason:{type:'string',minLength:1,maxLength:300},
      sources:{type:'array',maxItems:10,items:{type:'string',minLength:1,maxLength:300}}},['title','body','reason'])
]
export async function rpc(db,msg,origin,by) {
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
  if (('id' in args)!==('version' in args)) return fail(-32602,'Supply id and version together')
  const content = (text,isError=false) => reply({result:{content:[{type:'text',text}],isError}})
  try {
    let value
    if (spec.name==='search') {
      if (typeof args.query!=='string' || !args.query.trim() || args.query.length>160) return fail(-32602,'Enter a query of 1–160 characters')
      const {articles,signals} = await published(db)
      const scope = args.product === undefined ? articles : articles.filter(a=>(a.product || '')===args.product)
      value = rank(scope,args.query,signals).slice(0,5).map(a=>({...a,url:origin+'/a/'+a.slug}))
    } else if (spec.name==='usefulness_report') value = await report(db,args.days)
    else if (spec.name==='list_drafts') value = await drafts(db)
    else {
      const {reason,sources=[],...article} = args
      if (!reason?.trim() || reason.length>300) return fail(-32602,'Give a reason of 1–300 characters')
      if (sources.length>10 || sources.some(s=>typeof s!=='string' || !s.trim() || s.length>300)) return fail(-32602,'Give up to 10 sources of 1–300 characters each')
      value = await mutate(db,{action:'save',article},{...by,reason:reason.trim(),sources})
    }
    return content(JSON.stringify(value))
  } catch (error) {
    if (error instanceof Problem) return content(error.message,true)
    throw error
  }
}
