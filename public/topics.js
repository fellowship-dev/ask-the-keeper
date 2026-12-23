// Classify in the browser. Never send the input or a hash of it.
const vocabulary = {
  billing: /^(cobr|factur|precio|pago|tarifa|billing|cost|charg|pay|pric)/,
  integration: /^(api$|integr|webhook|sdk$|callback)/,
  certificate: /^(fea$|fes$|certific|avanzad|advanced)/,
  access: /^(login|acceso|contrase|clave|ingres|password|account|cuenta)/,
  invitation: /^(invit|correo|email|mail|reenvi|resend)/,
  download: /^(descarg|download|copia)/,
  limits: /^(limit|tamano|peso|size|mb$|maxim)/,
  signing: /^(firm|sign|rubric)/,
  documents: /^(document|archivo|pdf|file|plantilla|template)/,
  support: /^(error|contact|soporte|support|problem|ayuda|help)/
}
// German words for the same topics, tried on a German page only.
const german = {
  billing: /^(rechnung|preis|kost|gebue?hr|zahl|bezahl|abbuch|erstatt)/,
  integration: /^(schnittstelle|anbindung)/,
  certificate: /^(zertifikat|qualifiziert|fortgeschritten|qes$)/,
  access: /^(anmeld|einlogg|passwort|kennwort|konto|zugang|zugriff)/,
  invitation: /^einlad/,
  download: /^(herunterlad|runterlad|heruntergelad|runtergelad|kopie)/,
  limits: /^(grenze|begrenz|groe?sse|hoe?chst)/,
  signing: /^(unterschr|unterzeichn|signatur|signier)/,
  documents: /^(dokument|datei|vorlage)/,
  support: /^(fehler|kontakt|hilfe|stoe?rung)/
}
export const topics = [...Object.keys(vocabulary), 'other']
export function topicFor(query, lang) {
  const stems = lang === 'de' && german
  const words = (stems ? query.replace(/ß/g,'ss') : query).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[a-z]+/g) || []
  return topics.find(topic => vocabulary[topic] && words.some(word => vocabulary[topic].test(word) || stems && stems[topic].test(word))) || 'other'
}
