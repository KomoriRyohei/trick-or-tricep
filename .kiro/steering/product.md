---
inclusion: always
---
# Product

Theme: one unique thing that humans and AI agents contend for. The Faceless Ghost is the way in (people against people). Deploy Baton is the real case (a person at a CLI, a CI job and a Kiro agent through MCP want the same right to deploy).

One Baton Kit is a starter kit for passing around something that exists only once in the world, without duplicating it or losing it, from holder to holder (people, CI jobs or AI agents).
The kit is the product, and the game is a sample. The first priority is that the judges (people who build developer tools) think "I could use this myself".

- Users: developers who want to handle a one-of-a-kind thing on the web (deploy rights, an on-call duty, a relay token, a limited something)
- Promise: there is always one holder. A handover happens exactly once, even with concurrent access, resends, and crashes. The spec and the PBT verify this (INV-1 to INV-8)
- Sample 1: The Faceless Ghost (`apps/noppera`). There is one ghost in the world (a noppera-bo, a faceless ghost from Japanese folklore), and it wears the face of whoever copied it last. If you copy that face and your match score is at or above the threshold (provisional 60; 70 when made by hand), you take it. After taking it, you put your own funny face on it and send it off. The number of people who failed all three tries is the holder's points
- Sample 2: Deploy Baton (`apps/deploy-baton`). A team has one right to deploy to production per target. The holder passes it to a named teammate (`policy: "directed"`, hold time 10 minutes by default, delivery lease 10 minutes). A CLI, a server (local, and on the Worker), a read-only board at `/baton`, an MCP server and a GitHub Actions step. Specified and written in Kiro; the kit's code did not change
- The ghost's face: the camera is used only to turn face movement into numbers, and only when the participant taps. Video never leaves the device. It can be played with sliders when there is no camera
- What runs now: both samples locally (memory store) and publicly on Cloudflare Workers + Durable Objects (`apps/edge`, https://one-baton-kit.one-baton-edge.workers.dev: the ghost at `/`, Deploy Baton and its read-only board at `/baton`). The container (`apps/host`, `Dockerfile`) and the AWS deploy script (`infra/aws`) are a fallback that has never been run. The DynamoDB store is written and has not run against DynamoDB
- Out of scope: voice input, showing, storing, or sending video or images, Kiro's character or an original ghost mascot (the mask is the player's own face movement; the noppera-bo is a folklore yokai, not an original mascot), precise location, storing personal information, fake records on the real token

When in doubt: keep the kit general. Do not put sample-specific needs into the kit (solve them in `payload` or on the app side). Face data does not go into the kit either; it goes in `payload`.
