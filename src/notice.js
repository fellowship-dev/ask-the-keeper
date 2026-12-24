import {copy, column} from '../public/copy.js'

// One message to the address in NOTICE_URL when something starts to wait for a person: the first draft since a guide
// was last published, or the guides a changed source made due. Later edits of the same draft say nothing.
// The body is {"text"}, which Slack, Mattermost and Google Chat webhooks take. Slack reads <!channel> as a command.
export async function notice(env, studio, language, {draft, source}, reason) {
  const t = key => copy[key][column(language)]
  let lines
  if (draft) {
    if (draft.version !== (draft.publishedVersion ?? 0)+1) return
    lines = [t(draft.publishedVersion == null ? 'draft' : 'revision')+': '+draft.title, reason && t('reason')+': '+reason]
  } else {
    const {recorded, guides} = source
    if (!recorded || !guides.length) return
    const more = guides.length > 10 ? ' +'+(guides.length-10) : ''
    lines = [t('due')+': '+guides.slice(0,10).map(guide => guide.title).join(' · ')+more, t('sourceChanged')+source.source+' ('+reason+')']
  }
  const text = [...lines.filter(Boolean),studio].join('\n').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  try {
    const url = new URL(env.NOTICE_URL)
    if (url.protocol !== 'https:') return
    const response = await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),
      headers:{'content-type':'application/json'},body:JSON.stringify({text})})
    if (!response.ok) console.warn('NOTICE_URL answered '+response.status)
  } catch (error) {
    // The change is saved. A message that does not arrive must not undo it, and the address is a secret.
    console.warn('The message to NOTICE_URL was not sent: '+error.name)
  }
}
