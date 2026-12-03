# Implementation Plan: The Faceless Ghost (Noppera)

## Overview

Sample 1, built on the kit core (`.kiro/specs/one-baton-kit`). A task is marked done only when its code and tests are in the repository and `corepack pnpm -r test` and the end-to-end check pass. The threshold values are provisional, and will be re-decided with real face data (task 9).

## Tasks

- [x] 1. Pose and match score (pure functions)
  - [x] 1.1 `face/pose.ts`: 57 channels, difference from the resting face, 57-byte encode / decode, median
    - _Requirements: 2.3, 11.4, 11.10_
  - [x] 1.2 `face/match.ts`: `matchScore`, `strength`, `partReport`
    - _Requirements: 2.2, 2.6, 5.3_
  - [x] 1.3 Property tests (`test/match.pbt.test.ts`)
    - **Property 1, 2, 3, 4** (the test for Property 6 is in `test/sliders.pbt.test.ts`)
    - **Validates: Requirements 2.2, 2.4, 2.5, 5.3, 11.4, 11.10**

- [x] 2. The rule for one try, and the flow
  - [x] 2.1 `game/rule.ts`: `attemptRule` (scoring, up to 3 tries, turned away, take, erase the previous face, the 10-minute stand-in face)
    - _Requirements: 2.4, 2.7, 3.1, 3.2, 3.3, 3.4, 4.1, 4.3, 4.4, 4.5, 5.5_
  - [x] 2.2 `game/game.ts`: `attempt` (resend and re-read), `wear`, `view`
    - _Requirements: 2.9, 4.6, 5.3, 5.4, 5.6, 8.1, 8.2, 9.1_
  - [x] 2.3 Property tests (`test/rule.pbt.test.ts`)
    - **Property 7, 8, 9, 10, 11, 14**
    - **Validates: Requirements 2.7, 3.1, 3.2, 3.3, 3.4, 4.1, 4.4, 4.5, 4.6, 5.5, 8.1, 8.2, 8.4**
  - [x] 2.4 Break the rule 10 ways and check that the tests detect all of them

- [x] 3. Sliders
  - [x] 3.1 `face/sliders.ts`: 7 sliders <=> 57 numbers, `sliderView`
    - _Requirements: 6.3, 6.4_
  - [x] 3.2 A slider try is compared only with the part the sliders can express, with the threshold +10. A face the sliders cannot express is turned away without reducing the tries
    - _Requirements: 6.4, 6.5_
  - [x] 3.3 Property tests (`test/sliders.pbt.test.ts`, `test/rule.pbt.test.ts`)
    - **Property 5, 6, 13**
    - **Validates: Requirements 2.6, 6.3, 6.4, 6.5**

- [x] 4. Server and screen (localhost)
  - [x] 4.1 `server.ts`: static files, the API, validation of shape and extra keys, the score log
    - _Requirements: 2.4, 11.9, 11.10, 11.11_
  - [x] 4.2 The camera (MediaPipe in the browser; the model and the wasm from our own origin) and the mask
    - _Requirements: 2.1, 2.2, 11.3, 11.5, 11.6, 11.7, 11.8, 12.3_
  - [x] 4.3 The screen: look, copy, judgment (the off part, tries left), the moment of a take, arrange your own face, holder, notices, past holders
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.3, 2.6, 2.8, 4.2, 4.7, 5.1, 5.2, 8.3, 9.1, 12.1_
  - [x] 4.4 Switch to the sliders automatically when the camera is unavailable. `?nocam`
    - _Requirements: 6.1, 6.2, 6.6_

- [x] 5. A flow a judge can run alone
  - A separate `demo-*` token and the fast-forward. Three sample challengers are turned away, and a fourth takes it. "Go take it back"
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

- [x] 6. English display
  - [x] 6.1 Gather the wording in `src/copy/ja.ts` and `en.ts`. Choose by `?lang=` and the browser language. Nicknames are stored as codes
    - _Requirements: 10.1, 10.2, 12.2_
  - [x] 6.2 Wording tests (`test/copy.test.ts`)
    - **Property 12**
    - **Validates: Requirements 10.1, 10.2, 10.3**

- [x] 7. Checkpoint: run it through on localhost
  - `corepack pnpm -r test` passes
  - `node e2e/solo.mjs --lang=ja` and `--lang=en` pass (no Japanese characters appear in English)
  - A two-window scramble was checked with a fake camera

- [x] 7.1 Name the taker when a try is refused with `no-face` / `taken`
  - `copy/ja.ts` and `en.ts`: `judge.takenMsg` is a function of the nickname, and `client/main.ts` passes `who(state.ownerName)` from the refreshed state (read in the code; `test/copy.test.ts` calls it with sample arguments)
  - _Requirements: 4.6_

- [ ] 8. Put it in production (done on Cloudflare, not AWS; see `.kiro/specs/hosting`)
  - [x] 8.1 Serve over HTTPS: the public Worker (`apps/edge`) serves the page over HTTPS, https://one-baton-kit.one-baton-edge.workers.dev. The S3 + CloudFront plan is dropped
    - _Requirements: 11.8_
  - [ ] 8.1.1 Check that the camera and face tracking work in Safari on iPhone (not done)
    - _Requirements: 11.8_
  - [x] 8.2 The store: the state survives in a Durable Object's storage (`doStore`), not DynamoDB. The AWS route is dropped, and the DynamoDB store is written and has never run against DynamoDB
    - _Requirements: 9.3_
  - [ ] 8.3 Show the holder down to "someone in a city" (the city estimated by the serving origin; the geolocation API is not used)
    - _Requirements: 11.1_
  - [ ] 8.4 On two separate devices, have one copy the funny face the other put on the ghost, and take it

