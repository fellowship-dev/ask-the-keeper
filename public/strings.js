// Every reader string, once per shipped language. The Worker and the browser read the same table.
export const strings = {
  en: {
    language:'English', helpCenter:'Help center', question:'How can we help?', contact:'Contact support',
    searchGuides:'Search the guides', searchIn:'Search in ', noMatches:'No matches. Try fewer words.',
    clearSearch:'Clear search', oneResult:'1 result', results:' results',
    noGuides:'No guides have been published yet.', loadFailed:'Couldn’t load the guides.', retry:'Try again',
    otherGuides:'Other guides', allProducts:'All products', allTopics:'All guides', guide:' guide', guides:' guides',
    everyGuide:'Every guide is available in ',
    back:'← All guides', unavailable:'Guide unavailable', trySearch:'Try searching for the topic above.',
    onThisPage:'On this page', related:'Related guides', updated:'Updated ',
    helpful:'Was this helpful?', yes:'Yes', no:'No', thanks:'Thanks for your feedback!', voteFailed:'Vote failed. Try again.',
    copyLink:'Copy link', linkCopied:'Link copied', copyPrompt:'Copy this link',
    languages:'Other languages', credit:'Powered by '
  },
  es: {
    language:'Español', helpCenter:'Centro de ayuda', question:'¿En qué te ayudamos?', contact:'Contactar a soporte',
    searchGuides:'Buscar en las guías', searchIn:'Buscar en ', noMatches:'Sin resultados. Prueba con menos palabras.',
    clearSearch:'Borrar búsqueda', oneResult:'1 resultado', results:' resultados',
    noGuides:'Aún no hay guías publicadas.', loadFailed:'No se pudieron cargar las guías.', retry:'Reintentar',
    otherGuides:'Otras guías', allProducts:'Todos los productos', allTopics:'Todas las guías', guide:' guía', guides:' guías',
    everyGuide:'Todas las guías están disponibles en ',
    back:'← Todas las guías', unavailable:'Guía no disponible', trySearch:'Busca el tema en el buscador.',
    onThisPage:'En esta guía', related:'Guías relacionadas', updated:'Actualizado el ',
    helpful:'¿Te sirvió esta guía?', yes:'Sí', no:'No', thanks:'¡Gracias por tu opinión!', voteFailed:'No se pudo enviar. Inténtalo de nuevo.',
    copyLink:'Copiar enlace', linkCopied:'Enlace copiado', copyPrompt:'Copia este enlace',
    languages:'Otros idiomas', credit:'Creado con '
  }
}
export const shipped = Object.keys(strings)
export const text = locale => strings[locale] ?? strings.en
