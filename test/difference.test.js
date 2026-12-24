import test from 'node:test'
import assert from 'node:assert/strict'
import {difference} from '../public/difference.js'

const guide = {title:'How do I change my sailing?', category:'Tickets', product:'', keywords:'move',
  body:'Open **My trips**.\n\n## Choose a new time\n- Select **Change sailing**.\n- Changes close 30 minutes before departure.\n\n## Costs\nChanging is free.'}
const edit = fields => difference(guide,{...guide,...fields})
const shown = entry => entry.parts.map(({kind,text,pieces = [text]}) => {
  const said = pieces.map((piece,i) => i % 2 ? '**'+piece+'**' : piece).join('')
  return kind === 'same' ? said : (kind === 'del' ? '[-' : '[+')+said+']'
}).join('')

test('one changed number is one mark in its sentence, under its heading',() => {
  assert.deepEqual(edit({}),[])
  assert.deepEqual(difference({title:'A',body:'B'},{title:'A',body:'B\r\n',category:''}),[],'a missing field and a line ending are no change')
  const [change,...rest] = edit({body:guide.body.replace('30','45')})
  assert.deepEqual(rest,[])
  assert.deepEqual([change.field,change.section,shown(change)],
    ['body','Choose a new time','- Changes close [-30][+45] minutes before departure.'])
})

