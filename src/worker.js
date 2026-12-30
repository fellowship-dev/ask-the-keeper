import {branding} from './branding.js'
import {database} from './store.js'
import {connected,connections,ended,membership,owner,pendingInvite,team} from './team.js'
import {betterAuth} from 'better-auth/minimal'
import {OAuthProvider,getOAuthApi} from '@cloudflare/workers-oauth-provider'
import {page} from './consent.js'
import {configuredKey, keyFault, namedKey} from './keys.js'
import app from './app.js'
import {failed} from './log.js'
import {siteOrigin} from './origin.js'

function google(env) {
  return betterAuth({
    baseURL:env.PUBLIC_ORIGIN, secret:env.BETTER_AUTH_SECRET,
    account:{storeAccountCookie:false, accountLinking:{enabled:false}},
    session:{expiresIn:28800,cookieCache:{enabled:true,strategy:'jwe',maxAge:28800,refreshCache:false}},
    socialProviders:{google:{
      clientId:env.GOOGLE_CLIENT_ID, clientSecret:env.GOOGLE_CLIENT_SECRET,
      accessType:'online', prompt:'select_account'
    }},
    logger:{disabled:true}
  })
}

async function identity(req,env) {
  const session = await google(env).api.getSession({headers:req.headers})
  return session?.user.emailVerified === true ? session.user.email.toLowerCase() : null
}

function error(status) {
  return Response.json({error:'Access unavailable. Restart sign-in.'},{status,headers:{'Cache-Control':'no-store'}})
}

async function login(req,env,path) {
  const auth = google(env)
  if (path==='/api/auth/callback/google' && req.method==='GET') return auth.handler(req)
  if (req.method!=='POST' || req.headers.get('origin')!==env.PUBLIC_ORIGIN) return error(403)
  if (path==='/api/auth/sign-out') return auth.handler(req)
  if (path!=='/api/auth/sign-in/social') return error(404)
  const {connect,invite} = await req.json()
  if (connect && (typeof connect!=='string' || !connect.startsWith('?') || connect.length>4096)) return error(400)
  if (invite && !/^[a-f0-9-]{36}$/.test(invite)) return error(400)
  const callbackURL = connect ? '/authorize'+connect : invite ? '/studio?invite='+invite : '/studio'
  const retry = new URL('/studio',env.PUBLIC_ORIGIN)
  retry.searchParams.set('error','google')
  if (invite) retry.searchParams.set('invite',invite)
  if (connect) retry.searchParams.set('connect',connect)
  return auth.handler(new Request(req.url,{method:'POST',headers:req.headers,
    body:JSON.stringify({provider:'google',callbackURL,errorCallbackURL:retry.href,disableRedirect:true})}))
}

async function consent(req,env,email) {
  const oauth = env.OAUTH_PROVIDER
  const member = await membership(env,email)
  if (req.method==='GET') {
    const request = await oauth.parseAuthRequest(req)
    if (!member) {
      const back = new URL('/studio',env.PUBLIC_ORIGIN)
      back.searchParams.set('connect',new URL(req.url).search)
      if (email) back.searchParams.set('error','denied')
      return Response.redirect(back.href,302)
    }
    const d = await oauth.describeConsent(request)
    const {headers,handle} = await oauth.beginConsent(request)
    headers.set('Content-Type','text/html; charset=utf-8')
    headers.set('Referrer-Policy','same-origin')
    return new Response(page(env,await branding(await database(env.DB),env),email,d,handle),{headers})
  }
  if (req.method!=='POST' || !member || req.headers.get('origin')!==env.PUBLIC_ORIGIN) return error(403)
  const form = await req.clone().formData()
  const handle = form.get('handle')
  if (form.get('decision')!=='approve') {
    const {headers} = await oauth.denyConsent(req,handle)
    return new Response(null,{status:302,headers})
  }
  const {request,headers} = await oauth.approveConsent(req,handle,{scope:['mcp']})
  const {clientName} = await oauth.describeConsent(request)
  const {redirectTo} = await oauth.completeAuthorization({
    request,userId:email,metadata:{member:member.id},scope:request.scope,
    props:{email,member:member.id,agent:clientName.slice(0,120),until:Date.now()+connected}
  })
  headers.set('Location',redirectTo)
  return new Response(null,{status:302,headers})
}

