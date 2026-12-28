# COW Mobile

Call of War Mobile — original browser-first 3D combat game. **Web alpha 0.1.2**, not a native Unreal build or a finished AAA production. No Call of Duty assets, maps, character likenesses, audio, or code are used.

Live: https://cow-mobile.tituspainework.workers.dev/

## Play
Open on a WebGL 2-capable browser (Safari on iPhone), accept the mature-content acknowledgement, choose a callsign, arena, game rules, and equipment. Turn the phone landscape. Select **Offline** for bots or **Online** for multiplayer; create and share a room code. Everyone in a room needs the same map and game rules. Public matches have team voice; unlisted rooms have room voice. Microphone use is opt-in. Install to the iOS Home Screen from Safari if desired. Offline play requires a successful first load.

## Implemented
- Harbor Nine and White Meridian, original procedural 3D worlds; weather, textures, shadows, first-person equipment and animated characters
- Mobile joysticks, drag-aim, simultaneous aim/fire, crouch, jump, sprint, ADS, reload, desktop input and adjustable graphics
- Engagement and Sector Control, offline bots in a dedicated Web Worker and online matches, scoring, HUD with teammate minimap, health, respawn, match results
- A single authoritative 20Hz Durable Object simulation per room/map/rules, client interpolation and local movement prediction; no client scores, ammunition or damage authority
- Same-room/appropriate team WebRTC signaling, Cloudflare TURN-backed ICE credentials, mic mute, no application-side voice recording
- Adult acknowledgement, reduced effects, persistence of local preferences, PWA cache
- Match connection and message caps, input validation and room limits

## Development
Node 24 recommended.
```sh
npm ci
npm run build
npm test
npm run dev
```
The build bundles Three.js and client code to `public/app.js` offline simulation to `public/offline.js`, and server code to `dist/worker.mjs`. These are reproducible generated files and not tracked in source.

```sh
NODE_USE_ENV_PROXY=1 node scripts/network-smoke.mjs https://cow-mobile.tituspainework.workers.dev
```
The network smoke checks a real live room, two WebSocket clients, authoritative movement and ammunition, short-lived relay credentials (types only) and scoped signaling. It does not capture or test microphone media. A physical iPhone/Safari and two separate networks must still validate FPS, heat, touch latency, actual voice media and reconnection.

## Deployment
Cloudflare Workers Static Assets + one SQLite-backed Durable Object class, MATCH. Assets served same-origin. Production has dedicated TURN key stored only as Worker secrets `TURN_KEY`, `TURN_TOKEN`. Never commit credentials. Cloudflare Realtime is metered on the account; use only authorized traffic. Join limits are edge-local not global financial caps. Live match state is intentionally ephemeral if a Worker restarts; no persistent login/economy in this alpha.

```sh
# Set a scoped API token and the account ID in your secure shell.
npm run build
node scripts/deploy.mjs
```

## Production roadmap
This web alpha validates basic game architecture. Native iOS/Android and the Unreal Engine production rendering path, photorealistic original character and animation assets, lag compensation, server fleet and anti-cheat telemetry, persistent identity/stats, large matches, destructible environments, accessibility and moderation, additional original content, and physical-device certification are **not complete**. Do not market as AAA or guarantee App Store acceptance. Target 60 FPS on iPhone 13 and sustained thermal performance; measure on hardware before setting a release claim. The browser build is deliberately separate from the future native engine.

Three.js is MIT licensed, its license is included under `third-party/`. The existing repository Apache-2.0 license is preserved.
