// Dutch texts for the server. English source text -> Dutch. See ../i18n.js.
import { addDutch } from '../i18n.js';

addDutch({
  // Hold reasons (src/engine/engine.js HOLD_REASONS)
  'Not started yet': 'Nog niet gestart',
  'Paused by the performer': 'Gepauzeerd door performer',
  'Stopped by the performer': 'Gestopt door performer',
  'Connection to the machine lost': 'Verbinding met machine verloren',
  'No control over the machine': 'Geen controle over de machine',
  'Paused on the machine/remote': 'Gepauzeerd op de machine/remote',
  'Stopped on the machine/remote': 'Gestopt op de machine/remote',
  'Machine fault': 'Storing op de machine',
  'Homing was not confirmed': 'Homen is niet bevestigd',
  'Tip control paused for the depth test': 'Tipbesturing gepauzeerd voor dieptetest',

  // Engine: tips, goals and log lines
  anonymous: 'anoniem',
  '{item} (not run: paused)': '{item} (niet uitgevoerd: pauze)',
  'queue full, {item} from {user} not added': 'wachtrij vol, {item} van {user} niet toegevoegd',
  'queue full, control for {user} not added': 'wachtrij vol, controle voor {user} niet toegevoegd',
  'goal reached: {goal}': 'goal bereikt: {goal}',
  'started by the performer': 'gestart door performer',
  'resumed on the machine/remote: tip control follows': 'hervat op de machine/remote: tip control gaat mee',
  'unknown pattern: {pattern}': 'patroon onbekend: {pattern}',
  'All goals reached': 'Alle goals bereikt',

  // Engine: errors for the panel
  'Wait until the motor is switched off': 'Wacht tot de motor is uitgeschakeld',
  'Turn off the depth test first': 'Zet eerst de dieptetest uit',
  'The OSSM is already homing': 'De OSSM is al bezig met homen',
  'No connection to the machine': 'Geen verbinding met de machine',
  'No control over the machine (control code?)': 'Geen controle over de machine (controlecode?)',
  'Machine fault: {fault}': 'Storing op de machine: {fault}',
  'The OSSM has already started': 'De OSSM is al gestart',
  'Waiting for the status of the OSSM': 'Wacht op de status van de OSSM',
  'The OSSM reports a homing error': 'De OSSM meldt een fout bij het homen',
  'This OSSM cannot home separately from the panel': 'Deze OSSM kan via het panel geen losse homing uitvoeren',
  'The OSSM could not be stopped': 'De OSSM kon niet worden gestopt',
  'Invalid depth test': 'Ongeldige dieptetest',
  'Depth must be between 0 and 100%': 'Diepte moet tussen 0 en 100% liggen',
  'The depth test has expired': 'De dieptetest is verlopen',
  'The depth test has stopped': 'De dieptetest is gestopt',
  'A depth test is already running': 'Er loopt al een dieptetest',
  'Wait until the OSSM has finished homing': 'Wacht tot de OSSM klaar is met homen',
  'The OSSM is not ready for control yet': 'De OSSM is nog niet klaar voor bediening',
  'This OSSM does not provide the data for the depth test': 'Deze OSSM heeft de gegevens voor de dieptetest niet beschikbaar',
  'Wait until the machine is ready for the depth test': 'Wacht tot de machine klaar is voor de dieptetest',
  'The OSSM could not pause': 'De OSSM kon niet pauzeren',

  // src/main.js
  'New configuration created: {path}': 'Nieuwe configuratie aangemaakt: {path}',
  'recording motion samples to {file}': 'bewegingsmetingen worden opgeslagen in {file}',
  '(no action)': '(geen actie)',
  'tokens missing': 'tokens ontbreekt',
  'settings saved': 'instellingen opgeslagen',
  'unknown language': 'onbekende taal',
  'the control code is 6 digits': 'controlecode is 6 cijfers',
  'shutting down: stopping the machine': 'afsluiten: machine stoppen',

  // src/settings.js validation
  '{where}: name missing': '{where}: naam ontbreekt',
  '{where}: minimum missing': '{where}: minimum ontbreekt',
  '{where}: maximum is less than minimum': '{where}: maximum is kleiner dan minimum',
  '{where}: pattern missing': '{where}: patroon ontbreekt',
  '{where}: tokens missing': '{where}: tokens ontbreken',
  'Comfort: minimum depth must be less than maximum depth': 'Comfort: minimale diepte moet kleiner zijn dan maximale diepte',
  'Idle pattern': 'Rustpatroon',
  'Idle pattern chosen, but not set up': 'Rustpatroon gekozen, maar niet ingesteld',
  'Tip menu line {n}': 'Tipmenu regel {n}',
  'Tip menu: "{a}" and "{b}" overlap': 'Tipmenu: "{a}" en "{b}" overlappen',
  'Goal {n} reward': 'Goal {n} beloning',

  // src/remote/tunnel.js
  'Use 127.0.0.1 as remoteHost for the temporary link.': 'Gebruik 127.0.0.1 als remoteHost voor de tijdelijke link.',
  'End the open viewer turn first.': 'Beëindig eerst de geopende kijkersbeurt.',
  'No address received. Check your internet connection and try again.': 'Geen adres ontvangen. Controleer je internetverbinding en probeer opnieuw.',
  'Install cloudflared first. On a Mac with Homebrew: brew install cloudflared.': 'Installeer eerst cloudflared. Op Mac met Homebrew kan dat met brew install cloudflared.',
  'Cannot start cloudflared.': 'Kan cloudflared niet starten.',
  'Tunnel disconnected. Check cloudflared and start again.': 'Tunnel verbroken. Controleer cloudflared en start opnieuw.',

  // src/sources/chaturbate.js
  'chaturbate: no Events API URL set': 'chaturbate: geen Events API URL ingesteld',
  'chaturbate: connected': 'chaturbate: verbonden',
  'chaturbate: {error}, retrying in {seconds}s': 'chaturbate: {error}, opnieuw over {seconds}s',

  // src/ossm/link.js
  'OSSM access key missing or not 43 base64url characters': 'OSSM-toegangssleutel ontbreekt of is geen 43 base64url-tekens',
  'no answer to the control request, asking again': 'geen antwoord op het controleverzoek, opnieuw gevraagd',
  'connecting to {url}': 'verbinden met {url}',
  'cannot connect: {error}': 'kan niet verbinden: {error}',
  'machine rejected the access key': 'machine weigert de toegangssleutel',
  'handshake rejected (wrong access key?)': 'handshake geweigerd (verkeerde toegangssleutel?)',
  'handshake failed: {error}': 'handshake mislukt: {error}',
  'message did not decrypt (wrong access key?), disconnecting': 'bericht niet te ontsleutelen (verkeerde toegangssleutel?), verbinding verbroken',
  'connected, {count} patterns': 'verbonden, {count} patronen',
  'no control code set: watching only': 'geen controlecode ingesteld: alleen meekijken',
  'in control': 'controle over de machine',
  'control refused: {reason}': 'controle geweigerd: {reason}',
  'control lost, machine stopped': 'controle verloren, machine gestopt',
  'machine no longer lists us in control, machine stopped': 'machine meldt ons niet meer als bediener, machine gestopt',
});
