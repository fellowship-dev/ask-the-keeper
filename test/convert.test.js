// To repeat the comparison with a browser's tree: build random HTML from a list of tags with some hidden or struck out and some
// ends missing, number its words, and read it with convert() and with parse5's parseFragment(div, html). A word under a hidden or
// struck-out element there must be in the warnings and not in the body, and every other word in the body.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {evidence, limits} from '../src/store.js'
import {markup} from '../public/format.js'
import {convert, maximum} from '../.agents/skills/keep-current/scripts/convert.mjs'

const url = 'https://help.ferry.example/hc/articles/360010000001-Tickets'
const links = {
  'https://help.ferry.example/hc/articles/360010000003-Ways-to-pay':'/a/ways-to-pay',
  '/hc/articles/360010000009':'/a/cancel-ticket'
}
const from = (html, more) => convert({html, url, links, ...more})
const kinds = ({warnings}) => warnings.map(({kind}) => kind)
const text = (result, kind) => result.warnings.filter(warning => warning.kind === kind).map(warning => warning.text).join('\n')

test('steps, bullets, notes and links become the format of a guide', () => {
  const result = from(`<p style="color:red">Buy up to <strong>45 minutes </strong>before.</p><p>&nbsp;</p>
    <ol><li><p>Open <b>Book</b>.</p></li><li>Choose:<ul><li>Adults</li><li>Children (4&ndash;15)</li></ul></li></ol>
    <p>Then</p><ol start="3"><li>Pay. See <a href="/hc/articles/360010000003#cards">Ways to <em>pay</em></a>.</li></ol>
    <div class="note"><p><b>Tip:</b> <b>Call <a href="tel:+35312345678">+353 1 234 5678</a></b> or <a href="mailto:hello@ferry.example?subject=Hi">write</a>.</p></div>
    <p><strong><a href="https://ferry.example/trips_(new)">My trips</a></strong><br>Second line</p>`)
  assert.equal(result.body, `Buy up to **45 minutes** before.

**1.** Open **Book**.

**2.** Choose:

- Adults
- Children (4–15)

Then

**3.** Pay. See [Ways to pay](/a/ways-to-pay).

**Tip:** **Call +353 1 234 5678** or write (hello@ferry.example).

[My trips](https://ferry.example/trips_%28new%29)
Second line`)
  assert.deepEqual(result.warnings, [])
  assert.match(markup(result.body), /<a href="https:\/\/ferry\.example\/trips_%28new%29" rel="noreferrer">My trips<\/a><br>Second line/)
})

test('a table keeps every value with its row and column, also under merged headings', () => {
  const result = from(`<table><caption>Groups</caption><thead><tr><th rowspan="2">Group size</th><th colspan="2">Price per person</th></tr><tr><th>Adult</th><th>Child</th></tr></thead>
    <tbody><tr><td>10&ndash;19</td><td>&euro;14</td><td>&euro;7</td></tr><tr><td>50+</td><td colspan="2">Ask us</td></tr></tbody></table>`)
  assert.equal(result.body, `Groups

- **10–19:** Price per person, Adult: €14; Price per person, Child: €7
- **50+:** Ask us`)
  assert.deepEqual(kinds(result), ['table','merged'])
  assert.match(text(result,'table'), /“Group size”/)
  // The first row is the heading when all of it is bold. Values keep their commas.
  const simple = from('<table><tr><td><b>Fare</b></td><td><b>Changes</b></td></tr><tr><td>Saver</td><td>Free,<br>once</td></tr><tr><td>A|B</td><td><a href="/hc/articles/360010000009">Ask</a> <code>x|y</code></td></tr></table>')
  assert.deepEqual([simple.body, simple.warnings], ['| Fare | Changes |\n| --- | --- |\n| Saver | Free, once |\n| A\\|B | [Ask](/a/cancel-ticket) `x\\|y` |', []])
  assert.match(markup(simple.body), /<th scope="col">Fare<\/th>.*<th scope="row">A\|B<\/th><td><a href="\/a\/cancel-ticket" rel="noreferrer">Ask<\/a> <code>x\|y<\/code><\/td>/)
  // A row without cells shows nothing. What is hidden in one is still named.
  const spaced = from('<table><tr></tr><tr><th>Fare</th><th>Price</th></tr><tr> </tr><tr><td>Saver</td><td>€12</td></tr><tr></tr></table>')
  assert.deepEqual([spaced.body, spaced.warnings], ['| Fare | Price |\n| --- | --- |\n| Saver | €12 |', []])
  const staff = from('<table><tr><th>Fare</th><th>Price</th></tr><tr><td hidden>Staff</td><td hidden>€1</td></tr><tr><td>Saver</td><td>€12</td></tr></table>')
  assert.deepEqual([staff.body, kinds(staff)], [spaced.body, ['hidden','hidden']])
  assert.deepEqual(kinds(from('<table><tr><th>Fare</th><th>Price</th></tr><tr><td rowspan="2">Saver</td><td rowspan="2">€12</td></tr><tr></tr></table>')), ['table','merged'])
  // In a step it is a table too. In a bullet, or with a list in a cell, it stays on lines of its own kind.
  const prices = '<table><tr><th>Fare</th><th>Price</th></tr><tr><td>Saver</td><td>€12</td></tr></table>'
  assert.equal(from('<ol><li>'+prices+'</li></ol>').body, '**1.**\n\n| Fare | Price |\n| --- | --- |\n| Saver | €12 |')
  assert.equal(from('<ul><li>'+prices+'</li></ul>').body, '- **Saver:** Price: €12')
  assert.equal(from(prices.replace('€12', '<ul><li>€12</li><li>€14</li></ul>')).body, '- **Saver:** Price: €12; €14')
  assert.equal(from('<table><tr><td>Saturday</td><td>08:00</td></tr><tr><td>Sunday</td><td>Closed</td></tr></table>').body, '- **Saturday:** 08:00\n- **Sunday:** Closed')
  // One value for several rows, a row across the table and a frame of one cell.
  assert.equal(from('<table><tr><th>Port</th><th>Day</th><th>Opens</th></tr><tr><td rowspan="2">Merrin</td><td>Sat</td><td>8</td></tr><tr><td>Sun</td><td>9</td></tr><tr><td colspan="3">Closed in January</td></tr></table>').body,
    '- **Merrin:** Day: Sat; Opens: 8\n- **Merrin:** Day: Sun; Opens: 9\n\nClosed in January')
  const frame = from('<table><tr><td><p>One.</p><p>Two.</p></td></tr></table>')
  assert.deepEqual([frame.body, frame.warnings], ['One.\n\nTwo.', []])
  assert.equal(from('<table><tr><th>Only</th><th>headings</th></tr></table>').body, '- **Only:** headings')
  // A number of columns nobody can mean does not stop the script.
  assert.match(from('<table><tr><td colspan="999999999">A</td><td rowspan="999999999">B</td></tr></table>').body, /A.*B/s)
})

