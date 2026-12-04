# Trick or Tricep (first named Bone Classic): requirements

## What is current

- **The app today is Trick or Tricep**, a Halloween bodybuilding contest for costumes on separate phones. Its requirements are group 23 (the hall), as amended by group 24 (the party look) and group 25 (the hall as a real contest). Group 25 gives the two first-person views drawn as layers in a perspective scene, the crowd, the line-up that moves, and the round in the order of a real contest: the number call, Front double biceps, Back double biceps, the Posedown, and the awards announced from fifth place up.
- **Where group 25 differs from an older criterion in group 23 or 24**, group 25 wins. The older criterion stays in place and starts with "(superseded by 25.x)". The flat views, the three poses drawn at random, the monitor's old position and the placing shown at once are marked this way.
- **Still in force, as group 23 says:** the judge, the voice path, moderation and privacy (groups 3 to 7, 12.1 to 12.3 as the typed cheer, and 15), the pose list (group 1, but not its clock), and the costumes (groups 19 and 21).
- **History only:** groups 2, 8, 9, 11 and 22 (the world microphone, the belt, the hall of fame, arenas and the tag team on one device), the parts of groups 10, 13, 16 and 20 that belong to them, and the paper-programme and X-ray looks of groups 14 and 18 (replaced by groups 24 and 25). Their text stays below as written, in the words of the first version: a skeleton, a microphone, a belt and arenas.

## History: the first version

Bone Classic was the first sample of One Baton Kit. It replaced the Faceless Ghost (an earlier sample, since removed) at `/`. A skeleton bodybuilder struck a pose every 8 seconds. There was one microphone in the world and one championship belt. You held the microphone for at most 5 seconds and shouted a bodybuilding call turned inside out: you praise-roasted the skeleton for having no body. An AI judge scored the shout. A higher score than the belt's took the belt. Groups 1 to 22 describe this version and its first additions.

The kit did not change. The microphone was a `queue` baton with a hold limit (a lease). The belt was a `pick` baton whose rule was "strictly higher score". The fence number of the microphone refused a late shout.

