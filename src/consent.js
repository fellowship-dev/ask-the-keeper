import {languages} from './branding.js'
import {escape} from '../public/format.js'
import {consent as asking,column} from '../public/copy.js'

// The page that asks a signed-in member whether an app may connect. `app` is what the OAuth provider describes of the request.
export function page(env,site,email,app,handle) {
  // The page follows the site's default language. German comes only from LANGUAGES, as LOCALE knows English and Spanish.
  const [first,...others] = languages(env)
  const lang = first==='de' ? first : (env.LANGUAGES ? first : env.LOCALE)?.startsWith('es') ? 'es' : 'en'
  const t = key=>asking[key][column(lang)]
  const can = [t('search'),t('reports'),others.length ? t('draftsLanguages') : t('drafts'),others.length ? t('dueLanguages') : t('due'),t('checks')]
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${t('title')}</title>
    <link rel="stylesheet" href="/system.css"><link rel="stylesheet" href="/studio.css">
    <main><form id="login" class="consent" method="post" action="/authorize">
    <h1>${t('heading').replace('{site}',()=>escape(site.name))}</h1>
    <p class="identity">${t('account')} ${escape(email)}</p>
    <p>${t('asks').replace('{app}',()=>'<strong><bdi>'+escape(app.clientName)+'</bdi></strong>')}</p>
    <ul>${can.map(item=>'<li>'+item+'</li>').join('')}</ul>
    <p>${t('limits')} ${t('google')}</p>
    <p class="hint">${t('duration')} ${app.redirectIsLoopback ? t('local') : t('returns').replace('{host}',()=>'<strong>'+escape(app.redirectHost)+'</strong>')}</p>
    <input type="hidden" name="handle" value="${escape(handle)}">
    <div class="row"><button name="decision" value="deny">${t('cancel')}</button>
    <button class="primary" name="decision" value="approve">${t('allow')}</button></div>
    <details><summary>${t('details')}</summary>
    <p>${t('returnTo')} <strong>${escape(app.redirectHost)}</strong><br><small>${escape(app.redirectUri)}</small></p>
    ${app.redirectIsLoopback?'<p>'+t('loopback')+'</p>':''}
    <p>${t('scope')} <strong>mcp</strong>. ${t('unverified')}</p>
    <p>${t('audit')}</p></details></form></main></html>`
}
