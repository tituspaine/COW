# COW Mobile

[Play the web alpha](https://cow-mobile.tituspainework.workers.dev/) · 0.12.0

An original first-person mobile shooter for WebGL 2 browsers. Open in Safari, select a callsign and turn the phone landscape. A first launch asks for adult acknowledgment. The game shell installs first. Each map is saved for offline practice the first time you play it.

## 0.12.0 city and private lobbies

- Waterfront streets of 4 to 6 storey buildings, baked freight sheds, ship
  cranes, and stone trim on every building players can enter.
- Props outside the camera are skipped, in the main view and in reflections.
- Invites, room codes and share links open a private lobby. The host picks the
  map and starts. Friends share a side by default and can switch.

## 0.11.0 world and feel

- Cars, vans, buses, trucks, corrugated containers, pallets, crates, drums, a forklift and street furniture, all from one baked kit (`src/props.mjs`).
- Parked vehicles are real cover: a low body and a cabin you can see and shoot around (`src/parked.mjs`). Layouts are mirrored for both sides and tested for routes, doors and objectives.
- White Meridian's mountains have rock, strata and snow resolved per pixel.
- Soldiers fall forward or back, and flinch in the direction of the hit.
- Kill honors, a heartbeat when badly hurt.

## 0.10.0 operators

- Soldiers rebuilt from a CC0 human body with simulated cloth, plate carrier, helmet, goggles, boots and gloves, baked to one 16k-triangle mesh with a 3k distant version.
- Soldiers carry reduced copies of the real first-person weapons.
- First-person sleeves, gloves and watch come from the same model. Look down to see your own legs and boots.
- Bodies settle on the ground when they fall.
- The server withholds opponents that nobody on your side could see or hear (`src/veil.mjs`), so a modified client cannot draw them through walls.

## 0.9.0 arsenal and lobby

- Six primaries: Vela rifle, Ark carbine, Tern marksman, Wasp SMG, Mako shotgun, Heron sniper.
- Gear: frag, tripwire or incendiary; smoke, flash or stim; four perks.
- Volumetric-style explosions, fire, smoke, debris, scorch and bullet marks.
- Lobby: world chat, friend codes, presence, private messages and match invites. Messages are relayed, never stored.
- Firing range in Harbor Nine, with hit rate and damage numbers.
- Movable, resizable touch controls.

## 0.8.0 foundation

- **Quick play** puts strangers in the same match. A full public match opens another one. Private rooms and practice keep every map and mode.
- **Recoil is a fixed path per weapon.** It moves the camera, and shots go where the sight points. Hip fire, running and jumping still scatter.
- **Hit zones follow the visible pose**: head, chest, stomach, arms and legs. An aimed shot at the drawn helmet is a headshot.
- The match runs at 60 ticks a second with 30 updates to players. Others are drawn between snapshots, and the server judges a shot against the moment that was on the shooter's screen, up to 200 ms.
- Optional tilt aiming on phones and standard controllers. Neither has been tested on physical hardware yet.
- New picture: smooth edges, contact shading, surface relief, wear, sky reflections, cloth folds and real planting. Performance profile skips the finishing pass.

## 0.7.0 field equipment and locations

- Both teams walk into the arena in a short in-engine sequence before joining. Tap to skip. Reduced motion bypasses it. Tap the spectator name to switch between living teammates.
- Tap the ammunition counter or press Q to switch between your primary and ROOK. Tap the blade or press V for melee. Hold smoke (F) or frag (G), adjust your aim and release. On touch, drag to the cancel marker to put it away. Precision and Arsenal restrict this equipment.
- A running slide lasts 0.82 seconds. Tap Low during the slide to stay down. Surface grip and projectile bounces differ on wet concrete, snow, gravel and indoor floors. A fast throw breaks glass. Cover can break while shielding players from the same explosion. Smoke can visually extend through thin walls.
- White Meridian uses a rescaled real valley profile and wind in the treetops. Harbor Nine has moving shipping traffic. Last Crossing has a distinct dusk sky, window reflections and a terminal clock. The new backgrounds are scenery beyond the playable bounds.
- [Valley data and rebaking](third-party/relief.md) · [Dusk photography](third-party/crossing-sky.md) · [City mesh preparation](third-party/city-tile.md)

## 0.6.1 movement and sound

[Watch the same rig walk, jog and sprint](docs/motion-061.mp4) · [See the storefronts](docs/facades-061.jpg) · [Sources and credits](third-party/ASSETS.md)

Six human motion recordings drive locomotion. Footstep timing follows the visible leg cycle, while live weapon handling still controls both hands. Nearby characters cast moving shadows on supported surfaces. Adaptive quality drops that pass when the render scale falls. A single texture atlas supplies four weathered brick and plaster finishes. Reflections and transmitted sound change with the geometry of the room, including broken doors and panes.

## 0.6.0

[Character comparison](docs/operators-060.jpg) · [In-game views](docs/arena-060.jpg) · [Credits](third-party/ASSETS.md)

- **Search & Destroy** works on all three maps. Alternate attack and defense for up to five rounds. Plant by standing on a clear site for three seconds without firing or reloading. Once armed, defenders have 35 seconds to complete a four-second defuse. Each player has one life per round.
- **Frontline** uses fixed bases, four seconds of spawn protection that ends on firing, and a 40-elimination target in five minutes.
- Public matches use rookie AI. Code rooms use regular AI. Practice defaults to rookie and lets you change difficulty. Check the scoreboard for each bot's skill and role.
- In Last Crossing each address has a ground-floor business, interior fixtures, breakable glass and rooms above. A powered aid station restores up to 45 HP, then recharges for 30 seconds. The lighting pass captures fixed geometry at map load. It excludes moving doors, people and the ferry.
- Tap Settings to adjust lobby music or game sound, or play a test tone. The meter checks whether the browser produced a signal. Physical speakers and Bluetooth routing need a listening test.

## Last Crossing

**District** is the default battle. Two teams fight for six sequential sectors over eight minutes. Ticket hall, North market, Freight exchange, South square, Customs yard and Ferry boarding last 80 seconds each. Uncontested control scores 1, 1.25, 1.5, 1.75, 2 and 2.5 points per second respectively. A sector win reduces the next sector's respawn time by 0.4 seconds. This advantage expires at the next change of sector.

The original **Moving front** battle lasts five minutes. Hold the marked area without opponents inside. Each of the three stages lasts 100 seconds. Backup power awards one point per second, Ticket hall awards 1.5 and Ferry boarding awards two. Winning a stage cuts 0.4 seconds off subsequent respawns. Highest total wins. The next round starts after eight seconds.

Hit either striped shutter on the sides of the terminal to damage it. Five VELA hits open one permanently for this round. Other players and AI can use the same route. The ferry arrives as the fight reaches the waterfront. The playable objective is on the quay.

All 22 waterfront buildings across the 125 × 144 metre island have open entrances facing the central streets. The teal doors on the opposite side can be broken. Shoot the glass or jump through a window. Walk up the stairs on the west side of each building to reach the upper storey and roof. The two marked western buildings near the power station also have descending stairs to basements. Falling from height costs health. Doors, glass and shutters are shared by all players and reset each round. The ferry and skyline are scenery.

## Play

- **Multiplayer** joins a public room for the selected arena and rules. Select **New** and **Share** to create an unlisted room link for friends. Anyone with the link or a matching code, map and rules can join. Select **Public** to return. District rooms accept 24 players and fill to at least six per side with AI. The other modes accept ten and fill to three per side. AI is labeled separately.
- **Practice** runs 6 v 6 in District or 3 v 3 in other modes on-device with three bot skill settings. The practice clock stops from the pause menu. Online rounds continue.
- **Team engagement** ends at 30 eliminations or four minutes. **Sector control** awards a point per second to the side holding the center alone. The first to 60 points wins, with the higher score deciding a timeout.
- **Arsenal** rotates your weapon with each elimination. **Tag confirmed** scores by collecting enemy tags, and lets you deny your own team's tags. **Hardpoint** moves the active sector every 40 seconds. **Sniper only** locks everyone to the Tern. These four modes plus Team engagement and Sector control play on Harbor Nine and White Meridian.
- **Build** opens the Gunsmith with three presets per weapon. Change stock, barrel, magazine, muzzle, optic, grip and finish in a rotating 3D preview. Select the reticle color and shape. Save and equip a preset before deploying. Import or share a code to copy a setup. The server derives the gameplay attributes from the selected parts. **Settings** adjusts ADS sensitivity independently. On touch, Fire automatically aims by default and Hip preserves the wider field of view. Disable automatic aim in Settings for manual ADS.
- **Standings** displays the top 25 and your personal rank. Finish a public round with at least 20 seconds active against a human opponent and an elimination between active humans. AI eliminations, private rounds, practice and duplicate browser opponents are excluded. Total eligible eliminations determine placement, followed by wins and fewer games. The public tag belongs to this browser. Clearing storage loses access to the tag. Server records use a hashed random identifier and persist separately from the local Career.
- **Career** records completed online matches on this browser only. The result screen lists MVP and top three, with points for objective play. Clearing web data clears this local progression.
- **Chat** supports Team, Match, Direct and optional World text. Direct messages are routed through the game server. World is an unmoderated opt-in live channel across rooms. Blocks use a browser identity that can be reset. No server chat archive or verified account is provided.
- **Two-device audio check** at [/voice-pair](https://cow-mobile.tituspainework.workers.dev/voice-pair) compares synthetic signal reception between two clients. Share its link and press Start on each. Both devices must report audio received. The server compares the network providers and public addresses without sharing the values. It does not test microphone permissions or physical audio hardware.
- **Touch** moves on the left and aims on the right. Push forward to sprint, then tap Low to slide and automatically stand. At walking pace Low toggles crouching. Tap ADS to use the sights. Hold and drag Fire to track targets while firing. The circular arrow reloads.
- **Desktop** uses click-to-capture, WASD, Shift, C, Space, R, left and right mouse buttons, Tab and Esc.
- **Voice** starts off. Tap Mic in a live match to request microphone access. District uses voice squads of up to six players. Public squads stay on the same side, while code rooms group friends by join order across both sides. In the other modes public voice is for teammates and code rooms use open room voice. Both parties must opt in. Select Score to mute individual players. Tap Mic again to disconnect. Backgrounding or losing the connection releases microphone capture. Tap to rejoin voice when back. Direct peer connections may disclose IP addresses. Voice is unmoderated and the app does not record calls.
- **Voice network check** in lobby settings opens [a private network test](https://cow-mobile.tituspainework.workers.dev/voice-check). It tests both Cloudflare TURN and two-way packet delivery on the match connection without touching the microphone. This validates the relay on that network, independent of speaker output and cross-device tests.
- **Settings** includes adaptive rendering, performance and fidelity profiles, touch aim slowdown, vertical inversion, sound, reduced effects and frame rate. Pause displays the measured average frame rate, 95th-percentile frame duration, drawing-buffer resolution and online latency when available. Measurements use the most recent 600 foreground frames and stay on-device.

## Architecture

- A Cloudflare Durable Object owns each map, rule and room combination. The 60 Hz simulation validates movement and firing, handles respawn protection, history-limited hit tests, scores and rounds. Active state is in memory. A WebSocket reconnect can recover a seat for 15 seconds using an in-memory token. A server restart can reset a match.
- The browser predicts its own movement, reconciles against acknowledged inputs and interpolates other characters. Offline matches run the shared simulation in a Web Worker. Bot routes use the same geometry as collision and visibility.
- Three.js renders batched arenas, a separate animated first-person rig and skeletal characters. Dynamic resolution and optional low-resolution floor reflections limit GPU work. Textures, ambient sound, spatial effects and fonts are served from the same origin.
- WebRTC uses an audio-only peer mesh with direct ICE and a Cloudflare TURN fallback. The Worker issues short-lived ICE credentials only to opted-in players in active rooms. If WebRTC cannot establish a call, two opted-in peers can switch to Radio. Radio sends 12 kHz mono µ-law audio in 60 ms frames over the existing TLS-protected match sockets. The game server can access this audio in transit and immediately forwards it only to eligible listeners. Audio is neither logged nor stored by the app. Each path is rate limited. No long-lived relay key belongs in the client. The rate limiter is per location and does not cap the Cloudflare bill.
- Cross-device accounts, competitive matchmaking, a native iOS client and production moderation are outside this build. Physical iPhone graphics, heat, speaker routing and live carrier-to-Wi-Fi calls need hardware validation.

## Development and tests

Node 24 is recommended.

```sh
npm ci
npm run build
npm test
npm run dev
```

The build generates public/app.js, public/offline.js, public/pair.js and dist/worker.mjs. Browser inputs and the server simulation stay under src/. The test suite exercises gameplay, the offline worker and Miniflare WebSockets. For an authorized live room smoke test with two temporary clients, run

```sh
node scripts/network-smoke.mjs https://cow-mobile.tituspainework.workers.dev --crossing
```

The optional media test requires Playwright, Chromium and a network with WebRTC access. It uses two synthetic microphones and checks incoming audio energy, reconnection and muting. Run the first command for normal routing, the second for Cloudflare TURN or the third for Radio with WebRTC deliberately blocked. The --local-relay option instead needs node-turn 0.0.6 and tests a loopback relay only. The --node-ws option allows the signaling test to use a Node HTTPS proxy.

```sh
node scripts/voice-smoke.mjs https://cow-mobile.tituspainework.workers.dev
node scripts/voice-smoke.mjs https://cow-mobile.tituspainework.workers.dev --relay
node scripts/voice-smoke.mjs https://cow-mobile.tituspainework.workers.dev --radio
```

## Deployment

Cloudflare Workers Static Assets plus the SQLite-backed MatchRoom class and JOIN_LIMIT binding. Supply CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in a secure deployment environment. Store TURN_KEY and TURN_TOKEN only in the deployed Worker's secrets. The deployment script preserves existing secret bindings. Change the cache identifier in public/sw.js on subsequent asset updates.

```sh
npm run build
node scripts/deploy.mjs
```

See [asset credits](third-party/ASSETS.md) and the repository license.

## District lighting and device tests

Each of the 22 buildings has at least one shootable electrical cabinet. A shot to its panel cuts the building's power, including exterior lamps, for everyone in the round. The electrical panel still stops shots. Daylight and brief local muzzle lighting give players a way to read the room. These circuits reset with the other damage at the start of a round.

[Check performance on this device](https://cow-mobile.tituspainework.workers.dev/?check=iphone) opens a choice of a 60-second test and a full District practice round. Play normally with 23 simulated opponents and allies. This puts the entire simulation on the same device, which differs from online play. The report compares the first and last ten seconds, average frame rate, long frames, the 95th percentile of frame intervals, and touch-handler to draw-submission time. It excludes pauses and background time. Touch samples do not include the touchscreen, browser dispatch delay or display scanout. No report is sent to the server. Use Copy results to save or share it manually.

### Renderer captures from 0.5.1

These are real frames rendered from scripted camera positions in desktop Chromium with the HUD hidden. The upper row shows power on and off. The lower row shows a shot in the dark and a roof view. [View the interior](docs/district-interior.jpg) or [look across the district](docs/district-roof.jpg) at the captured resolution.

![Indoor lighting and the view over the ferry terminal](docs/district-lighting.jpg)
