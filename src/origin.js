import {Problem} from './store.js'

// The one reader of PUBLIC_ORIGIN: its origin, or null when it is not set. A slash or a path after the host does not count.
export function siteOrigin(env) {
  if (!env.PUBLIC_ORIGIN) return null
  const url = URL.canParse(env.PUBLIC_ORIGIN) ? new URL(env.PUBLIC_ORIGIN) : null
  // Without a scheme, `help.example.com:443` still parses, as an address of its own kind.
  if (url && /^https?:$/.test(url.protocol)) return url.origin
  throw new Problem(500,'PUBLIC_ORIGIN is not a web address. Set it to one with its scheme, such as https://help.example.com.')
}
