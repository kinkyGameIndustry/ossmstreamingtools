# OSSM Tip Control

**English** · [Nederlands](README.nl.md)

> [!IMPORTANT]
> **Intended only for my own fork of the OSSM firmware.** This app works exclusively with [kinkyGameIndustry/ossm](https://github.com/kinkyGameIndustry/ossm), my fork of [ossm-rs/ossm](https://github.com/ossm-rs/ossm), using the WebSocket control that only exists in that fork: release [v2.2.0](https://github.com/kinkyGameIndustry/ossm/releases/tag/v2.2.0) or newer, built from the branch [`feat/websocket-telemetry`](https://github.com/kinkyGameIndustry/ossm/tree/feat/websocket-telemetry). That firmware is not on the fork's `main` branch, which only holds its description. It does not work with the official ossm-rs firmware, the original OSSM firmware or other forks. This is not an official OSSM project, and no support is given for other setups. Use at your own risk.

OSSM Tip Control links tips to movements of your OSSM. You manage the queue and comfort limits in the panel, show an overlay in OBS, and can give one viewer temporary control.

## Choose how to start

Install **Node.js 22 or newer**. On macOS, double-click the right launcher, or run the command in the project folder. OST stands for OSSM Streaming Tools:

- **OST** is the live app: your real OSSM with real tips.
- **OST Emulation** drives your real OSSM with emulated test tips from a fake cam site, so you can test safely before going live.

| What do you want to do? | macOS launcher | Terminal | Settings file |
|---|---|---|---|
| Go live with your real OSSM and Chaturbate | **OST.command** | `npm start` | `config.json` |
| Drive your real OSSM with test tips | **OST Emulation.command** | `npm run sim -- --real` | `sim/.runtime/real.json` |
| Try everything without a machine or account | Via Terminal | `npm run sim` | `sim/.runtime/config.json` |

**Both Mac launchers can make the real machine move.** For a first look, choose `npm run sim` and open [the test dashboard](http://127.0.0.1:8091/). Only the fully virtual environment creates a fresh test configuration on every start.

Keep the terminal window open. Run one environment at a time, because by default they all use port `4849` for viewer links. Use **STOP** to switch the motor off and **Ctrl+C** in the terminal to quit the app.

[OBS setup](#set-up-obs) · [Viewer links](#control-by-a-tipper) · [Troubleshooting](#troubleshooting) · [Test environment](#virtual-test-environment) · [Language](#language)

## Language

The app is bilingual: **English** (default) and **Dutch**.

- Choose the language with the **EN | NL** buttons in the panel or under **Settings → Language**. The choice is saved as `"language": "nl"` in the active configuration file and applies to the panel, the settings, the OBS overlay and the terminal messages.
- To fix one page to a language, add `&lang=en` or `&lang=nl` to its link, for example `overlay.html#token=YOUR_TOKEN&lang=nl`.
- A viewer with a personal control link gets the language of their browser and can switch with **EN | NL**.
- The macOS launchers print their messages in the language of the configuration file.

## Connect a real OSSM

1. Flash [firmware v2.2.0](https://github.com/kinkyGameIndustry/ossm/releases/tag/v2.2.0) or newer from my fork (WebSocket control), and connect the OSSM to the same local network as your computer. See [firmware and Wi-Fi](#firmware-and-wi-fi).
2. Start the environment you want once, so the file from the table is created. Quit with **Ctrl+C** before you edit the file.
3. Fill in your own machine's values in the existing `ossm` block. Keep the quotes, also for a code that starts with zero.
4. Start the same environment again. Open the full **Panel** link from the terminal. Check that the app is connected *and* in control.
5. Check **Settings → Comfort limits**. Clear the range of motion before you confirm **START**. The machine may also calibrate with an empty queue.

| Field | What to fill in |
|---|---|
| `ossm.url` | `ws://ossm.local/ws` or the machine's local IP address, for example `ws://192.168.1.42/ws` |
| `ossm.key` | The 43-character access key from the M5 remote's QR link, between `#key=` and `&code=` |
| `ossm.code` | The six digits after `&code=`, or from the startup log. Firmware v2.2.0 and later keeps the code across restarts and updates; older firmware makes a new one at every start |
| `ossm.reverseDepth` | `false` by default. Choose `true` if the physical depth increases when the firmware position decreases |

Enter the control code in the panel with **Set code**; the app remembers it. With firmware v2.2.0 or newer you can also choose your own code under **Settings → Control code**: the app changes it on the OSSM and keeps using it. The OSSM's [web flashing guide](https://github.com/kinkyGameIndustry/ossm/blob/feat/websocket-telemetry/docs/web-flashing.md#read-the-access-key-and-control-code) shows how to read the key and code once in your browser, without an M5 remote.

### From test tips to live

Does the real OSSM already work with test tips? Quit the test environment and copy only the machine details from `sim/.runtime/real.json` into the `ossm` block of `config.json`. Check the comfort limits again. The test environment has its own tip source, a fixed test token and different ports.

When live, the app creates `config.json` from [config.example.json](config.example.json). **Chaturbate is off by default.** In Chaturbate, create a token under **Settings → Events API**. In `config.json`, enter the full personal Events API URL at `sources.chaturbate.url` and set `sources.chaturbate.enabled` to `true`. Start with `npm start` and check that `chaturbate: connected` appears in the terminal.

Keep your configuration files, QR link and terminal output private. The Events API URL gives access to your events. The panel and OBS use the same secret access token.

## Set up OBS

1. Open **Settings → OBS overlay → Copy OBS URL** in the environment you are going to use.
2. In OBS choose **Sources → + → Browser**. Paste the full URL, including `#token=…`. Set the source to **1920 × 1080**.
3. Check in the preview that the overlay responds. Copy the URL again when you switch between test and live.

| Destination | Example on the same computer |
|---|---|
| OBS live | `http://127.0.0.1:4747/overlay.html#token=YOUR_TOKEN` |
| OBS with test tips | `http://127.0.0.1:4848/overlay.html#token=sim` |
| Your own controls | The **Panel** link from the terminal, with `/panel.html` |
| A viewer | Only the personal link with `/c/…` from the panel |

`YOUR_TOKEN` is an example. Use the copy button or the **Overlay** link from the terminal. Add options after the token, for example `&side=right&scale=1.2&menu=1&lang=en`. The tip menu with amounts then appears on every site that shows this OBS source.

Does OBS run on another computer? `127.0.0.1` always refers to the computer on which you open the link. On a trusted local network you can set `server.host` to `0.0.0.0`, restart the app and use the local IP address of the app's computer. That also makes the panel reachable on that network. Keep the test environment local.

## Safety

| Situation | What happens |
|---|---|
| App started | **Hold**. After confirmation the app uses the OSSM's valid calibration. After a motor stop or first power-up it calibrates first, also with an empty queue |
| PAUSE (button or space) | The motor stays enabled during a normal pause. The calibration stays valid, action timers stop and tips keep coming in |
| STOP (button or Esc) | Motor off. **START** plus confirmation calibrates again |
| Skip current | Ends a normal action. A viewer turn moves to the back with its remaining time. Skipping does not stop the motor |
| Pause or stop via the M5 remote | Hold. Resume in the panel, or on the remote if *resuming on the remote brings tip control back in* is on |
| Connection lost, app frozen or crashed | The **firmware** stops the machine by itself (2 s heartbeat). The app stays on hold, also when the connection comes back |
| Fault on the machine | Hold |
| Resuming | First the starting speed is set (0, or half with *start at half speed*), 300 ms later the machine resumes. The speed then builds up gradually |
| Every setting | Clamped by `limits` (comfort limits) and then by the machine limits in the firmware |
| Queue empty | After START the calibrated machine stays ready. After a tip action the configured idle behavior follows |

Set the limits and test them **before** you go live.

## Settings for the streamer

Choose **Settings** in the panel and open a category from the side menu, or from the drop-down list on your phone.
You can switch categories without losing changes. An active depth test stops when you leave Comfort limits.
Hover over a button for two seconds for an explanation. Tap **?** for a pattern preview.
**Save all** applies right away to all categories, also during a stream,
and is stored in the file of the chosen environment. The server checks and clamps everything the page sends.

| Category | What you set here |
|---|---|
| Language | English or Dutch for the panel, settings, overlay and messages |
| Comfort limits | Speed, depth range, stroke length, ramp-up and acceleration for mouse control and the depth test |
| Behavior & queue | Idle behavior, resuming, M5 remote, tips during a pause and maximum queue length |
| Tip menu | Token range, pattern, motion, duration and what happens on a next tip |
| Tip goals | Amount per goal and an optional reward |
| Viewer links | Approval, patterns, mouse control, limits and validity |
| Sites | Conversion factor per site when multistreaming |
| OBS overlay | Position, size, names, latest tips, stroke bar, tip menu and the URL for OBS |

### Testing depth

Under **Comfort limits** you set the minimum and maximum depth with the two handles on one bar.
Turn on **Live depth test** and choose Minimum or Maximum. The OSSM uses its existing
calibration to move slowly to the chosen position. After a motor stop it homes first. The bar also shows the
position the firmware drives the motor to, in percent
and millimeters. If you lower the target while the OSSM is still moving to the previous, deeper target, it
brakes and moves to the new target with the same calibration.
If the firmware measures the rail while homing, the app uses the measured range from the live status.
0% is the shallow end and 100% the deep end of the measured range.
If the physical depth of your setup increases while the firmware position decreases,
set `ossm.reverseDepth` to `true` in the configuration and restart the app.
The millimeters on the page stay relative to the firmware zero point.
Both depth limits apply to the deepest point of the stroke. The stroke length determines how far
the OSSM pulls back.
Keep the chosen value with **Save all**. Turn the switch off to
pause the motion. Tip control then resumes from the panel.

## Control by a tipper

A tip menu row of the kind **Control by tipper** (e.g. 300+ tokens = 3 minutes) lets one
viewer control the machine themselves through a one-time link.

1. The tip comes in. The panel shows **dave bought 3 min control** with *Approve / Refuse*
   (or the link is ready right away with automatic approval).
2. The panel shows the link with *Copy link*. Send it to the tipper in a private message.
3. The viewer opens the link and sees the remaining time, the machine bar and the allowed patterns. With **?** the viewer sees a motion preview. The animation is a simulation of the pattern.
4. As soon as it is the viewer's turn, play time counts while the page is open. With mouse control via `move`, time counts while dragging. If the viewer is absent, the queue moves on after the configured waiting time.
5. You can always **Take away** control. Your PAUSE and STOP freeze their control and time. With **RESUME** you give the same viewer control back. With mouse control the viewer has to drag again.
6. **Skip current** moves the running viewer turn to the end of the queue. The same link and remaining time stay valid. Control is frozen while waiting.

### Speed and mouse control

With a pattern, the viewer chooses the speed as a percentage of the allowed speed. The lower of the viewer limit and your comfort limit applies. With a viewer limit of 35% and a comfort limit of 50%, the slider at 100% therefore equals 35% of the machine speed. **Motion** shows the actual speed in mm/s, which varies during a stroke. Depth and stroke can be made available separately.

Turn on **Settings → Viewer links → Allow mouse control** and save. The viewer chooses **Mouse control**, holds the mouse or a finger down on the machine bar and drags within the colored range. The position sets the target. The speed slider disappears and **Max follow speed** shows the upper limit. Let go to stop sending new targets. Choose a pattern to switch back.

Firmware with `manual: true` and `move` can accept a new target while the machine is still moving and holds the last target. Older firmware uses **Simple Stroke** and pauses when you let go, which can feel jerkier. With suitable firmware you also set the acceleration for mouse control and the depth test under **Comfort limits**.

### Access and privacy

- The link (144 random bits) works in one browser profile. Another profile gets "already opened".
- A link that is not opened in time expires.
- The controller never drives the machine directly. Their choice is an action for the tip engine, with
  its own maximums that never exceed your comfort limits, and with gradual ramp-up.
- The control page runs on a **separate server** (`server.remotePort`, default 4849) that
  only knows `/c/<token>`. Panel, settings and API are not reachable there. Strict
  Content-Security-Policy, no referrer, not indexable.

### Free testing over the internet without router settings

1. Install [cloudflared](https://developers.cloudflare.com/tunnel/downloads/) on the computer running the app. On macOS with Homebrew, use `brew install cloudflared`. Check with `cloudflared --version` that the program is found.
2. Open **Viewer links → Start test tunnel** in the panel and confirm. Wait until the temporary address on `trycloudflare.com` appears. You need no account, domain or incoming router port.
3. Approve the control tip. Copy the personal link next to the viewer's name and send it privately. Only the first browser profile that opens the link gets access, so **Test it yourself** uses up that access yourself.
4. Click **Stop tunnel** to revoke all approved viewer links. Those links are also revoked if the tunnel process stops unexpectedly. Requests not yet approved stay. You get a new address on the next start.

The tunnel only uses the separate viewer server. Never share the panel or OBS link. The temporary address is not stored in the saved settings. Cloudflare handles the connection and can see the URL. Use [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) for temporary tests only. There is no availability guarantee. With an existing cloudflared configuration, a Quick Tunnel may refuse to start.

Quick Tunnels do not support Server-Sent Events. The viewer page therefore polls the current state regularly through this address. After 1.2 seconds without a new request, the viewer counts as absent. A slow connection or a background tab can therefore pause the turn. Local connections still use the normal live view.

The test environment's dashboard has a *Viewer in control* block. Tip 300 or
more tokens with the example menu, approve in the panel, and click *Open the newest control link as a viewer*.

## Tip menu and goals

- `tipMenu`: per item `min`/`max` (tokens), `pattern` (the name as the machine reports it, e.g.
  `"Teasing Pounding"`), `speed`/`depth`/`stroke` (0..1), `sensation` (-1..1), `seconds`, and `mode`:
  - `queue`: at the back of the queue;
  - `replace`: replaces the current action;
  - `stack`: the same action that is already running gets extra time.
- `goals`: consecutive targets in tokens. With `action`, an action is queued as soon as the goal is reached.
- `idle`: optional. An action for when the queue is empty, otherwise the machine pauses.
- `sites.<site>.tokenValue`: conversion factor when you stream on several sites at once.
- `language`: `"en"` (default) or `"nl"`.

The available patterns come from the connected firmware. After a firmware change, check that the patterns in your tip menu are still available.

## Troubleshooting

| What do you see? | What to check first |
|---|---|
| Test tips work, connecting live fails | Check `ossm` in `config.json` and quit the test environment. See [From test tips to live](#from-test-tips-to-live) |
| The OSSM cannot be reached | Check Wi-Fi and try the local IP address with `ws://` and `/ws` in the active file |
| Connected, but **START** stays grey | Release control in other apps. Enter the current six-digit code and choose **Set code**. End an active depth test |
| Tips come in, but the machine waits | Read the message at the top of the panel. Check the queue, the token range and whether you need to resume after a pause or fault |
| `EADDRINUSE` on start | Quit the previous session with **Ctrl+C**. Live and test also share the viewer port `4849` |
| OBS shows nothing | Open the panel from the terminal and copy the OBS URL again. Check the port and the full token |
| Viewer link starts with `127.0.0.1` | Start the test tunnel, wait for the public address and copy the personal link again |
| Test tunnel does not start | Check `cloudflared --version` and the error message in the terminal. Check whether an existing cloudflared configuration blocks Quick Tunnels |
| Mouse control is missing or stutters | Check the switch, a usable depth range, **Simple Stroke** and firmware support for `move`. Compare locally with the tunnel using a new test link |

## Firmware and Wi-Fi

The physical connection requires the firmware from my fork [kinkyGameIndustry/ossm](https://github.com/kinkyGameIndustry/ossm) with the `websocket` feature (`OSSM_WEBSOCKET=1`). This feature is not part of the official ossm-rs firmware. Use the [v2.2.0 release](https://github.com/kinkyGameIndustry/ossm/releases/tag/v2.2.0) (flash it with the Espressif Web Flasher, as described there) or build the branch [`feat/websocket-telemetry`](https://github.com/kinkyGameIndustry/ossm/tree/feat/websocket-telemetry), which holds the source and the protocol documentation. The fork's `main` branch does not contain this firmware.

### Firmware updates

From firmware v2.1.0 the app updates the OSSM over WiFi: open **Settings → OSSM firmware**.

- **Check for updates** looks up the latest release of [kinkyGameIndustry/ossm](https://github.com/kinkyGameIndustry/ossm/releases) and shows whether it is newer. **Install** downloads the update image for your board, checks its SHA-256 and sends it to the OSSM.
- **Install a file** takes an update image you downloaded yourself (the file ending in `-ota.bin`).
- The app stops the machine first. Tips wait until you press **START** again. From v2.2.0 the OSSM keeps its control code, so the app takes control again by itself. (Updating from v2.1.0 gives a new code once.)
- The OSSM refuses images for another board, and goes back to the previous firmware by itself if the new one does not start properly. The settings then say so.

Firmware v2.0.0 and older cannot update over WiFi. Flash v2.2.0 over USB once (it has a new partition table with two firmware slots); after that, updates work from the app. The check only contacts GitHub when you press the button.

The local Improv build at commit `422b2fb` supports Wi-Fi setup via **Improv via BLE**, for instance in Home Assistant. That works at standstill when Bluetooth is available, for example without working home Wi-Fi. After a successful connection, and as soon as the motor is off, this build restarts without Bluetooth. Then use the new control code in the panel.

The local build notes are in `firmware/v3-beta/README.md` if that folder exists. **Do not share the local firmware files.** They can contain the access key and Wi-Fi credentials.

## Virtual test environment

Everything virtual, without a machine and without a cam site account:

| Part | What it is | Address |
|---|---|---|
| Virtual OSSM | The **real firmware core** (motion controller, Ruckig, pattern engine, homing) from the firmware repo, compiled to WebAssembly, behind the same encrypted WebSocket protocol as the firmware. With an M5 remote and faults (Wi-Fi lost, frozen network, latency, motor fault, restart with a new code) | http://127.0.0.1:8090 |
| Fake cam site | A Chaturbate-like Events API (tests the real Chaturbate integration) and a "Stripchat" route via `/api/tip` (like the planned extension). Viewers, tip bot, bursts, API outage | http://127.0.0.1:8091/cam.html |
| Tip Control | This app, with its own test configuration | http://127.0.0.1:4848 |
| **Dashboard** | Everything on one screen, with the stream as OBS broadcasts it (camera picture with overlay) | **http://127.0.0.1:8091** |

The test pages have their own **EN | NL** switch.

**With Docker** (three containers; the firmware is fetched and compiled during the build):

```sh
npm run sim:docker            # docker compose -f sim/docker-compose.yml up --build
```

**Without Docker** (Node.js 22 or newer; the firmware WebAssembly is built once with Docker):

```sh
npm run sim:build             # firmware core -> sim/virtual-ossm/pkg (once)
npm run sim                   # start everything, open http://127.0.0.1:8091
npm run sim -- --js           # without WebAssembly: a simple JavaScript model
```

Only the virtual machine starts with control code `123456`. Like firmware v2.2.0 it keeps the code after **Restart machine**; the machine page shows the current code. Without built WebAssembly, `npm run sim` automatically picks the simpler JavaScript model.

Firmware source: `kinkyGameIndustry/ossm`, branch `feat/websocket-telemetry` (not `main`). Choose another branch or tag, such as `v2.2.0`, with
`docker build --build-arg FIRMWARE_REF=...` (see `sim/Dockerfile`).
With your own local firmware checkout next to this project (`../ossm-nextgen/ossm-new`): `npm run sim:build:nextgen`. Remove large `target` folders first, or copy the source without `target`; otherwise they are sent to Docker too.

**Tests:**

```sh
npm test                      # unit tests of the tip engine
npm run sim:test              # end-to-end: starts the test environment and runs the scenarios
```

The scenarios: connecting, a tip before the start, START → calibrate → ramp up, Stripchat route,
pause via the M5 remote, frozen network (the heartbeat stops the machine), Wi-Fi lost, restart that
keeps the code and changing the code, motor fault, a burst of tips, STOP within 0.3 s, slow resume after a pause,
pause during a rest moment of Stop'n'Go, invalid settings, settings that apply right away,
and control by a tipper through the public server (one-time link, second device refused,
limits, taking control away, and the viewer page in both languages).
Check in the test output which firmware tests were skipped.

**Testing firmware changes:** put a firmware checkout in `firmware/ossm` and build from it:

```sh
npm run sim:build:local       # firmware/ossm -> sim/virtual-ossm/pkg
```

## Historical measurements in the simulator

The results below come from simulating `fix/fast-stop-and-resume-speed`. They describe that specific firmware version. The stopping distance and stopping time of a physical machine may differ.

| Problem | Cause | Before | After |
|---|---|---|---|
| STOP during a slow movement | The stop inherited the stroke's jerk limit (∝ speed³, e.g. 10 mm/s³ at 9 mm/s) | 5.5 s, 9 mm overrun, speed first went up | 10 ms, 0.03 mm |
| STOP at medium speed (0.3) | Same | 470 ms, 52 mm | 20 ms, 2 mm |
| STOP at full speed | Same | 130 ms, 49 mm | 30 ms, 11 mm |
| Resuming after a pause at the old speed | The new speed was discarded during the pause, and the pattern engine only passes changes on after up to 250 ms | 180 mm/s | 1 mm/s, then ramping up |
| Pause between two strokes (e.g. rest in Stop'n'Go) | Invalid transition `Ready → Pause`: the engine stopped instead of pausing | Stopped | Paused |
| Resuming while braking towards the pause | Invalid transition: the engine stopped | Stopped | Continues |
| STOP or pause right after homing | Invalid transition in `PostHome`: the motor stayed on | Motor stayed on | Stops / pauses |
| A stop that never finishes (issue #218) | Ruckig errors were silently ignored | Could hang | Holds position after at most 0.5 s |

## Limits of the current integration

- In the local source version under `firmware/ossm`, `PatternSender::send` ignores a failed `try_send`. With a full queue, a stop command can also be lost. Check which firmware you use and keep a physical way to stop within reach.
- One client at a time can have WebSocket control. The M5 remote via ESP-NOW can additionally pause or stop.
- The app applies the comfort limits to the commands it sends itself. Check the settings again when you switch control.
- Chaturbate has a built-in Events API integration. The Stripchat route in the test dashboard simulates a request to `POST /api/tip`. Real tips from other sites need a separate integration.
