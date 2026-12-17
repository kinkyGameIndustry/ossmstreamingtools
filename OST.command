#!/bin/zsh

cd -- "${0:A:h}" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
umask 077

if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  print -r -- 'Install Node.js 22 or newer to start OSSM Tip Control.'
  read "?Press Enter to close this window."
  exit 1
fi

if [[ ! -f config.json ]]; then
  print -r -- 'First start: the app creates config.json in the project folder.'
  print -r -- 'Enter your machine'\''s url, key and code under "ossm" in that file, then start again.'
fi
print -r -- 'OST · Live: real OSSM and real tips'
print -r -- 'Open the Panel link shown below. Press Ctrl+C to quit the app.'
exec node ./src/main.js
