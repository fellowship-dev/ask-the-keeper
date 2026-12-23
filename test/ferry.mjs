import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {capture as screenshot} from '../scripts/capture.mjs'

// Cove Ferry's Spanish guides for the language walks, and which of them the demo's English guides translate.
export const originals = [
  ['cambiar-salida','Pasajes y cambios','¿Cómo cambio mi salida?',
    'Puedes mover tu pasaje a otra salida hasta **30 minutos antes de zarpar**.\n\n## Elige un nuevo horario\n- Abre **Mis viajes** y selecciona tu pasaje.\n- Elige **Cambiar salida** y escoge un horario.\n- Revisa la diferencia de precio y confirma.\n\nTu nuevo pase de abordaje reemplaza al original. Si lo guardaste en tu teléfono, descarga el nuevo pase antes de viajar.', 'reprogramar, cambiar'],
  ['bicicletas','A bordo','¿Puedo llevar una bicicleta?', 'Elige **Agregar bicicleta** al reservar. Hay espacio para seis bicicletas por cruce.'],
  ['mascotas','A bordo','¿Puede viajar mi perro conmigo?', 'Los perros viajan gratis en la cubierta abierta. Lleva a tu perro con correa corta.'],
  ['llegada','En el muelle','¿Con cuánta anticipación debo llegar?', 'Llega a la puerta 15 minutos antes de zarpar. El embarque cierra cinco minutos antes de la salida.']
].map(([slug,category,title,body,keywords = '']) => ({slug,category,title,body,keywords}))
export const translated = {'cambiar-salida':'change-sailing', bicicletas:'bikes'}
// The same two guides in German, by the address of the Spanish guide each translates.
export const german = {
  'cambiar-salida':{slug:'abfahrt-aendern', category:'Fahrkarten und Umbuchung', title:'Wie ändere ich meine Abfahrt?', keywords:'umbuchen, verschieben, Fahrplanänderung',
    body:'Sie können Ihre Fahrkarte bis **30 Minuten vor der Abfahrt** auf eine andere Abfahrt umbuchen.\n\n## Neue Abfahrtszeit wählen\n- Öffnen Sie **Meine Reisen** und wählen Sie Ihre Fahrkarte aus.\n- Wählen Sie **Abfahrt ändern** und dann eine neue Abfahrtszeit.\n- Prüfen Sie den Preisunterschied und bestätigen Sie die Umbuchung.\n\nIhre neue Bordkarte ersetzt die bisherige. Wenn Sie die Bordkarte auf Ihrem Smartphone gespeichert haben, laden Sie vor der Reise die neue herunter.\n\n## Fahrplanänderungsbenachrichtigung\nBei einer Fahrplanänderung oder einem witterungsbedingten Ausfall buchen wir Sie kostenlos um und schicken Ihnen eine neue Bordkarte.'},
  bicicletas:{slug:'fahrrad', category:'An Bord', title:'Kann ich ein Fahrrad mitnehmen?', keywords:'Rad, Fahrradmitnahme',
    body:'Wählen Sie bei der Buchung **Fahrrad hinzufügen**. Pro Überfahrt gibt es Platz für sechs Fahrräder.'}
}

// One local Cove Ferry for a language walk: its address, the editor key's requests and the public catalog of a language.
export async function ferry(port) {
  const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:'+port)
  assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname) && base.protocol === 'http:', 'Use Wrangler local')
  const token = process.env.EDITOR_TOKEN
  assert(token, 'EDITOR_TOKEN is required')
  await mkdir('test-results', {recursive:true})
  async function manage(data) {
    const response = await fetch(new URL('/api/manage',base), {
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base.origin},
      method:data ? 'POST' : 'GET', body:JSON.stringify(data), redirect:'error'
    })
    assert(response.ok, 'Fixture request failed ('+response.status+')')
    return response.json()
  }
  const save = async article => (await manage({action:'save',article})).article
  const publish = async ({id,version}) => (await manage({action:'publish',id,version})).article
  const catalog = async lang => (await fetch(new URL('/api/public?lang='+lang,base))).json()
  return {base,token,manage,save,publish,catalog}
}

export const devices = [['desktop',1280,800],['mobile',390,844]]
export const capture = (page,name,fullPage) => screenshot(page,'test-results/'+name+'.jpg',fullPage)
// Count replacements of the reader's content after the Worker's HTML arrived.
export const watch = page => page.addInitScript(() => {
  window.rerenders = 0
  document.addEventListener('DOMContentLoaded', () => new MutationObserver(changes => { window.rerenders += changes.length })
    .observe(document.getElementById('content'), {childList:true}))
})
export const ready = page => page.locator('search:not([hidden])').waitFor()
export const other = (page,lang) => page.locator('.languages a[lang='+lang+']')

// On each screen size, a reader with JavaScript and one without. A page error fails the walk.
export async function readers(browser, base, walk, name) {
  for (const [device,width,height] of devices) {
    const options = {baseURL:base.origin,viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile'}
    const errors = []
    const page = await browser.newPage(options)
    page.setDefaultTimeout(12000)
    page.on('pageerror',error => errors.push(error.message))
    await watch(page)
    const plain = await browser.newPage({...options,javaScriptEnabled:false})
    plain.setDefaultTimeout(12000)
    await walk(page,plain,device)
    assert.deepEqual(errors,[])
    await plain.close()
    await page.close()
    console.log(device+' '+name+' walkthrough passed')
  }
}
