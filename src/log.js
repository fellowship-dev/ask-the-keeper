// The mistakes in a setting that may be named in an answer and in the log. Each text is fixed, so it repeats no value.
export const faults = {
  origin:'PUBLIC_ORIGIN is not a web address. Set it to one with its scheme, such as https://help.example.com.'
}

// A name, a message and a stack can all repeat what someone sent. So the log gets only words from these lists: the kind
// of error, for the database a cause, and the files of this Worker with a line. The deployed Worker is one file, worker.js.
const kinds = ['TypeError','RangeError','SyntaxError','ReferenceError','URIError','AbortError','TimeoutError']
const causes = [
  [/no such (table|column)|has no column/i,'a table or a column is missing'],
  [/constraint/i,'a constraint refused the write'],
  [/too large|too big|SQLITE_FULL|maximum .*size/i,'a size limit was reached'],
  [/overloaded|too many|SQLITE_BUSY|locked/i,'the database is busy'],
  [/timed? ?out|reset|network|connection/i,'the database did not answer']
]
const files = ['analytics','app','branding','consent','keys','log','mcp','notice','origin','pages','pictures','store','team','worker']
const place = new RegExp('^\\s+at .*?\\b((?:'+files.join('|')+')\\.js:\\d{1,7}:\\d{1,7})\\)?$')

export function failed(error) {
  const {name,message = '',stack = ''} = error instanceof Error ? error : {}
  if (Object.values(faults).includes(message)) return console.error(message)
  const cause = /^D1_ERROR/.test(message) ? 'database: '+(causes.find(([sign]) => sign.test(message))?.[1] ?? 'another cause') : ''
  // The message comes first in a stack and can look like a place.
  const at = message ? stack.indexOf(message) : -1
  const places = (at < 0 ? message ? '' : stack : stack.slice(at+message.length)).split('\n').map(line => place.exec(line)?.[1]).filter(Boolean).slice(0,8)
  console.error(['Unexpected '+(cause || (kinds.includes(name) ? name : 'Error')),...places.map(where => '    at '+where)].join('\n'))
}
