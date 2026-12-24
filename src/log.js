// What the log says about an error nobody expected: its kind and where it happened. A message can repeat what someone
// sent, such as a part of a body, so only one of the database is kept. That one names tables, never values.
export function failed(error) {
  const {name = 'Error', message = '', stack = ''} = error instanceof Error ? error : {}
  const at = message ? stack.indexOf(message) : -1
  const places = (at < 0 ? message ? '' : stack : stack.slice(at+message.length)).split('\n').filter(line => /^\s+at /.test(line)).slice(0,8)
  console.error(['Unexpected '+name+(/^D1_ERROR/.test(message) ? ': '+message : ''),...places].join('\n'))
}