- [ ] 9. Re-decide the threshold values with real faces
  - With real faces, check and fix the left and right of the mask, the signs of the head turn and the gaze, and the range of each value
  - Using the score log (`/api/attempts`), collect the score distribution of "copying / not copying" from 10 people, and place the threshold, the slider threshold, and the lower limit of strength above the top 5% of the people who were not copying, and where at least half of the people who were copying reach it
  - _Requirements: 2.5, 5.3, 6.4, 7.2_

- [ ] 10. Seeding before submission
  - Have friends who gave consent actually play, and make the first face to copy a real one (no fake holder is created)
  - _Requirements: 7.4_

- [ ]* 11. Animate the target mask (replay several frames), and take the best score in a 5-second try
  - Not built. The mask is a still face, and a try is "Try it" plus 3 seconds. Optional, and left as it is

- [x] 12. Playable with your eyes closed (Requirement 13). Code and tests are written, and the tests pass. Not done: breaking each rule on purpose (task 15) and trying it on a real phone, eyes closed (task 16)
  - [x] 12.1 `client/hold.ts`: `holdStep`, with the one-second hold and the single-send gate in `main.ts`
    - [x] 12.1.1 Property test (`test/hold.pbt.test.ts`): **Property 15**. **Validates: Requirements 13.1, 13.2, 13.3**
  - [x] 12.2 `client/sound.ts`: `toneFor`, and the Web Audio wrapper (tone, countdown beeps, taken, not enough, unlock on first tap, on/off in `localStorage`)
    - [x] 12.2.1 Property test (`test/sound.pbt.test.ts`): **Property 16**. **Validates: Requirements 13.6**
  - [x] 12.3 Lending by itself: beeps 3, 2, 1, a 1.5 second capture, a weak face counts down again (`main.ts`)
    - _Requirements: 13.5_ (no unit test: it needs a camera and a clock; checked by hand, task 16)
  - [x] 12.4 New strings in `ja.ts` and `en.ts` (`auto`, `sound`), and `aria-live` for the countdown and the over / under line
    - [x] 12.4.1 Wording test (`test/copy.test.ts`): **Property 12**. **Validates: Requirements 13.11, 14.9**

- [x] 13. The look: washi paper and one ink (Requirement 14). Looked at by nobody yet (task 16)
  - [x] 13.1 `index.html`: paper, ink, system serif, the stage with the face, ink-bordered buttons, 390 px and 1440 px, focus, contrast, reduced motion
  - [x] 13.2 `client/mask.ts`: the face in ink; `client/ink.ts`: `inkFor`
    - [x] 13.2.1 Property test (`test/ink.pbt.test.ts`): **Property 17**. **Validates: Requirements 14.7**
  - [x] 13.3 `/baton` page in the same paper, ink and type (first a help page in `apps/edge/src/router.ts`; now the read-only board of Deploy Baton, `apps/deploy-baton/src/board-page.ts`, task 8 of that spec)

- [x] 14. The check script (Requirement 15)
  - [x] 14.1 `e2e/guard.ts` `isLocalBase`, used by `e2e/solo.mjs` with `--allow-remote`; a no-sideways-scroll step at 390 px and 1440 px
    - [x] 14.1.1 Property test (`test/e2e-guard.pbt.test.ts`): **Property 18**. **Validates: Requirements 15.1**
  - [x] 14.2 READMEs: `apps/noppera`, `apps/edge`, the root

- [x] 14a. The page on a public address (copy keys `page.note`, `page.firstTime`, `page.footerBuilt`, `page.footerOther`, in `ja.ts` and `en.ts`; `index.html`; `client/main.ts`). Written; the tests and `e2e/solo.mjs` in both languages have not been seen to run on it (owner)
  - [x] 14a.1 The footnote no longer says "local demo": one ghost for everyone who opens the page, only numbers leave the device
  - [x] 14a.2 The tuning panel is hidden unless the address has `?debug`
  - [x] 14a.3 One line under the main instruction for first-timers (shown only with the invitation), and a footer with the link to `/baton`

- [ ] 15. Break each new rule once on purpose and see its test fail (holds that fire twice, a tone that falls, a step at the wrong score, a remote host let through)

- [ ] 16. Checks in a real browser (owner)
  - Phone, eyes closed: the tone, the beeps, the auto-send after one second, the auto-lend, the sound switch, iOS Safari unlock
  - 390 px and 1440 px, English and Japanese: no sideways scroll, no clipped button, the face fills the first screen
  - `node e2e/solo.mjs --lang=en` and `--lang=ja` against a local server

## Notes

- Tasks marked with `*` are optional
- Do not change the scoring (`matchScore`) or the threshold values until task 9
- Do not write code that stores or sends video. `scripts/guard-privacy.sh` stops it with the hook

- [ ] 17. The first screen on a phone, and the favicon (Requirement 16). Checked in device emulation at 390x844 (not on a real phone)
  - [x] 17.1 `index.html`: `@media(max-width:479px){figure svg{max-height:42vh;max-height:42svh}}`, and the inline favicon
    - _Requirements: 16.1, 16.2, 16.3_
  - Measured in Chrome's 390x844 device emulation: the "Copy it" button ends at about y=800 in English and y=760 in Japanese, inside the first screen. Not measured: a real phone with Safari's toolbar showing.
  - [ ] 17.2 Owner, on a real phone (the emulation check above is done; `e2e/solo.mjs` in both languages passes locally): open the page at 390x844 in English and in Japanese, with the banner and the first-time line showing, and check that the main instruction and "Copy it" are on the first screen. If not, lower the cap or tighten the spacing in `.play`. Then `node e2e/solo.mjs --lang=en` and `--lang=ja` against a local server (no layout rule is tested by a script, only no sideways scroll)
    - _Requirements: 16.1_
