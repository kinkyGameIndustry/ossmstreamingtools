#!/bin/zsh

# Finder starts .command files in Terminal. Keep the window open for the logs
# and Ctrl+C, which lets the app stop the machine and shut down cleanly.
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

# Messages in English, or in Dutch when the configuration has "language": "nl"
# (sim/.runtime/real.json, else config.json)
lang=en
for file in sim/.runtime/real.json config.json; do
  [[ -f $file ]] || continue
  if command -v node >/dev/null 2>&1; then
    lang=$(node -e 'try { const l = String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).language ?? ""); process.stdout.write(l.toLowerCase().startsWith("nl") ? "nl" : "en"); } catch { process.stdout.write("en"); }' "$file" 2>/dev/null) || lang=en
  fi
  break
done
# msg 'English' 'Nederlands'
msg() { if [[ $lang == nl ]]; then print -r -- "$2"; else print -r -- "$1"; fi }

if ! command -v node >/dev/null 2>&1; then
  msg 'Node.js 22 or newer is required. Install Node.js and try again.' 'Node.js 22 of nieuwer is nodig. Installeer Node.js en probeer opnieuw.'
  read "?$(msg 'Press Enter to close this window.' 'Druk op Enter om dit venster te sluiten.')"
  exit 1
fi

if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  msg 'Node.js 22 or newer is required. Update Node.js and try again.' 'Node.js 22 of nieuwer is nodig. Werk Node.js bij en probeer opnieuw.'
  read "?$(msg 'Press Enter to close this window.' 'Druk op Enter om dit venster te sluiten.')"
  exit 1
fi

print ''
msg 'OST Emulation: real OSSM with emulated test tips' 'OST Emulation: echte OSSM met nagebootste testtips'
msg 'Test dashboard: http://127.0.0.1:8091/' 'Testdashboard: http://127.0.0.1:8091/'
msg 'Panel: http://127.0.0.1:4848/panel.html#token=sim' 'Paneel: http://127.0.0.1:4848/panel.html#token=sim'
msg 'The machine can move when you use the depth test or START.' 'De machine kan bewegen wanneer je de dieptetest of START gebruikt.'
msg 'Keep this window open. Press Ctrl+C to stop everything.' 'Laat dit venster open. Druk op Ctrl+C om alles te stoppen.'
print ''

if [[ ! -f sim/.runtime/real.json ]]; then
  msg 'First start: sim/.runtime/real.json is created.' 'Eerste start: sim/.runtime/real.json wordt aangemaakt.'
  msg 'Enter your OSSM'\''s access key and control code in that file, then start again.' 'Vul in dat bestand de toegangssleutel en controlecode van je OSSM in en start opnieuw.'
  print ''
fi

node sim/start.js --real
result=$?
print ''
msg 'The test environment has stopped.' 'De testomgeving is gestopt.'
read "?$(msg 'Press Enter to close this window.' 'Druk op Enter om dit venster te sluiten.')"
exit $result
