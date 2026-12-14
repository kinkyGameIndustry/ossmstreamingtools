// Dutch texts for the viewer. English source text -> Dutch. See ../i18n.js.
// Inlined into public-remote/control.html by src/remote/server.js; the server
// also loads it for the errors it sends the viewer and the control log lines.
import { addDutch } from '../i18n.js';

addDutch({
  // The control page (public-remote/control.html)
  'Control': 'Controle',
  'Connecting…': 'Verbinden…',
  'Reconnecting…': 'Verbinding herstellen…',
  'The machine': 'De machine',
  'out': 'uit',
  'in': 'in',
  'Percentage of the maximum machine speed': 'Percentage van de maximale machinesnelheid',
  'Set to {value}': 'Ingesteld {value}',
  'Max follow speed {value}': 'Volgsnelheid max {value}',
  'Motion —': 'Beweging —',
  'Motion {speed} mm/s': 'Beweging {speed} mm/s',
  'Machine: live position': 'Machine: live positie',
  'Machine: press, hold and drag to control': 'Machine: houd ingedrukt en sleep om te bedienen',
  'range {from}–{to}': 'bereik {from}–{to}',
  'The stream may lag a few seconds behind this view.': 'De stream kan enkele seconden achterlopen op deze weergave.',
  'Press and hold in the bar and drag. The machine follows within the marked range. Let go: the machine stops.':
    'Houd ingedrukt in de balk en sleep. De machine volgt binnen het gemarkeerde bereik. Loslaten: de machine blijft staan.',
  'Choose what the machine does': 'Kies wat de machine doet',
  'Tap ? to watch five seconds without starting the pattern.': 'Tik op ? om vijf seconden te bekijken zonder het patroon te starten.',
  'Speed is a percentage of the allowed maximum speed.': 'Snelheid is een percentage van de toegestane maximale snelheid.',
  'Mouse control follows at the highest allowed speed.': 'Muisbediening volgt op de hoogste toegestane snelheid.',
  'Speed': 'Snelheid',
  'Depth': 'Diepte',
  'Stroke': 'Slag',
  // Pattern previews and descriptions: nl-patterns.js (also inlined)
  'Mouse control': 'Muisbediening',
  'Control the machine yourself by dragging in the machine bar': 'Bedien de machine zelf door in de machinebalk te slepen',
  "You're in the queue": 'Je staat in de rij',
  'You have control': 'Jij hebt de controle',
  'Paused for a moment': 'Even gepauzeerd',
  'Your time is up': 'Je tijd is om',
  'Control has ended': 'De controle is beëindigd',
  'This link has expired': 'Deze link is verlopen',
  "You weren't there for your turn": 'Je was er niet op je beurt',
  'Thank you! You can close this page.': 'Bedankt! Je kunt deze pagina sluiten.',
  '{ahead} ahead of you.': '{ahead} voor je.',
  "You're next.": 'Je bent als volgende aan de beurt.',
  'Keep this page open. You have {time} left.': 'Laat deze pagina open. Je hebt nog {time}.',
  'The performer has paused. Your time is on hold.': 'De performer heeft gepauzeerd. Je tijd staat stil.',
  "It's your turn. {seconds}s left to start.": 'Je bent aan de beurt. Nog {seconds}s om te beginnen.',
  "Mouse control: drag in the machine bar. Everything stays within the performer's limits.":
    'Muisbediening: sleep in de machinebalk. Alles blijft binnen de grenzen van de performer.',
  "Choose a pattern and speed. Everything stays within the performer's limits.":
    'Kies een patroon en snelheid. Alles blijft binnen de grenzen van de performer.',
  "Choose a pattern and speed, and optionally set depth and stroke. Everything stays within the performer's limits.":
    'Kies een patroon en snelheid, en stel eventueel diepte en slag in. Alles blijft binnen de grenzen van de performer.',
  "Choose a pattern and speed, or choose Mouse control. Everything stays within the performer's limits.":
    'Kies een patroon en snelheid, of kies Muisbediening. Alles blijft binnen de grenzen van de performer.',
  "Choose a pattern and speed, and optionally set depth and stroke, or choose Mouse control. Everything stays within the performer's limits.":
    'Kies een patroon en snelheid, en stel eventueel diepte en slag in, of kies Muisbediening. Alles blijft binnen de grenzen van de performer.',
  'No access': 'Geen toegang',
  'This session has expired.': 'Deze sessie is verlopen.',
  'This link is not valid.': 'Deze link klopt niet.',
  'Error {status}': 'Fout {status}',

  // Errors the control server sends the viewer (src/remote/server.js, src/engine/remote-control.js)
  'Not found': 'Niet gevonden',
  'Error': 'Fout',
  'This link does not exist': 'Deze link bestaat niet',
  'This link is no longer valid': 'Deze link is niet meer geldig',
  'This link has already been opened on another device': 'Deze link is al op een ander apparaat geopend',
  "You don't have control (yet)": 'Je hebt (nog) geen controle',
  'Only the performer can resume': 'Alleen de performer kan hervatten',
  'Mouse control is not available': 'Muisbediening is niet beschikbaar',
  'This pattern is not allowed': 'Dit patroon is niet toegestaan',
  'Mouse control is not available right now': 'Muisbediening is op dit moment niet beschikbaar',
  'Invalid mouse control': 'Ongeldige muisbediening',
  'Mouse control is already active': 'Muisbediening is al actief',
  'Mouse control has stopped': 'Muisbediening is gestopt',
  'Invalid position': 'Ongeldige positie',

  // For the performer: panel errors and log lines (server language)
  'Cannot be approved (anymore)': 'Niet (meer) goed te keuren',
  'Cannot be refused (anymore)': 'Niet (meer) te weigeren',
  'Not active (anymore)': 'Niet (meer) actief',
  '{user} bought {seconds}s of control': '{user} kocht {seconds}s controle',
  'control for {user} approved': 'controle voor {user} goedgekeurd',
  '{user} opened the control link': '{user} heeft de controlelink geopend',
  'control {user}: finished': 'controle {user}: afgelopen',
  'control {user}: refused': 'controle {user}: geweigerd',
  'control {user}: taken back': 'controle {user}: afgepakt',
  'control {user}: link expired': 'controle {user}: link verlopen',
  'control {user}: controller not present': 'controle {user}: bediener niet aanwezig',
  'control server: {message}': 'bedieningsserver: {message}',
});
