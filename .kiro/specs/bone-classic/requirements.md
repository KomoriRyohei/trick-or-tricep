# Bone Classic: requirements

Sample 1 of One Baton Kit, replacing the Faceless Ghost at `/`. A skeleton bodybuilder strikes a pose every 8 seconds. There is one microphone in the world and one championship belt. You hold the microphone for at most 5 seconds and shout a bodybuilding call turned inside out: you praise-roast the skeleton for having no body. An AI judge scores the shout. A higher score than the belt's takes the belt.

The kit does not change. The microphone is a `queue` baton with a hold limit (a lease). The belt is a `pick` baton whose rule is "strictly higher score". The fence number of the microphone refuses a late shout.

Words used in this file: **arena** (one microphone, one belt, one hall, one audience, one record; `world` by default), **hold** (the time one participant has the microphone), **fence** (the kit's hop version of the microphone baton), **shout** (the recognised words of one hold, with a loudness number), **judgement** (the four-part score of a shout), **house judge** (the deterministic rule-based judge), **typed shout** (a shout sent as text for tests, `?say=`).

## Invariants

These are the promises of this sample. No change may break them. Each has a property test (design.md, Correctness Properties).

- **B1** The belt's score never goes down, and the belt changes hands only on a strictly higher score.
- **B2** The microphone has zero or one holder at any moment. When two participants press at the same instant, exactly one gets it and the other is queued.
- **B3** A shout that arrives after its hold has expired, or with a stale fence, is never scored and never moves the belt.
- **B4** A resend of the same shout (same key) is judged once and counted once.
- **B5** Nothing that failed moderation is stored or shown.
- **B6** The volume part never exceeds 30. The AI parts never exceed 45, 15 and 10, whatever the model returns.

## Requirements

### 1. The pose clock

**User story:** As a visitor, I want everyone to see the same pose, so that "fit" means the same thing for all of us.

1.1 THE pose list SHALL be fixed and ordered: front double biceps, front lat spread, side chest, back double biceps, back lat spread, side triceps, abdominals and thighs, most muscular.
1.2 THE pose shown at server time `t` SHALL be `POSES[floor(t / 8000) mod 8]`. It SHALL be a function of `t` only.
1.3 THE page SHALL compute the pose from the server's time (the offset between the server's `now` in the last state answer and the page's own clock), not ask the server for every pose.
1.4 WHEN a hold starts, THE server SHALL record the pose shown at that moment, and the "fit" part SHALL be judged against that pose.

### 2. The microphone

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

### 8. The belt

**User story:** As a visitor, I want a belt to win.

8.1 THE belt SHALL be one kit baton (`policy: "pick"`) per arena. It records the name, the score and the shout of its holder.
8.2 WHEN a judged score is strictly higher than the belt's, THE belt SHALL move to the shouter, in one commit that also writes the new holder's record in the hall.
8.3 WHEN the score is equal or lower, THE belt SHALL not move and its score SHALL not change.
8.4 THE belt holder in the kit SHALL be `<participant>.<fence>`, so that a champion who wins again is a new holder and the kit's one rule ("the holder does not pick from themselves") never blocks a higher score.
8.5 THE belt SHALL start with the house skeleton at score 0.

### 9. The hall of fame

9.1 THE hall SHALL list past champions: name, score, shout, and when. It SHALL list the last 20, newest first.
9.2 A hall entry SHALL be written in the same commit as the handover that made it.

### 10. The baton's record

10.1 THE page SHALL show "the baton's record" in a corner: the kit's operations as they happen on the microphone and the belt (claim, queued, pass or expire, attempt, with the fence number of each), newest first, in plain text. The last 30 entries are kept.
10.2 WHEN a shout is refused because its hold is over, THE record SHALL show: `refused: the microphone had moved on (fence N is stale)`.
10.3 A typed shout SHALL be marked `typed (test)` in the record.

### 11. Arenas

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

13.1 THE first time, THE page SHALL show a 5-second preface: "In Japan, crowds shout praise at bodybuilders. Here, the bodybuilder is a skeleton. Roast it lovingly." It SHALL be skippable.
13.2 THE name field SHALL be the only text input. An empty name SHALL mean "Skeleton #<number>". `?name=<text>` in the address SHALL prefill the field, with the same validation as the field (letters, digits and a few marks, at most 20 characters, not on the word list); a value that fails leaves the field as it was.
13.3 AFTER a score, THE page SHALL offer a challenge link `/?beat=<score>&by=<name>` (with `&arena=<id>` outside `world`). WHEN it is opened, THE page SHALL show that target above the stage.
13.4 PEOPLE who have the page open at the same time SHALL appear as small skeletons in the audience stand, and SHALL be able to tap to cheer. Cheers SHALL be shown and SHALL NOT be scored.
13.5 THE page SHALL show the number waiting for the microphone.

### 14. Look and use

14.1 (The stage is an X-ray plate: see 18.) THE page SHALL use the paper and ink of the programme: washi ground, sumi ink, a serif from system fonts, thin rules, no cards, no gradients, no emoji. Red SHALL be used only for refusals and "stale".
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

17.1 `apps/edge` SHALL serve Bone Classic at `/` (Static Assets and `/api/...`). Deploy Baton SHALL stay at `/baton`.
17.2 `wrangler.jsonc` SHALL gain the `AI` binding and the `ArenaObject` class with a new migration tag. Existing classes SHALL NOT be removed or renamed.
17.3 THE Node host SHALL serve it too, with the house judge only.
17.4 THE Faceless Ghost SHALL move to `archive/noppera` and its tests SHALL still run. It SHALL be off the routes.

### 18. The haunting stage (Costume Contest)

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

18.37 THE root README SHALL show how Kiro was used with links to the real files: the three spec files; one requirement in EARS form, the Correctness Property that came from it and the fast-check test (file and name) as a three-step chain; the steering files with their inclusion modes and what each changed; the hooks file with the hooks that guard this app and one story backed by the repository; and an honest list of what was and was not written by Kiro's agent. WHERE the repository cannot back a sentence, THE README SHALL say "OWNER TO CONFIRM:".
