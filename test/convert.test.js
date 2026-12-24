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
  assert.equal(from('<table><tr><td><b>Fare</b></td><td><b>Changes</b></td></tr><tr><td>Saver</td><td>Free, once</td></tr></table>').body, '- **Saver:** Changes: Free, once')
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
  const deep = from('<div>'.repeat(5000)+'<ul><li>'.repeat(5000)+'Deep')
  assert.match(deep.body, /Deep/)
})

test('the reason fits a draft, with the note and the age of the text first', () => {
  const html = '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><img src="/a.png"><p>As shown above.</p>'
  assert.equal(from(html, {updated:'2022-03-14T08:00:00Z', note:'Contradicts Cancel your ticket: refund until 48 hours.'}).reason,
    'Contradicts Cancel your ticket: refund until 48 hours. Moved from the old help center, last changed 2022-03-14. Not compared with the product. Check: 1 sentence that points at something missing, 1 picture left out, 1 table now bullets.')
  const full = from(html, {note:'x'.repeat(200)}).reason
  assert.match(full, /something missing and more\.$|Not compared with the product\.$/)
  assert.equal(evidence(full).reason, full)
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
  const refused = await run('{}')
  assert.deepEqual([refused.code, refused.stderr], [1, 'Give the HTML of the article as `html`.\n'])
})
