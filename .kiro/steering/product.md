---
inclusion: always
---
# Product

Contestants: a skeleton and other Halloween monsters (a mummy, a werewolf, a made monster; spec group 21). The skeleton is the star (about half of the sets); the roast is at the monster's OWN features (bones, wrapping, a wolf's fur, a made creature's seams), never at a person's body.

One app: **Bone Classic** (`apps/bone-classic`), entered in the hackathon's **Costume Contest** category ("show us a haunting user interface that's polished and unforgettable; spooky design elements that enhance your app's function"). So the eerie look must do work for the game: every haunting element tells the player something.

Bone Classic is a bodybuilding contest for a skeleton. It strikes a new pose every 8 seconds (a function of the server's clock). There is one microphone in the world: you hold it for at most 5 seconds (a lease), others queue, and you shout a bodybuilding call turned inside out, praise-roasting the skeleton for having no body. An AI judge scores it out of 100 (bite 45, form 15, fit 10, volume 30 from the device's loudness number). One championship belt moves to you only on a strictly higher score. Per arena (`world` by default, `?arena=<id>` for tests and friends). Spec: `.kiro/specs/bone-classic` (requirement group 18, "The haunting stage", and group 19, "The contestants").

**What is this project's own** (lead with it in the README and the video): a different haunted contestant each round with things to heckle, ONE microphone in the world, an AI judge that hears what you picked on, and the belt. Praising thinness in a bodybuilding call is an existing comedy routine; the crowd calls at Japanese bodybuilding contests are the inspiration. Say so in one honest line and do not claim the routine.

## The contestants (group 19)

A set is the whole pose list once, 8 x 8 s = 64 s. The contestant of a set is a pure function of the arena id and the set index (`shared/contestant.ts`): nothing is stored, the page and the server make the same one, and it changes exactly at multiples of 64,000 ms. It has an entry number (1 to 99) on a card pinned to the pelvis or held, an invented name, one deadpan line of how it died, 2 or 3 visible quirks (16 to choose from, one per zone), and sometimes a sad prop. The skeleton is a straight-faced fool: smug, deadpan, wrong about itself. A smug line for every pose; three poses are misunderstood (spine as abs, a rib that pops out, a pointer at nothing); side-on it is nearly one thin line and says so. The entrance (3 s, skippable, never blocks the microphone) and the pose call (the last second) are pure functions of the clock. The AI judge is told the number, name, quirks and smug line as data; "fit" is fit to the pose and the contestant (still 10), and a pickup may lift bite by up to 6. The caps (45, 15, 10, 30), the belt rule, the 5 s hold, the 8 s pose and the moderation do not change. Every quirk: bones and props only, never body size, weight, eating, race, sex, age as an insult, or illness of the living.

It is built on One Baton Kit (`packages/kit`), a small starter kit for passing around something that exists only once, without duplicating or losing it. The microphone is a leased `queue` baton, the belt is a `pick` baton whose rule is "strictly higher score", and the fence number refuses a late shout. The kit does not change for the game.

## The look: an X-ray plate on an old paper programme

The page stays the paper programme (washi ground, sumi ink, system serif, thin rules; no cards, no emoji, no web fonts, no outside images). The stage is an X-ray film clipped to it: a blue-black plate, the skeleton in pale bone-light with a soft glow, a light-box flicker, film grain, scratches and bevelled corners, all CSS and inline SVG. Red is for refusals and "stale" only. Text contrast is at least 4.5:1, and everything the look says is also said in text (`aria-live`).

## What each eerie element tells the player

| Element | What it tells the player |
|---|---|
| Bones rattle, exposure brightens | How loud you are (no number needed) |
| A fuse of light along the plate's edge, then a dark beat | The 5 seconds. Late means dark |
| A hard snap into the pose, the pose name stamped like a radiographer's label, a bone click; a tremble in the last second | The pose changed; a new one is coming |
| The skull turns to face you and the jaw drops; it faces away and the plate says "<name> is shouting" | It is listening to you / someone else has the mic |
| The ribs sound like a xylophone, four groups bottom up, the pitch climbing with the score | Your four parts (bite, form, fit, volume) |
| A white flash, the old champion's name burning, a belt of vertebrae clamping on, the proudest pose; or a shrug and a point | The belt moved to you or someone / it did not move, and what to beat |
| The skeleton turns its back, a red line written across the plate | The shout was refused (late) or not shown (moderated) |
| Chest puffed and chin lifted | How high the belt's score is |
| Small skulls along the bottom edge, jaws clacking | Who is here, and cheers |

