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
