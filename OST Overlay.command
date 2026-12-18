#!/bin/zsh

cd -- "${0:A:h}" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
umask 077

if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  print -r -- 'Install Node.js 22 or newer to start the OST overlay helper.'
  read "?Press Enter to close this window."
  exit 1
fi

print -r -- 'OST helper for the browser extension, OBS and private viewer links.'
print -r -- 'Start sharing from the control room. Keep this window open.'
exec node ./src/overlay-helper.js
