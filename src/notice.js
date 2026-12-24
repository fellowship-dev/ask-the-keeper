import {copy, column} from '../public/copy.js'
import {strings} from '../public/strings.js'

// Titles, reasons and sources come from agents. In a channel they must not start a line of their own, mention
// everyone or hide an address behind a word. A zero-width space takes those meanings away.
const plain = value => value.replace(/\s+/g,' ').trim().replace(/@/g,'@\u200b').replace(/\]\(/g,']\u200b(')
const list = guides => guides.slice(0,10).map(guide => plain(guide.title)).join(' · ')+(guides.length > 10 ? ' +'+(guides.length-10) : '')

// The lines about something that starts to wait for a person: `draft`, a guide with a first draft, or `guides` that a
// changed `source` made due.
// A named key that caused it is on a line of its own.
function said(t, {draft, source, guides, reason, key}) {
  const by = key ? [t('byKey')+plain(key)] : []
  if (!draft) return [t('due')+': '+list(guides),t('sourceMovedOn')+plain(source)+' ('+plain(reason)+')',...by]
  return [t(draft.publishedVersion == null ? 'draft' : 'revision')+': '+plain(draft.title)+(draft.translates ? ' ('+strings[draft.lang].language+')' : ''),
    ...(reason ? [t('reason')+': '+plain(reason)] : []),...by]
}

// One message to the address in NOTICE_URL about what `find` returns, or none when it returns nothing.
// The body is {"text"}, as Slack's incoming webhooks take it.
export async function notice(env, studio, language, find) {
  // The change is saved. Neither a lookup nor a message that fails may undo it, and the address is a secret.
  try {
    if (!/^https:\/\//i.test(env.NOTICE_URL)) return console.warn('NOTICE_URL must start with https://. No message was sent.')
    const change = await find()
    if (!change) return
    const text = [...said(key => copy[key][column(language)],change),studio].join('\n').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    const response = await fetch(new URL(env.NOTICE_URL),{method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),
      headers:{'content-type':'application/json'},body:JSON.stringify({text})})
    if (!response.ok) console.warn('NOTICE_URL answered '+response.status+'. The message was not sent again.')
  } catch (error) {
    console.warn('The message to NOTICE_URL was not sent: '+error.name)
  }
}
