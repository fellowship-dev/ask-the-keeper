import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {suggest} from '../public/search.js'

// A case names the guide a question should reach, or null when no guide answers it.
export function evaluate(catalog,cases) {
  if (!Array.isArray(cases) || !cases.length) throw new TypeError('Cases must be a list with at least one question.')
  for (const item of cases) {
    const fine = item && typeof item==='object' && typeof item.query==='string' && item.query.trim() &&
      (item.expect===null || (typeof item.expect==='string' && item.expect)) &&
      (item.product===undefined || typeof item.product==='string')
    if (!fine) throw new TypeError('Each case needs "query" and "expect" (a slug, or null when no guide answers it): '+JSON.stringify(item))
  }
  const rows = cases.map(({query,expect,product}) => {
    const slugs = suggest(catalog,query,product).map(a=>a.slug)
    return {query,expect,slugs,pass:expect===null ? !slugs.length : slugs.includes(expect)}
  })
  const answerable = rows.filter(r=>r.expect!==null)
  const controls = rows.filter(r=>r.expect===null)
  return {rows,answerable:answerable.length,hits:answerable.filter(r=>r.pass).length,
    controls:controls.length,misleading:controls.filter(r=>!r.pass).length}
}

export function accepted({answerable,hits,misleading},minimum=0.8,allowed=1) {
  return answerable>0 && hits/answerable>=minimum && misleading<=allowed
}

if (import.meta.url===pathToFileURL(process.argv[1] ?? '').href) {
  const [file,origin,minimum,allowed] = process.argv.slice(2)
  if (!file || !origin) {
    console.error('Usage: node scripts/eval-suggest.mjs cases.json https://your-help-center [minimum share, 0.8] [misleading controls allowed, 1]')
    process.exit(2)
  }
  // Only the public catalog is fetched. The questions never leave this machine.
  let result
  try {
    const cases = JSON.parse(await readFile(file,'utf8'))
    const response = await fetch(new URL('/api/public',origin))
    if (!response.ok) throw new Error('Public catalog unavailable: '+response.status)
    result = evaluate(await response.json(),cases)
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
  for (const r of result.rows) console.log((r.pass?'ok  ':'MISS')+'  '+(r.expect ?? '(none)')+'  <-  '+r.query+(r.pass?'':'  got: '+(r.slugs.join(', ') || 'nothing')))
  console.log(result.hits+' of '+result.answerable+' answerable questions reached their guide in the top three. '+
    result.misleading+' of '+result.controls+' questions with no guide were offered one.')
  process.exit(accepted(result,minimum===undefined?undefined:Number(minimum),allowed===undefined?undefined:Number(allowed)) ? 0 : 1)
}
