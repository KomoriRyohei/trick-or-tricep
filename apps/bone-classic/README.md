# Trick or Tricep (apps/bone-classic)

Trick or Tricep is a Halloween bodybuilding contest for costumes, played on separate phones. One link is one contest. There are five places on stage, each a baton of One Baton Kit. People on stage wear a costume and pose in front of their camera. People in the seats pick a favourite and cheer for it by voice. Three judges react to each call, hold up their marks, and announce the placing at the end. This is the entry in the **Costume Contest** category of the hackathon. Spec: [`.kiro/specs/bone-classic`](../../.kiro/specs/bone-classic), requirements groups 23 to 25 (the hall, the party look, the hall as a real contest).

(The folder and the package keep the name `bone-classic`. The first version of this app was Bone Classic, a skeleton with one microphone and a belt. That version, the world belt, the world microphone, the arenas and the one-device tag mode are gone. Their requirements stay in the spec as history, marked superseded.)

## How two or more phones play

1. Open `/`. If the address has no contest, the page makes one (`/?c=<id>`, 4 to 12 lowercase letters and digits) and shows the link to share.
2. Choose **Step on stage** (a costume, then a place) or **Take a seat**, and enter a name. The name field is the only text field. If it is empty or refused, the name is "Guest #<n>".
3. **On stage**, you see the hall from the stage, in first person. Overhead back-lights shine into your eyes from the top edge. The three judges sit at their table in front of you and face you. Behind them, rows of seats rise into the dark. The seats hold a crowd with paper fans and phone lights, and the people seated in them are small costume characters with their names. A person whose favourite is you is lit by a spotlight and holds up a fan with your number. When a seat cheers, the words pop out of that seat. Your own costume stands in a floor monitor, and a line-up strip at your feet shows the five numbers in their current order, with yours marked. Tap "Use the camera" and your costume moves as you move. Your phone sends a heartbeat once every 1.5 s in a round and every 5 s otherwise. With the camera, each heartbeat also carries 12 joint points and a head tilt as whole numbers. A phone that goes quiet for 10 s loses its place to the house.
4. **In the seats**, you see the hall from the seats. The heads of the row in front of you are large and dark, with a raised fan or a phone light here and there. The three judges' backs are in the middle of the view. The bright stage is far away, with the five entrants in one line, each with a number card and a name ("house" for house entrants). Tap one of the five, then press "Cheer for number N" and shout. The browser turns the shout into words on the device. The loudness is measured on the device and sent as one number. Your favourite place is sent with your heartbeat, so that the athlete sees that you are cheering for them. You can cheer once every 6 s.
5. **A round** runs on the server's clock. Anyone on stage or in the seats can press "Start the round" when none is running.
   - **The number call** (7 s, `INTRO_MS`): "No.1, No.2, step forward." and then "No.3, No.4, No.5, step forward." It is shown as a caption and spoken by the browser's speech synthesis where there is one. No cheer is taken yet.
   - **Three scored calls of 15 s each**: Front double biceps, Back double biceps, and the Posedown (free posing, when everyone poses freely, the seats cheer and the crowd is at its liveliest). In each call the head judge calls the pose in large type, the athletes hold it, the seats cheer, the judges lean toward the entrant being cheered, react (1.2 s), and then hold up their marks.
   - **The line-up moves** after each call's marks are up: the entrant with the highest running total stands in the centre, the next two beside it, and the last two at the ends. The numbers on the entrants never change, only their positions.
   - **The awards** announce the placing from fifth place up, one place at a time, with the winner last. The placing comes with the swayed judge's admission. The confetti falls and the big line ("You placed 1st") appears when the winner is announced.

## Costumes

The four kinds are costumes: the skeleton suit, the mummy wrap, the werewolf suit and the stitched suit. Each is drawn as a chunky cartoon body on the athlete's joints. Their quirks are the flaws that a contest would mark down: the wrap hides every muscle, the fur has not been shaved for a contest that demands it, and the seams and the arms are borrowed. The roast is at the costume and its wearer's act, never at a person's body.

A house entrant is made from the contest id, the place and the place's fence (`src/shared/contest.ts`, `houseEntrant`). A person's costume is made from the contest, the person's id and the kind. The entry number is the place number. A house entrant fills every place that nobody holds, and it is labelled "house" on every screen.

## Scores

