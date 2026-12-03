---
inclusion: always
---
# Product

Theme: one unique thing that humans and AI agents contend for. Bone Classic is the way in (people against people, by voice). Deploy Baton is the real case (a person at a CLI, a CI job and a Kiro agent through MCP want the same right to deploy).

One Baton Kit is a starter kit for passing around something that exists only once in the world, without duplicating it or losing it, from holder to holder (people, CI jobs or AI agents).
The kit is the product, and the game is a sample. The first priority is that the judges (people who build developer tools) think "I could use this myself".

- Users: developers who want to handle a one-of-a-kind thing on the web (deploy rights, an on-call duty, a relay token, a limited something)
- Promise: there is always one holder. A handover happens exactly once, even with concurrent access, resends, and crashes. The spec and the PBT verify this (INV-1 to INV-8)
- Sample 1: Bone Classic (`apps/bone-classic`, working title). A bodybuilding contest for a skeleton. The skeleton strikes a new pose every 8 seconds (a function of the server's clock). There is one microphone in the world: you hold it for at most 5 seconds (a lease), others queue, and you shout a bodybuilding call turned inside out, praise-roasting the skeleton for having no body. An AI judge scores it out of 100 (bite 45, form 15, fit 10, volume 30 from the device's loudness number). One championship belt moves to you only on a strictly higher score. Per arena (`world` by default, `?arena=<id>` for tests and friends). In the kit's terms: the microphone is a leased `queue` baton, the belt is a `pick` baton whose rule is "strictly higher score", and the fence number refuses a late shout. Spec: `.kiro/specs/bone-classic`
- Sample 2: Deploy Baton (`apps/deploy-baton`). A team has one right to deploy to production per target. The holder passes it to a named teammate (`policy: "directed"`, hold time 10 minutes by default, delivery lease 10 minutes). A CLI, a server (local, and on the Worker), a read-only board at `/baton`, an MCP server and a GitHub Actions step. Specified and written in Kiro; the kit's code did not change
- The voice: used for the shout only. The browser's speech recognition turns it into words on the device (on-device processing required where the browser offers it; where it does not, the page says plainly that the browser itself may send audio to its maker, and that this site never receives audio). Loudness is measured on the device and sent as one number. Our code never records, uploads or keeps audio. It can be tried without a microphone outside the world arena (`?say=`)
- The judge: Workers AI through a binding (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, temperature 0, JSON output that the server validates and clamps); a deterministic house judge answers when the AI is unavailable or the free daily allocation is used up. Nothing may start costing money
- Archived: The Faceless Ghost (`archive/noppera`, the first sample: copy a stranger's face, take the ghost). It is off the routes. Its Durable Object class stays bound so that no stored data is deleted. Its tests still run
- What runs now: both samples locally (memory store) and publicly on Cloudflare Workers + Durable Objects (`apps/edge`, https://one-baton-kit.one-baton-edge.workers.dev: Bone Classic at `/`, Deploy Baton and its read-only board at `/baton`). The container (`apps/host`, `Dockerfile`) and the AWS deploy script (`infra/aws`) are a fallback that has never been run. The DynamoDB store is written and has not run against DynamoDB
- Out of scope: recording, storing or uploading audio (the voice is words plus one number), showing, storing, or sending video or images, Kiro's character or any mascot (the skeleton is the content of the game and must not resemble an existing character), precise location, storing personal information, fake records on the real tokens, typed shouts in the `world` arena

When in doubt: keep the kit general. Do not put sample-specific needs into the kit (solve them in `payload` or on the app side). Voice, text and face data do not go into the kit; they go in `payload` or on the app side.
