// Every reader string, once per shipped language. The Worker and the browser read the same table.
// `language` is a language's own name, for the switcher. `en`, `es` and `de` name each language inside a sentence.
export const strings = {
  en: {
    language:'English', en:'English', es:'Spanish', de:'German', helpCenter:'Help center', question:'How can we help?', contact:'Contact support',
    searchGuides:'Search the guides', searchIn:'Search in ', noMatches:'No guide matched. Try the name of the item or action you need.',
    closest:'No full match. Closest guides:',
    clearSearch:'Clear search', oneResult:'1 result', results:' results',
    noGuides:'No guides have been published yet.', loadFailed:'Couldn’t load the guides.', retry:'Try again',
    otherGuides:'Other guides', general:'General', allProducts:'All products', allTopics:'All guides', guide:' guide', guides:' guides',
    everyGuide:'Every guide is available in ', moreGuide:' more guide in ', moreGuides:' more guides in ',
    back:'← All guides', unavailable:'Guide unavailable', trySearch:'Try searching for the topic above.',
    onThisPage:'On this page', related:'Related guides', updated:'Updated ',
    helpful:'Was this helpful?', yes:'Yes', no:'No', thanks:'Thanks for your feedback!', voteFailed:'Vote failed. Try again.',
    copyLink:'Copy link', linkCopied:'Link copied', copyPrompt:'Copy this link',
    languages:'Other languages', credit:'Powered by ',
    noScript:'Enable JavaScript to search.'
  },
  es: {
    language:'Español', en:'inglés', es:'español', de:'alemán', helpCenter:'Centro de ayuda', question:'¿En qué te ayudamos?', contact:'Contactar a soporte',
    searchGuides:'Buscar en las guías', searchIn:'Buscar en ', noMatches:'Ninguna guía coincide. Prueba con el nombre de lo que buscas o la acción que quieres realizar.',
    closest:'Ninguna coincide del todo. Las guías más cercanas:',
    clearSearch:'Borrar búsqueda', oneResult:'1 resultado', results:' resultados',
    noGuides:'Aún no hay guías publicadas.', loadFailed:'No se pudieron cargar las guías.', retry:'Reintentar',
    otherGuides:'Otras guías', general:'General', allProducts:'Todos los productos', allTopics:'Todas las guías', guide:' guía', guides:' guías',
    everyGuide:'Todas las guías están disponibles en ', moreGuide:' guía más en ', moreGuides:' guías más en ',
    back:'← Todas las guías', unavailable:'Guía no disponible', trySearch:'Busca el tema en el buscador.',
    onThisPage:'En esta guía', related:'Guías relacionadas', updated:'Actualizado el ',
    helpful:'¿Te sirvió esta guía?', yes:'Sí', no:'No', thanks:'¡Gracias por tu opinión!', voteFailed:'No se pudo enviar. Inténtalo de nuevo.',
    copyLink:'Copiar enlace', linkCopied:'Enlace copiado', copyPrompt:'Copia este enlace',
    languages:'Otros idiomas', credit:'Creado con ',
    noScript:'Activa JavaScript para buscar.'
  },
  de: {
    language:'Deutsch', en:'Englisch', es:'Spanisch', de:'Deutsch', helpCenter:'Hilfecenter', question:'Wie können wir Ihnen helfen?', contact:'Support kontaktieren',
    searchGuides:'Anleitungen durchsuchen', searchIn:'Suche in ', noMatches:'Keine Anleitung gefunden. Suchen Sie nach dem Namen des gesuchten Elements oder nach der gewünschten Aktion.',
    closest:'Kein vollständiger Treffer. Am ehesten passen:',
    clearSearch:'Suche löschen', oneResult:'1 Treffer', results:' Treffer',
    noGuides:'Es wurden noch keine Anleitungen veröffentlicht.', loadFailed:'Die Anleitungen konnten nicht geladen werden.', retry:'Erneut versuchen',
    otherGuides:'Weitere Anleitungen', general:'Allgemein', allProducts:'Alle Produkte', allTopics:'Alle Anleitungen', guide:' Anleitung', guides:' Anleitungen',
    everyGuide:'Alle Anleitungen finden Sie auf ', moreGuide:' weitere Anleitung auf ', moreGuides:' weitere Anleitungen auf ',
    back:'← Alle Anleitungen', unavailable:'Anleitung nicht verfügbar', trySearch:'Suchen Sie oben nach dem Thema.',
    onThisPage:'Auf dieser Seite', related:'Verwandte Anleitungen', updated:'Aktualisiert am ',
    helpful:'War diese Anleitung hilfreich?', yes:'Ja', no:'Nein', thanks:'Vielen Dank für Ihre Rückmeldung!', voteFailed:'Ihre Rückmeldung konnte nicht gesendet werden. Bitte versuchen Sie es erneut.',
    copyLink:'Link kopieren', linkCopied:'Link kopiert', copyPrompt:'Kopieren Sie diesen Link',
    languages:'Weitere Sprachen', credit:'Erstellt mit ',
    noScript:'Bitte aktivieren Sie JavaScript, um die Suche zu nutzen.'
  }
}
export const shipped = Object.keys(strings)
export const text = locale => strings[locale] ?? strings.en