function approvals(origin,identify) {
  return {
    apiRoute:'/mcp', authorizeEndpoint:'/authorize', tokenEndpoint:'/oauth/token',
    clientRegistrationEndpoint:'/oauth/register', clientIdMetadataDocumentEnabled:false,
    scopesSupported:['mcp'],requiredScopes:['mcp'],allowTokenExchangeGrant:false,
    resourceMetadata:{resource:origin+'/mcp',authorization_servers:[origin]},
    accessTokenTTL:3600, refreshTokenTTL:2592000,
    apiHandler:{async fetch(req,env,ctx) {
      const member = await membership(env,ctx.props?.email)
      if (!member || member.id!==(ctx.props.member ?? 'configured') || !(ctx.props.until>Date.now()) ||
          await ended(env,ctx.props.email,ctx.auth.token)) return error(403)
      return app.fetch(req,env,{mcp:true,person:ctx.props.email,role:member.role,agent:ctx.props.agent},ctx)
    }},
    defaultHandler:{async fetch(req,env) {
      if (new URL(req.url).pathname!=='/authorize') return error(404)
      return consent(req,env,await identify(req,env))
    }}
  }
}

export function worker(identify) {
  return {async fetch(req,env,ctx) {
    const {origin,pathname:path} = new URL(req.url)
    try {
      // Everything below compares with the origin as a browser sends it.
      const own = siteOrigin(env)
      if (own && own!==env.PUBLIC_ORIGIN) env = {...env,PUBLIC_ORIGIN:own}
    } catch { return app.fetch(req,env,undefined,ctx) } // It answers every address with what is wrong, and logs it.
    const enabled = !!(origin===env.PUBLIC_ORIGIN && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET &&
      env.BETTER_AUTH_SECRET?.length>=32 && env.EDITOR_EMAILS && env.OAUTH_KV)
    try {
      if (env.GOOGLE_CLIENT_ID && env.PUBLIC_ORIGIN && origin!==env.PUBLIC_ORIGIN && path==='/studio') {
        return Response.redirect(env.PUBLIC_ORIGIN+'/studio'+new URL(req.url).search,302)
      }
      if (path==='/api/access') {
        const email = enabled && await identify(req,env)
        const member = email && await membership(env,email)
        const db = await database(env.DB)
        const site = await branding(db,env)
        const invite = new URL(req.url).searchParams.get('invite')
        const pending = await pendingInvite(db,invite,email)
        return Response.json({site,pending,google:enabled,member:!!member,role:member?.role || null,owner:!!email && owner(env,email),email:email||null,denied:!!email && !member},
          {headers:{'Cache-Control':'no-store'}})
      }
      if (!enabled) return app.fetch(req,env,undefined,ctx)
      if (path.startsWith('/api/auth/')) return await login(req,env,path)
      if (path==='/api/team') return await team(req,env,await identify(req,env))
      if (path==='/api/connections') return await connections(req,env,await identify(req,env),getOAuthApi(approvals(origin,identify),env))
      const authorization = req.headers.get('authorization')
      if ((path==='/api/manage' || path==='/api/pictures' || path==='/api/keys') && !authorization) {
        if (req.method!=='GET' && req.headers.get('origin')!==origin) return error(403)
        const email = await identify(req,env)
        const member = await membership(env,email)
        if (!member) return error(401)
        return app.fetch(req,env,{mcp:false,person:email,role:member.role,owner:owner(env,email)},ctx)
      }
      if (path==='/mcp' && configuredKey(env,authorization,true)) return app.fetch(req,env,undefined,ctx)
      // Any other bearer token, an ended key among them, is for the OAuth provider to refuse.
      const named = path==='/mcp' && await namedKey(env,authorization)
      if (named) return app.fetch(req,env,named,ctx)
      if (path==='/mcp' || path==='/authorize' || path.startsWith('/oauth/') || path.startsWith('/.well-known/')) {
        const response = await new OAuthProvider(approvals(origin,identify)).fetch(req,env,ctx)
        // Nobody's token was accepted, so the owner's log says if the agent key set on the Worker never can be.
        const fault = path==='/mcp' && authorization && response.status===401 && keyFault(env,true)
        if (fault) console.warn(fault)
        return response
      }
      return app.fetch(req,env,undefined,ctx)
    } catch (e) {
      failed(e)
      return error(400)
    }
  }}
}

export default worker(identity)
