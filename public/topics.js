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
export const topics = [...Object.keys(vocabulary), 'other']
export function topicFor(query) {
  const words = query.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[a-z]+/g) || []
  return topics.find(topic => vocabulary[topic] && words.some(word => vocabulary[topic].test(word))) || 'other'
}