A cheer is scored by the AI judge, with a deterministic house judge as the fallback. The parts are bite 45, form 15, fit 10 (judged against the chosen entrant's costume, quirks and the pose now called) and volume 30 (from the loudness number). A cheer that is moderated, has no words, or does not make sense as a call is shown only to its shouter as "(not shown)". It is stored and relayed nowhere. Each seat can cheer once every 6 s, and the server keeps that cool-down.

A person's total in a round is the sum of their real pose scores and the scores of the cheers they received. The totals of house entrants, and the pose scores of athletes without a camera, are **staged** numbers. They are labelled on screen, made again from the round and the fence when needed, and never stored as a result.

## Testing without devices

- `/?c=<id>&role=stage&pose=auto&acc=NN&kind=<kind>&name=<name>`: a simulated athlete. It reports a pose score of NN in each hold and sends synthetic joints. It is marked "simulated pose (test)" in the record.
- `/?c=<id>&role=seat&say=<text>&loud=NN&for=<place 1 to 5>`: one typed cheer for that place, sent once as soon as a round is running. It is marked "typed (test)".
- `&me=<id>` lets one machine be several people (otherwise each tab is one person).

Both are allowed in any contest, because there is no world arena any more. The server cannot prove a voice or a camera. This is an honest limit, written in the spec (23.35).

## Run, test, check

```sh
node server.ts                         # from apps/bone-classic: http://localhost:5174/  (the house judge only)
corepack pnpm --filter @one-baton/bone-classic test
corepack pnpm --filter @one-baton/bone-classic typecheck
node e2e/hall.mjs --base=http://127.0.0.1:5174   # needs Google Chrome; several pages in one contest
node ../edge/smoke.mjs http://127.0.0.1:8787     # against wrangler dev
```

`e2e/hall.mjs` makes a contest of its own and drives A (on stage, simulated), B, C and D (seats). It checks the following:

- A page opened with no contest makes one.
- A and B see the same five, with house entrants labelled.
- Two requests for one place at the same instant give one winner.
- A seat that picks A's place is lit on A's phone, with a fan that carries A's number.
- A's joint numbers reach the seats (24 whole numbers and a tilt, nothing else).
- The layout fits at 390x844 and 1280x720 on both views.
- B starts a round. The number call comes first, then the three calls in their order (Front double biceps, Back double biceps, Posedown), and the posedown says that everyone poses freely.
- B's typed cheer reaches A's screen with B's name. C's cheer for a house entrant does not add to A.
- The judges react and then hold up their marks. After each call the five re-arrange, and the line-up is the same on both views and in text.
- The awards announce the placing from the last place up, and the winner comes last with the big line and the confetti.
- The placing is the same on both phones, and A's real total is the sum of its pose scores and the cheers it received.
- When A closes, the house fills the place within the lease.
- No page logs a console error.

## Where the code is

```
src/shared/   pure, run in tests and in the browser:
              contest.ts (ids, lease, fence, house entrants, cool-down, poll rhythm), round.ts (the round's clock: number call, three calls,
              awards; staged numbers, the placing, the judges' marks), lineup.ts (the line-up order), scene.ts (seats and the placing's text),
              party.ts (contrast, good cheers, confetti), posedata.ts (joint numbers: validate, clamp, rate), hallparams.ts (the address),
              angles.ts figure.ts simpose.ts (the pose pipeline), contestant.ts kinds.ts quirks.ts (the costumes), moderation.ts names.ts score.ts eligible.ts
src/game/     server only: places.ts (five batons), contest.ts (state, step, join, leave, beat, start, cheer), rounds.ts (the round, pose scores, cheers, the judge)
src/http/     hall-api.ts (the request logic, shared with apps/edge), api.ts (the shape of a request)
src/judge/    server only: prompt.ts parse.ts house.ts judge.ts (the AI judge, the house judge)
src/client/   hall.ts (the page), halldraw.ts (the hall's scene in strokes), hallround.ts (the call, the judges, the awards), hallcamera.ts (the pose pipeline),
              cheer.ts voice.ts (the voice path), camera.ts (the ONLY file that opens a camera),
              costumebody.ts skeleton.ts monsterdraw.ts quirkdraw.ts (the costumes)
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

A state request writes nothing to storage. A lease is judged at the next request that looks (every poll does). There is no timer, no alarm and no WebSocket. The state of a contest that nobody looks at costs nothing.

## Status

**Not verified on real phones:** the camera, the pace of the pose model, the type from a distance, the layout under a phone's browser bars, and speech recognition on iPhone Safari. The judge's scoring of cheers has not been measured again since the first version (the old `eval/judge-eval.mjs` posted to the arena's preview route, which is gone).
