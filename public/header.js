import {escape as e, languageLinks} from './format.js'
import {text} from './strings.js'

export const isWordmark = (width,height) => width > 1.7*height

const lighthouse = `<svg class="coast" viewBox="0 0 430 202" fill="none" aria-hidden="true">
          <g stroke="#7eb8ac" stroke-width="1.3">
            <path d="M80 176a142 142 0 0 1 284 0M98 176a124 124 0 0 1 248 0M116 176a106 106 0 0 1 212 0" stroke-dasharray="2 5"/>
            <path d="M16 176h410m-359-7h29m-5-6h33m214 7h51m-22-8h20"/>
          </g>
          <circle cx="266" cy="96" r="56" fill="#ffad72"/>
          <path fill="#fffaf0" d="m212 64 205-46v102L212 73z"/>
          <g stroke="#163638" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M77 90q8-2 15 6 2-10 12-11m-46 23q5-1 9 4 2-6 8-7m254 29q7-3 11 3 1-8 10-9"/>
            <path d="m185 80-13 90h55l-12-90Z" fill="#fffaf0"/>
            <path d="m182 104-3 21 41-9-3-21zm-6 43-2 20 51-10-2-20z" fill="#ec7048"/>
            <path d="M178 78h44v7h-44zM187 57h26v21h-26z" fill="#fffaf0"/>
            <path fill="#163638" d="m182 57 18-14 18 14zm18-15v-9m-2 95v6h3v-6zm0-38v5h3v-5z"/>
            <path d="M195 58v19m10-19v19M177 78v-9h9m28 0h9v9"/>
            <path d="M237 146h35v24h-35z" fill="#fffaf0"/>
            <path d="m231 147 15-17h17l16 17z" fill="#ec7048"/>
            <path d="M250 170v-15h8v15" fill="#163638"/>
            <path fill="#387e71" d="m73 176 41-11 12-10 21 1 12-11 15 2 15 8 21-3 25 12 38-2 28 14z"/>
            <path fill="#163638" d="m128 177 24-9 33 2 26-6 19 5 22 1 27 7z"/>
          </g>
          <g stroke="#00685e" stroke-width="2" stroke-linecap="round">
            <path d="M6 177h419m-359 7h95m70 0h106m-55 6h111m-278 2h93m17 0h28m-80 7h55"/>
          </g>
        </svg>`

export function readerHeader(site, home = true, alternates) {
  const t = text(site.locale)
  const mark = site.logo
    ? '<img class="logo" src="'+e(site.logo)+'" alt="">'
    : '<img class="keeper-mark" src="/mark.svg" alt="">'
  const contact = site.support
    ? '<a class="contact" href="'+e(site.support)+'">'+t.contact+' ↗</a>' : ''
  return `<header><div class="wrap">
    <nav>
      <a href="${site.base ?? ''}/" id="brand" class="${site.wordmark?'wordmark':''}">${mark}<span id="name">${e(site.name)}</span></a>
      <span id="label">${t.helpCenter}</span>${languageLinks(site,alternates)}${contact}
    </nav>
    <div class="intro">
      <div id="hero" ${home?'':'hidden'}>
        <h1 id="question">${t.question}</h1>
        <p id="description">${e(site.description || '')}</p>
        ${(site.coast ?? !site.logo) ? lighthouse : ''}
      </div>
      <search hidden>
        <label for="query">
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
          </svg>
          <input id="query" type="search" autocomplete="off" maxlength="160" aria-controls="results" enterkeyhint="search">
          <kbd>/</kbd>
        </label>
      </search>
    </div>
  </div></header>`
}