test('a renamed button, a new section and a removed one each stand alone',() => {
  const [button] = edit({body:guide.body.replace('Change sailing','Move to another sailing')})
  assert.equal(shown(button),'- Select [-**Change**][+**Move to another**]** sailing**.')
  const [added,...more] = edit({body:guide.body+'\n\n## Groups\nCall the desk.'})
  assert.deepEqual([more.length,added.section,shown(added).trim()],[0,'','[+\n## Groups\nCall the desk.]'])
  const [gone] = edit({body:guide.body.slice(0,guide.body.indexOf('\n\n## Costs'))})
  assert.match(shown(gone),/^\[-\s*## Costs\nChanging is free\.\]$/)
})

test('bold is cut out without its marks, and bold that comes or goes is a change',() => {
  const parts = (was,now) => difference({title:'A',body:was},{title:'A',body:now})[0].parts
  assert.deepEqual(parts('Select **Change sailing** today.','Select **Change sailing** now.'),[
    {kind:'same',text:'Select Change sailing ',pieces:['Select ','Change sailing',' ']},{kind:'del',text:'today'},{kind:'ins',text:'now'},{kind:'same',text:'.'}])
  const plain = {text:'Change sailing'}, strong = {text:'Change sailing',pieces:['','Change sailing']}
  for (const [was,now,gone,added] of [['Change sailing','**Change sailing**',plain,strong],['**Change sailing**','Change sailing',strong,plain]]) {
    assert.deepEqual(parts('Select '+was+'.','Select '+now+'.'),
      [{kind:'same',text:'Select '},{kind:'del',...gone},{kind:'ins',...added},{kind:'same',text:'.'}])
  }
  // What readers see with its asterisks keeps them: a flow, code, a mark without its end, a title.
  assert.deepEqual(parts('Take **care**.\n!flow Board | Show **pass** | Walk on','Take **care**.\n!flow Board | Show **pass** | Sit down')[0],
    {kind:'same',text:'!flow Board | Show **pass** | '})
  assert.deepEqual(parts('**Now**\n!flow Board | **Pass** | Go','**Then**\n!flow Board | **Pass** | Sit').filter(part => part.kind === 'same'),
    [{kind:'same',text:'\n!flow Board | **Pass** | '}])
  assert.deepEqual(parts('Type `**a**` or **b.','Type `**a**` or **c.')[0],{kind:'same',text:'Type `**a**` or **'})
  assert.equal(shown(edit({title:'How do I **change** my sailing?'})[0]),'How do I [+**]change[+**] my sailing?')
})

test('a changed cell is marked alone in its row, and lining up the columns is no change',() => {
  const fares = '| Route | Adult | Child |\n| --- | --- | --- |\n| North Cove | 12 | 6 |\n| South Cove | 9 | |'
  const entry = (was,now) => difference({title:'A',body:was},{title:'A',body:now}).map(shown)
  assert.deepEqual(entry(fares,fares.replace('| 6 |','| 7 |')),['| North Cove | 12 | [-6][+7] |'])
  // Two cells side by side stay two changes.
  assert.deepEqual(entry(fares,fares.replace('12 | 6','13 | 7')),['| North Cove | [-12][+13] | [-6][+7] |'])
  assert.deepEqual(entry(fares,fares.replace('9 | |','9 | 4 |')),['| South Cove | 9 | [+4 ]|'])
  assert.deepEqual(entry(fares,'Route|Adult|Child\n:--|:-:|--:\nNorth Cove   |  12|6\nSouth Cove|9|\n'.replace('9|\n','9||\n')),[])
  // Without its dashes the same text is no table any more, so that is a change.
  assert.deepEqual(entry(fares,fares.replace('| --- | --- | --- |\n','')),['[-| --- | --- | --- |]'])
  assert.deepEqual(entry(fares,fares.replace('12','12 \\| 14')),['| North Cove | 12 [+\\| 14 ]| 6 |'])
})

test('distant edits in one paragraph and in two sections are each marked where they are',() => {
  const was = 'Fee is 5. Pay at the desk or online. Bring at most 3 bags.\n\n## Dogs\nDogs pay 2.\n\n## Cats\nCats pay 4.'
  const found = difference({title:'A',body:was},{title:'A',body:was.replace('is 5','is 6').replace('most 3','most 9').replace('pay 2','pay 7').replace('pay 4','pay 8')})
  assert.deepEqual(found.map(entry => [entry.section,shown(entry)]),[
    ['','Fee is [-5][+6]. Pay at the desk or online. Bring at most [-3][+9] bags.'],
    ['Dogs','Dogs pay [-2][+7].'],['Cats','Cats pay [-4][+8].']])
  // Two edits at the ends of a long paragraph leave everything between them unmarked.
  const long = Array.from({length:1500},(_,i) => 'word'+i%40).join(' ')
  const [far] = difference({title:'A',body:'one '+long+' two'},{title:'A',body:'1 '+long+' 2'})
  assert.deepEqual(far.parts.map(part => part.kind),['del','ins','same','del','ins'])
})

test('title, product, topic and search terms are compared too, the title first',() => {
  const found = edit({title:'How do I move my sailing?',body:'Ask us.',product:'Shuttle',category:'Trips',keywords:''})
  assert.deepEqual(found.map(entry => entry.field),['title',...found.slice(1,-3).map(() => 'body'),'product','category','keywords'])
  assert.equal(shown(found[0]),'How do I [-change][+move] my sailing?')
  assert.deepEqual(found.slice(-3).map(shown),['[+Shuttle]','[-Tickets][+Trips]','[-move]'])
})

test('a rewritten sentence reads as one, and accents belong to their word',() => {
  const entry = (was,now) => shown(difference({title:'A',body:was},{title:'A',body:now})[0])
  assert.equal(entry('Dogs travel free, always.','Cats never pay, sadly.'),'[-Dogs travel free, always][+Cats never pay, sadly].')
  assert.equal(entry('Elige la opción.','Elige la opcion.'),'Elige la [-opción][+opcion].')
})

test('a split paragraph and a second space are marked although no word changed',() => {
  const entry = (was,now) => difference({title:'A',body:was},{title:'A',body:now}).map(shown)
  assert.deepEqual(entry('One.\nTwo.','One.\n\nTwo.'),['[+¶]'])
  assert.deepEqual(entry('One.\n\nTwo.','One.\nTwo.'),['[-¶]'])
  assert.deepEqual(entry('One two.','One  two.'),['One[-␣][+␣]two.'])
})

test('nothing is lost, also in two long texts with nothing in common',() => {
  const texts = [guide.body,guide.body.replace('30','45').replace('free','cheap'),'',
    Array.from({length:3000},(_,i) => 'a'+i).join(' '),Array.from({length:3000},(_,i) => 'b'+i).join('\n')]
  for (const was of texts) for (const now of texts) {
    const found = difference({title:'A',body:was},{title:'A',body:now}).flatMap(entry => entry.parts)
    const side = kind => found.filter(part => part.kind !== kind).map(part => part.text).join(' ').match(/\w+/g) ?? []
    // Every word that is in the marks on one side is in that text.
    assert.ok(side('ins').every(word => was.includes(word)) && side('del').every(word => now.includes(word)))
    assert.equal(found.length === 0,was === now)
  }
})

test('a changed picture is one part with its address, beside the words that changed with it',() => {
  const old = '![The **old** gate](/media/a1.png)', now = '![The new gate](/media/b2.webp)'
  const parts = (was, next) => difference({...guide,body:was},{...guide,body:next}).map(entry => entry.parts)
  assert.deepEqual(parts('Wait here.\n\n'+old,'Wait here.\n\n'+now),
    [[{kind:'del',text:'The **old** gate',picture:'/media/a1.png'},{kind:'ins',text:'The new gate',picture:'/media/b2.webp'}]])
  assert.deepEqual(parts('Wait here.','Wait here.\n\n'+now),[[{kind:'ins',text:'The new gate',picture:'/media/b2.webp'}]])
  // What readers do not see as a picture stays text: without a description, a video, from another site.
  for (const line of ['![](/media/a1.png)','![Walk](/media/walk.webm)','![Gate](https://example.org/gate.png)']) {
    assert.deepEqual(parts('Wait.','Wait.\n\n'+line).flat().filter(part => part.picture),[])
  }
})
