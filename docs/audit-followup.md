# Audit follow-up

## Scope
This change fixes shared-state patch detection so event payload changes are compared by serialized content rather than event-array length. It also aligns the lockfile root package version with package.json and adds CI for tests and builds.

## Verification still required
Run `npm ci`, `npm test`, and `npm run build` in CI. After deployment, verify live multiplayer event delivery and perform physical-device checks in iOS Safari and Android browsers for touch input, reconnects, voice, performance, and thermal behavior.

## Known limitation
The leaderboard device credential is a pseudonymous client-held identifier, not a verified unique identity. A stronger account/identity design requires a separate migration and should not be silently changed as part of this patch.
