# Costume Contest (apps/bone-classic)

A Halloween bodybuilding contest for costumes, played on separate phones. One link is one contest. Five places on stage, each a baton of One Baton Kit; the people on stage wear a costume and pose for the camera, the people in the seats cheer by voice, three judges react and then score. Entry in the **Costume Contest** category of the hackathon. Spec: [`.kiro/specs/bone-classic`](../../.kiro/specs/bone-classic), requirement group 23, "The hall".

(The folder and the package keep the name `bone-classic`: the first version of this app was Bone Classic, a skeleton with one microphone and a belt. That version, the world belt, the world microphone, the arenas and the one-device tag mode are gone; their requirements stay in the spec as history, marked superseded.)

## How two phones play

1. Open `/`. With no contest in the address the page makes one (`/?c=<id>`, 4 to 12 lowercase letters and digits) and shows the link to share.
2. Choose **Step on stage** (a costume, then a place) or **Take a seat**, and a name. The name field is the only text field; empty gives "Guest #<n>".
3. **On stage:** you see the view from the stage: the judges' table in front, the rows of seats behind it with a skull-masked head and a name for each person, footlights at the bottom edge, your costume in a stage monitor. Tap "Use the camera" and the costume moves as you move. Your phone sends a heartbeat (and, with the camera, 12 joint points and a head tilt as whole numbers) once every 1.5 s in a round and every 5 s otherwise. A phone that goes quiet for 10 s loses its place to the house.
4. **In the seats:** the stage with the five in a row, number cards, names, "house" on the house entrants; the judges' backs below. Tap one of the five, then "Cheer for number N" and shout. The browser turns the shout into words on the device; the loudness is measured on the device and sent as one number.
5. **A round:** anyone on stage or seated presses "Start the round". Three calls of 15 s: the head judge calls the pose in large type, the athletes hold it, the seats cheer, the judges lean toward the entrant being cheered, react (1.2 s), and then hold up their marks. After the third call they announce the placing, with the swayed judge's admission.

## Costumes

The four kinds are costumes: the skeleton suit, the mummy wrap, the werewolf suit, the stitched suit. Their quirks are the flaws a contest would mark down (the wrap hides every muscle, the fur at a contest that demands a shave, the borrowed seams and odd arms). The roast is at the costume and its wearer's act, never at a person's body. A house entrant is made from the contest id, the place and the place's fence (`src/shared/contest.ts`, `houseEntrant`); a person's costume from the contest, the person's id and the kind. The entry number is the place number.

## Scores

A cheer is scored as before: bite 45, form 15, fit 10 (judged against the chosen entrant's costume, quirks and the pose now called), volume 30 (from the loudness number). A cheer that is moderated, has no words or does not make sense as a call is shown only to its shouter as "(not shown)" and is stored and relayed nowhere. A person's total in a round is the sum of their real pose scores and the scores of the cheers they received. House entrants' totals, and the pose scores of athletes without a camera, are **staged** numbers: labelled on screen, made again from the round and the fence when needed, never stored as a result.

## Testing without devices

- `/?c=<id>&role=stage&pose=auto&acc=NN&kind=<kind>&name=<name>`: a simulated athlete. It reports a pose score of NN in each hold and sends synthetic joints. Marked "simulated pose (test)" in the record.
- `/?c=<id>&role=seat&say=<text>&loud=NN&for=<place 1 to 5>`: one typed cheer for that place, sent once as soon as a round is running. Marked "typed (test)".
- `&me=<id>` lets one machine be several people (otherwise each tab is one person).

Both are allowed in any contest, because there is no world arena any more. The server cannot prove a voice or a camera; that is an honest limit, written in the spec (23.35).

## Run, test, check

```sh
node server.ts                         # from apps/bone-classic: http://localhost:5174/  (the house judge only)
corepack pnpm --filter @one-baton/bone-classic test
corepack pnpm --filter @one-baton/bone-classic typecheck
node e2e/hall.mjs --base=http://127.0.0.1:5174   # needs Google Chrome; several pages in one contest
node ../edge/smoke.mjs http://127.0.0.1:8787     # against wrangler dev
```

`e2e/hall.mjs` makes a contest of its own and drives A (on stage, simulated), B and C (seats): A and B see the same five with house entrants labelled; two requests for one place at once give one winner; B starts a round and the call shows on both; B's typed cheer reaches A's screen with B's name; C's cheer for a house entrant does not add to A; the judges react and then hold up marks; the placing is the same on both phones and A's real total is 3 x its pose score plus the cheers it received; A's joint numbers reach the seats (24 whole numbers and a tilt, nothing else); layout at 390x844 on both views; A closes and the house fills the place within the lease; no console errors.

## Where the code is

```
src/shared/   pure, run in tests and in the browser:
              contest.ts (ids, lease, fence, house entrants, cool-down, poll rhythm), round.ts (the round's clock, three poses, staged numbers,
              the placing, the judges' marks), posedata.ts (joint numbers: validate, clamp, rate), hallparams.ts (the address),
              angles.ts figure.ts simpose.ts (the pose pipeline), contestant.ts kinds.ts quirks.ts (the costumes), moderation.ts names.ts score.ts eligible.ts
src/game/     server only: places.ts (five batons), contest.ts (state, step, join, leave, beat, start, cheer), rounds.ts (the round, pose scores, cheers, the judge)
src/http/     hall-api.ts (the request logic, shared with apps/edge), api.ts (the shape of a request)
src/judge/    server only: prompt.ts parse.ts house.ts judge.ts (the AI judge, the house judge)
src/client/   hall.ts (the page), halldraw.ts (the hall in strokes), hallround.ts (the call, the judges, the placing), hallcamera.ts (the pose pipeline),
              cheer.ts voice.ts (the voice path), camera.ts (the ONLY file that opens a camera), skeleton.ts monsterdraw.ts quirkdraw.ts (the costumes)
src/copy/     hall.ts (the page's words), cast.ts monsters.ts (the costumes' words), en.ts (the older page's words; kept for the costumes' text alternative)
hall.html     the page (served at / and /hall)
```

## How the kit's operations map to it

| Event | Kit operation |
|---|---|
| A contest is made | five `createToken` (`place:0` to `place:4`, first holder `house`), then one `pass` by the house: each place starts released |
| A person steps on stage | `claim` by `<me>.<key>`; exactly one of several simultaneous claims is `received`; a loser is queued by the kit and is passed on at the next look (`settle`), never given the place |
| A person leaves, or a lease runs out | `pass` by the holder on record (keys `~leave:<version>`, `~lease:<version>`): with nobody waiting the place is released and the house fills it |
| The heartbeat and the pose | no kit operation: the lease and the latest pose are memory in the contest's object |
| The fence | `2 x version`, plus 1 while the place is released: it goes up whenever the entrant changes, and on nothing else |

A state request writes nothing to storage. A lease is judged at the next request that looks (every poll does); there is no timer, no alarm and no WebSocket. The state of a contest that nobody looks at costs nothing.

## Status

Written without a shell: the owner ran the first part (7 test failures, fixed) and nothing since has been run. **Not verified on real phones:** the camera, the pace of the pose model, the type from a distance, the plate at the height of a phone with its browser bars, speech recognition on iPhone Safari. The judge's scoring of cheers has not been measured again (the old `eval/judge-eval.mjs` posted to the arena's preview route, which is gone).
