// What a first-time person sees when the demo cannot start. Each test runs the script in a copy without node_modules.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const file = name => new URL('../'+name,import.meta.url)
const read = name => readFileSync(file(name),'utf8')

// Stands in for npm: records the install and leaves a Wrangler that records its arguments and stops.
const npm = `
const {mkdirSync, writeFileSync} = require('node:fs')
writeFileSync('installed','')
mkdirSync('node_modules/wrangler/bin',{recursive:true})
writeFileSync('node_modules/wrangler/bin/wrangler.js',
  'require("node:fs").writeFileSync('+JSON.stringify(process.cwd()+'/wrangler-args')+',process.argv.join(" "));console.error("The reason Wrangler gives");process.exitCode=1')
`

// Stands in for npm when another Cove Ferry takes the port during the install.
const lateNeighbour = (port, failure, releasePort = false) => `
const {spawn} = require('node:child_process')
const {existsSync, mkdirSync, writeFileSync} = require('node:fs')
writeFileSync('neighbour.cjs',\`
const {appendFileSync, writeFileSync} = require('node:fs')
const server = require('node:http').createServer((request,response) => {
  appendFileSync('neighbour-requests',request.method+' '+request.url+'\\\\n')
  response.setHeader('content-type','application/json')
  response.end(JSON.stringify({site:{name:'Cove Ferry'},articles:[]}))
}).listen(${port},'127.0.0.1',() => writeFileSync('neighbour-pid',String(process.pid)))
process.on('SIGUSR2', () => server.close(() => writeFileSync('neighbour-released','')))
setTimeout(() => process.exit(),20000)
\`)
spawn(process.execPath,['neighbour.cjs'],{detached:true,stdio:'ignore'}).unref()
mkdirSync('node_modules/wrangler/bin',{recursive:true})
writeFileSync('node_modules/wrangler/bin/wrangler.js',
  // Like the real one, it can leave a process behind that still holds its output.
  'require("node:child_process").spawn(process.execPath,["-e","setTimeout(() => {},20000)"],{stdio:"inherit",detached:true}).unref();' +
  ${JSON.stringify(`
    const {existsSync,readFileSync} = require('node:fs')
    console.log('Starting local server...')
    console.error(${JSON.stringify(failure)})
    process.exitCode = 1
    if (${releasePort}) {
      const root = require('node:path').resolve(__dirname,'../../..')
      process.kill(Number(readFileSync(root+'/neighbour-pid')), 'SIGUSR2')
      const wait = setInterval(() => {
        if (existsSync(root+'/neighbour-released')) clearInterval(wait)
      },20)
    }
  `)})
const wait = setInterval(() => existsSync('neighbour-pid') && clearInterval(wait),20)
`

function demo(t, args = [], node, install = npm) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(),'keeper-first-run-')))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  mkdirSync(join(dir,'scripts'))
  for (const name of ['package.json','scripts/demo.mjs']) cpSync(file(name),join(dir,name))
  writeFileSync(join(dir,'npm.cjs'),install)
  writeFileSync(join(dir,'node.cjs'),node ? `Object.defineProperty(process.versions,'node',{value:'${node}'})` : '')
  const {status,stdout,stderr} = spawnSync(process.execPath,['--require','./node.cjs','scripts/demo.mjs',...args],
    {cwd:dir,encoding:'utf8',timeout:30000,env:{...process.env,npm_execpath:join(dir,'npm.cjs')}})
  const left = name => existsSync(join(dir,name)) && readFileSync(join(dir,name),'utf8')
  const neighbour = left('neighbour-pid')
  if (neighbour) process.kill(Number(neighbour))
  return {status, stdout, stderr:stderr.replaceAll(dir,'<fixture>'), released:left('neighbour-released') !== false, said:(stdout+stderr).trim(), installed:existsSync(join(dir,'installed')),
    wrangler:left('wrangler-args'), neighbour, requests:left('neighbour-requests')}
}

async function freePort() {
  const probe = createServer().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const {port} = probe.address()
  await new Promise(resolve => probe.close(resolve))
  return port
}

async function listen(t, port = 0) {
  const server = createServer().listen(port,'127.0.0.1')
  await once(server,'listening')
  t.after(() => server.close())
  return server.address().port
}

function stopped({status,said,installed}, sentence) {
  assert.equal(said,sentence)
  assert.equal(status,1)
  assert.equal(installed,false,'It must stop before the install')
}

