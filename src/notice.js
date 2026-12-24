import {copy, column} from '../public/copy.js'
import {strings} from '../public/strings.js'

// Titles, reasons and sources come from agents. In a channel they must not start a line of their own, mention
// everyone or hide an address behind a word. A zero-width space takes those meanings away.
const plain = value => value.replace(/\s+/g,' ').trim().replace(/@/g,'@\u200b').replace(/\]\(/g,']\u200b(')
const list = guides => guides.slice(0,10).map(guide => plain(guide.title)).join(' · ')+(guides.length > 10 ? ' +'+(guides.length-10) : '')

// One message to the address in NOTICE_URL when something starts to wait for a person: `draft`, a guide with a first
// draft, or `guides` that a changed `source` made due. The caller decides that it starts to wait.
// The body is {"text"}, as Slack's incoming webhooks take it.
export async function notice(env, studio, language, {draft, source, guides, reason}) {
  const t = key => copy[key][column(language)]
  const lines = draft ?
    [t(draft.publishedVersion == null ? 'draft' : 'revision')+': '+plain(draft.title)+(draft.translates ? ' ('+strings[draft.lang].language+')' : ''),
      reason && t('reason')+': '+plain(reason)] :
    [t('due')+': '+list(guides), t('sourceMovedOn')+plain(source)+' ('+plain(reason)+')']
  const text = [...lines.filter(Boolean),studio].join('\n').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  try {
    if (!/^https:\/\//i.test(env.NOTICE_URL)) return console.warn('NOTICE_URL must start with https://. No message was sent.')
    const response = await fetch(new URL(env.NOTICE_URL),{method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),
      headers:{'content-type':'application/json'},body:JSON.stringify({text})})
    if (!response.ok) console.warn('NOTICE_URL answered '+response.status+'. The message was not sent again.')
  } catch (error) {
    // The change is saved. A message that does not arrive must not undo it, and the address is a secret.
    console.warn('The message to NOTICE_URL was not sent: '+error.name)
  }
}
