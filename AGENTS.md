# Working rules for COW

Two assistants work here. `main` belongs to whoever is releasing. Work on a
branch, keep changes small, and rebase before merging.

## Direction

COW aims to be the best-looking, best-feeling shooter that opens from a link.
Finish one small thing to a high standard before starting another. Everything
must stay free: CC0 or self-made assets, and no paid services.

1. One task per change. Say which part of the plan it moves.
2. No new modes, maps, weapons or social features until the Ticket Hall block,
   one rifle and one soldier per team pass on a real phone.
3. Every visual change includes before and after pictures from the fixed
   cameras: `node tools/shots.mjs <folder>`. Say what still looks wrong.
4. Report draw calls and triangles from the same command. City views stay under
   150 draws and 500,000 triangles.
5. The server decides movement, hits and damage. Never trust the client.
6. `npm ci` and `npm test` must pass. Add a test for every bug fixed.
7. Never call something realistic, finished or tested without evidence. Frame
   rate claims need a real phone.
8. Do not copy maps, characters, names or assets from other games.
9. Do not publish paid or licensed source art in this public repository.

## Where things live

- `src/sim.mjs` runs the match at 60 ticks a second. Inputs and snapshots travel
  at 30 (`NET`). Use `ticks(seconds)`, never a raw tick count.
- `src/recoil.mjs` is shared by the server and the camera. Change both or neither.
- `src/hitbox.mjs` follows the stance values in `updateActor`. If a pose changes
  there, change the matching volume.
- `src/timeline.mjs` draws other players between snapshots and tells the server
  which moment was on screen.
- `src/surface.mjs` holds relief, wear and sky reflection for the static world.
- `src/finish.mjs` is the final picture pass. Low quality skips it.
- Tests use `test/steps.mjs`, which counts in twentieths of a second.

## Added in 0.9 and 0.10
- `src/lounge-room.mjs` (server) and `src/lounge.mjs` (client): lobby chat, friends, private messages, invites. Relayed only. Never store messages.
- `src/manners.mjs`: one text filter for names and every public channel.
- `src/veil.mjs`: per-team visibility. Any new per-player snapshot field is withheld from opponents unless listed in `PUBLIC`.
- `src/operator.mjs` + `tools/soldier`: the baked soldier. Do not hand-edit `public/soldier.bin`.
- `src/effects.mjs`: every explosion, fire, smoke, spark and mark.
- Film movement with `node tools/shots.mjs <folder> walk sprint slide crouch jump reload death`.
- After a deploy, open `/network-check` on the live site.
- `src/parked.mjs` is collision shared by client and server. Change it only together with a version bump and `test/parked.test.mjs`.
- `tools/kit`: `bakekit.py 2048 10`, then `composekit.py`. It reuses helpers from `tools/soldier`.

## Lobbies and architecture (0.12.0)

- Private lobbies live in lounge socket attachments (`party` in
  `src/lounge-room.mjs`). Joining a lobby must never start a match; only
  `party-start` from the host does.
- `src/skyline.mjs` places the baked architecture. City roofs are playable, so
  trim there must stay outside the walls and never block a player.
- `scene.userData.cullKit(camera)` must run after the reflection pass.