test('a cell that is hidden or struck out leaves the others under their headings', () => {
  const table = (...rows) => '<table>'+rows.map(row => '<tr>'+row+'</tr>').join('')+'</table>'
  const head = '<th>Fare</th><th>Old price</th><th>Price</th>'
  for (const style of ['text-decoration:line-through','visibility:hidden','visibility:collapse','opacity:0','font-size:0']) {
    const result = from(table(head, '<td>Saver</td><td style="'+style+'">€25</td><td>€20</td>'))
    assert.equal(result.body, '| Fare | Old price | Price |\n| --- | --- | --- |\n| Saver |  | €20 |')
    assert.match(result.warnings[0].text, /€25/)
    assert.match(markup(result.body), /Saver<\/th><td><\/td><td>€20/)
  }
  assert.equal(from(table('<th style="visibility:hidden"></th><th>Adult</th><th>Child</th>', '<td>Saver</td><td>€12</td><td>€6</td>')).body, '|  | Adult | Child |\n| --- | --- | --- |\n| Saver | €12 | €6 |')
  // Without its place in one row, the row is shorter than the others.
  const gone = from(table(head, '<td>Saver</td><td style="display:none">€25</td><td>€20</td>'))
  assert.match(gone.body, /^- \*\*Saver:\*\*/)
  assert.deepEqual(kinds(gone), ['hidden','table'])
  assert.equal(from(table(head, '<td>Saver</td><td>€25</td><td>€20</td>', '').replace('<tr></tr>', '<tr style="visibility:collapse"><td>Staff</td><td>1</td><td>2</td></tr>')).warnings[0].kind, 'hidden')
  for (const col of ['<col style="visibility:collapse">','<colgroup style="visibility: collapse"><col></colgroup>']) {
    const result = from(table(head, '<td>Saver</td><td>€25</td><td>€20</td>').replace('<table>', '<table>'+col))
    assert.match(result.body, /^- \*\*Saver:\*\*/)
    assert.deepEqual(kinds(result), ['style','table'])
  }
})

test('a table in a heading, a foot written first and lines in a cell keep their words', () => {
  const rows = '<tr><th>Fare</th><th>Price</th></tr><tr><td>Saver</td><td>€12</td></tr>'
  assert.equal(from('<h2><table>'+rows+'</table></h2><p>One.</p>').body, '## Saver: Price: €12\n\nOne.')
  assert.equal(from('<details><summary><table>'+rows+'</table></summary>One.</details>').body, '## Saver: Price: €12\n\nOne.')
  assert.match(from('<table><thead><tr><th>Fare</th><th>Price</th></tr></thead><tfoot><tr><td>All</td><td>€9</td></tr></tfoot><tbody><tr><td>Saver</td><td><p>€12</p><p>€6 for a<br>child</p></td></tr></tbody></table>').body,
    /\| Saver \| €12; €6 for a; child \|\n\| All \| €9 \|$/)
  const shown = from('<table><tr><th>Sign</th><th>Means</th></tr><tr><td><img src="/s.png"> Red flag</td><td>No swimming</td></tr></table>', {pictures:{'/s.png':'![A red flag](/media/s.png)'}})
  assert.match(shown.body, /\| !\[A red flag\]\(\/media\/s\.png\) Red flag \| No swimming \|$/)
  assert.deepEqual(kinds(shown), [])
  assert.match(from('<table><tr><th>More than<br>a day</th><th>Price</th></tr><tr><td>Yes</td><td>1</td></tr></table>').body, /^\| More than a day \|/)
  assert.deepEqual(kinds(from('<table><tr><th>A</th><th>B</th></tr><tr><td rowspan="0">1</td><td>2</td></tr></table>')), ['table','merged'])
  assert.equal(from('<table><tr><th>Phone</th><td></td></tr><tr><td>Sat</td><td>8</td></tr></table>').body, '- Phone\n- **Sat:** 8')
})