Sound is generated with Web Audio, silent until the first tap, switchable, silent while the microphone is open, and the game is fully playable without it. With reduced motion the same facts arrive as steady changes and text.

## The first five seconds

Before the first shout the plate says "1 Take the mic  2 Shout a roast (5 s)  3 Beat the belt" and one rotating example in quotes. The preface (5 s, skippable) is set on the dark plate. "Take the mic" is the one bright thing on the page. The privacy sentence stays visible, small. One small line, "Built with Kiro on One Baton Kit.", is not a link.

## The rest

- The voice: used for the shout only. The browser's speech recognition turns it into words on the device (on-device processing required where the browser offers it; where it does not, the page says plainly that the browser itself may send audio to its maker, and that this site never receives audio). Loudness is measured on the device and sent as one number. Our code never records, uploads or keeps audio. It can be tried without a microphone outside the world arena (`?say=`)
- The judge: Workers AI through a binding (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, temperature 0, JSON output that the server validates and clamps); a deterministic house judge answers when the AI is unavailable or the free daily allocation is used up. Nothing may start costing money
- Where it runs: locally (memory store) and publicly on Cloudflare Workers + Durable Objects (`apps/edge`, https://one-baton-kit.one-baton-edge.workers.dev, Bone Classic at `/`). The container (`apps/host`, `Dockerfile`) and the AWS script (`infra/aws`) are a fallback that has never been run
- Archived, kept and still tested, not part of this entry and not presented: `archive/noppera` (the Faceless Ghost), `archive/deploy-baton`, `archive/on-call-example`. `/baton` still answers on the Worker; it is not linked from the page
- Out of scope: recording, storing or uploading audio (the voice is words plus one number), showing, storing, or sending video or images, Kiro's character or any mascot (the skeleton is the content of the game, drawn from strokes and shapes, and must not resemble an existing character or the mascot of any product), precise location, storing personal information, typed shouts in the `world` arena

When in doubt: keep the kit general. Do not put game needs into the kit (solve them in `payload` or on the app side). Voice and text do not go into the kit.

## The tag team (spec group 22)

One device, two people. The ATHLETE stands in front of the camera and poses; the CALLER holds the same device's microphone and shouts. No matchmaking, no accounts, nothing between devices. "Start the show" (a quiet button in the header) opens the choice of a monster (skeleton, mummy, werewolf, monster); then five stand on the plate: the player's monster and four rivals (generated contestants of the other kinds). Pose estimation in the browser makes the player's monster move exactly as the athlete moves (mirrored, smoothed); without a camera the monster strikes each pose by itself and only the calls are scored.

A round is three pose calls of 13 seconds (39 s in all). The head judge calls a pose; the athlete's joint angles are compared with it for a few seconds (the best match held for about a second is the POSE SCORE, 0 to 100); the caller takes the one microphone and shouts as always, judged against the player's monster (the CALL SCORE, today's score, the belt rule and the caps unchanged). The crowd of small skulls reacts for 1.2 s BEFORE the number appears: applause (jaws clack, a rising rattle), a wry laugh, or one cough; a moderated shout or a not-a-call gets silence and one skull turning away. After the third call a head judge "who is easily swayed by the crowd" announces the five places by total (the pose scores plus the call scores of the round) with a line that admits the bias.

What is staged: the four rivals' totals (made from the arena, the start and the card number, between about 40 % and 85 % of the maximum), labelled "rivals' scores are part of the show". They are never written to the hall, the belt or the record, and nothing presents them as other players' results. Only the player's real numbers can enter the belt, by the existing rule.

Every step says what each of the two people does now ("Athlete: step back until your whole body is on the plate", "Caller: take the mic"). A camera that is refused or missing says so with a monster joke and plain words, and the game goes on without it. `TAG_CAMERA=off` removes the camera option. Left out, on purpose: a "best call" ribbon for a shout aimed at a rival (22.28).

What was built of the tag team, and what was not (spec group 22): built: the choice of a monster, the five on the plate, three calls, the pose score (the whole body, or the upper body alone when the legs are out of the picture, said on the plate), the crowd's reaction before the number (applause, a wry laugh, a cough, or silence with one skull turning away), the big type for the called pose, the score and the place, the placing with its staged rivals, a camera that fails (the show goes on without it), `TAG_CAMERA`. NOT built: the "best call" ribbon for a shout aimed at a rival (22.28). NOT VERIFIED on a real phone: the camera in a phone's browser, the pace of the pose model on a slow device, the type from two or three metres, and the plate at the height of a phone with its browser bars.
