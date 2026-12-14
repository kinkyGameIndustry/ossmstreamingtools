#!/bin/zsh

cd -- "${0:A:h}" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
umask 077

# Messages in English, or in Dutch when config.json has "language": "nl"
lang=en
if command -v node >/dev/null 2>&1 && [[ -f config.json ]]; then
  lang=$(node -e 'try { const l = String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).language ?? ""); process.stdout.write(l.toLowerCase().startsWith("nl") ? "nl" : "en"); } catch { process.stdout.write("en"); }' config.json 2>/dev/null) || lang=en
fi
# msg 'English' 'Nederlands'
msg() { if [[ $lang == nl ]]; then print -r -- "$2"; else print -r -- "$1"; fi }

if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  msg 'Install Node.js 22 or newer to start OSSM Tip Control.' 'Installeer Node.js 22 of nieuwer om OSSM Tip Control te starten.'
  read "?$(msg 'Press Enter to close this window.' 'Druk op Enter om dit venster te sluiten.')"
  exit 1
fi

if [[ ! -f config.json ]]; then
  msg 'On this first start the app creates config.json in the project folder.' 'De app maakt bij deze eerste start config.json aan in de projectmap.'
  msg 'Fill in the url, key and code of your machine under ossm there and start again.' 'Vul daarin onder ossm de url, key en code van je machine in en start opnieuw.'
fi
print 'OSSM Tip Control · Live'
msg 'Open the Panel link that appears below. Press Ctrl+C to close the app.' 'Open de Panel-link die hieronder verschijnt. Met Ctrl+C sluit je de app af.'
exec node ./src/main.js
