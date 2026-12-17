#!/bin/zsh

# Finder starts .command files in Terminal. Keep the window open for the logs
# and Ctrl+C, which lets the app stop the machine and shut down cleanly.
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  print -r -- 'Node.js 22 or newer is required. Install Node.js and try again.'
  read "?Press Enter to close this window."
  exit 1
fi

if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  print -r -- 'Node.js 22 or newer is required. Update Node.js and try again.'
  read "?Press Enter to close this window."
  exit 1
fi

print ''
print -r -- 'OST Emulation: real OSSM with emulated test tips'
print -r -- 'Test dashboard: http://127.0.0.1:8091/'
print -r -- 'Panel: http://127.0.0.1:4848/panel.html#token=sim'
print -r -- 'The machine can move when you use the depth test or START.'
print -r -- 'Keep this window open. Press Ctrl+C to stop everything.'
print ''

if [[ ! -f sim/.runtime/real.json ]]; then
  print -r -- 'First start: sim/.runtime/real.json is created.'
  print -r -- 'Enter your OSSM'\''s access key and control code in that file, then start again.'
  print ''
fi

node sim/start.js --real
result=$?
print ''
print -r -- 'The test environment has stopped.'
read "?Press Enter to close this window."
exit $result
