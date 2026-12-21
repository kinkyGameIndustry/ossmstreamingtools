# OSSM Tip Control

> [!IMPORTANT]
> **Intended only for my own fork of the OSSM firmware.** This app works exclusively with [kinkyGameIndustry/ossm](https://github.com/kinkyGameIndustry/ossm), my fork of [ossm-rs/ossm](https://github.com/ossm-rs/ossm), using the WebSocket control that only exists in that fork: release [v2.2.0](https://github.com/kinkyGameIndustry/ossm/releases/tag/v2.2.0) or newer, built from the branch [`feat/websocket-telemetry`](https://github.com/kinkyGameIndustry/ossm/tree/feat/websocket-telemetry). That firmware is not on the fork's `main` branch, which only holds its description. It does not work with the official ossm-rs firmware, the original OSSM firmware or other forks. This is not an official OSSM project, and no support is given for other setups. Use at your own risk.

OSSM Tip Control links tips to movements of your OSSM. You manage the queue and comfort limits in the panel, show an overlay in OBS, and can give one viewer temporary control.

## Browser extension (no other programs needed)

OST also works entirely as a **browser extension for Chrome and Firefox** (Edge and Brave work like Chrome). The extension connects to your OSSM by itself, reads tips straight from the chat of your own room and holds the panel, settings, tip menu, goals and firmware updates. You do not need Node.js, a terminal or any other program for it.

| | Extension | Node app (`npm start`) |
|---|---|---|
| Tips from the chat of your room | Chaturbate, Stripchat, BongaCams, CAM4, MyFreeCams | No |
| Chaturbate Events API | Yes | Yes |
| Panel, settings, comfort limits, firmware updates | Yes | Yes |
| OBS overlay | Window capture, or OBS browser source with the small [overlay helper](#obs-with-the-extension) | Browser source |
| Viewer links (control by tipper) | Yes, with the OST helper and cloudflared | Yes |

### Install

1. Build the extension once: `npm run build:extension`. This makes `dist/chrome`, `dist/firefox` and a zip for each.
2. **Chrome** (116 or newer): open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the `dist/chrome` folder.
   **Firefox** (142 or newer): open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `dist/firefox/manifest.json`. A temporary add-on is removed when Firefox closes. In `about:addons`, allow the extension access to all sites under **Permissions**, or the firmware download and the Events API do not work.
3. Click the OST button in the toolbar and choose **Open control room**. It opens in its own window.

### Set up

1. In the control room open **Settings → OSSM & Toys**. Enter the OSSM address (`ws://ossm.local/ws` or `ws://<IP>/ws`) and the access key. Save.
2. When the OSSM shows **Connected · view only**, enter the six-digit code from your remote and choose **Request control**. To change the code on the machine, use **Settings → Control code**.
3. Under **Settings → Sites → Tips from the site**, switch on your sites and enter your **room name** exactly as it appears in the address of your room. Optionally add the Chaturbate Events API URL.
4. Open your room or broadcast page on the site in the same browser. A small green **OST · reading tips** label appears at the bottom left. The control room shows the source under **Tip sources**.

**Keep the control room open while you stream.** It runs the engine. If you close it, the OSSM stops within 2 seconds, as it does when the Node app quits. The browser asks before you close it. Settings open in a separate tab next to it.

### How tips are read safely

- Only tip notices that the site itself shows count. The extension recognizes them by the page structure, never by text, so a viewer cannot fake a tip by typing "x tipped 500 tokens".
- Tips already in the chat when the page opens, and the chat history a site replays in its first seconds, never count.
- Only tips from **your own room** count. They come from one tab per site, so the same tip in two open tabs counts once. With the Chaturbate Events API on, Chaturbate tips are not read from the chat as well.
- The sites change their pages now and then. If tips stop arriving, the label says **chat not found**. For Chaturbate, the Events API is the most reliable choice. Test every site once with a small tip before you go live.

### Vibrators and other toys

Open **Settings → OSSM & Toys**. Choose **Toys only** to stream without an OSSM, or **OSSM and toys** to run both. Save before connecting. The speed and duration of each regular tip action control the toy, subject to **Maximum toy intensity**. Keep OST paused while setting up or testing. Changing the output route stops playback until you start again. Toy-only mode supports the tip queue and goal rewards.

- **Intiface Central / Buttplug.io.** Start the server in Intiface Central or use the WebSocket address of your Buttplug v3-compatible server. The local default is `ws://127.0.0.1:12345`. In OST, click **Connect**, click **Find toys**, then select a vibration or oscillation output and use **Test for 2 seconds**. Select the output again if you reconnect. [Intiface setup](https://intiface.com/docs/intiface-central/quickstart/)
- **XToys.** In your XToys profile create a **Private Webhook**, then add that webhook and the toy to your XToys session and attach a script to both. Add a webhook trigger for action `ost`. On every event restart a short job that sets the toy to the received `intensity` (0–100), waits the received `seconds` (cap it at five), and sets the output to zero. A zero-intensity event should cancel the job and set the output to zero immediately. Set the script's final action to zero as well. This timeout lets the toy stop if renewals from OST are interrupted. Paste the webhook ID into OST, save and use the two-second test. Confirm the toy responds and stops. A successful webhook request confirms delivery to XToys. [XToys webhook guide](https://guide.xtoys.app/tools/webhook.html) · [XToys script jobs and triggers](https://guide.xtoys.app/script-creation/definitions.html)

#### Assign toys to an action

In **Settings → Tip menu**, choose a website and enter a token amount to preview the matching action without sending any commands. The editor always uses OST points. Each row shows the equivalent token range for the selected site. **Duplicate** copies an action and its toy assignments to a new range above the highest amount. Overlapping ranges are highlighted before saving.

Open **Toy outputs** on an action. Select **Choose toys and intensities**, tick the outputs you want to run together, and enter a separate intensity for each. The global **Maximum toy intensity** still applies. Leave the list empty to run that action without a toy. **Default toy · follow OSSM speed** keeps the previous behavior. **Default toy · separate intensity** provides its own slider. With **OSSM and toys** selected, clear **Run OSSM for this action** to pause the machine throughout a toy action. The action clock waits until the OSSM is stationary. Session startup can still require homing. Use **Toys only** to keep the machine disconnected for the entire session. Goal rewards have the same options. If an assigned output is unavailable, OST pauses.

### When an Intiface toy disconnects

The control room lists connected toys and their requested intensities. When a toy disappears, OST pauses and keeps the current action and queue. **Wait for reconnect** keeps playback paused. Use **Reconnect** for the server or **Find toys** to scan. If the default toy disconnected, select its output again under **Manage toys**.

**Continue without missing toys** excludes those outputs for this session. With the OSSM enabled, you can also continue with the OSSM alone if Intiface goes offline. Toys-only mode requires at least one remaining toy. An action assigned only to skipped toys can still use its queue time without toy motion. Press **START** or **RESUME** and confirm to continue. Pause and choose **Restore skipped toys** to use them again. Saved tip assignments stay intact.

For Intiface, use **Find toys** first. Give identical devices distinct display names in Intiface before assigning them. OST uses those names and actuator channels to reconnect assignments even if the server renumbers the devices. [Buttplug device display names](https://buttplug.io/docs/spec-v3/spec/enumeration/)

For XToys, click **Add XToys connection** for each additional toy. Use a separate private webhook and linked XToys script for each connection, then save and run the two-second test for each one. The list of tested connections remains valid for the current OST session.

### Viewer links with the extension

1. Start **OST Overlay.command** or run `npm run overlay` with Node.js 22 or newer. This one helper also supports OBS. Install cloudflared for public sharing.
2. In **Tip menu** add an action. Choose **Control link** as the reward and use **+** to add the OSSM and the toys it includes. Enable toys under **OSSM & Toys** first. Set the points and minutes, then save.
3. In the control room choose **Start test tunnel** and confirm. Wait for the Cloudflare address. Approve a control tip and send its private link directly to the tipper. Testing their link yourself claims it on your device.
4. Toys start at zero. The maximum you set for a toy in the link and the maximum toy intensity both apply. A disconnected viewer loses their input lease. **Take away** ends a turn. Closing the helper or stopping an established tunnel revokes approved links.

Only the viewer listener is shared. The default local ports are 4747 for OBS and 4849 for viewers. If occupied, the helper tries 4750 and 4850 respectively. Copy the URLs shown after the helper connects. Avoid controlling the same device from two OST sessions.

### OBS with the extension

OBS cannot open a page inside a browser extension. Choose one of these:

- **Without extra programs:** **Settings → OBS overlay** links to the overlay in its own window. Capture that window in OBS with **Window Capture** and add a **Chroma Key** filter: the window has a green background.
- **As a browser source:** start the small overlay helper on the same computer, with **OST Overlay.command** or `npm run overlay`. Copy the URL from **Settings → OBS overlay** into an OBS browser source of 1920 × 1080.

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

[OBS setup](#set-up-obs) · [Viewer links](#control-by-a-tipper) · [Troubleshooting](#troubleshooting) · [Test environment](#virtual-test-environment)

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
3. Check in the preview that the overlay responds. The preview in **Settings → OBS overlay** shows your changes before you save them; OBS follows after **Save all**. Copy the URL again when you switch between test and live.

| Destination | Example on the same computer |
|---|---|
| OBS live | `http://127.0.0.1:4747/overlay.html#token=YOUR_TOKEN` |
| OBS with test tips | `http://127.0.0.1:4848/overlay.html#token=sim` |
| Your own controls | The **Panel** link from the terminal, with `/panel.html` |
| A viewer | Only the personal link with `/c/…` from the panel |

`YOUR_TOKEN` is an example. Use the copy button or the **Overlay** link from the terminal. The options `&side=right`, `&scale=1.2` and `&menu=1` after the token still work: a link with one of them shows the classic corner instead of the layout from the settings.

### Design your overlay

**Settings → OBS overlay** starts with a style: **Classic**, **Stage** (OSSM on the left, toys along the bottom), **Bottom bar**, **Side panel**, **Neon** or **Minimal**. Choosing one replaces the layout; **Undo** brings the previous one back. **Save as my style** keeps what is on the preview as your own style, up to 12: give it a name, click it to use it, **Update** replaces it with the current design. Like everything here it is kept after **Save all**. Then change it on the preview:

- Drag an element to move it, and its edges or corners to resize it. It lines up with the margins, the middle and other elements; hold Alt to place it freely, or Shift at a corner to keep the proportions. With the keyboard, the arrow keys move, Shift and the arrow keys resize, and Delete removes.
- **+** adds an element: Now playing, Goal, Latest tips, Up next, Tip alert, Tip menu, OSSM, Toys, Stroke bar, Text, Picture, Clock or Timer. Click a bubble to change or remove it.
- **OSSM** shows the machine moving live and can point right, left, up or down. **Own motor color** replaces the purple of the housing. **Ventilation slots** shows or hides the slots in its side. **Text on the motor** puts your name or a few words on it, with its own font and color; it fills the housing and stays upright in every direction. Its size is a slider; under **Viewer links → Your motor** the text has a frame in the preview to drag, turn and stretch it, and two buttons to mirror it. **Vertical text** puts the letters below each other; a second line becomes a second column. Viewers with a control link see the same motor on their page, and you can also change it under **Viewer links → Your motor**. The picture of your attachment is off by default, because everyone in your stream would see it.
- **Toys** shows the level of each connected toy in its own color, as waves, lines or bars, with or without names. It can include the position of the OSSM. The height of a wave is the level OST sends; the ripple itself is decoration.
- **Font**: 23 fonts come with the app, so they look the same in OBS on every computer. Choose one for the whole overlay under **For all elements**, and another one for any element with words. **Own text color** does the same for the color: labels and small print follow it a little lighter, amounts and bars keep the colors of the look. They cover Latin letters; other scripts use the font of the computer. Their licenses are in `public/fonts/LICENSES.txt`.
- **Tip alert** shows who tipped, for a few seconds, one tip after the other. Choose its entrance, how long it stays, whether the amount and the action show, and your own words. It can also announce a goal. Messages of tippers are never shown.
- **Effects** go over the whole picture: confetti, fireworks, hearts, stars, coins, balloons, bubbles, rose petals, snow, or a surprise. The Tip alert has one for every tip, one for a big tip and one for a goal. An action in **Tip menu** and a goal in **Tip goals** can have their own with **✨**, which then goes first and also plays without a Tip alert.
- **Sounds** are off until you choose one in the Tip alert. If several sources in OBS show the same overlay, each one plays it.
- **Text** can have several lines, its own alignment, and can scroll by.
- **Picture** takes a file, or drop one on the preview. You can keep 12 pictures. They are made smaller on your computer and stored with your settings; an animated GIF keeps moving if it is smaller than about 370 kB.
- **Clock** shows the time, the date or both, of the computer OBS runs on. **Timer** counts down to a time of the day, such as the end of your show, or up since one.

The layout is made for 1920 × 1080 and scales along with a smaller source. Where nothing is live yet, the preview shows examples. They never appear in OBS.

To show amounts, add **Tip menu** and choose **Amounts**. **OST points** uses your shared points menu. **Tokens for the overlay site** shows the exact whole-token range for each action using that site's configured factor. Select the site above the OBS URL and copy a separate link for each site's Browser source, or open its overlay window for Window Capture. In token mode, a shared link without a site hides numeric amounts. **Hide amounts** keeps the action names, goal progress bar and latest tips visible while removing their numeric amounts.

Does OBS run on another computer? `127.0.0.1` always refers to the computer on which you open the link. On a trusted local network you can set `server.host` to `0.0.0.0`, restart the app and use the local IP address of the app's computer. That also makes the panel reachable on that network. Keep the test environment local.

### Switch scenes with tips

The overlay can switch the scenes of OBS by itself, without a plugin or password. Set it up once in the properties of its Browser source in OBS:

1. Set **Page permissions** to **Advanced access to OBS**.
2. Switch **Shutdown source when not visible** off.
3. Add the same source to every scene with **Add Existing**. Do not make a second one.

**Settings → OBS overlay → Scenes** then says *Ready*. This works with a Browser source, not with Window Capture.

- For one action or goal: press **+** in Tip menu or Tip goals and add **OBS scene**. Choose the scene, how long it stays, and whether it switches when the reward starts or as soon as the tip comes in. An action can also be only a scene.
- For every tip from an amount: switch on **Show a scene for every big tip** under **Scenes**. An action or goal with its own scene goes first. **Try it** shows the scene for five seconds.

After that OBS goes back to the scene you had. If you switch scene yourself in the meantime, OST leaves it there. A new scene replaces the one that is showing.

In the control panel, **OBS scenes** has a button for every scene. One click switches, and it stays there, also when a tip was about to switch back.

### Send tips to other programs

**Settings → Other programs** passes every tip on to up to five other programs, for example to Streamer.bot for your lights or a chat message.

**Streamer.bot:** start its HTTP server under **Servers/Clients → HTTP Server** and make an action. In OST choose **+ Streamer.bot**, **Find actions**, pick the action and choose **Send a test**. The action gets `user`, `site`, `tokens`, `points`, `message`, `action`, `goals` and `test` as arguments, to use as `%user%`, `%tokens%` and so on.

**Other web address:** gets a POST with the same values as JSON, plus `event` and `time`. The address is stored, but never shown again. From the browser extension an `https://` address only works when that service allows it.

For each program you choose from how many OST points, whether the name and message of the tipper go along, and whether test tips are sent too. A tip that does not arrive is reported in the activity log and not sent again. It never holds up the OSSM. These addresses are not in a backup.

## Safety

| Situation | What happens |
|---|---|
| App started | **Hold**. After confirmation the app uses the OSSM's valid calibration. After a motor stop or first power-up it calibrates first, also with an empty queue |
| PAUSE (button or space) | The motor stays enabled during a normal pause. The calibration stays valid, action timers stop and tips keep coming in |
| STOP (button or Esc) | Motor off. **START** plus confirmation calibrates again |
| Skip | Ends a normal action. A viewer turn moves to the back with its remaining time. Skipping does not stop the motor |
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
An **ⓘ** holds the explanation of what is next to it: hover over it, tap it, or reach it with Tab. Hover over a button for two seconds to see what it does. Tap **?** for a pattern preview.
**Save all** applies right away to all categories, also during a stream,
and is stored in the file of the chosen environment. The server checks and clamps everything the page sends.

| Category | What you set here |
|---|---|
| Comfort limits | Speed, depth range, stroke length, ramp-up and acceleration for mouse control and the depth test |
| Behavior & queue | Idle behavior, resuming, M5 remote, tips during a pause and maximum queue length |
| Tip menu | Point range, a reward built from steps, lines and tools or a control link with its own settings, and what happens on a next tip |
| Tip goals | Points goal or tip range, and a reward built from steps, lines and tools or a control link with its own settings |
| Viewer links | What all control links share: attachment, your camera and microphone, approval and validity |
| Sites | Conversion factor per site when multistreaming |
| Shows & backup | Keep shows and switch between them, and save your settings to a file |
| Other programs | Pass tips on, such as to Streamer.bot for lights or chat messages |
| OBS overlay | Six styles, an editor to move, resize, add and remove elements on the preview, colors, names, amounts, the URL for OBS and switching scenes |

### Shows and backup

**Settings → Shows & backup** keeps up to 12 shows. A show is a tip menu with its goals. With the ticks under **Also switches** it also keeps the **OBS overlay**, the **scene for big tips** and the **attachment**. What is not ticked stays as it is when you switch. **Use** loads it and **Save all** makes it active. The progress of the goals stays; choose **Start the goals from 0** for a new show.

**Download backup** saves the parts you tick to a file. It never holds access keys, the control code, the OSSM address, your public address, room names or toy connections. It does hold your own names, texts and pictures. To restore, choose the file, tick what you want and choose **Load these settings**. Nothing changes until **Save all**. Comfort limits are not ticked for you: only load them from your own backup. Toys in a tip menu are found again only where the same toys are connected.

### After the show

**This show** in the control panel adds up the show you are in: the total in tips and OST points, the tokens per site, the **best tippers**, the **most popular actions** and the goals you reached. Anonymous tips count in the totals, but not as a tipper. Test tips are left out unless you tick **Count test tips**.

**Download CSV** saves every tip as a row for a spreadsheet. The file holds the names of your tippers, so keep it private. **Start a new show** sets the overview back to 0; goal progress and the queue stay. After 8 hours without a tip, the next tip starts a new show by itself. Closing the app does not end the show.

**Earlier shows** keeps the totals of your last 60 shows, to compare them and to see which actions bring in the most. Click a show to open it, give it a name or delete it. Single tips of earlier shows are not kept: download the CSV before you start a new show if you want them. The shows hold the names of your best tippers. They stay on this computer, in `config.shows.json` next to `config.json` or in the storage of the extension, and are not in a backup.

### Arranging the control panel

Choose **Edit dashboard** at the top to arrange the panels, and **Done** to fix them in place. Outside editing you cannot move or resize anything by accident.

- **Move** a panel by its title. The others make room; panels snap to a grid and never overlap.
- **Resize** it at an edge or the corner. Double-click the lower edge for automatic height.
- **Minimise** it with the arrow on the right. This always works, also without editing. The title then keeps a short status, such as *Queue · 3*.
- **Remove** it with **×** in its title. **+** at the bottom shows what you can add again. A removed panel still comes back by itself while it needs you: when a toy disconnects, or a viewer waits for your approval.
- With the keyboard: focus the handle **⠿**, then use the arrow keys to move and Shift with the arrow keys to resize.

You can keep several arrangements, up to 8. While editing, **+ Prepare** and **+ Live** give you one to start from, **+ Save as new** copies what you see. One click on a name at the top switches, also without editing. What you move is kept in the layout that is open. **Standard** belongs to this browser; the others are the same in every browser and can go into a backup. **Reset this layout** puts everything back.

**OSSM live** shows the machine moving along with the real one, with the attachment and motor you chose. The dashed marks **Min** and **Max** on the machine are the depth range: drag one, and choose **Apply** to use it. Until then nothing changes. Open **Comfort limits** there to change the depth range, stroke length, speed and ramp-up during a show. A lower limit works at once, also while the OSSM moves; towards a higher one it builds up gradually. They are the same limits as in **Settings → Comfort limits**.

On a phone or a narrow window the panels are below each other: drag the handle to change the order. **PAUSE**, **STOP** and **START** always stay on top.

### Changing the queue

Drag a waiting action in the panel to another place, or use the arrow keys on its handle. **⤒** moves it to the front and **×** removes it. A removed tip still counts towards the goals; a removed control turn also ends its link. What you put first stays first, also when someone then tips for *Front of queue*.

### When the queue is empty

In **Settings → Behavior & queue**, choose whether OST slows down and pauses in place, plays an idle pattern, or retracts and holds. **Retract to a set position** lets you enter a depth in percent. **Retract fully** requests 0% depth, the retracted end of the calibrated range in your configured depth direction. Retraction uses the firmware's manual positioning and respects its safety limits. Firmware without manual positioning falls back to pausing in place. Clearing the queue removes waiting tips. The active tip finishes before the empty-queue behavior starts.

A paused control room can override torque for the session under **OSSM → Torque**. This takes priority over each tip or goal setting. Choose **Use tip and global settings** to clear the override. An action set to **Use global setting** follows **Settings → Behavior & queue**. Changes apply when the next OSSM action runs.

Use **Torque during tip control** to keep the machine's setting or to switch Torque on or off on compatible firmware. With Torque enabled, set **Torque force %** to choose the motor output used by the firmware's Torque feature. The separate **Torque** pattern of older firmware is not offered in the lists.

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

A tip menu action or tip goal with the reward **Control link** (e.g. 300+ points = 3 minutes) lets one
viewer control the OSSM, one or more toys, or both, through a one-time link. Choose with **+** what the
viewer gets. Every link has its own settings, so a bigger tip can give more. The link of a goal goes to the viewer whose tip reaches it.

1. The tip comes in. The panel shows **dave bought 3 min control** with *Approve / Refuse*
   (or the link is ready right away with automatic approval).
2. The panel shows the link with *Copy link*. Send it to the tipper in a private message.
3. The viewer opens the link and sees the remaining time, your OSSM moving live and the current mode. Opening **Mode** shows a moving card for each allowed pattern; the movement on the cards is a simulation.
   While waiting, the page shows how many turns come first and about how long that takes. That is an estimate: your pauses, skipped turns and tips that go to the front change it. Viewers do not see who is before them.
4. As soon as it is the viewer's turn, play time counts while the page is open. With mouse control via `move`, time counts while dragging. If the viewer is absent, the queue moves on after the configured waiting time.
5. You can always **Take away** control. Your PAUSE and STOP freeze their control and time. With **RESUME** you give the same viewer control back. With mouse control the viewer has to drag again.
6. **Skip** moves the running viewer turn to the end of the queue. The same link and remaining time stay valid. Control is frozen while waiting.

### Show your attachment

In **Settings → Viewer links → Attachment on the OSSM**, add up to 12 pictures of what you put on the machine, set the **size**, **rotation** and **position** of each and choose the one viewers see. Each has a frame in the preview: drag it to move, use the round handle to turn and the corners or the slider to resize. Two buttons mirror it left/right or up/down. You can adjust this at any time, also after saving. A plain background is removed, and the picture is made small on your computer. It moves with the rod, to scale, in the live view and on every pattern card. Choose **None** to show the bare machine. Save to apply, also on control pages that are already open. Only viewers with a control link receive the picture. It is in the OBS overlay only if you turn on **Show the attachment** for its OSSM element.

To switch during a stream, click a picture or **None** under **Attachment** in the OSSM panel. It is saved at once, for open control pages and for the overlay.

### What the viewer may do

Each control link has its own settings. Open **Settings → Tip menu** or **Tip goals**, choose **Control link** as the reward and add bubbles with **+**. A bubble is on as long as it is there; click it to change it or remove it:

- **OSSM**: which modes the viewer can choose, whether they set the speed, depth and stroke, the maximum speed, and the start and end of the range. The whole movement stays inside that range and inside your comfort limits.
- **Toys**: which patterns (Steady, Pulse, Wave, Climb, Tease) the viewer can choose. 100% on their page is the maximum you set for that toy. The patterns apply to all toys of the link.
- **My webcam**: your camera on the viewer page. Under **Viewer links** you can also show it in the OBS preview in the settings (on by default) and, separately, in the OBS link (off by default).
- **Viewers cam**: the viewer can share their camera. You see it in the panel; it never goes to OBS.
- **Live sound**: one way in either direction, or both ways.
- **Live chat**, which you answer in the panel.

Camera, sound and chat are off until you add their bubble. You then turn on your camera and microphone yourself under **Live with the viewer** in the panel, and the viewer does the same on their page. To skip that step, choose your camera and microphone once under **Settings → Viewer links → My camera and microphone** and tick that they turn on at every viewer turn. They go off again after the turn. This is stored in that browser, and the control panel must be open in it. Picture and sound only pass during a running turn: PAUSE, STOP and **Take away** cut them. They go through the same server and tunnel as the link, not directly between the two computers, so the viewer does not get your IP address from them. In return the picture has a low frame rate and sound arrives with a delay. The viewer's voice plays on your computer: if OBS captures desktop sound, your stream hears it too.

### Speed and mouse control

With a pattern, the viewer chooses the speed as a percentage of the allowed speed. The lower of the viewer limit and your comfort limit applies. With a viewer limit of 35% and a comfort limit of 50%, the slider at 100% therefore equals 35% of the machine speed. **Motion** shows the actual speed in mm/s, which varies during a stroke. Depth and stroke can be made available separately.

Turn on **Mouse control** in the **OSSM** bubble of the control link and save. The viewer chooses **Mouse control**, holds the mouse or a finger down on the machine bar and drags within the colored range. The position sets the target. The speed slider disappears and **Max follow speed** shows the upper limit. Let go to stop sending new targets. Choose a pattern to switch back.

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

- `tipMenu`: per item `min`/`max` (OST points), the reward as `steps` (see `goals` below), and `mode`. With `type: "control"` the item is a control link with `seconds`, `ossm` and/or `toys`. Items from before steps existed, with `pattern`, `speed`, `depth`, `stroke`, `sensation` and `seconds`, still work; saving the settings turns them into steps. `mode` is one of:
  - `queue`: at the back of the queue;
  - `front`: next in the queue, after the current action and earlier `front` tips;
  - `replace`: replaces the current action;
  - `stack`: the same action that is already running gets extra time.
- `goals`: each goal has a `name`, a trigger and an optional reward.
  - `tokens`: a points goal. It is reached once, when all tips together get there. These goals follow each other.
  - `min`/`max` instead of `tokens`: a range. It runs every time a single tip is worth that many OST points. A tip menu action for the same amount also runs. Ranges do not show in the goal progress.
  - `steps`: the reward, a list of steps that run one after another. A step is a list of lines that start together, each with its own `seconds`, a `move` (`pattern`, `speed`, `depth`, `stroke`, `sensation` and optional torque) and/or `toys` (`id`, `name`, `intensity`). The next step starts when the longest line is done. A step has at most one movement and uses each toy once. Build these in **Settings → Tip goals**.
  - `control` instead of `steps`: a control link for the viewer whose tip reaches the goal, with `seconds`, `ossm` (`{}`) and/or `toys` (`id`, `name`, `intensity` as the maximum), and `viewer`.
- `viewer` of a control link, in a goal or a tip menu action: the settings of that link (`allow`, `manual`, `speedSlider`, `patterns`, `toyPatterns`, `maxSpeed`, `minDepth`, `maxDepth`, `maxStroke`, `speed`, `depth`, `stroke`, `webcam`, `viewerCam`, `audio`, `chat`). A link without `viewer`, from before this existed, uses the same keys of `remoteControl`.
  - `action`: a reward of a single action, from before steps existed. It still works; saving the settings turns it into one step.
- `goalSort`: `manual`, `points` (a range counts from its minimum) or `name`. The settings page keeps the goals in this order. Points goals follow each other, so their order decides at which total each one is reached.
- `scene` of an action or goal: `name`, `seconds` and `at` (`start` of the reward, or when the `tip` comes in). `tipScene`: `name`, `seconds` and `from` (OST points) for every tip from that amount.
- `idle`: optional. An action for when the queue is empty, otherwise the machine pauses.
- `sites.<site>.tokenValue`: conversion factor when you stream on several sites at once.

OST multiplies incoming tokens by the site's factor. It uses whole points for menu ranges and keeps fractional points for goals. One point represents about €0.10 of viewer spending at these reference prices. The actual checkout price varies by country, package, payment method and discounts. In **Settings → Sites**, use **Use reference rates** and save to replace previously saved factors for the five sites. You can also enter a custom factor of 10 × the checkout price in euros ÷ tokens in the package.

| Site | Reference package | Default factor | Tokens for about €5 |
|---|---|---:|---:|
| Chaturbate | 100 for $12.06 at the reported European checkout | 1.126 | 44 |
| Stripchat | 86 for €9.99 by card in Germany | 1.162 | 43 |
| BongaCams | 140 for €10 by card or bank transfer in Germany | 0.714 | 70 |
| CAM4 | 100 for €18.99 plus a reported €1 fee | 1.999 | 25 |
| MyFreeCams | 200 for $19.99 on the official price table | 0.933 | 54 |

Reference packages checked 18 December 2026. USD prices use the ECB rate of 17 December 2026 (€1 = $1.0711). [ECB](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html?date=2026-11-16) · [Chaturbate checkout report](https://www.chaturbatenow.com/chaturbate-token-calculator-602/) · [Stripchat checkout report](https://18plusradar.com/en/guides/stripchat-token-prices) · [BongaCams checkout report](https://18plusradar.com/en/guides/bongacams-token-prices) · [CAM4 package report](https://www.wecamgirls.com/articles/cam4-tokens-and-shows) · [MyFreeCams official price table](https://wiki.myfreecams.com/wiki/Payment_Information_for_Models)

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
| OBS does not switch scene | Look at **Settings → OBS overlay → Scenes** and at the activity log. Check **Page permissions** and whether the source is in the scene you are in |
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
limits, taking control away, and the viewer page).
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
- Chaturbate has a built-in Events API integration. The browser extension reads tips from the chat of Chaturbate, Stripchat, BongaCams, CAM4 and MyFreeCams. Its recognition of those chats was built from public information about the sites and tested on simulated pages, not yet in a live broadcast on every site.