test('a list inside a bullet stays with its words', () => {
  const result = from(`<ul><li>Fuel and gas<ul><li>petrol cans<ul><li>even when empty</li></ul></li><li>camping gas</li></ul></li><li>Fireworks</li></ul>
    <ul><li>Dogs:</li><ul><li>on a lead</li></ul></ul><ol><li>Pick<ol><li>a date</li><li>a time</li></ol></li></ol>`)
  assert.equal(result.body, `- Fuel and gas: petrol cans (even when empty); camping gas
- Fireworks

- Dogs: on a lead

**1.** Pick

- a date
- a time`)
  assert.deepEqual(kinds(result), ['nested','nested','nested','nested'])
})

test('headings of one level say what they belong to when nothing else does', () => {
  const result = from('<h1>Tickets</h1><h1>Port Merrin</h1><h4>By bus</h4><p>Line 14.</p><h1>Gull Island</h1><p>Small.</p><h4>By bus</h4><p>None.</p><h5>Night</h5><p>Closed.</p>', {title:'Tickets'})
  assert.equal(result.body, '## Port Merrin: By bus\n\nLine 14.\n\n## Gull Island\n\nSmall.\n\n## Gull Island: By bus\n\nNone.\n\n## Night\n\nClosed.')
  assert.deepEqual(kinds(result), ['heading','heading','heading','heading'])
  const numbered = from('<h2>1. Tickets</h2><h4>1.1 Scope</h4><p>All.</p><h2>2. Bags</h2><h4>1.1 Scope</h4><p>Two.</p><h4>2026 rules</h4><p>None.</p>')
  assert.deepEqual(numbered.body.match(/^## .*/gm), ['## 1.1 Scope','## 2. Bags: 1.1 Scope','## 2. Bags: 2026 rules'])
  assert.match(text(numbered,'heading'), /“1\.1 Scope” stood under “1\. Tickets” and is now a section without it/)
  const folded = from('<details><summary>Can I bring a pushchair?</summary><p>Yes.</p></details>')
  assert.deepEqual([folded.body, kinds(folded)], ['## Can I bring a pushchair?\n\nYes.', ['foldout']])
})

test('media is named, linked or placed, and a sentence that points at it is reported', () => {
  const html = `<h2>Saltholm</h2><p>See the map below.</p><img src="/files/map.png" alt="Pier map"><p>Here is our menu:</p><p><img src="/files/menu.png"></p>
    <iframe src="https://www.youtube.com/embed/covE123" title="Boarding"></iframe><iframe src="https://maps.example/embed?pb=1"></iframe><p>Bring a coat.</p>`
  const result = from(html)
  assert.equal(result.body, '## Saltholm\n\nSee the map below.\n\nHere is our menu:\n\n[Boarding](https://www.youtube.com/watch?v=covE123)\n\n[maps.example](https://maps.example/embed?pb=1)\n\nBring a coat.')
  assert.deepEqual(kinds(result), ['picture','picture','embed','embed','points','points'])
  assert.deepEqual(result.warnings[0], {kind:'picture', section:'Saltholm',
    text:'Left out a picture “Pier map”: https://help.ferry.example/files/map.png. It stood after “See the map below.”'})
  assert.equal(text(from('<p>Here is our menu:</p><img src="/m.png"><p>Allergies?</p>'),'points'), 'This may point at something that did not move: Here is our menu:')
  const placed = from(html, {pictures:{'/files/map.png':'![The pier](/media/map.png)','https://help.ferry.example/files/menu.png':'![Menu](/media/menu.png)'}})
  assert.match(placed.body, /below\.\n\n!\[The pier\]\(\/media\/map\.png\)\n\nHere is our menu:\n\n!\[Menu\]/)
  assert.deepEqual(kinds(placed), ['embed','embed'])
  assert.match(markup(placed.body), /<img loading="lazy" src="\/media\/map\.png" alt="The pier">/)
})

test('a link that did not move leaves its words and its address in the report', () => {
  const result = from(`<p>Print the <a href="/files/form.pdf">refund form</a>, <a href="#fees">see fees</a>, <a href="javascript:alert(1)">click</a>, <a href="https://help.ferry.example/hc/articles/360010000009-Cancel#a">cancel</a>.</p>`)
  assert.equal(result.body, 'Print the refund form, see fees, click, [cancel](/a/cancel-ticket).')
  assert.deepEqual(kinds(result), ['link','link','link'])
  assert.match(text(result,'link'), /https:\/\/help\.ferry\.example\/files\/form\.pdf/)
  const contents = from('<p>On this page:</p><ul><li><a href="#a">Change your email</a></li></ul><h2 id="a">Change your email</h2><p>Open <b>Account</b>.</p>')
  assert.deepEqual(kinds(contents), ['contents','points'])
  assert.doesNotMatch(contents.body, /- /)
  // Words that no heading repeats stay.
  assert.match(from('<ul><li><a href="#a">Only here</a></li></ul>').body, /- Only here/)
})

test('hidden, struck-out and scripted parts stay out of the guide and in the report', () => {
  const result = from('<p>Costs <s>€25</s> €20.</p><p style="display: none">Cupboard code 4471</p><script>alert("<p>hi</p>")</script><style>p{}</style><!-- note --><select><option>Merrin</option></select>')
  assert.equal(result.body, 'Costs €20.')
  assert.deepEqual(kinds(result), ['struck','hidden','script','form'])
  assert.match(text(result,'hidden'), /4471/)
})

test('text that looks like a mark shows as the old page showed it', () => {
  const shown = body => markup(body).replace(/<[^>]*>/g, '').replaceAll('\u2060', '')
  for (const [html, words] of [
    ['<p>## Not a heading</p>','## Not a heading'],
    ['<p>!flow A | B | C</p>','!flow A | B | C'],
    ['<p>2 ** 3 ** 4</p>','2 ** 3 ** 4'],
    ['<p>[win](https://evil.example)</p>','[win](https://evil.example)'],
    ['<p>&lt;img src=x onerror=alert(1)&gt;</p>','&lt;img src=x onerror=alert(1)&gt;'],
    ['<p>Type `a` or `b`</p>',"Type &#39;a&#39; or &#39;b&#39;"],
    ['<p><b>5 * 3</b></p>','5 * 3'],
    ['<p>Hurry!<a href="https://ferry.example">Buy [now]</a></p>','Hurry! Buy (now)'],
    ['<p>&#xfdd2;x&#xfdd2;</p>','x']
  ]) {
    const result = from(html), html5 = markup(result.body)
    assert.equal(shown(result.body), words)
    assert.match(html5, /^<p>/)
    assert.doesNotMatch(html5, /evil\.example"|<img|<code>|<strong>|<figure>/)
  }
  assert.deepEqual(kinds(from('<p>2 ** 3 ** 4</p>')), ['sign'])
  assert.match(markup(from('<p>Use <code>a ** b</code></p><pre>Network:  Guest\nPassword: none</pre>').body), /<code>a \*\* b<\/code><\/p><p><code>Network: Guest<\/code><br><code>Password: none<\/code>/)
})

test('character codes are read once, and an unknown one is reported', () => {
  assert.equal(from('<p>&pound;4 &#8364;5 &#x20AC;6 it&#146;s AT&T &amp;lt;b&amp;gt; caf&eacute; m<sup>2</sup> a &lt; b, 3 < 4</p>').body, '£4 €5 €6 it’s AT&T &lt;b&gt; café m² a < b, 3 < 4')
  const link = from('<a href="https://ferry.example/?a=1&copy=2&amp;b=3">Go</a>')
  assert.equal(link.body, '[Go](https://ferry.example/?a=1&copy=2&b=3)')
  assert.deepEqual(kinds(from('<p>&nonsense;</p>')), ['broken'])
})

test('broken HTML loses no word', () => {
  const said = /[\p{L}\p{N}]+/gu
  for (const html of [
    '<p>One<p>Two <b>three</p><p>four</b> five',
    '<ul><li>One<li>Two</ul></div></b>three',
    '<table><tr><td>One<td>Two<tr><td>Three</table>four',
    '<table><p>Loose</p><tr>text<td>One</td></tr></table>',
    '<h2>Title<p>text</p><p>more',
    '<iframe src="https://maps.example/x">After the frame',
    '<p>One <a href="https://ferry.example>two</a> three</p>',
    '<p>One <a href="https://ferry.example>two</a> and <a href="https://ferry.example/2">three</a></p>',
    '<p>Your <booking number> here</p>',
    '<p>One <!-- two',
    '<p title="a > b">One</p> <',
    '<p>One <b',
    '<dl><dt>Bikes</dt><dd>Free</dd><dd>Always</dd><dt>Dogs</dt></dl>',
    '<details>One<details><summary>Two</summary>three</details></details>',
    '<a href="https://ferry.example"><h3>One</h3><p>Two</p></a>',
    '<ol><li><ul><li>One</li></ul>two</li></ol><ul>three<li><table><tr><td>four<td>five</table></li></ul>'
  ]) {
    const {body, warnings} = from(html), kept = body+' '+warnings.map(warning => warning.text).join(' ')
    // The words outside the tags, and of the two tags that hide some.
    for (const [word] of html.replace(/<\/?[a-z][a-z0-9]*(\s[a-z]+="[^"<]*")*>/gi, ' ').matchAll(said)) assert.ok(kept.includes(word), word+' of '+html+' in '+kept)
  }
  assert.throws(() => from('<div>'.repeat(200)+'<div hidden>4471</div>'), /more than 200 elements inside each other/)
  assert.match(from('<svg>'+'<path/>'.repeat(300)+'</svg><p>Icon</p>').body, /^Icon$/)
})

test('the reason fits a draft, with the note and the age of the text first', () => {
  const html = '<table><tr><td>1</td><td>2</td></tr></table><img src="/a.png"><p>As shown above.</p>'
  assert.equal(from(html, {updated:'2022-03-14T08:00:00Z', note:'Contradicts Cancel your ticket: refund until 48 hours.'}).reason,
    'Contradicts Cancel your ticket: refund until 48 hours. Moved from the old help center, last changed 2022-03-14. Not compared with the product. Check: 1 sentence that points at something missing, 1 picture left out, 1 table now bullets.')
  const full = from(html, {note:'x'.repeat(190)}).reason
  assert.match(full, /Not compared with the product\. Check the warnings\.$/)
  assert.match(from(html, {note:'x'.repeat(150)}).reason, /Check: 1 sentence that points at something missing.* and more\.$/)
  assert.equal(evidence(full).reason, full)
  const settled = from(html, {settled:['table','points']})
  assert.match(settled.reason, /Check: 1 picture left out\.$/)
  assert.equal(settled.warnings.length, 3)
  assert.throws(() => from(html, {settled:['tables']}), /`settled` holds kinds of warnings, not tables: long, points/)
  for (const kind of ['hidden','struck','style','broken','picture','embed','form','script']) assert.throws(() => from(html, {settled:[kind]}), new RegExp('cannot take '+kind))
  assert.throws(() => evidence('x'.repeat(maximum.reason+1)))
  assert.throws(() => from(html, {note:'x'.repeat(300)}), /`note` is \d+ characters too long/)
  assert.equal(maximum.body, limits.body)
  assert.match(text(from('<p>'+'word '.repeat(5000)+'</p>'),'long'), /24999 characters/)
})

test('an address of the wrong kind stops the script, and the command prints JSON', async () => {
  assert.throws(() => from('<p>x</p>', {links:{a:'https://evil.example'}}), /`links` leads to \/a\/ADDRESS/)
  assert.throws(() => from('<p>x</p>', {pictures:{a:'![x](https://evil.example/x.png)'}}), /`pictures` holds lines/)
  const script = fileURLToPath(new URL('../.agents/skills/keep-current/scripts/convert.mjs',import.meta.url))
  const run = input => new Promise(resolve => execFile(process.execPath, [script,'-'], (error, stdout, stderr) => resolve({code:error?.code ?? 0, stdout, stderr})).stdin.end(input))
  const {code, stdout} = await run(JSON.stringify({html:'<p>Boats leave hourly.</p>'}))
  assert.deepEqual([code, JSON.parse(stdout).body], [0, 'Boats leave hourly.'])
  const both = await run(JSON.stringify({links:{'/b':'/a/boats'}, articles:[{html:'<a href="/b">Boats</a>', url}, {html:'<p>Two</p>', url}]}))
  assert.deepEqual(JSON.parse(both.stdout).map(one => [one.url, one.body]), [[url, '[Boats](/a/boats)'], [url, 'Two']])
  const some = await run('\ufeff'+JSON.stringify({articles:[{html:'<p>One</p>'}, {title:'Two'}, null, {html:'<p>Four</p>', title:5}, {html:'<p>Five</p>'}]}))
  assert.equal(some.code, 1)
  assert.match(some.stderr, /^Article 2 \(Two\): Give the HTML.*\nArticle 3 \(no address\): Give each article as an object.*\nArticle 4 \(5\): `title` has to be text\.\n$/)
  assert.deepEqual(JSON.parse(some.stdout).map(one => one.body ?? one.error.slice(0,9)), ['One','Article 2','Article 3','Article 4','Five'])
  assert.match((await run(JSON.stringify({articles:{}}))).stderr, /`articles` has to be a list/)
  assert.match((await run(JSON.stringify({settled:['table'], articles:[]}))).stderr, /`settled` inside each article/)
  const refused = await run('{}')
  assert.deepEqual([refused.code, refused.stderr], [1, 'Give the HTML of the article as `html`.\n'])
})

test('what leaves the guide is named in a warning, wherever it stands', async t => {
  // [name, HTML, kind of the warning, what it names, what the guide says]
  for (const [name, html, kind, named, body] of [
    ['a hidden bullet','<ul><li>Open</li><li style="display:none">Code 4471</li></ul>','hidden','4471','- Open'],
    ['a hidden row','<table><tr><td>Sat</td><td>8</td></tr><tr hidden><td>Code</td><td>4471</td></tr></table>','hidden','4471','- **Sat:** 8'],
    ['a hidden cell','<table><tr><td>Sat</td><td>8</td><td style="visibility: hidden">4471</td></tr></table>','hidden','4471','- **Sat:** 8'],
    ['a hidden head','<table><thead hidden><tr><th>4471</th><th>x</th></tr></thead><tr><td>Sat</td><td>8</td></tr></table>','hidden','4471','- **Sat:** 8'],
    ['a hidden definition','<dl><dt>Bikes</dt><dd>Free</dd><div hidden><dt>Code</dt><dd>4471</dd></div></dl>','hidden','4471','- **Bikes:** Free'],
    ['hidden in code','<p><code>abc<span hidden>4471</span></code></p>','hidden','4471','`abc`'],
    ['hidden in a code block','<pre>abc<span hidden>4471</span></pre>','hidden','4471','`abc`'],
    ['a hidden heading','<h2>Fares</h2><h3 hidden>Staff 4471</h3><p>One.</p>','hidden','4471','## Fares\n\nOne.'],
    ['a style block that hides','<style>.staff{display:none}</style><p class="staff">One.</p>','style','.staff{display:none}','One.'],
    ['a line through a style','<p>Now <span style="text-decoration:line-through">€25</span> €20</p>','struck','€25','Now €20'],
    ['a line through a longer style','<p>Now <span style="text-decoration-line: line-through">€25</span> €20</p>','struck','€25','Now €20'],
    ['struck out in code','<p><code><s>OLD</s>NEW</code></p>','struck','OLD','`NEW`'],
    ['struck out in a code block','<pre><del>OLD</del>NEW</pre>','struck','OLD','`NEW`'],
    ['a struck-out picture','<p>One.</p><del><img src="/a.png"></del>','struck','/a.png','One.'],
    ['a hidden block in an inline tag that ends first','<span>Open <div hidden>Staff </span>4471</div>','hidden','4471','Open'],
    ['a hidden block in a link before the next link','<a>Open <div hidden>Staff <a>4471</a></div></a>','hidden','4471','Open'],
    ['a hidden block in bold that ends first','<b>Open <div hidden>Staff </b>4471</div>','hidden','4471','**Open**'],
    ['struck-out text that goes on in the next paragraph','<p>Now €20 <s>was</p><p>€25</s></p>','struck','€25','Now €20'],
    ['a hidden button without an end','<p>Open</p><button hidden>Staff 4471','hidden','4471','Open'],
    ['a hidden frame without an end','<p>Open</p><iframe hidden>Staff 4471','hidden','4471','Open'],
    ['a list of choices in a hidden block with a stray end','<p>Open</p><div hidden><select><option>Staff</div>4471</select></div>','hidden','4471','Open'],
    ['a list of choices without an end in a hidden block','<p>Open</p><div hidden><select><option>Staff</div>4471','hidden','4471','Open'],
    ['a hidden block in an object without an end','<div>Open <object><p hidden>Staff </div>4471','hidden','4471','Open'],
    ['a list of choices ended by a second start','<p>Open</p><select><option>Merrin<select><p hidden>4471</p>','hidden','4471','Open\n\nMerrin'],
    ['text without opacity','<p>Open <span style="opacity: 0">4471</span></p>','hidden','4471','Open'],
    ['text without a size','<p style="opacity:0.5">Open <span style="font-size:0px">4471</span></p>','hidden','4471','Open'],
    ['a style block that strikes out','<style>.old{text-decoration:line-through}</style><p>One.</p>','style','.old','One.'],
    ['text for readers without scripts','<p>One.</p><noscript>Call us.</noscript>','noscript','Call us.','One.\n\nCall us.'],
    ['a dialog that is closed','<p>One.</p><dialog>4471</dialog><dialog open>Two.</dialog>','hidden','4471','One.\n\nTwo.'],
    ['a comment with an odd end','<p>One <!-- 4471 --!>two</p><p hidden>4472</p>','hidden','4472','One two'],
    ['a comment without an end','<p>One.</p><!-- <p>Two.</p>','broken','Two.','One.\n\n<!--\n\nTwo.'],
    ['a script in code','<p><code>abc<script>show()</script></code></p>','script','show()','`abc`'],
    ['text inside a video','<video src="https://v.example/a.mp4"><p>Bring your ticket.</p></video>','embed','Bring your ticket.','[v.example](https://v.example/a.mp4)'],
    ['a link inside an object','<object data="/a.swf"><a href="/a.pdf">Read it</a></object>','embed','/a.pdf',''],
    ['a quote that is missing','<p title="x>Bring a "photo" card</p>','broken','Bring a "photo" card',''],
    ['a quote that is missing before a word','<p title="x>Bring a "photo card>One</p>','broken','Bring a','One'],
    ['the links of an image map','<map><area href="https://ferry.example/merrin" alt="Merrin"></map><p>One.</p>','link','“Merrin” led to https://ferry.example/merrin','One.'],
    ['a power that is not a number','<p>10<sup>n</sup></p>','raised','“n”','10n'],
    ['a footnote with a link','<p>Free<sup><a href="#n1">1</a></sup></p>','raised','“1”','Free1'],
    ['a lazy picture','<p>One.</p><img src="data:image/gif;base64,R0" data-src="/real.png">','picture','https://help.ferry.example/real.png','One.']
  ]) await t.test(name, () => {
    const result = from(html)
    assert.ok(text(result, kind).includes(named), JSON.stringify(result))
    assert.equal(result.body, body)
  })
  await t.test('nothing after a video, a picture or a list of choices without an end is lost', () => {
    for (const tag of ['video src="https://v.example/a.mp4"','audio','object','svg','canvas','select','button']) {
      assert.match(from('<'+tag+'><p>Bring your ticket.</p><p>And a coat.</p>').body, /Bring your ticket\.\s+And a coat\./)
    }
  })
  await t.test('an ordinary quote, style, power or empty comment is not reported', () => {
    const plain = from('<style>p{color:red}</style><p title="a > b" class="x">1<sup>st</sup> 10<sup>-3</sup> 5m<sup>2</sup></p><!--><p>Two</p><!-- > -->')
    assert.deepEqual([plain.body, plain.warnings], ['1st 10⁻³ 5m²\n\nTwo', []])
  })
})

test('an address with a query leads to its own guide or to none', () => {
  const html = '<p><a href="/faq.php?id=12">A</a> <a href="/faq.php?id=13">B</a> <a href="/faq.php?id=14">C</a> <a href="/tickets?from=mail#fees">D</a></p>'
  const table = {'https://help.ferry.example/faq.php?id=12':'/a/first', '/faq.php?id=13':'/a/second', '/tickets/':'/a/tickets'}
  const result = from(html, {links:table})
  assert.equal(result.body, '[A](/a/first) [B](/a/second) C [D](/a/tickets)')
  assert.match(text(result,'link'), /id=14/)
  assert.match(text(result,'guess'), /“D” led to .*from=mail#fees and now opens \/a\/tickets/)
  assert.equal(result.warnings.length, 2)
  // Another article of the same script is not a place on this page.
  assert.equal(from('<a href="/faq.php?id=13#top">B</a>', {url:'https://help.ferry.example/faq.php?id=12', links:table}).body, '[B](/a/second)')
  assert.equal(from('<a href="/faq?x#a">B</a>', {url:undefined, links:{'/faq':'/a/faq'}}).body, '[B](/a/faq)')
  assert.throws(() => from('<p>x</p>', {links:{'/articles/360010000003-Pay':'/a/one', '/articles/360010000003-Ways-to-pay#cards':'/a/two'}}),
    /`links` names one address twice, with different targets: .*360010000003.* leads to \/a\/one and \/a\/two/)
  assert.doesNotThrow(() => from('<p>x</p>', {links:{'/faq':'/a/faq', '/faq/':'/a/faq'}}))
})

test('no mark of the format comes from text that was typed', () => {
  const words = body => markup(body).replaceAll('\u2060', '').replaceAll('`', '&#39;')
  for (const mark of ['## Heading','- Bullet','* Not on Sundays','**bold**','`code`','[a](https://ferry.example)','[a](/a/ferry)',
    '![a](/media/a.png)','![a](/media/a.webm)','!flow A | B | C','| A | B |\n| --- | :-: |\n| 1 | 2 |','A | B\n-|-']) {
    // It is a mark when the format shows it as something else than a paragraph with these signs.
    const paragraph = '<p>'+mark.replaceAll('`', '&#39;').replaceAll('\n', '<br>')+'</p>'
    assert.notEqual(words(mark), paragraph, mark)
    const result = from('<p>'+mark.replaceAll('\n', '<br>')+'</p>')
    assert.equal(words(result.body), paragraph, mark)
    assert.deepEqual(kinds(result), ['sign'], mark)
  }
})

test('an odd tag name is text and a very long article is refused with its size', () => {
  assert.equal(from('<p>One <constructor>two</constructor></p>').body, 'One two')
  assert.throws(() => from('x'.repeat(1000001)), /The article has 1000001 characters and the script reads up to 1000000/)
})

test('a field that is empty or a number is read, and one of the wrong type is named', () => {
  assert.equal(from('<h1>One</h1>', {title:null, updated:null, note:null, settled:null, links:null, pictures:null}).body, '## One')
  for (const updated of [1735000000, '1735000000', 1735000000000]) assert.match(from('<p>x</p>', {updated}).reason, /last changed 2024-12-24\./)
  assert.equal(from('<a href="https://ferry.example/">Go</a>', {url:null}).body, '[Go](https://ferry.example/)')
  for (const [field, value] of Object.entries({title:5, note:{}, url:'/articles/1', links:[], pictures:'x', settled:'table', updated:{}})) {
    assert.throws(() => from('<p>x</p>', {[field]:value}), new RegExp('^Error: `'+field+'` has to be'), field)
  }
})

test('text that a style moves, cuts off or makes transparent is left out and named', () => {
  for (const style of ['position:absolute;left:-9999px','position:fixed;top:-10000px','position:absolute; left:-999em','margin-left:-9999px','transform:translateX(-9999px)',
    'height:0;overflow:hidden','max-height: 0px; overflow-y: hidden; transition: max-height .2s','overflow:hidden;width:1px;height:1px','position:absolute;clip:rect(0, 0, 0, 0)',
    'position:absolute;clip:rect(1px 1px 1px 1px)','clip-path:inset(50%)','display:none!important;display:block','left:-9999px ! important;left:0;position:absolute','text-indent:-9999px','color:transparent','color:rgba(0,0,0,0)','opacity:.0','display:/**/none']) {
    const result = from('<p>Open.</p><div style="'+style+'">Staff <b>4471</b></div>')
    assert.equal(result.body, 'Open.', style)
    assert.match(text(result,'hidden'), /Staff 4471/, style)
    const block = from('<style>p{color:red} .staff{'+style+'}</style><p class="staff">4471</p>')
    assert.deepEqual([block.body, kinds(block)], ['4471', ['style']], style)
    // The warning quotes the rule that hides, not the start of the block.
    assert.ok(text(block,'style').endsWith(': .staff{'+style+'}'), text(block,'style'))
  }
  assert.equal(from('<p>Open<span style="position:absolute;width:1px;height:1px;overflow:hidden">4471</span></p>').body, 'Open')
})

test('a style that only resembles a hiding one keeps the text', () => {
  for (const style of ['left:-9999px','position:relative;top:-10px','height:0','height:0;min-height:40px;overflow:hidden','max-height:200px;overflow:hidden','opacity:.05','font-size:0.9em',
    'text-indent:-20px','margin-left:36pt;text-indent:-18.0pt','clip-path:none','clip:rect(0,0,0,0)','position:absolute;clip:auto','background-color:transparent','color:rgb(255,0,0)',
    'color:transparent;-webkit-background-clip:text','margin-left:-9999px;padding-left:9999px','position:relative;left:-9999px;left:0','display:none;display:block','display:none!important;display:block!important','display:block!important;display:none']) {
    assert.deepEqual(from('<div style="'+style+'">Boats leave hourly.</div>'), {...from('<div>Boats leave hourly.</div>')}, style)
  }
  assert.equal(from('<p><span style="height:0;overflow:hidden">Boats</span> leave.</p>').body, 'Boats leave.')
  assert.deepEqual(kinds(from('<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden"><iframe style="position:absolute" src="https://v.example/a"></iframe></div>')), ['embed'])
  // Something inside shows again: the text stays, and the warning asks for a look.
  for (const html of ['<div style="position:relative;left:-9999px">Staff<p style="position:relative;left:9999px">Boats</p></div>','<p style="text-indent:-9999px">Staff<br>Boats</p>','<span style="margin-left:-9999px">Staff<p>Boats</p></span>',
    '<div style="height:0;overflow:hidden">Staff<p style="position:absolute">Boats</p></div>','<p style="color:transparent">Staff <a href="https://ferry.example/">Boats</a></p>']) {
    const result = from(html)
    assert.match(result.body, /Staff[^]*Boats/, html)
    assert.match(text(result,'style'), /may show again.*Staff ?Boats/, html)
  }
})

test('a very long style is read in time', () => {
  const start = performance.now()
  const result = from('<div style="position:relative;left:-9999px">Staff<p style="transform:'+'translate'.repeat(100000)+'">4471</p></div>')
  assert.deepEqual([result.body, kinds(result)], ['', ['hidden']])
  assert.ok(performance.now()-start < 5000)
})

test('parts out of sight inside each other are named once', () => {
  const off = '<div style="position:relative;left:-9999px">'
  const result = from(off.repeat(150)+'Staff<p style="position:relative;left:9999px">Boats</p>'+'</div>'.repeat(150))
  assert.deepEqual([result.body, kinds(result)], ['Staff\n\nBoats', ['style']])
})

test('the markup of real exports keeps its lines, headings, links and pictures', async t => {
  for (const [name, html, body, warned, more] of [
    ['an anchor without an end','<a name="x"/><h2>Fares</h2><p>Adults 14.</p><p>Children 7.</p>','## Fares\n\nAdults 14.\n\nChildren 7.',[]],
    ['a code block with a backtick','<pre>it`s\nnpm start</pre>','it`s\nnpm start',['code']],
    ['a code block with a link','<pre><a href="https://ferry.example/">x</a>\nls</pre>','[x](https://ferry.example/)\nls',['code']],
    ['a code block that is only a picture','<pre><img src="/m.png"></pre>','',['picture']],
    ['a code block with an element per line','<pre><div>npm install</div><div>npm start</div></pre>','`npm install`\n`npm start`',['code']],
    ['a code block with a style per line','<pre><span style="display:block">npm install</span><span>npm start</span></pre>','`npm install`\n`npm start`',['code']],
    ['a CDATA part','<p>Run</p><![CDATA[echo > a]]><p>Done</p>','Run\n\nDone',['broken']],
    ['a heading that is a button','<h3><button>How do I pay?<span aria-hidden="true">+</span></button></h3><p>By card.</p>','## How do I pay?\n\nBy card.',[]],
    ['a link that is a button','<a href="https://ferry.example/"><button>Book</button></a>','[Book](https://ferry.example/)',[]],
    ['a table head that is a button','<table><tr><th><button>Port</button></th><th>Fare</th></tr><tr><td>Merrin</td><td>14</td></tr></table>','| Port | Fare |\n| --- | --- |\n| Merrin | 14 |',[]],
    ['two cards','<a href="https://ferry.example/a"><p>One</p></a><a href="https://ferry.example/b"><p>Two</p></a>','[One](https://ferry.example/a)\n\n[Two](https://ferry.example/b)',[]],
    ['a span with a line of its own','<p>Rent<span style="display:block">Open</span></p>','Rent\n\nOpen',[]],
    ['a span with a line of its own in a heading','<h2>Rent<span style="display:block">Open</span></h2>','## Rent Open',[]],
    ['the name of a group of fields','<fieldset><legend>Hours</legend>Daily</fieldset>','Hours\n\nDaily',[]],
    ['a line break of Word','<p>Gate\x0bClose</p>','Gate Close',[]],
    ['a playlist','<iframe src="https://www.youtube.com/embed/videoseries?list=PL1"></iframe>','[www.youtube.com](https://www.youtube.com/embed/videoseries?list=PL1)',['embed']],
    ['a video that is not listed','<iframe src="https://player.vimeo.com/video/7697?h=82ab"></iframe>','[vimeo.com](https://vimeo.com/7697/82ab)',['embed']],
    ['a copy from Google Docs','<b style="font-weight:normal"><p>One.</p><p>Two <b>key</b>.</p></b>','One.\n\nTwo **key**.',[]],
    ['two dated addresses','<a href="/20231225-outage">Outage</a>','Outage',['link'],{links:{'/20231225-release':'/a/release'}}],
    ['a picture that loads late','<img data-src="/m.png"><noscript><img src="/m.png"></noscript>','![Map](/media/m.png)',[],{pictures:{'/m.png':'![Map](/media/m.png)'}}],
    ['a picture only for readers without scripts','<noscript><img src="/m.png"></noscript>','![Map](/media/m.png)',[],{pictures:{'/m.png':'![Map](/media/m.png)'}}],
    ['steps from zero','<ol start="0"><li>Zero</li><li>One</li></ol>','**0.** Zero\n\n**1.** One',[]],
    ['steps that count down','<ol reversed><li>Two</li><li>One</li></ol>','**2.** Two\n\n**1.** One',[]],
    ['a mail link without an address','<a href="mailto:?subject=Look">Tell a friend</a>','Tell a friend',[]]
  ]) await t.test(name, () => {
    const result = from(html, more)
    assert.deepEqual([result.body, kinds(result)], [body, warned])
  })
})