test('a busy port is named with the command that chooses another', async t => {
  // Something else may already hold 8787 here, which is the same situation.
  await listen(t,8787).catch(error => assert.equal(error.code,'EADDRINUSE'))
  stopped(demo(t),'Port 8787 is already in use, perhaps by another demo. Stop that program, or choose another port: npm run demo -- --port 8788')
  const busy = await listen(t)
  const other = busy < 65535 ? busy+1 : busy-1
  stopped(demo(t,['--languages','--port',String(busy)]),
    `Port ${busy} is already in use, perhaps by another demo. Stop that program, or choose another port: npm run demo -- --languages --port ${other}`)
})

const bindFailure = port => `\x1b[31m✘ [ERROR]\x1b[0m \x1b[1mAddress already in use (127.0.0.1:${port}). Please check that you are not already running a server on this address or specify a different port with --port.\x1b[0m`

for (const release of [false,true]) {
  test(release ? 'a bind failure is reported after the neighbour releases the port' :
    'a bind failure is reported while the neighbour still holds the port', async t => {
    const port = await freePort()
    const started = Date.now()
    const result = demo(t,['--port',String(port)],undefined,lateNeighbour(port,bindFailure(port),release))
    assert.ok(Date.now()-started < 15000,'It must give the terminal back')
    assert.ok(result.neighbour,'The other server must have been running')
    assert.equal(result.released,release)
    assert.equal(result.requests,false)
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.equal(result.stderr,`Port ${port} is already in use, perhaps by another demo. Stop that program, or choose another port: npm run demo -- --port ${port < 65535 ? port+1 : port-1}\n`)
  })
}

test('an unrelated startup failure is reported while the neighbour holds the port', async t => {
  const port = await freePort()
  const args = ['--port',String(port)]
  const failure = 'The reason Wrangler gives'
  const control = demo(t,args,undefined,lateNeighbour(port,failure,true))
  assert.ok(control.released)
  assert.match(control.stderr,/^The reason Wrangler gives\n/)
  const result = demo(t,args,undefined,lateNeighbour(port,failure))
  assert.ok(result.neighbour,'The other server must have been running')
  assert.equal(result.requests,false)
  assert.equal(result.status,1)
  assert.equal(result.stdout,'Starting local server...\n')
  assert.equal(result.stderr,control.stderr)
})

test('the demo starts on the port that was chosen', async t => {
  const port = await freePort()
  for (const args of [['--port',String(port)],['--port='+port]]) {
    const {installed,wrangler,said} = demo(t,args)
    assert.match(said,/The reason Wrangler gives/,'Any other failure keeps its own explanation')
    assert.equal(installed,true)
    assert.match(wrangler,new RegExp(`--port ${port}$`))
  }
})

test('anything but one usable port is refused', t => {
  for (const args of [['--port'],['--port','abc'],['--port','80'],['--port','65536'],['--port','--languages'],
    ['--port=8788=extra'],['--port='],['--port','8788x'],['--port','8788','--port','8789'],['--port=8788','--port=8788'],['8788']]) {
    stopped(demo(t,args),'Choose one port from 1024 to 65535, for example: npm run demo -- --port 8788')
  }
})

test('an older Node.js is named before anything is installed', t => {
  for (const old of ['20.18.1','22.9.0','22.18.9']) {
    stopped(demo(t,[],old),`The demo needs Node.js 22.19.0 or newer, and this is ${old}. Update Node.js, then run npm run demo again.`)
  }
})

test('the version Wrangler requires is enough', async t => {
  const port = String(await listen(t))
  for (const enough of ['22.19.0','24.1.0','100.0.0']) assert.match(demo(t,['--port',port],enough).said,/^Port /)
})

test('the walkthroughs send people to the addresses the terminal prints', () => {
  const setup = read('docs/setup.md')
  const local = setup.slice(setup.indexOf('## Try Cove Ferry locally'),setup.indexOf('## Your first answer'))
  for (const text of [read('README.md'),local]) assert.doesNotMatch(text,/(127\.0\.0\.1|localhost):\d/)
})

test('the required Node.js is the one Wrangler declares, and the documents say the same', () => {
  const {engines} = JSON.parse(read('package.json'))
  assert.equal(engines.node,JSON.parse(read('package-lock.json')).packages['node_modules/wrangler'].engines.node)
  for (const name of ['README.md','docs/setup.md','docs/agent-install.md','CONTRIBUTING.md']) {
    const stated = [...read(name).matchAll(/Node\.js (\d+\.\d+) or newer/g)].map(([,version]) => version)
    assert.ok(stated.length,name)
    for (const version of stated) assert.equal('>='+version+'.0',engines.node,name)
  }
})