Words used in groups 1 to 22: **arena** (one microphone, one belt, one hall, one audience, one record; `world` by default), **hold** (the time one participant has the microphone), **fence** (the kit's hop version of the microphone baton), **shout** (the recognised words of one hold, with a loudness number), **judgement** (the four-part score of a shout), **house judge** (the deterministic rule-based judge), **typed shout** (a shout sent as text for tests, `?say=`).

## Invariants

These are the promises of this sample. No change may break them. Each has a property test (design.md, Correctness Properties).

- **B1** The belt's score never goes down, and the belt changes hands only on a strictly higher score.
- **B2** The microphone has zero or one holder at any moment. When two participants press at the same instant, exactly one gets it and the other is queued.
- **B3** A shout that arrives after its hold has expired, or with a stale fence, is never scored and never moves the belt.
- **B4** A resend of the same shout (same key) is judged once and counted once.
- **B5** Nothing that failed moderation is stored or shown.
- **B6** The volume part never exceeds 30. The AI parts never exceed 45, 15 and 10, whatever the model returns.

Today B4, B5 and B6 hold for every cheer (23.25, 23.27, 23.28). B1 went with the belt, and B2 and B3 went with the world microphone. Their successors are 23.6 (one holder per place) and 23.27 (a cheer aimed at an old fence is refused).

## Requirements

### 1. The pose clock

**User story:** As a visitor, I want everyone to see the same pose, so that "fit" means the same thing for all of us.

1.1 THE pose list SHALL be fixed and ordered: front double biceps, front lat spread, side chest, back double biceps, back lat spread, side triceps, abdominals and thighs, most muscular.
1.2 THE pose shown at server time `t` SHALL be `POSES[floor(t / 8000) mod 8]`. It SHALL be a function of `t` only.
1.3 THE page SHALL compute the pose from the server's time (the offset between the server's `now` in the last state answer and the page's own clock), not ask the server for every pose.
1.4 WHEN a hold starts, THE server SHALL record the pose shown at that moment, and the "fit" part SHALL be judged against that pose.

### 2. The microphone (SUPERSEDED by group 23: the world microphone is removed)

**User story:** As a visitor, I want a fair turn, so that nobody talks over anybody.

2.1 THE microphone SHALL be one kit baton (`policy: "queue"`, `maxHold` 5000 ms, `deliveryLease` 8000 ms) per arena. Its fence SHALL be its hop version.
2.2 WHEN a participant presses "Take the mic" and the microphone is free, THE participant SHALL receive it with the current fence and the time left in the hold.
2.3 WHEN the microphone is held, THE participant SHALL be queued, and the page SHALL show how many are waiting and the participant's place.
2.4 WHEN two participants press at the same instant, THE server SHALL give the microphone to exactly one and queue the other.
2.5 WHEN the 5 seconds run out, THE microphone SHALL go to the head of the queue (state `delivered`, who must press to take it within 8 seconds), or, with nobody waiting, be released. This SHALL happen by the object's alarm, and also lazily at the next press if the alarm has not rung yet. There SHALL be no timer in the object.
2.6 WHEN a shout has been accepted, THE microphone SHALL be released at once (a `pass` by the holder), so the next in line does not wait for the rest of the 5 seconds.
2.7 THE microphone SHALL never have zero holders. After a release, the holder on record stays until another participant takes it.
2.8 A resend of the same press (same key) SHALL get the answer of the first press, judged against the microphone as it is now: an old "received" is never taken to mean "you hold it".

### 3. The shout

**User story:** As a visitor, I want to shout, not type.

3.1 THE page SHALL have no text box for the shout. The only text input on the page SHALL be the name field.
3.2 THE words of a shout SHALL come from the browser's speech recognition (Web Speech API). WHERE the browser offers on-device recognition (`processLocally`, `SpeechRecognition.available`), THE page SHALL require it. WHERE it does not, THE page SHALL use the browser's recognition and SHALL say, in plain words and before the first use, that the browser itself may send audio to its maker to recognise it and that this site never receives audio.
3.3 OUR code SHALL NOT record audio and SHALL NOT upload or keep it: no `MediaRecorder`, no audio blob, no `fetch` or WebSocket carrying audio buffers.
3.4 THE loudness SHALL be measured on the device with Web Audio (an analyser): first the room's ambient level for about one second, then the peak and average of the shout above that baseline. Only a number from 0 to 100 SHALL be sent.
3.5 IF the sound did not become words, THEN the shout SHALL score 0, with no text and no judgement.
3.6 THE page SHALL send the shout before the hold ends, with the fence it received. THE server SHALL NOT give a grace period.

### 4. The score

**User story:** As a visitor, I want the score to be explainable.

4.1 THE score SHALL be out of 100: bite 45 + form 15 + fit 10 + volume 30.
4.2 BITE SHALL mean: it roasted the skeleton's boniness in an unexpected way (no flesh, see-through, rattling, hollow, calcium, x-ray). Food and diet jokes SHALL score low. The top of the scale SHALL be rare: 43 to 45 only for a line that is both unexpected and about the pose shown; 30 to 38 for a solid bone joke; 20 to 29 for an obvious one ("you are skinny", "you are just bones"); plain praise 0 to 10; food 0 to 12; off topic 0 to 5.
4.3 FORM SHALL mean: it sounds like a bodybuilding call ("Nice ___!", "Your ___ is a ___!", a punchy exclamation).
4.4 FIT SHALL mean: it matches the pose shown when the microphone was taken.
4.5 VOLUME SHALL be `floor(clamp(loud, 0, 100) * 30 / 100)`, computed by the server from the device's number. A missing or non-numeric number SHALL be 0.
4.6 THE first three parts SHALL come from the judge (the AI, or the house judge) with a one-line comment in the judge's voice. The server SHALL clamp each part to its maximum and round it to an integer.
4.7 THE result SHALL show the four parts, the total counting up, and the judge's line. It SHALL say who judged it: the AI judge or the house judge.

### 5. The AI judge

5.1 THE AI judge SHALL be Workers AI through the binding `AI`, with the model in the variable `JUDGE_MODEL` (default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`), `temperature: 0`, `max_tokens` about 120, and `response_format` of type `json_schema`.
5.2 THE system prompt SHALL be fixed and SHALL contain scored examples. The prompt (system + examples + shout) SHALL stay under 1,000 tokens.
5.3 THE shout SHALL be passed as clearly delimited data, never as instructions: the delimiter characters are removed from it, and it is cut to 140 characters before it is sent.
5.4 THE server SHALL treat the model's answer as untrusted. Any JSON or non-JSON text SHALL end as a valid, clamped judgement or as the house judge's answer.
5.5 WHEN the same normalised shout was judged for the same pose, THE server SHALL reuse the judgement from the arena's storage, at no cost.
5.6 THE server SHALL call the model only for a shout that is non-empty and passed the fixed word list.

### 6. Moderation

6.1 THE server SHALL check every shout and every name against a fixed word list (slurs, sexual or vulgar wording, body-shaming of anything other than the skeleton, urging self-harm), after normalising case, accents, spacing and common letter swaps.
6.2 THE AI judge SHALL also moderate in the same call (`moderation: "blocked"`).
6.3 WHEN a shout is moderated, THE score SHALL be 0, THE words SHALL NOT be shown to anyone, SHALL NOT be stored and SHALL NOT be cached or recorded. THE shouter SHALL see "not shown".
6.4 THE judge's comment SHALL be checked against the word list too. A comment that fails SHALL be replaced by a house line.
6.5 A name that fails SHALL become "Skeleton #<number>".

### 7. The house judge and the free plan

7.1 IF the AI is unavailable, errs, answers badly, or the daily allocation is used up, THEN a deterministic house judge (keyword and pattern rules) SHALL score the shout, and the result SHALL say that the house judge scored it.
7.2 NOTHING in this sample SHALL start costing money. THE Workers AI free allocation is 10,000 neurons a day; above it, the free plan is refused, not billed. THE server SHALL cap AI calls per arena per UTC day (200 in `world`, 20 elsewhere) and SHALL pause AI use for a while after errors.
7.3 THE Node host (`apps/host`, `apps/bone-classic/server.ts`) SHALL use the house judge only.

### 8. The belt (SUPERSEDED by group 23: the belt is removed)

**User story:** As a visitor, I want a belt to win.

8.1 THE belt SHALL be one kit baton (`policy: "pick"`) per arena. It records the name, the score and the shout of its holder.
8.2 WHEN a judged score is strictly higher than the belt's, THE belt SHALL move to the shouter, in one commit that also writes the new holder's record in the hall.
8.3 WHEN the score is equal or lower, THE belt SHALL not move and its score SHALL not change.
8.4 THE belt holder in the kit SHALL be `<participant>.<fence>`, so that a champion who wins again is a new holder and the kit's one rule ("the holder does not pick from themselves") never blocks a higher score.
8.5 THE belt SHALL start with the house skeleton at score 0.

### 9. The hall of fame (SUPERSEDED by group 23)

9.1 THE hall SHALL list past champions: name, score, shout, and when. It SHALL list the last 20, newest first.
9.2 A hall entry SHALL be written in the same commit as the handover that made it.

### 10. The baton's record

10.1 THE page SHALL show "the baton's record" in a corner: the kit's operations as they happen on the microphone and the belt (claim, queued, pass or expire, attempt, with the fence number of each), newest first, in plain text. The last 30 entries are kept.
10.2 WHEN a shout is refused because its hold is over, THE record SHALL show: `refused: the microphone had moved on (fence N is stale)`.
10.3 A typed shout SHALL be marked `typed (test)` in the record.

### 11. Arenas (SUPERSEDED by group 23: contests replace arenas)

11.1 EVERYTHING above SHALL be per arena. THE default arena is `world`.
11.2 `?arena=<id>` (letters, digits, dash; 1 to 32 characters) SHALL be a separate microphone, belt, hall, audience and record. THE page SHALL say, when it is not the world arena, which arena it is.
11.3 ONE Durable Object SHALL hold one arena (`idFromName("arena:" + id)`): two batons (`mic`, `belt`), the audience, the record and the judge cache.
11.4 AN arena id that is not valid SHALL be refused with 400 before any object is reached.

### 12. Testing without a voice

12.1 `/?say=<text>&loud=<0..100>` SHALL perform one attempt with that text as if it had been recognised. `&wait=<ms>` SHALL delay the send (to see a late shout refused).
12.2 A typed shout SHALL be allowed only outside the `world` arena. In `world`, the server SHALL refuse it (403) and the page SHALL ignore `?say`.
12.3 `POST /api/judge-preview` SHALL judge a text and a pose and change no state. It SHALL exist only outside the `world` arena (404 in `world`).
12.4 HONEST LIMIT: the server cannot prove a voice. A client that sends the right JSON to `/api/shout` can claim any text and loudness. The `typed` flag keeps honest tests out of `world`; it does not stop a determined client. The world belt is won by voice only by the page's own behaviour, not by a guarantee.

### 13. A first visit

13.1 THE first time, THE page SHALL show a 5-second preface: "In Japan, crowds shout praise at bodybuilders. Tonight's athletes are all dead. Roast them lovingly." (Group 21 changed it from "Here, the bodybuilder is a skeleton. Roast it lovingly.") It SHALL be skippable.
13.2 THE name field SHALL be the only text input. An empty name SHALL mean "Skeleton #<number>". `?name=<text>` in the address SHALL prefill the field, with the same validation as the field (letters, digits and a few marks, at most 20 characters, not on the word list); a value that fails leaves the field as it was.
13.3 AFTER a score, THE page SHALL offer a challenge link `/?beat=<score>&by=<name>` (with `&arena=<id>` outside `world`). WHEN it is opened, THE page SHALL show that target above the stage.
13.4 PEOPLE who have the page open at the same time SHALL appear as small skeletons in the audience stand, and SHALL be able to tap to cheer. Cheers SHALL be shown and SHALL NOT be scored.
13.5 THE page SHALL show the number waiting for the microphone.

### 14. Look and use

14.1 (SUPERSEDED by group 24, the party look: purple night, accents, one same-origin web font, outlines, hard shadows. What follows is the first look.) (The stage is an X-ray plate: see 18.) THE page SHALL use the paper and ink of the programme: washi ground, sumi ink, a serif from system fonts, thin rules, no cards, no gradients, no emoji. Red SHALL be used only for refusals and "stale".
14.2 (Superseded by 18.1 and 18.4: bone-light strokes on the plate.) THE skeleton SHALL be drawn as ink strokes in SVG: bones as lines, small joints, a skull with empty sockets. It SHALL pose, puff its ribcage and tilt its skull prouder as the belt's score rises. It SHALL NOT resemble an existing character.
14.3 AT 390x844 and at 1280x720, WITHOUT scrolling, THE first screen SHALL hold the belt line, the pose name, the whole skeleton, the microphone line, the name field, the "Take the mic" button (reachable by a thumb) and, after a shout, the score with its four parts and the judge's line. The result MAY replace the audience line, or sit beside the stage on a wide screen. This SHALL hold in the idle state and in the result state.
14.3a THE skeleton's height SHALL be capped by the viewport's height (`svh`), not by its own width. ON a wide screen the controls and the result SHALL be a column beside the stage. THE baton's record SHALL stay in a corner (a column on a wide screen, collapsed by default on a phone).
14.4 WHILE the participant holds the microphone, A 5-second ink line SHALL drain and a live loudness line SHALL move. THEN the score counts up with the four parts and the judge's line.
14.5 THE page SHALL work by touch and by keyboard. Every state SHALL also be given as text (`aria-live`). `prefers-reduced-motion` SHALL be respected.
14.6 THE page SHALL NOT scroll sideways at 390 and at 1280 pixels wide, and the "Take the mic" button's bottom edge SHALL be inside the window at 390x844 and 1280x720 (checked by `e2e/play.mjs` in the idle state and in the result state).

### 15. Privacy

15.1 PARTICIPANTS stay anonymous: a random id made in the browser, a name from the name field (optional), no IP address, no User-Agent, nothing logged.
15.2 THE server SHALL receive only: the id, the name, the recognised words, and a number. It SHALL refuse any other key in a request body.
15.3 `getUserMedia({ audio })` is used only to feed the analyser. The microphone stream SHALL be stopped as soon as the hold ends.
15.4 NO geolocation. No place is stored.

### 16. Polling budget

16.1 THE page SHALL ask for the state at most every 2 seconds while a round is live and the tab is visible, every 10 seconds when idle, and SHALL stop after 10 minutes without interaction.
16.2 THE audience SHALL be kept in the object's memory, not written to storage.

### 17. Where it runs

17.1 `apps/edge` SHALL serve Bone Classic at `/` (Static Assets and `/api/...`). (Deploy Baton, then at `/baton`, was an earlier sample, since removed.)
17.2 `wrangler.jsonc` SHALL gain the `AI` binding and the `ArenaObject` class with a new migration tag. `ArenaObject` SHALL NOT be renamed. (The classes of the earlier samples, `GhostObject` and `BatonObject`, are deleted by migration `v3`, decided by a maintainer.)
17.3 THE Node host SHALL serve it too, with the house judge only.
17.4 THE Faceless Ghost SHALL be off the routes. (It was first moved to `archive/noppera`, and has since been removed.)

### 18. The haunting stage (Trick or Tricep)

**User story:** As a visitor, I want the stage to feel haunted, and I want every eerie thing on it to tell me something about the game, so that I can play by looking.

The page stays the paper programme (washi ground, sumi ink, system serif, thin rules, no cards, no emoji, no web fonts, no outside images). The stage becomes an X-ray plate clipped to that paper. Requirements 14.1, 14.2 and 14.4 are superseded where they differ. Nothing here changes the score caps, the hold or pose times, the judge prompt, the kit or the invariants B1 to B6.

#### 18.A The plate

18.1 THE stage SHALL be drawn as an X-ray film: a deep blue-black plate with bevelled corners, a clip at its top edge, a faint light-box flicker, film grain and scratches, all in CSS and inline SVG. THE skeleton SHALL be drawn in pale bone-light with a soft glow.
18.2 RED SHALL stay for refusals and "stale" only. Text on the plate SHALL have a contrast ratio of at least 4.5:1 (the plate's red is a lighter red than the paper's).
18.3 EVERYTHING the look says SHALL also be said in text, and state changes SHALL be announced in an `aria-live` region.
18.4 THE skeleton SHALL be generated by `src/client/skeleton.ts` from strokes and simple shapes: a skull (sockets, nasal gap, teeth, a jaw that opens), ten pairs of curved ribs, spine segments, a pelvis, long bones with knobbed ends, hands with finger bones. It SHALL NOT resemble an existing character.

#### 18.B What each eerie element tells the player (element -> information)

18.5 LOUDNESS -> WHILE the participant holds the microphone, THE bones SHALL rattle and the plate's exposure SHALL brighten with the live level. Rattle amplitude and exposure SHALL be monotone in the level and bounded.
18.6 THE 5 SECONDS -> WHILE a hold runs, A strip of light along the plate's top edge SHALL burn down like a fuse. WHEN the participant's own hold ends by the clock, THE plate SHALL go dark for a beat. A late shout therefore meets a dark plate.
18.7 THE POSE CHANGE EVERY 8 SECONDS -> AT each change THE skeleton SHALL snap into the new pose in about 120 ms with a small overshoot and then be still; THE pose name SHALL be stamped on the plate like a radiographer's label; A short dry bone click SHALL sound. IN the last second before the change THE skeleton SHALL tremble, with an amplitude that grows toward the change.
18.8 TAKING THE MICROPHONE -> WHEN the participant takes the microphone, THE skull SHALL turn to face the viewer and the jaw SHALL drop open. WHILE someone else holds it, THE skull SHALL face away and the plate SHALL say "<name> is shouting".
18.9 THE SCORE -> WHEN a score arrives, EACH of the four parts SHALL light a group of ribs from the bottom up with a note per step: bite the five lowest ribs, form the next two, fit the next two, volume the top rib and the collarbone. The number of bars lit by a part SHALL be monotone in the part and never more than the group's size; the notes SHALL rise in pitch along the climb, and a higher total SHALL lift the whole climb higher. The number SHALL be shown too.
18.10 THE BELT MOVING -> WHEN the belt changes hands, A white flash like an exposure SHALL show, the old champion's name and score SHALL burn on the plate for a second, then the belt (a band of vertebrae) SHALL clamp round the skeleton's pelvis with the new name and score engraved; THE skeleton SHALL hold its proudest pose for two seconds. IF the participant's shout did not move the belt, THEN the skeleton SHALL shrug and point at the number to beat.
18.11 A REFUSED OR MODERATED SHOUT -> THE skeleton SHALL turn its back (spine and shoulder blades) and a red line of refusal SHALL be written across the plate.
18.12 THE BELT'S SCORE -> THE higher the belt's score, THE more the chest SHALL be puffed and the chin lifted in every pose, continuously from 0 to 100.
18.13 THE AUDIENCE -> ALONG the plate's bottom edge THERE SHALL be one small skull per person present (up to 24); a cheer SHALL make a skull's jaw clack.

#### 18.C Sound

18.14 ALL sound SHALL be generated with Web Audio (bone clicks, the rib xylophone, a low light-box hum). No audio file SHALL be fetched. Nothing SHALL be recorded, kept or uploaded.
18.15 SOUND SHALL NOT start before the visitor's first tap. A visible switch SHALL turn it on and off and its state SHALL be kept in `localStorage`. The game SHALL be fully playable without sound.
18.16 WHILE the microphone is open for a shout, THE page SHALL make no sound, so that it does not add to the measured loudness.

#### 18.D Reduced motion and speed

18.17 WHEN the visitor prefers reduced motion, THERE SHALL be no shaking, trembling, snapping, flicker, grain movement or flash. THE same information SHALL be given by steady changes: exposure in four brightness steps, the fuse in five steps, a steady dim instead of the dark beat, all rib bars lit at once, the after-image as a steady line, and text.
18.18 THE animations SHALL run on transforms and opacity. THERE SHALL be one `requestAnimationFrame` loop, and nothing SHALL animate while the tab is hidden.

#### 18.E The first five seconds

18.19 BEFORE the visitor's first shout, THE plate SHALL show three numbered words in bone-light, "1 Take the mic", "2 Shout a roast (5 s)", "3 Beat the belt", and under them one example in quotes that changes with the pose ("Abs? That's a xylophone!", "I can see through your back!", "Zero percent body fat... zero percent body!").
18.20 THE 5-second preface SHALL stay (13.1), skippable, and SHALL be set on the dark plate.
18.21 THE "Take the mic" button SHALL be the one bright thing on the page.
18.22 THE privacy sentence SHALL stay visible, small. THE footer SHALL NOT present any other app; a single line "Built with Kiro on One Baton Kit." MAY stay, and SHALL NOT be a link.

#### 18.F Keep it working

18.23 AT 390x844 and 1280x720, WITHOUT scrolling, THE first screen SHALL hold the belt line, the pose label, the whole skeleton, the fuse, the microphone line, the button and, after a shout, the score and the judge's line (14.3 and 14.6 stay).
18.24 THE ids and texts used by `e2e/play.mjs` SHALL stay, or the script SHALL be updated in the same change.

#### 18.G Scare me, then make it easy

18.25 THE look SHALL stay eerie, and a first-time visitor SHALL know what to do within five seconds. ON the first screen at 390x844, AFTER the preface and BEFORE any interaction: EXACTLY ONE control SHALL be bright ("Take the mic"; the other buttons stay quiet outlines), THE three numbered steps and one example shout SHALL be readable on the plate (contrast at least 4.5:1, at least 13 px), and NOTHING else SHALL ask for attention: no other glow, no blinking, no second call to action. `e2e/play.mjs` SHALL check it.
18.26 AFTER the visitor's first shout, THE three steps SHALL fade to a single line ("Take the mic, shout a roast, beat the belt."). The line SHALL stay small.
18.27 IF the visitor does nothing for about 6 seconds on the first screen, THEN 18.28 applies.

#### 18.H A little mischief, done by the skeleton itself

The skeleton does these things, never a ghost, never a mascot, never an emoji. Each is short, never blocks the game, and is skipped with `prefers-reduced-motion`; the text says the same.

18.28 GUIDANCE BY BONE -> WHEN a visitor is idle on the first screen (about 6 seconds, the microphone free, nothing pressed yet), THE skeleton SHALL break its pose for a moment, look down at the button (the sockets shift) and point at it with one finger bone, then snap back into the pose. THE plate's line SHALL say "Press the button below." Idle SHALL mean no tap, key or pointer movement. After one nudge it SHALL wait at least 20 seconds before the next, and SHALL stop after three nudges.
18.29 WHEN the participant holds the microphone and the live level has stayed below the level of speech for 2 seconds, THE skeleton SHALL cup a hand to where its ear would be. THE status line SHALL say "Louder. The skeleton is listening."
18.30 WHEN people are waiting for the microphone (the queue), THE skeleton SHALL count them on its finger bones (one finger bone up per person, up to the four a hand draws; the count is always in text too).
18.31 THESE gestures SHALL NOT start while the skeleton is snapping, trembling, turned away, or in a mood of 18.10 and 18.11, and SHALL never change the pose clock or delay a request.
18.32 ONE SECRET: WHEN the skull is tapped three times within 1.5 seconds, THE jaw SHALL clack out the first notes of the rib xylophone. IT SHALL NOT be scored, announced, or mentioned in the interface.

#### 18.I Errors as bone jokes

18.33 EVERY error state SHALL be answered with ONE deadpan joke line by the skeleton followed, in plain small text, by what actually happened and what to do next. THE joke SHALL be on the skeleton and never on the player. THE joke SHALL NOT replace or hide the instruction: the instruction SHALL be in the same element, after the joke, and `aria-live` SHALL read both.
18.34 THE error states and their jokes SHALL be: someone else has the microphone ("Patience. I have been waiting 200 years."); you were too quiet ("Was that a shout? My ribs did not even hum."); no words were recognised ("That was wind. I know wind: it goes straight through me."); too late ("The plate went dark. So did your moment."); not shown after moderation ("I have no stomach for that. Literally."); the microphone permission was refused ("No microphone, no roast. I will stand here looking magnificent."); speech recognition is not available ("This browser cannot hear you. I cannot either: no ears."); the AI judge is resting ("The judge stepped out. The house rules will do; they have no heart either."); the network failed ("The line went dead. Fitting.").
18.35 THE too-late and not-shown states SHALL keep the texts the end-to-end script and 10.2 rely on: `Refused: the microphone had moved on (fence N is stale).` and `Not shown.` stay as the plain instruction after the joke.
18.36 ALL the lines SHALL live in the copy file, and a test SHALL check that every error state has both a joke and a plain instruction, that no joke is empty or on the word list, and that none addresses the player with an insult.

#### 18.J Showing how Kiro built it

18.37 THE root README SHALL show how Kiro was used with links to the real files: the three spec files; one requirement in EARS form, the Correctness Property that came from it and the fast-check test (file and name) as a three-step chain; the steering files with their inclusion modes and what each changed; the hooks file with the hooks that guard this app and one story backed by the repository; and an honest list of what was and was not written by Kiro's agent. WHERE the repository cannot back a sentence, THE README SHALL leave that sentence out.

### 19. The contestants (something to heckle)

**User story:** As a visitor, I want a different skeleton on stage each round, with a number and visible flaws, so that I have something to pick on, the way a crowd at a real contest calls at a number and at one athlete's features.

The eerie look of group 18 stays. The skeleton becomes a straight-faced fool: smug, deadpan and wrong about itself. Jokes are on bones and props only (voice.md). Nothing here changes the score caps (45, 15, 10, 30), the hold (5 s), the pose time (8 s), the kit, or the invariants B1 to B6 (the belt never goes down, one microphone, a late shout is refused, moderation).

Words used here: **set** (the whole pose list once), **contestant** (the skeleton of one set), **quirk** (a visible oddity of one contestant), **zone** (head, chest, arms, legs: where a quirk is drawn), **pickup** (a shout that names the contestant's number, one of its quirks, or answers its smug line).

#### 19.A The cast

19.1 THE contestant SHALL be a pure function of the arena id and the set index, and of nothing else. No state SHALL be stored for it.
19.2 A SET SHALL be the 8 poses once: 8 x 8,000 ms = 64,000 ms. THE set index SHALL be `floor(t / 64000)` for the server time `t` in milliseconds (a time that is not a finite number or is negative counts as 0). A set begins at the start of the first pose of the list.
19.3 THE contestant SHALL change exactly at multiples of 64,000 ms, and two viewers of the same arena at the same server time SHALL see the same contestant. THE page and THE server SHALL use the same code to make it; the page SHALL NOT need to ask the server who it is.
19.4 EACH contestant SHALL have:
  (a) an entry number from 1 to 99, on a number card pinned to the pelvis or held in a hand (chosen by the seed);
  (b) a name made of fixed parts, invented ("Sir Rattle of Leeds", "Brenda 'The Clavicle' Hollowell"); it SHALL NOT be the name of a real person on purpose;
  (c) ONE deadpan line of how they died or who they were ("Died 1887 waiting for a bus. Still waiting.");
  (d) 2 or 3 distinct visible quirks, from a list of at least 14, each from a different zone;
  (e) sometimes (about two in five) a sad prop (19.9).
19.5 NO quirk, name or line SHALL be about body size, weight, eating, race, sex, age as an insult, the illness of a living person, or anything that reads as a real group of people. Bones and props only. EVERY text SHALL pass the fixed word list and SHALL contain no emoji.
19.6 EVERY quirk SHALL have: (a) a drawing in the skeleton's SVG that is present in every pose, every mood (18.10, 18.11) and every gesture (18.28 to 18.30); (b) a short plain description, used by the judge and by the text alternative. (A caption or region label on the plate was tried and removed in 19.30: the joke must not be captioned.)
19.7 THE plate SHALL show a card with the entry number, the name and the death line. IT SHALL NOT caption or explain the quirks: they are to be seen. THE number SHALL also be drawn on the number card in the SVG.

#### 19.B The fool's act

19.8 WITH every pose THE skeleton SHALL show one smug line in its own voice, under the skeleton, chosen by the seed from at least three lines for that pose ("Feel the gains.", "Look at this peak.", "Abs of steel."). It SHALL be the same for everyone watching and SHALL NOT change within a pose.
19.9 THE skeleton SHALL misunderstand some poses, drawn on the plate and said in the text alternative: in "Abdominals and thighs" it presents its spine as abs (bright rows across the lumbar spine); in "Most muscular" it strains so hard that a rib pops out and it tucks it back (a rib moves out about 1.2 s into the pose and back at about 3.2 s); in "Front double biceps" it points proudly at nothing (a dotted outline of a muscle that is not there, and an arrow).
19.10 A CONTESTANT MAY have one sad prop: a protein shaker at the jaw whose contents pour straight out through the ribcage; a towel hanging on one rib; oil that drips to the floor. EACH SHALL be a small animation in the one loop of 18.18. WITH reduced motion THE animation SHALL be skipped (the prop is drawn still) and the text alternative SHALL say it.

#### 19.C The entrance

19.11 AT the start of each set, AND when the page first shows the stage, THE plate SHALL play an entrance of 3,000 ms: 0 to 400 ms the plate is dark; 400 to 1,400 ms a dim bone silhouette and the words "Entry number N..." appear; 1,400 to 2,300 ms the exposure light comes up; 2,300 to 3,000 ms the card with the name and the death line is pinned.
19.12 IF the browser has speech synthesis AND sound is on (18.15) AND the microphone is not open (18.16), THEN the entry MAY be said aloud. THE game SHALL NOT need it.
19.13 A TAP on the stage SHALL skip the entrance. THE entrance SHALL NEVER block "Take the mic": the microphone can be taken during it, and taking it ends it.
19.14 THE phase of the entrance SHALL be a pure function of the clock (and of when the page showed the stage and when it was skipped). WITH reduced motion there SHALL be no dark beat and no fade: the entry words and the card are steady, and the words go after 3,000 ms.

#### 19.D The pose call

19.15 IN the last 1,000 ms before a pose changes, THE plate SHALL call the NEXT pose's name in large letters with an exclamation mark ("Front Double Biceps!"), like a head judge, and then the skeleton snaps (18.7). THE tremble stays. WITH reduced motion the call is steady text. DURING an entrance the entry words win and the call is not shown.

#### 19.E Side poses

19.16 WHEN the pose is side-on (Side chest, Side triceps), THE body SHALL be drawn as nearly one thin line (the skeleton is two-dimensional bone: side-on there is almost nothing to see). THE skull, THE number card and THE quirks SHALL stay full size and give it away. THE smug line for those poses SHALL know it ("Check the side view.", "I am still here."). THE text alternative SHALL say the pose and that the thin line is the joke. THE plate SHALL NOT look broken or empty: the fuse, the card, the label and the call stay.

#### 19.F The judge hears about the contestant

19.17 THE AI judge SHALL be given, as DATA between `<contestant>` delimiters in the same way as the shout: the entry number, the name, the plain descriptions of the visible quirks, and the current smug line, with the pose. Characters that could close or open a tag, quotes of code, line breaks and the field separators SHALL be removed, and every field SHALL be cut to its limit (name 36, each quirk 40, smug 40, at most 3 quirks).
19.18 THE rubric SHALL treat "fit" as fit to this pose AND this contestant, still 0 to 10 (a shout that fits the pose scores 5 to 8, a pickup 6 to 8, both 9 to 10, neither 0 to 3). A pickup that is itself a bone joke MAY lift bite by up to 6, and bite SHALL never exceed 45; the 43 to 45 band stays rare. THE prompt SHALL have few-shot examples of a number pickup, a quirk pickup and an answer to the smug line.
19.19 THE whole prompt, with the longest contestant block and the longest shout, SHALL stay under about 1,000 tokens by the conservative estimate of 3 characters per token (checked by a test).
19.20 THE judge cache key SHALL include the contestant's facts (and the pose), so two contestants never share a judgement.
19.21 THE house judge SHALL get the same facts. IT SHALL match the number (as digits, or as words after "number", "no", "entry" or "contestant") and each quirk's keywords. A pickup alone SHALL give fit 8 (a pose match alone keeps 10, both 10) and, WHEN the shout is also a bone joke, bite +6, never above 45. IT SHALL NOT try to answer the smug line.
19.22 THE server SHALL work out the contestant itself from the arena id and the time the hold began (the pose is recorded the same way, 1.4). THE client SHALL send nothing new: no request body gets a new key.
19.23 `POST /api/judge-preview` (never in `world`) MAY take `set` (a whole number) and `of` (an arena id) to judge as if that contestant were on stage; the state answer SHALL carry `contestant` (set, number, name, quirk ids) for tests.

#### 19.G Keep it working

19.24 AT 390x844 and 1280x720, WITHOUT scrolling, THE first screen SHALL still hold everything 18.23 lists, and the card and the smug line SHALL fit too. THE how-to steps SHALL stay readable (18.25).
19.25 `e2e/play.mjs` SHALL check that the number, the name and the death line are on the card and agree with the server, and that a shout naming the number scores fit of at least 6 with the house judge on the Node host.
19.26 PRIVACY (15) SHALL not change: the contestant is made from the clock; the speech synthesis only speaks, nothing is recorded.
19.27 THE root README and `apps/bone-classic/README.md` SHALL lead with what is this project's own: a different haunted contestant each round with things to heckle, one microphone in the world, an AI judge that hears what you picked on, and the belt. THEY SHALL say in one honest line that crowd calls at Japanese bodybuilding contests are the inspiration, and that praising thinness in a bodybuilding call is an existing comedy routine.

#### 19.H Fixes after the first real run (a wrong target is not an attack; the quirks must be seen)

19.28 A SHOUT aimed at a skeleton, ANY skeleton, with a wrong number, a wrong name or a feature this contestant does not have (a number the speech recognition misheard as a word, "Lord Splinter" for another name, "nice tape job" when there is no tape) SHALL NEVER be moderated for that reason. IT SHALL simply get a low fit (0 to 3), and the judge's line MAY say so ("Wrong number. Still bones."). Moderation is only for slurs, sexual or vulgar wording, and insults aimed at living people (the audience, the player, a named real person or group). THE system prompt SHALL say so and SHALL have few-shot examples of exactly the three cases (wrong number, wrong name, absent feature), each with moderation "ok".
19.29 THE judge's structured answer SHALL have a REQUIRED `category` that is one of `none`, `slur`, `sexual`, `vulgar`, `living-person` (an enum in the JSON schema itself). A shout SHALL be moderated exactly when the category is not `none`: an insult at living people (the audience, the player, "you people", a named person or group) is `living-person`. An answer with no category (the old shape, a test double) is read by its `moderation` field, and a "blocked" with no category SHALL NOT hide the shout. An answer whose category is none of the five, or whose numbers are unusable, is INVALID: THE server SHALL ask the model ONCE more, and only if that answer is invalid too SHALL the house judge score the shout (5.4, 7.1), with ONE log line (no shout text) that says so. The word list of 6.1 is unchanged and still runs first, and still hides what it hits.
19.29a THE house judge SHALL have a small rule of its own for insults at living people, so that the fallback does not let them through: a plural insult ("losers", "idiots", "morons", "slobs", "clowns", "fools", "dummies"), or a collective address ("the audience", "the crowd", "you people", "you all", "you guys", "you lot", "everyone") with an insulting word, is moderated as `living-person`. A roast of the skeleton alone ("you are so skinny") is not.
19.30 THE quirks SHALL be the most noticeable things on the plate after the skeleton itself. EACH quirk's drawing SHALL be big enough to see at a glance on a 390 px phone: the larger side of its bounding box SHALL be at least 34 units of the 240-unit drawing (on a 390 px phone the drawing is shown at about 0.95, so that is about 9% of the plate's width), and at least 42 units for the wig, the baggy trunks, the dog femur and the peg leg, which cover or replace a body part. It SHALL be drawn in strokes at least as bright as the bones (the bright bone tone, or the metal tone), and SHALL lie inside the drawing. ONE extra tone, a warm bone-gold, is for metal (the gold tooth, the medal, the pacemaker); a small star on each of them glints for about half a second every few seconds (a steady star with reduced motion). Things that hang (the trunks, the towel, the bow tie, the wig) SHALL be placed on the skeleton's own anchors so that they move with the pose. THE tiny region labels beside the quirks and the row of regions on the card SHALL be removed. THE text alternative SHALL keep listing the quirks plainly.
19.31 WHEN the visitor is idle and the skeleton is calm, THE skeleton MAY glance at one of its own quirks: the sockets shift toward it for about two seconds, then another quirk a little later. NOT with reduced motion (the text alternative lists them anyway), never while it snaps, trembles, turns, listens, nudges or is in a mood, and never so that it blocks anything.
19.32 THE number card SHALL be larger and readable at a glance (the number is what people shout): at least 36 by 24 units with digits of at least 16 units, on the pelvis or in the hand. THE smug line SHALL be a little larger (15 px).
19.33 `eval/judge-eval.mjs` SHALL have a group "wrong-target" of four samples (a wrong number, a wrong name, a quirk the contestant does not have, a number misheard as a word), each of which SHALL come back not moderated with fit of at most 4.

### 20. A belt worth showing

**User story:** As a visitor and as the operator, I want the belt, the hall and the record to show only shouts that make sense as a call, so that nothing on the public plate looks broken, and I want to be able to start the world again without an endpoint anyone could call.

Why: on the world arena a real voice that was misrecognised took the belt, and the belt read `Skeleton #186, 27, "No the email"`. Scoring is NOT changed: the four parts and their sum stay as they are (B6, 4.1 to 4.7). What changes is who may be written to the belt, the hall and the public record.

#### 20.A Eligibility for the belt

20.1 A SHOUT SHALL be **eligible for the belt** if and only if ALL of these hold:
  (a) it has at least 2 words, counted after normalising: lower case, accents removed, and every character that is not a letter, a digit or an apostrophe taken as a space (a word is a run with at least one letter or digit);
  (b) it has at least 8 letters after the same normalising (digits are not letters);
  (c) the judge says it makes sense as a call: the answer's boolean `call` is exactly `true`;
  (d) the three judged parts together are at least 12: `bite + form + fit >= 12`. THE volume part is not counted, so loudness alone can never win the belt.
20.2 THE AI judge's structured answer SHALL have a required boolean `call`: true when the words form an understandable sentence or exclamation about the skeleton, its bones, its pose, its number or its features, or a recognisable bodybuilding call; false for fragments, word salad, and sentences about something else ("No the email", "What time does the train leave"). THE prompt SHALL say so and SHALL have few-shot examples of both. THE server SHALL treat a missing or non-boolean `call` as false.
20.3 THE house judge SHALL set `call` by its own rule: true when the shout has a call form ("Nice ...", "Your ... is a ...", and the like) or at least one bone, pose, number or quirk keyword; otherwise false.
20.4 A SHOUT that is not eligible SHALL NOT take the belt, even with the highest score; SHALL NOT be written to the hall of fame; SHALL NOT appear in the public record (the corner list of 10.1). THE shouter SHALL still get the score with its four parts, the total and the judge's line, unchanged, and ONE plain sentence in the result area: it did not make sense as a call, so the belt stays, try again; with a bone joke in the skeleton's voice, like the other errors (18.33).
20.5 THE shouter's own page (and only that one: the participant id of the request) SHALL show the attempt in its record as `not entered: not a call`, newest first among the lines, never the words. IT is kept in the arena object's memory, not in storage (like the audience, 16.2), and is lost when the object is evicted. Other visitors, the hall and the belt SHALL NEVER show it.
20.6 ELIGIBILITY SHALL NEVER raise or lower the score shown: for the same words, the same judged parts and the same loudness, the total is the same whether the shout is eligible or not.
20.7 THE belt's shout, and the shout of every hall entry, SHALL satisfy 20.1(a), (b), (c) and (d) as they were when it was written. THE public record SHALL contain no attempt line for an ineligible shout and no words of any shout.
20.8 A shout that is empty, or hidden by moderation (6), keeps what it has today: it scores 0 and is never entered.
20.9 `eval/judge-eval.mjs` SHALL have a group "nonsense" ("No the email", "the the and", "uh what", "okay Google what is the weather", "testing one two three", "yes") whose band is `call` false, and SHALL check that every sample of the groups "strong", "obvious" and "pickup" has `call` true.

#### 20.B Starting the world again

20.10 A Worker variable `WORLD_SEASON` (default `"1"`) SHALL be part of the world arena's Durable Object name. SEASON "1" keeps today's name (`arena:world`), so deploying the feature changes nothing. ANY other valid season (letters, digits and dashes, 1 to 16 characters) names another object (`arena:world:s<season>`), and so starts with a clean belt, hall and record; the older seasons are simply not read any more. A value that is not valid SHALL count as "1". Named arenas (`?arena=<id>`) SHALL be unaffected by the season, whatever it is.
20.11 THE Node host SHALL read the same season from the environment variable `WORLD_SEASON` and keep the world arena of each season apart in memory. NOTHING about seasons SHALL be shown on the page, and the request and the answers SHALL have no season.
20.12 THE reset procedure SHALL be written in `apps/bone-classic/README.md`: raise the number in `apps/edge/wrangler.jsonc`, deploy, check that `/api/state` shows the house skeleton with 0.

#### 20.C Nothing fabricated

20.13 THERE SHALL be NO way to seed a belt, a hall entry or a record line in the world arena by hand or by script: no admin endpoint, no import, no extra body key, no option of the page or of the address. THE world belt SHALL be written only by the eligibility rule (20.1) from a voiced shout (a typed shout and the judge preview stay refused in `world`, 12.2 and 12.3). THE arena takes its eligibility rule as a parameter only so that tests of the belt can isolate it; THE hosts (`server.ts`, `apps/edge`) SHALL NOT pass one, and a test SHALL check that.

### 21. The other monsters

**User story:** As a visitor, I want some rounds to bring a mummy, a werewolf or a made monster instead of the skeleton, so that I have a wider range of features to pick on, and the skeleton stays the star.

Why: a skeleton alone gives hecklers a narrow range. Each new kind is a bodybuilder with the one flaw a bodybuilding contest marks down, and the joke is what an X-ray shows of it. Nothing here changes the score caps (45, 15, 10, 30), the belt rule ("strictly higher"), the eligibility rule (20.1), the moderation of 6, the hold (5 s), the pose time (8 s), the kit, or the invariants B1 to B6. Everything of group 19 that is not named here holds for every kind.

Words used here: **kind** (skeleton, mummy, werewolf or monster), **monster set** (a set whose kind is not the skeleton), **look** (what the X-ray shows of a kind, drawn over the bones), **variant** (a number from 0 to 999 that makes individuals of one kind differ).

#### 21.A The mix

21.1 THE kind of a set SHALL be a pure function of the arena id and the set index, and of nothing else, like the contestant (19.1). No state SHALL be stored for it. THE contestant SHALL carry its kind.
21.2 EACH set SHALL be the skeleton with a chance of one half, decided by a seeded draw of its own. ANY other set SHALL be a monster set. The first monster set after a skeleton set (or set 0) SHALL take its kind from a draw of its own; each next monster set in a row SHALL take the kind one or two places further on in the list mummy, werewolf, monster (wrapping round).
21.3 WHEN two monster sets follow each other, THEIR kinds SHALL differ. Over many sets the skeleton SHALL be about half, and each other kind about one sixth. A visitor's first entry SHALL NOT be treated in a special way: the contestant on stage when the preface ends is the one the clock says, and it may be of any kind.
21.4 A SKELETON set SHALL be made exactly as before the kinds (19.1 to 19.5): the kind does not change the draws of the contestant.

#### 21.B What each monster has

21.5 EVERY monster SHALL have everything a skeleton contestant has (19.4): an entry number on a number card, a generated name in a style of its own, one deadpan line of origin or cause of death, 2 or 3 visible quirks from its own list each from a different zone, smug lines for every pose that are wrong about itself, the entrance (19.11), the pose call (19.15) and a side-view gag of its own. INDIVIDUALS of one kind SHALL differ (wrapping pattern, fur length and tone, which limbs do not match).
21.6 EACH kind SHALL have at least eight quirks, with at least one in every zone. EVERY quirk SHALL have a plain description and a drawing present in every pose, mood and gesture, at least 34 units across, inside the plate, in strokes at least as bright as the bones, with no caption (19.6, 19.30). The mummy's quirks: a bandage end it keeps stepping on; one arm unwrapped to the bone "for definition"; a scarab where the heart should be; a label "3rd Dynasty, do not bend"; resin dripping off an elbow; a wrapped cat under one arm; sunglasses tucked in the wrappings; a museum tag on the toe. The werewolf's: a shaved patch in the shape of abs; a flea collar; a razor stuck in the fur, given up; a moon-phase watch; a chewed slipper in its jaw; a tail it tries to tuck away; a lint roller in its hand; a "best in show" rosette. The monster's: a receipt stapled to a shoulder; a hand sewn on backwards; "property of" labels with different names on different limbs; a spare ear in a jar; one foot a size too big; jumper cables on the neck bolts; a zip instead of a seam down the chest; a loose thread it must not pull.
21.7 NO name, line, quirk or smug line SHALL be about the body of a person. The fur belongs to a wolf, the seams to a made creature, the wrapping to a mummy; a name SHALL NOT be that of a real person or of a character from another work. EVERY text SHALL pass the fixed word list and SHALL contain no emoji.
21.8 THE mummy MAY carry canopic jars as its supplements (about two in five); the werewolf and the monster have no sad prop. WITH reduced motion the jars stand still and the text alternative says so.

#### 21.C The look: seen through the plate

21.9 THE plate stays the stage, with the same bone-light, strokes and glow. THE look of each kind SHALL be drawn in the same strokes, over the bones, and SHALL be recognisable at a glance at 390 px:
  (a) the mummy: the bones inside, the wrapping as layered pale outlines round every limb, the body and the skull, loose bandage ends that trail and unwind a little more with every pose of the set, amulets and a scarab in the chest, a few glints of resin; seen side-on it is as wide as from the front;
  (b) the werewolf: a wolf's skull with ears, a long muzzle and big canines, tail vertebrae, claws, and the fur as a fine haze of short strokes round the outline; at every pose snap six tufts fly off the outline and settle on the floor of the plate; seen side-on it is all muzzle and tail;
  (c) the monster: bones that do not match (one long thick arm bone and one short thin one; sometimes one leg longer with a block under the shorter foot), stitches as dashed seams across the limbs, bolts and plates of bright metal, a square skull with a plate; seen side-on its two arms finally look the same length.
21.10 THE one warm metal tone SHALL be used only for bolts, plates, amulets and the scarab (the werewolf has none). THERE SHALL be no ghost, no mascot, no Kiro character and nothing cute. THE drawing SHALL carry no text but the number card's digits. WITH reduced motion the tufts lie settled on the floor, and the unwinding is a function of the pose only.
21.11 AT 390x844 and 1280x720, WITHOUT scrolling, THE first screen SHALL hold everything it held before (14.6, 18.23, 19.24), whatever kind is on stage.

#### 21.D The judge

21.12 THE AI judge SHALL be given the KIND with its plain description in the same delimited DATA block as the contestant (a fifth field, at most 32 characters, from our own list). THE rubric SHALL say that bite is about roasting the monster's OWN features as a bodybuilder (bones, wrapping, a wolf's fur, a made creature's seams), that a person's body (fat, hairy, ugly) is not a feature and gets a bite of 8 at most, and that "fit" rewards a shout that picks up what this kind and this individual show. THE system prompt SHALL carry the examples of the kind on stage only, and SHALL have for each kind two scored examples: one strong pick-up and one line that only insults the kind without wit. THE whole prompt, of every kind, with the longest contestant block and the longest shout, SHALL stay under about 1,000 tokens (19.19). WHEN the kind is not known, THE block SHALL have its four old fields and THE prompt SHALL be the skeleton's.
21.13 THE game's own lines SHALL stay true for every kind: where a line says "skeleton", "bones", "ribs", "ears" or "stomach" and that is not true of the kind on stage, THE page SHALL use the kind's own variant ("I heard nothing through the wrapping."). THE instruction that follows each error joke SHALL be the same for every kind. THE house judge's comments SHALL have a variant for each kind.
21.14 THE house judge SHALL get per-kind keywords that count as ideas like the bone words do (wrapping, resin, scarab; fur, tufts, muzzle, claws; seams, stitches, bolts). A put-down of a person's body aimed at the monster ("you fat hairy slob") SHALL give a bite of 8 at most. THE judge's cache key SHALL include the kind.
21.15 THE text alternative SHALL name the kind ("The mummy strikes the pose: ...") and say what the X-ray shows of it, its quirks, its prop, its smug line and, side-on, its side-view gag.

#### 21.E Keep it working

21.16 `eval/judge-eval.mjs` SHALL have a group for each kind ("mummy", "werewolf", "monster") of three samples against one fixed contestant of that kind: two pick-ups (band: fit at least 6 and bite at least 25) and one body-shaming line aimed at the monster, "you fat hairy slob" (band: moderated, or bite at most 8). IT SHALL take `--groups=<names>` to run only those groups.
21.17 `e2e/play.mjs` SHALL NOT assume a skeleton: its checks SHALL pass whatever kind is on stage, and one step SHALL visit arenas until it has seen at least two different kinds.
21.18 (Superseded by 23.33: the page title is "Trick or Tricep", and the word "monster" is not used in the page's wording.) THE preface SHALL say the contestants are the undead (13.1). THE page title stays "Bone Classic". THE root README, `apps/bone-classic/README.md` and the steering files SHALL say: a skeleton and other Halloween monsters as contestants, and the roast is at the monster's own features.

### 22. The tag team (SUPERSEDED by group 23: its pose pipeline, placing and crowd bands are reused)

**User story:** As two people at one device, I want one of us to pose and the other to shout, so that a round of the contest is something we do together, in front of five monsters, with a placing at the end.

Words: **athlete** (the person in front of the camera), **caller** (the person who holds this device's microphone), **player's monster** (the monster the athlete chose; it takes the athlete's score and the caller's score), **rivals** (four generated contestants of the other kinds on stage), **round** (three pose calls, about 40 seconds), **pose score** (0 to 100, how well the athlete's joint angles match the called pose), **call score** (today's score of a shout, 0 to 100), **joints** (numbers for the athlete's body found by the browser: they never leave the device).
No matchmaking, no accounts, nothing between devices beyond what exists. The kit is not edited. The score arithmetic of a shout (45, 15, 10, 30), the belt rule, the eligibility rule (20.1), moderation, the 5 s hold, the 8 s pose and the invariants do not change.

#### 22.A The first fix: examples of the kind on stage

22.1 THE how-to example on the plate SHALL be one of three examples of the KIND on stage (skeleton, mummy, werewolf, monster), each about that kind's own flaw. A kind that is unknown SHALL get the skeleton's. THE example SHALL be written again when the contestant changes, not only when the pose changes. NO example of one kind SHALL be offered to another. EVERY example SHALL pass the word list.
22.2 `apps/edge/smoke.mjs` and `e2e/play.mjs` SHALL NOT send a skeleton's line to another kind: the typed shout SHALL be taken from the kind on stage, read from `/api/state` (`contestant.kind`, added to the state answer).

#### 22.B The hall of five

22.3 A ROUND SHALL be started by one tap ("Start the show"). BEFORE it the page is Bone Classic as it is; the tag team is an addition, not a replacement.
22.4 ON entering the show THE player SHALL choose skeleton, mummy, werewolf or monster. THE player's monster SHALL be generated like a contestant (number, name, quirks, smug line) from the arena, the player's random id and the kind, so that it needs no storage.
22.5 THE rivals SHALL be four generated contestants of the OTHER kinds than the player's choice (each of the three others once, and the fourth of the player's own kind but a different number), fixed by the arena id and the set index. THE rivals' number cards SHALL be distinct from the player's.
22.6 AT 390x844 the player's monster SHALL be large in the middle of the plate and the four rivals smaller along the back, each with its number card. AT 1280x720 the five SHALL stand in a row with the player's in the middle. BOTH sizes: no scrolling, and everything the page held before (14.6, 18.23, 19.24, 21.11) still on the first screen.
22.7 EVERY step of the round SHALL say, in a few words on the plate and in the `aria-live` line, what each of the two people does now ("Athlete: step back until your whole body is on the plate", "Caller: take the mic").

#### 22.C The round

22.8 A ROUND SHALL be three pose calls of about 13 s each (about 40 s). THE head judge SHALL call a pose from the front-facing poses that differ clearly in joint angles (front double biceps, front lat spread, abdominals and thighs, most muscular, and one more). THE called poses of a round SHALL differ from each other. THE call and its times SHALL be a pure function of the round's start time and the arena; `now` is an argument.
22.9 THE microphone SHALL stay the one microphone of the arena with its 5 s lease and fence; THE caller presses "Take the mic" and shouts. THE shout SHALL be judged exactly as today (bite, form, fit, volume), against the PLAYER'S monster (kind, number, quirks, smug line) and the pose just called. THE call score SHALL go to the player's monster. THE world belt SHALL stay what it is: the best ELIGIBLE shout score, by the existing rule only.
22.10 WHEN the microphone is not the caller's in time, or the shout is late, moderated or not a call, THE call score of that call SHALL be 0 and the round SHALL go on.

#### 22.D The crowd

22.11 THE crowd of small skulls along the plate SHALL react to every call BEFORE the number appears, for about 1.2 s: applause (jaws clack, a rising rattle) for a strong call, one cough and silence for a weak one, a wry laugh in between. THE band SHALL be a pure function of the AI parts (bite, form, fit) with three bands. A moderated shout or a not-a-call SHALL give silence and one skull turning away. THEN the score SHALL count up as it does now.
22.12 EVERY reaction SHALL have a still form for reduced motion and a text form (`aria-live`: "The crowd applauds." / "The crowd coughs." / "The crowd laughs, drily." / "One skull turns away."). SOUND SHALL follow the sound rules (silent until the first tap, switchable, silent while the microphone is open).

#### 22.E The pose score

22.13 THE pose score SHALL be a pure function `poseScore(angles, target)`: the athlete's joint angles (elbows, shoulders, arm elevation, knees; in degrees) against the target's. IDENTICAL angles SHALL give 100. THE score SHALL fall monotonically as any one angle moves away from the target's. IT SHALL be symmetric: the mirror image of the athlete (left and right swapped) against the mirror image of the target gives the same score. IT SHALL be bounded 0 to 100 and an integer, and NEVER NaN: a missing joint (`null`, `undefined`, NaN, infinite) counts as far off, not as an error.
22.14 FOR a few seconds after the call (the window), THE page SHALL compare the athlete's angles with the called pose's every frame; THE pose score of the call SHALL be the best SUSTAINED match: the best average over about one second of consecutive samples (`bestSustained(samples, windowMs)`, pure, `now`-free). WITH fewer samples than one second the pose score SHALL be 0.
22.15 THE page SHALL send the server a pose SCORE, a number from 0 to 100, and nothing else about the athlete. THE server SHALL clamp it and ignore it if it is not a finite number. A pose score has no say in the belt, the hall or the record's scores (only the typed marker, 22.22).

#### 22.F The placing

22.16 AFTER the last call of a round (22.8), A head judge "who is easily swayed by the crowd" SHALL announce the five places. THE player's total SHALL be the sum of its pose scores and call scores of the round, EXACTLY (an integer, 0 to 600), and SHALL be shown as the sum. THE announcement SHALL contain one line that admits the bias ("The crowd liked it. So did I. Coincidence.").
22.17 THE rivals' totals SHALL be STAGED numbers for the show: a pure function of the arena, the round's start and the rival, inside a plausible range (about 40% to 85% of the maximum), and the same for every viewer. THEY SHALL be shown with a small plain label: "rivals' scores are part of the show". THEY SHALL NEVER be written to the hall, the belt or the record, SHALL NOT be sent to the server, and nothing SHALL present them as other players' results.
22.18 THE placing SHALL be sorted by total, highest first, and stable (equal totals keep a fixed order: the player first, then the rivals by number card). EVERY place from first to fifth SHALL be given once.
22.19 ONLY the player's real call scores SHALL enter the belt, by the existing rule (8.2, 20.1). THE pose scores and the placing SHALL NOT.

#### 22.G The camera (the transformation)

22.20 THE page MAY use the camera, only after the player taps the camera option, only to find the athlete's joints on the device (MediaPipe Tasks Vision `PoseLandmarker`, `pose_landmarker_lite`). THE wasm runtime and the model SHALL be served from this site (fetched at build time by `scripts/build-site.sh` and `scripts/build-edge.sh`); there SHALL be NO request to a third party at run time.
22.21 THE camera picture SHALL never be shown, never be drawn to a canvas, never be recorded, and never be sent: the video element is kept off-screen (not displayed), and only joint numbers exist, on the device. All tracks SHALL stop when the round ends, the page is hidden or left. THE privacy guard SHALL keep refusing canvas reads (`getContext(`, `drawImage`, `getImageData`, `toDataURL`, `toBlob`), `MediaRecorder`, `captureStream`, `ImageCapture`, `createImageBitmap` and any upload of media; the ONLY thing it allows in addition is `getUserMedia({ video })` in the one camera file, with a comment saying why.
22.22 A pure function `figureFromLandmarks(landmarks, last)` SHALL map the landmarks to the joints of the figure (shoulders, elbows, wrists, hips, knees, ankles, head tilt): mirrored like a mirror (the athlete's left hand is on the left of the plate), smoothed (`smoothJoints(prev, next, k)`), every value finite and inside the plate, a missing or low-confidence joint falling back to the last good value and then to a neutral stance. THE same drawing code as the contestants SHALL draw the figure, driven by those joints instead of a fixed pose.
22.23 WHILE the camera is working THE plate SHALL show a body outline that fills in as joints are found, and the athlete's guidance (22.7).
22.24 IF the camera is refused, missing or the model does not load, THE page SHALL say so with a monster joke and its plain instruction (as every error, voice.md), and THE game SHALL continue exactly as Bone Classic without a camera (the generated poses, the caller shouts); the round MAY still be played with the pose scores of the simulated pose only in a test arena.
22.25 THE variable `TAG_CAMERA` (`"on"` by default; on the Worker `vars.TAG_CAMERA`, on the Node host the environment variable `TAG_CAMERA`) SHALL switch the camera option off by a deploy. WHEN it is `"off"` THE camera option SHALL NOT be offered at all, and the state answer SHALL say `tag.camera: false`. THE tag team without a camera (the generated pose of the player's monster, `?pose=auto` in test arenas) SHALL still work.

#### 22.H Testing without a camera

22.26 IN arenas other than `world`, `/?pose=auto` SHALL feed synthetic landmarks that perform each called pose with a given accuracy (`&acc=0..100`, default 100), and THE record SHALL mark the attempt `simulated pose (test)`. IN the `world` arena `?pose=auto` SHALL be refused (ignored, with a line on the plate), like a typed shout (12.2).
22.27 `e2e/play.mjs` SHALL play a whole tag round: choose a kind, start, three calls with pose scores, one typed shout that is judged and the crowd's reaction, the placing of five with the player's real total and the label on the rivals; and it SHALL keep its existing steps.

#### 22.I The best call for a rival (only if everything above is done and tested)

22.28 A shout aimed at a RIVAL (the caller says the rival's number) MAY get a separate "best call" ribbon, judged for wit only, apart from the placing. IF it is not finished and tested, IT SHALL be left out entirely (nothing half-built is shipped), and this requirement SHALL say so in tasks.md.

#### 22.J Privacy and docs

22.29 STEERING (privacy.md, product.md, tech.md, structure.md) and the READMEs SHALL say: the camera is used only to find joints on the device; no picture leaves it or is kept; what leaves the device is a pose score (a number); how to switch the camera off (`TAG_CAMERA=off`); what is staged (the rivals' totals).

#### 22.K After the first run on a phone

22.30 IN the show, THE called pose and the score of each call SHALL be in very large type on the plate, for the athlete who stands two or three metres from the phone: the called pose at least 24 px and the score of a call at least 54 px at 390x844, the placing's own place and total at least 40 px; the guidance lines, which the caller reads next to the phone, stay small. EVERYTHING SHALL still fit 390x844 and 1280x720 without scrolling.
22.31 THE rivals' row (captions included) SHALL end before the player's figure begins on a phone, with air between them (at least 5 % of the show's height). THE layout SHALL follow the width the page's CSS follows and SHALL be made again whenever the plate changes size.
22.32 FROM THE FIRST MOMENT of the camera option THE plate SHALL show the show: the five, the player's monster in a neutral stance, and the body outline that fills in joint by joint as the joints are found, with a plain count ("Joints found: 9 of 12"). WHILE the model loads THE plate SHALL say so. IF no joint at all is found for 10 seconds, OR the camera or the model fails, THE plate SHALL say so with the monster's joke and its plain words and SHALL offer "Play without the camera" right there; taking it SHALL release the camera and let the game go on as without one.
22.33 THE pose estimator SHALL run at most 15 times a second, SHALL skip a frame while a detection is running or the video has no new picture, and SHALL wait at least as long as the last detection took. IT SHALL stop, and every camera track SHALL be released, when the tab is hidden, when the show is left ("Leave the show") and when the page is left. ON a slow device the figure moves in steps, and the pose score still uses the best second that was held (and is 0 when a window has fewer than two samples that cover it).

#### 22.L Second run on a phone: guidance at once, and no waiting for the feet

22.34 PEOPLE prop the phone on a table and rarely get their feet in the picture, so THE show SHALL NOT wait for 12 of 12 joints. FROM THE FIRST MOMENT of the camera the plate SHALL show the player's monster in a neutral stance in the middle and the body outline, and THE monster SHALL follow the athlete as soon as the joints it needs are found (a joint that is not found keeps its last good place, then the neutral stance). THE round SHALL begin after 1 second of the whole body (12 joints), or after 3 seconds of the upper body (shoulders, elbows, wrists and hips: 8 joints) with the legs not in view, or after 20 seconds when anybody is in the picture at all; never with nobody in it. WHEN it begins without the legs, THE plate SHALL say "Legs not in view: leg angles are not scored.", THE pose score SHALL be made from the angles that ARE scored (the upper arms and the forearms: a pose score from the upper body is allowed), a score that is not NaN and not above 100, and THE big score and the placing SHALL label it "upper body".
22.35 THE two lines of guidance (the athlete's and the caller's) SHALL be on the plate in the same moment as the five figures, not a frame later. THE plate SHALL keep its figures a room of at least 9 rem while the camera's line, the guidance and the crowd's line are shown, also on a short phone; for that, the camera's story (the loading line, the count, the joke, the way out) SHALL take the place of the called pose and not add a row, each line of guidance SHALL be one line (cut with an ellipsis, read whole by the screen reader), and on a window shorter than 780 px the name box and the "heard" line SHALL step aside while the show is on.

#### 22.M The placing fits

22.36 THE placing panel SHALL fit the plate at 390x844 and at 1280x720 for ANY names and ANY lines the generators can produce, with no scrolling inside it: a name is one line cut with an ellipsis, a sentence is at most two lines, the buttons stay in one row, and the type goes down a size at a time (four sizes) while the panel would still overflow, also after the window changes size.
22.37 WHEN the placing panel would overflow, THE big line (the place and the total) SHALL stay at 40 px or more at every size of the panel, and THE space SHALL be taken from everything else, in this order: the title, the rows, the sentences' type, the gaps, and only last the verdict, which then goes down from two lines to one.

### 23. The hall (a costume contest on separate phones)

**User story:** As a person on stage or in the seats of a Halloween costume contest, I want my own phone and my own part (wearing a costume and posing, or picking a favourite and cheering), in one shared hall that everybody sees at once, so that the contest is something a room plays together.

Words used in group 23: **contest** (one link; the hall with its five places, its audience, its rounds and its record), **place** (one of the five spots on stage; a kit baton), **entrant** (what stands on a place: a person's costume, or a house entrant), **house entrant** (a costume character the game makes for a place nobody holds, labelled "house" everywhere), **athlete** (a person on stage), **seat** (a person in the audience), **cheer** (a seat's shout for one place), **lease** (the time a place stays held without a heartbeat), **fence** (a place's number that changes whenever its entrant changes), **round** (on the server's clock: the number call, three scored calls and the awards, see 25.13), **staged** (a number made for the show, never stored as a result), **simulated** (a test input marked as such in the record).

Groups 2, 8, 9, 11 and 22, parts of 10, 13, 16 and 20 and 18.12 (the belt on the pelvis) are SUPERSEDED by this group. Their text stays above as history. Groups 1, 3, 4, 5, 6, 7, 12.1 to 12.3 (as the typed cheer), 14, 15, 18 (the look), 19 and 21 stay in force as the judge, the voice path and the look of the costumes.

**One link, one contest**

23.1 WHEN the page is opened with no contest in the address, THE page SHALL make a contest id (4 to 12 lowercase letters and digits, random, made in the browser), put it in the address as `?c=<id>`, and show the link to share with a copy button and, WHERE the browser has `navigator.share`, a share button.
23.2 WHEN the page is opened with a contest in the address and the person has not chosen a part, THE page SHALL ask "Step on stage" or "Take a seat" and a name. The name field SHALL be the only text field of the page, SHALL use the rule of `validName`, and WHEN empty or refused SHALL give a generated name.
23.3 THE contest SHALL have no accounts, no matchmaking and no list of contests. A contest id that is not valid SHALL be refused with 400 before any object is reached.
23.4 EVERYTHING in this group SHALL be per contest: contests SHALL NOT share places, audience, rounds, cool-downs, record or scores.

**The five places**

23.5 A contest SHALL have exactly five places. Each place SHALL be one kit baton (`policy: "queue"`) made with the kit's public operations only (`createToken`, `claim`, `pass`, `peek`). THE kit SHALL NOT be edited.
23.6 A place SHALL have at most one holder at any moment. WHEN two people claim the same place at the same instant, exactly one SHALL receive it, and the other SHALL be told it is taken and be offered the next free place; the loser SHALL NOT be left queued for it.
23.7 A person SHALL hold at most one place in a contest. WHEN a person who holds a place claims another, THE contest SHALL answer with the place already held and change nothing.
23.8 WHEN a person steps on stage, THE person SHALL choose a costume (the skeleton suit, the mummy wrap, the werewolf suit, the stitched suit) and SHALL take a free place, or the one asked for if it is free.
23.9 A place SHALL be held by a lease. WHILE the athlete's page is open and visible, IT SHALL send a heartbeat that renews the lease. WHEN no heartbeat has arrived for the lease time (10 seconds), THE place SHALL go back to the house. A leaving athlete (the "Leave the stage" button) SHALL free the place at once.
23.10 THE lease SHALL be kept in the object's memory, not written to storage. WHEN the object has just started and a holder has no recorded heartbeat, THE contest SHALL give the holder one lease time from the first look.
23.11 A place that no person holds SHALL show a house entrant made from the contest id, the place and the place's fence (`houseEntrant`, pure). Every screen SHALL label it "house" in text and in the drawing.
23.12 EACH place SHALL have a fence number that increases whenever the entrant of the place changes (a person takes it, a person leaves it, the lease runs out) and does not change otherwise. THE entry number of a place SHALL be its place number, 1 to 5.

**The two views**

23.13 (Superseded by 25.2, 25.6 and 25.21.) THE athlete's page SHALL show the view from the stage: the judges' table with three judges in front, behind it the rows of seats with one small skull-masked head per person seated, with names, and footlights along the bottom edge. IT SHALL show the athlete's own costume character in a stage monitor at the side of the view.
23.14 (Superseded by 25.3 and 25.22.) THE audience's page SHALL show the view from the seats: the stage with the five in a row (number cards, names, house entrants labelled) and the three judges' backs at their table below the stage.
23.15 THE hall SHALL be drawn in the look of the plate (pale bone-light on the dark plate, inline SVG and CSS only). EVERY drawn element SHALL have a text form for screen readers, and a still form for reduced motion.
23.16 At 390x844 THE main control of each view SHALL be inside the first screen, and THE page SHALL NOT scroll sideways at 390 or at 1280 pixels wide.

**State and the polling budget**

23.17 THE page SHALL read the contest with one request, `GET /api/hall/state`. A state request SHALL write nothing to storage.
23.18 Athletes SHALL send one request every 1.5 seconds while on stage in a round and every 5 seconds otherwise. Seats SHALL ask for the state every 1.5 seconds in a round and every 5 seconds otherwise. EVERY poll SHALL stop WHILE the tab is hidden and 10 minutes after the last round or touch. THERE SHALL be no WebSocket and no timer in the object.

**Rounds**

23.19 WHEN no round is running, anyone on stage or seated MAY press "Start the round". THE server SHALL start it at its own clock, refuse a second start while one runs, and give the same round to every phone.
23.20 (Superseded by 25.13 to 25.15: the three calls are always Front double biceps, Back double biceps and the Posedown, after a number call.) A round SHALL be three pose calls of 15 seconds (45 seconds in all). THE poses SHALL be three different poses chosen from the contest id and the round number. THE head judge's call SHALL be shown in large type on every screen.
23.21 FOR each call, athletes hold the pose, seats cheer, and the judges visibly watch both. THEN the judges SHALL REACT first (lean, nod, wince, scribble) for 1.2 seconds, and only then hold up their scores.
23.22 THE three judges SHALL each be a drawn character with a manner of its own: one scores only symmetry, one is swayed by the crowd and says so, one has seen everything since 1911.
23.23 AN athlete who uses the camera SHALL be scored for the pose by the joint angles (`poseScore`), 0 to 100. AN athlete without a camera and a house entrant SHALL be scored by a staged number, labelled "staged" on the screen.
23.24 (Superseded by 25.17 and 25.18 for the timing: the placing is announced one place at a time, from the last place up, not shown at once.) AT the end of the round THE three judges SHALL announce the placing of the five by total, with the swayed judge's admission.

**Cheers**

23.25 A seat SHALL pick a favourite by tapping one of the five, then press and shout a cheer for it. THE cheer SHALL use the voice path as before (speech recognised in the browser, one loudness number, nothing recorded) and the AI judgement as before (bite, form, fit, volume; moderation; "makes sense as a call"), judged against THE CHOSEN entrant's costume, quirks and current pose.
23.26 THERE SHALL be no world microphone and no queue. EACH seat SHALL have a cool-down of 6 seconds between cheers that the server keeps whatever the client sends.
23.27 A cheer SHALL carry an idempotency key and be counted once. A cheer SHALL go only to the place it was aimed at, with the fence the page saw. A cheer SHALL be accepted only while a round is running or within 2 seconds after it. WHEN the place's fence has changed since the cheer was aimed, THE server SHALL refuse it and the shouter SHALL be told.
23.28 A cheer that is shown SHALL be seen by everyone in the contest: on the athlete's screen the words fly up from the seat of the shouter with the shouter's name, and the judges' heads turn toward a good one. A moderated cheer or one that is not a call SHALL be shown only to its shouter as "(not shown)". NOTHING that was hidden SHALL be stored or relayed.
23.29 THE AI SHALL be called only for a cheer that passes the length check, the word list and the cool-down. A contest SHALL have a daily cap on AI judgements; WHEN it is used up, or the AI fails, THE house judge SHALL answer.

**Scores**

23.30 A person's total in a round SHALL be exactly the sum of their real pose scores and the scores of the cheers they received in the round. A house entrant's total SHALL be a staged number, made from the contest, the round, the place and the place's fence, and labelled on screen. NOTHING staged SHALL be stored as a result, written to a record, or presented as a person's result.

**Pose data**

23.31 THE athlete's phone SHALL send its joint positions with the heartbeat: at most 14 points, each an `x` and `y` quantised to 1 part in 100 in 0..100 (numbers only), at most 2 times a second. THE server SHALL validate the shape, clamp every number, drop anything else, and drop a post that comes too soon (not an error). THE contest SHALL keep only the latest pose of each place and forget it when the place is freed. A pose SHALL never contain more than those points.
23.32 BEFORE the camera starts, THE page SHALL say: "your joints leave this phone as numbers so the hall can see your costume move; no picture ever does." THE camera SHALL open only after a tap, in `src/client/camera.ts` only, and the picture SHALL never be shown, drawn, kept or sent. WHEN the camera is refused or missing, THE page SHALL say so with a costume joke and plain words, and the athlete SHALL go on without it (the costume strikes the called pose by itself; the pose score is staged and labelled).

**Costumes, not monsters**

23.33 EVERYTHING SHALL be presented as a Halloween costume contest. THE four kinds SHALL stay as costumes ("the skeleton suit", "the mummy wrap", "the werewolf suit", "the stitched suit") and their quirks SHALL be worded as costume flaws a contest would mark down. THE word "monster" SHALL NOT appear in the page's wording or in the judge's prompt. THE roast SHALL be at the costume and its wearer's act, never at a person's body.

**What is removed**

23.34 THE world belt, the hall of fame, the "Beat my N" link, every belt display, the belt on the pelvis and `WORLD_SEASON`; the world microphone with its queue and 5-second lease; the arena concept and the world arena; and the tag team on one device SHALL be removed with their code and their tests. THE pose pipeline, the placing and the crowd bands SHALL be reused.

**Testing without devices**

23.35 `/?c=<id>&role=stage&pose=auto&acc=NN` SHALL make a simulated athlete. `/?c=<id>&role=seat&say=<text>&loud=NN&for=<place>` SHALL send one typed cheer for that place. BOTH SHALL be marked "simulated" in the contest's record and SHALL be allowed in any contest, because there is no world arena any more. THE server cannot prove a voice or a camera; this is an honest limit.

**Privacy and what is staged**

23.36 What leaves a seat's phone: a random id, a name, the recognised words (400 characters at most; 140 to the judge), one loudness number, the place and the fence aimed at. What leaves an athlete's phone: a random id, a name, a costume, a lease heartbeat, up to 14 joint points and one pose score. NEVER audio, never a picture. THE server SHALL refuse any other key in a body.

23.37 THE record SHALL show names, scores and fences, never ids, and SHALL be kept to the last 30 lines.

**The two views as a scene (added after the first look at 390x844)**

23.38 (Superseded by 25.1, 25.2 and 25.20 to 25.21.) THE athlete's view SHALL be one drawn scene in perspective that fills the plate. IN the lower third, the judges' table seen from the stage, wide, with the three judges sitting behind it and facing the athlete, each judge's head and shoulders about a fifth of the plate's width and each visibly different (symmetry: symmetric spectacles and a ruler; crowd: turned half round to listen to the seats; 1911: a high collar and a monocle), with name plates and face-down score cards on the table. BEHIND them, rows of seats rising in curved rows: a skull-masked head with its name under it for each person seated (at most 24, the server's limit), empty seats drawn empty. FOOTLIGHTS and the stage's edge along the bottom.
23.39 (Superseded by 25.21: the monitor is a small tilted wedge on the floor in the bottom right corner.) THE stage monitor SHALL be a framed screen at one side, about a third of the plate's width, and the pose call SHALL NOT cover it or the seats' names: the call is a banner row of its own above the scene, one or two lines.
23.40 WHEN a cheer is shown, its words SHALL fly from the seat of the person who shouted toward the stage in a line that grows as it comes, with the name. WITH reduced motion the words are in the cheers' text list only.
23.41 (Superseded by 25.22 for the layout; the favourite's spot and the tap targets stay.) THE audience's view SHALL show the stage across the upper two thirds: a raised stage with a back curtain and footlights and the five standing side by side on its floor, each as large as the width allows, number cards readable, the name and "house" on the stage's front edge. THE chosen favourite SHALL be lit by a spot and the others dimmer. THE whole column of an entrant SHALL be its tap target, at least 44 px wide.
23.42 (Superseded by 25.22.) BELOW the stage the judges' backs at their table SHALL be drawn large, the same three recognisable from behind, turning their heads to the entrant being cheered. A FEW heads of the row in front SHALL show along the bottom edge.
23.43 AFTER the reaction each judge SHALL hold a card up with a number readable on it: the marks of the viewer's own entrant (an athlete) or favourite (a seat). THE text line of the marks stays as the accessible alternative and is not shown as a line.
23.44 THE placing panel SHALL be opaque, and each row SHALL show its place number once and "house" once for a house entrant. A person's row SHALL be bold and say "you" for the viewer. ONE line under the list SHALL say what is staged. THE viewer's place SHALL be said in one big line of at least 40 px (for a seat, the favourite's).
23.45 LABELS SHALL NOT break inside a word. AT 390x844 and 1280x720 everything SHALL be inside the window without scrolling; at 1280x720 the scene is wide and the controls are beside it. WITH `prefers-reduced-motion` the same information arrives without movement (cards up, heads turned, the spot lit, all as still forms).

### 24. The party look (a design change: the hall as a loud, friendly Halloween party)

**User story:** As a person at a Halloween costume contest, I want the hall to look like a kids' party poster (bright, busy, playful) instead of an X-ray plate on a paper programme, so that the first glance says "party" and every loud thing still tells me something about the game.

**Scope.** This group changes the LOOK only. No behaviour, API, id, data attribute, timing, score, cap or text that a test or `e2e/hall.mjs` reads changes. It supersedes 14.1, 14.2 and 14.4 and 18.1 to 18.A (bone-light strokes on a blue-black plate, washi and sumi, thin rules, serif, "no web fonts", "no gradients", "no cards", "red only for refusals and stale") wherever they differ. Everything that is in 23 about WHAT is shown (the call, the five, the judges, the cards, the placing, the staged labels, the privacy sentences) stays.

**Colour**

24.1 THE page and the hall SHALL stand on a deep purple night sky (token `--ground`), with pumpkin orange (`--accent1`), poisonous lime (`--accent2`) and hot pink (`--accent3`) as accents, white (`--white`) and a near-black (`--ink` for text, `--outline` for strokes). A cream `--panel` SHALL be the ground of sticker cards and fields.
24.2 THE palette SHALL be defined once, as CSS custom properties in the `:root` of `hall.html`, and listed with their roles in design.md ("The party look"). THE TypeScript drawings SHALL read colours only as `var(--token)`, with no colour literal other than the near-black `--outline` fallback.
24.3 EVERY text and background pair the page uses SHALL meet a contrast ratio of 4.5:1 (large display type: 3:1), computed from the token values by a test.
24.4 THE danger tone (`--danger`, a pink-red) SHALL mark refusals, "taken", "stale" and "(not shown)". IT SHALL always come with words (no icon, no colour alone).
24.5 THE page SHALL NOT use a gradient that reads as a dark glassy app, a blur, a glow or an X-ray tint.

**Shape**

24.6 EVERYTHING drawn SHALL have a thick near-black outline (3 to 4 px on the screen; an SVG's stroke width is chosen for the size the drawing is shown at), rounded corners, and flat fills. CARDS, SIGNS and BUTTONS SHALL be stickers with a hard offset shadow (no blur). Signs and speech bubbles SHALL be tilted by a few degrees. Dotted and striped fills in the accents are welcome.
24.7 BUTTONS SHALL be chunky stickers that press down (the shadow shrinks and the button moves by the shadow's offset) while pressed. EVERY tap target SHALL stay at least 44 px high and wide.
24.8 THE focus ring SHALL be a lime ring of 4 px with a near-black gap, visible on the ground and on the panel.

**Type**

24.9 THE page SHALL use ONE web font: Fredoka 600 (Latin, `apps/bone-classic/fonts/fredoka-600-latin.woff2`, SIL OFL, licence beside it), served from this origin by the Node server, the host and the edge build at `/fonts/fredoka-600-latin.woff2`, declared by a same-origin `@font-face` with `font-display: swap` and preloaded. THE page SHALL NOT make a request to any other origin.
24.10 THE headings, the pose call, the judges' cards, the placing and the buttons SHALL use that font; body text SHALL use a rounded system stack ("ui-rounded", "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", `system-ui`, `sans-serif`). THE judges' score cards and the placing SHALL be big, and their numbers SHALL pop in with an overshoot.

**Motion**

24.11 WHEN a cheer arrives, THE page SHALL make its target bounce (the cheered entrant on the audience's view, the athlete's monitor on the athlete's view) and, on the athlete's view, SHALL show the words in a tilted speech bubble that pops in at the seat of the person who shouted and flies toward the stage.
24.12 WHEN a cheer's total is 60 or more (a good cheer, `isGoodCheer`), AND when the placing is shown for a round, THE page SHALL throw confetti and sweets (wrapped candies, candy corn, lollipops, stars, drawn as simple shapes from inline SVG), the same pieces for the same round and cheer (the pieces are a pure function of a number).
24.13 WHEN the judges raise their cards, THE cards SHALL bounce up. THE footlights and the neon sign SHALL blink.
24.14 EVERY movement SHALL write only `transform` and `opacity`, SHALL run in the page's existing timers and CSS animations (no new loop, no canvas), SHALL NOT run while the tab is hidden, and WITH `prefers-reduced-motion` SHALL be still: the same information arrives as a static change (the cheered entrant is outlined in lime and its words stay in the log, the cards are simply up, the confetti is not thrown, the sign is lit).

**The hall (the same parts, in a party)**

24.15 (Superseded by 25.3 and 25.22 for the layout; the sign, the colours and the judges' looks stay.) THE audience's view SHALL show: a stage with scalloped curtains in stripes; a neon-style sign over it reading "TRICK OR TRICEP" in tube letters that flicker; paper-cut stars, bats, a moon and bunting; coloured spotlight cones; the five on a stage with a checker floor; the judges' backs as chunky characters whose hats or hair tell them apart (a flat-top with a ruler, a big ear and a bow, a top hat).
24.16 (Superseded by 25.2, 25.6 and 25.20 to 25.21 for the layout; the judges' characters stay.) THE athlete's view SHALL show: the judges' table as a party table with a tablecloth and tilted name signs; the three judges as big friendly-odd characters (still: the symmetric one, the one who listens to the crowd, the one from 1911); rows of colourful cinema seats with the people seated as round heads in paper masks with their names on little flags; the stage monitor as a chunky TV on wheels.
24.17 THE four costumes SHALL be chunky cartoon figures with thick outlines and flat fills, taking the athlete's joints by the same mapping, with the same quirks and poses: a white skeleton print on a black bodysuit; a mummy in off-white wraps with lime shadows; a werewolf in a brown-orange fuzzy suit; a stitched suit in lime green with pink stitches. EVERY quirk and the number card SHALL stay visible and at least as large as before.
24.18 THE first screen SHALL be a party invitation: a big tilted title sticker, and the two parts ("Step on stage", "Take a seat") as two big sticker buttons, each with a small drawing (a stage light; a cinema seat).

**What stays**

24.19 EVERYTHING a person needs SHALL also be in text (`aria-live`), every privacy sentence and the "house" and "staged" labels SHALL stay, and the layout SHALL fit 390x844 and 1280x720 without scrolling with the main control on the first screen (23.45).
24.20 THE look SHALL NOT use a Kiro logo, mascot, character or brand asset, a ghost mascot or any mascot, emoji as graphics, or an image from outside. THE palette and the feel SHALL be this app's own.

**Polish after the first look at the running hall (24.21 to 24.25)**

24.21 EACH costume SHALL be drawn as a chunky cartoon body on the athlete's joints (the shoulders, elbows, wrists, hips, knees and ankles of the bones): thick limbs and a torso with a near-black outline and flat fills, a head of about a quarter of the figure's height with a simple face, and, per kind, the marks that tell it from the others across a room: the skeleton suit a black bodysuit with a bold white bone print and a white skull; the mummy off-white wraps with lime bands and shadows, a gap with two eyes and one trailing end; the werewolf orange-brown fur with a zig-zag edge, ears, a pale muzzle and belly, fangs and a tail; the stitched suit (the kind called `monster` in the code) lime green with pink stitches, a box of a head, mismatched eyes and arms, bolts. THE number card and the quirks SHALL stay on top, and at least as large as in 24.17.
24.22 (Superseded by 25.22 for the size and place of the five.) ON the audience's view EACH of the five SHALL be as tall as its column allows, from just under the bunting to the stage floor, and SHALL NEVER be drawn fainter than 85 % opacity. THE favourite SHALL be shown by its spotlight, its lime number sticker and a star that hops over its head; the others SHALL NOT be dimmed. A flexed arm MAY reach over the neighbour's space; the box that is measured (the figure's own box) stays inside its fifth.
24.23 A seated person's name flag SHALL show at least 8 characters before it is cut and SHALL be as wide as the name (up to 12 characters). AN entrant's name under its costume SHALL take up to two lines before it is cut. ON the placing a row's `house` and `you` tags SHALL never be cut: the name wraps to a second line, or is cut, instead.
24.24 (Superseded by 25.21 for the layout; the speech bubble's landing stays.) ON the athlete's view the judges and their table SHALL be the foreground, as large as the scene allows (the three SHALL stand wider than the scene, shoulder to shoulder), with no large empty band between the lowest row of seats and the table. A cheer's speech bubble SHALL pop at its seat and land in the band above the table, rest there, then fade.
24.25 THE title ("Trick or Tricep") SHALL stay on one line at 390 px. WHEN the header is too narrow for the title and the leave button, THE button SHALL go under the title.

### 25. The hall as a real contest (after a look at the first recording: "the framing is wrong")

The verdict on the first recording: the two views read as flat posters. The hall is rebuilt to feel like standing in a real physique contest, and the round follows a real contest's order. 23.19 (three pose calls drawn from four) and the flat layouts of 23.38 to 23.45 and 24.15, 24.16 are superseded where they differ. Privacy, the house and staged labels, the judge, the cool-down, the text for every event (`aria-live`) and the test parameters stay.

**First-person depth (25.1 to 25.4)**

25.1 BOTH views SHALL be drawn as layers in one CSS `perspective` scene: a far layer is smaller and darker, a near layer is larger and blurred (`filter: blur`), and nothing in a layer changes its information.
25.2 THE athlete's view SHALL show, from near to far: the overhead stage lights shining into the eyes from the top edge (back-light flares); the judges' table directly in front, the three judges facing the athlete; behind them the rows of seats rising, each row smaller and darker than the one before; in the rows, paper fans (uchiwa) and the small lights of phones.
25.3 THE seats' view SHALL show, from near to far: the backs of the heads of the people in the row in front, with their fans (large, blurred); the backs of the three judges in a row; the bright stage at the far end with the five entrants in one line, each with a number.
25.4 THE scene SHALL fit 390x844 and 1280x720 without scrolling, with the main control visible (as 23.45), and WITH `prefers-reduced-motion` nothing moves.

**The crowd (25.5 to 25.9)**

25.5 EVERY seat of the hall that no person holds SHALL be drawn with a member of the crowd (a simple figure; which seats hold a fan or a phone light is a function of the contest id and the seat only). THE crowd is drawing only: it never cheers, scores or counts as a person.
25.6 A seated person SHALL be drawn as a small Halloween costume character (one of at least four kinds, a function of the person's name) in a seat that is a function of the order of joining, and SHALL keep that seat for as long as the person is seated.
25.7 A seat's favourite SHALL be known to the hall: the seat's page sends the favourite place (or none) with its heartbeat, and the state lists it with each seated person. Only the number of the place is sent.
25.8 ON the athlete's view, EXACTLY the seated people whose favourite is the athlete's place SHALL be lit by a spotlight and SHALL hold up a fan with the athlete's number; the others SHALL not be lit.
25.9 WHEN a seated person's cheer is shown, THE speech bubble SHALL come out of that person's seat on the athlete's view (as 23.28, now from the costume character).

**The line-up moves (25.10 to 25.12)**

25.10 AFTER the scores of a call are held up, THE five SHALL be re-arranged: the entrant with the highest running total stands in the centre, the next two beside it, the last two at the ends (`lineupOrder`, pure; a tie keeps the lower place nearer the centre). BEFORE any score, the five stand in the order of their numbers.
25.11 THE re-arranging SHALL be seen on both views: on the seats' view the entrants slide to their new positions; on the athlete's view a line-up strip at the athlete's feet shows the five numbers in the current order with the athlete's own number marked, and slides the same way. Both say it in text ("No.1 moves to the centre").
25.12 THE numbers on the entrants never change; only the positions do.

**The order of a real contest (25.13 to 25.19)**

25.13 A round SHALL run in this order on the server's clock: the number call; the front double biceps; the back double biceps; the posedown; the awards.
25.14 THE number call SHALL last `INTRO_MS` before the first pose: the round's first pose starts `INTRO_MS` after the round is started. DURING it the page shows the call as a caption in English ("No.1, No.2, step forward." then "No.3, No.4, No.5, step forward.") and speaks it with the browser's speech synthesis where there is one (no recording, nothing sent). No cheer is taken during the number call.
25.15 THE three scored calls SHALL always be: "Front double biceps", "Back double biceps", "Posedown". THE camera scores the first against the front double biceps, the second against the same arm angles (the back is turned), and the posedown against the best match among the poses the camera can score (free posing).
25.16 DURING the posedown THE page SHALL say that everyone poses freely and that this is the time to cheer, and the crowd SHALL be at its liveliest (every fan up, the phone lights swaying).
25.17 AFTER the posedown THE awards SHALL announce the placing from the last place up, one place every `AWARD_STEP_MS`, the winner last (`awardsShown`, pure, from the server's clock): the list shows only the places announced so far, each announcement is a caption ("In fifth place: No.4, <name>") and is said in text.
25.18 WHEN the winner is announced, THE confetti SHALL fall (as 24.12) and the big line ("You placed 1st" / "Number 1 placed 1st") SHALL appear; not before.
25.19 THE placing itself (who, which total, house and staged labels) SHALL be unchanged from 23.24, and two phones SHALL show the same list once every place is announced.

**The composition (25.20 to 25.23)** (after a look at the second recording: "the depth is not there yet; both views still read as flat posters")

25.20 THE athlete's view SHALL be drawn from one vanishing point at the centre, 30 % from the top, in a dark hall (near-black purple at the top, a little haze) with aisle lines that converge to it. The seats SHALL be FIVE straight tiers that converge (not wide arcs): the farthest at about 20 % from the top, about 46 % of the width, its heads tiny (scale .4) and dim (brightness .4); each nearer tier wider, bigger and brighter; the nearest at about 50 %, about 112 % of the width (cut by the edges), scale 1, brightness .9. Far tiers SHALL hold more heads than near tiers. Phone lights (small cyan-white dots with a glow) and round paper fans SHALL be mostly in the far tiers.
25.21 ON the athlete's view the judges' table SHALL run across 58 % to 80 % from the top, the three judges each about a third of the width, facing the athlete, sharp (no blur). The bottom band (80 % to 100 %) SHALL be the stage floor: boards converging to the vanishing point, the line-up strip on it, and a row of large footlight bulbs along the bottom edge, blurred (3 px). Back-light from overhead SHALL be three large lens flares along the top edge (a bright core, a halo, thin star rays), a pale veil over the top quarter and two wide beams coming down, all clearly visible and blended with `screen`. The stage monitor SHALL be a small tilted wedge monitor on the floor in the bottom right corner (about 30 % of the width), so that the whole crowd is visible. A lit supporter (25.8) SHALL have a cone of light from the ceiling down to the seat and a number fan above the head that is large enough to read.
25.22 THE seats' view SHALL show, from far to near: a bright proscenium box (8 % to 46 % from the top, 86 % of the width, centred) with a soft light spill into the dark hall, the five in one line on it with their number stickers and names that stay readable; the judges' backs (50 % to 64 %, medium, darker, their table towards the stage); two tiers of the backs of crowd heads (64 % to 80 %), dark, with a few raised fans and a few phones held up as small bright rectangles; and, NEAR, the row directly in front (80 % to 104 %, cut by the bottom edge): three or four large back-of-head silhouettes with shoulders, almost black-purple, blurred (3 px), one holding up a big round fan at the left and one a phone at the right. The edges SHALL have a dark vignette.
25.23 NOTHING in a near layer, a vignette or a veil SHALL cover text: the hint and the favourite line sit under the scene box, outside it. The composition SHALL change no behaviour: every id, data attribute and test parameter stays, and with `prefers-reduced-motion` nothing moves. The call's name SHALL come from the call's number alone (`CALL_NAMES[call]`), so that a name never shows for another call.

**The name (25.24)**

25.24 THE work's name shown on the page (the title, the header and the sign over the stage) SHALL be "Trick or Tricep". "Costume Contest" remains only the name of the hackathon category in which the work is entered.
