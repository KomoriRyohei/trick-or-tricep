---
inclusion: always
---
# Privacy

Participants stay anonymous. Nothing about a body, a face or a voice is kept: a voice becomes words and one number, a body becomes joint numbers, and they are the only things that leave a device. Every app follows this.

- A participant ID is a random string made in the browser (it can also be set with `?me=` so one machine can try several people). Real names, emails, phone numbers, IP addresses and User-Agent strings are not stored. They are not logged either
- A name is the optional name field of the hall (letters, digits and a few marks, at most 20 characters, checked against the fixed word list; empty or refused means "Guest #<number>"). It is the only free text a visitor types. Deploy Baton's names are labels, not accounts
- The browser geolocation API (`navigator.geolocation`) is not used. When a place is shown, it goes no finer than the city estimated by the serving origin, and latitude and longitude are rounded to one decimal place (the kit's `sanitizePlace`, INV-7). No sample stores a place

## What leaves a phone in the hall (`apps/bone-classic`)

| From | What | Limits |
|---|---|---|
| A seat | a random id, a name, the recognised words, one loudness number, the place and fence the cheer was aimed at | words at most 400 characters, cut to 140 for the judge; loudness 0 to 100 |
| A stage phone | a random id, a name, a costume, a heartbeat, 12 joint points and one head tilt, one pose score | joint numbers: 24 whole numbers 0 to 100 and a tilt -40 to 40; at most twice a second per place; pose score 0 to 100 |

The server rejects any other key in a request body, and drops (never stores) a pose that is the wrong shape or comes too soon.

### Voice (a cheer)

- The cheer is turned into words by the browser's speech recognition (Web Speech API), on the device. Where the browser offers on-device recognition (`SpeechRecognition.available` with `processLocally`), the page requires it. Where it does not, the page uses the browser's own recognition and says plainly, before the first use, that the browser itself may send the audio to its maker to recognise it, and that this site never receives audio
- Our code never records: no `MediaRecorder`, no audio blob, no raw samples kept, no upload of audio, nothing stored. The microphone stream feeds only a Web Audio analyser (`getUserMedia({ audio })` in `src/client/voice.ts`, the one allowed use) and is stopped as soon as the shout ends
- Loudness is measured on the device: about one second of the room's level first, then the peak and average of the shout above that level. Only a number from 0 to 100 is sent
- Sounds that did not become words score 0: no text, no score, no judge call
- A cheer that fails moderation (the fixed word list, or the AI judge's own moderation) or is not a call scores 0, is shown to nobody but its shouter ("(not shown)"), and is not stored, cached, relayed or written to the record. Only a SHOWN cheer is stored (for the round's placing and the flying words), with its shouter's name and the words cut to 140 characters
- The AI judge (Workers AI) receives the cut words as delimited data and the pose's name and the entrant's costume facts. It receives no id, no name and no number from the device
- The record shows names, scores and fences, never ids. It keeps the last 30 lines
- The audience (who is here), the heartbeats and the latest pose of each place are memory in the contest's object. They are not written to storage, and a pose is forgotten when its place is freed
- A typed cheer (`?say=`) and a simulated pose (`?pose=auto`) are allowed in any contest (there is no world arena any more) and are marked `typed (test)` and `simulated pose (test)` in the record. The server cannot prove a voice or a camera: an honest limit, written in the spec (23.35)

### The camera (the athlete's joints)

The camera is used for one thing: to find the athlete's joints on the device (MediaPipe Tasks Vision `PoseLandmarker`). No picture leaves the device or is kept.

- It opens only after the player taps "Use the camera", in `src/client/camera.ts`, the one place that opens a camera. It stops every track when the player leaves the stage, when the page is hidden and when the page is left
- Before it starts the page says: "your joints leave this phone as numbers so the hall can see your costume move; no picture ever does"
- The video element is kept off-screen. Its picture goes to the landmarker and nowhere else: never shown, never drawn into a canvas, never read as pixels, never recorded, never sent. What exists is a short list of joint numbers, in the page's memory
- What reaches the server is those joint numbers (relayed to the seats, only the latest per place) and one pose SCORE per heartbeat. The server clamps them. The pose score counts toward the placing only as a real pose score of that place at that fence
- The wasm runtime and the lite pose model are served from this site (`/vendor/`, fetched at build time by `scripts/build-site.sh`). No request to a third party at run time
- A staged number (a house entrant's total, the pose score of an athlete without a camera) is made for the show, labelled on screen, never sent by a phone, never stored as a result and never presented as a person's result
- `TAG_CAMERA` ("on" by default; `vars` in `apps/edge/wrangler.jsonc`, an environment variable on the Node host) set to `off` does not offer the camera at all. Without a camera (refused, missing, the model did not load, or `TAG_CAMERA=off`) the athlete's costume strikes the called pose by itself

## The guard

`scripts/guard-privacy.sh` searches the `.ts`, `.tsx`, `.html` and `.mjs` files under `apps/` and `archive/` (tests and e2e excluded) and the hook blocks the change if it finds:

- images: `MediaRecorder`, `captureStream`, `ImageCapture`, `toDataURL`, `toBlob`, `getImageData`, `putImageData`, `drawImage`, `createImageBitmap`, `getContext(`, the geolocation API
- sound: `createMediaStreamDestination`, `createScriptProcessor`, `AudioWorklet`, `getChannelData`, `getFloatTimeDomainData`, `decodeAudioData`, `AudioBuffer`, `OfflineAudioContext`, `ondataavailable`, `MediaStreamTrackProcessor`, `MediaStreamTrackGenerator`, `new Blob(`, `new File(`, `FileReader`, `FormData`, `sendBeacon`, `new WebSocket`, `RTCPeerConnection`, audio MIME types, and a `fetch` whose `body:` is audio, samples or a buffer
- allowed on purpose: `getUserMedia({ audio })` and `getByteTimeDomainData` on an `AnalyserNode` (loudness on the device), and `getUserMedia({ video })` in `apps/bone-classic/src/client/camera.ts` ONLY (and in the archived ghost's own folder), because the landmarker needs the picture to find joints. It still refuses, everywhere and in that file too: `getContext(`, `drawImage`, `getImageData`, `putImageData`, `toDataURL`, `toBlob`, `createImageBitmap`, `MediaRecorder`, `captureStream`, `ImageCapture`, video MIME types, and any `body:` that is a frame, video, image, pixels, landmarks or joints. `test/guard.test.ts` runs the script on small fixtures

## Faces (The Faceless Ghost, archived in `archive/noppera`)

The ghost is off the routes, but its code stays and its rules hold if it is run again.

- The camera opens only when the participant taps "Copy it" or "Pick your face". It stops all tracks as soon as the try or the recording ends (also when the page is hidden or left)
- Face analysis happens only inside the browser. One face is 57 numbers, measured as the difference from the person's own resting face. Only those 57 bytes leave the device; the server rejects anything else and any extra key
- Video, images, and face shape (landmark coordinates) are never shown, stored, or sent
- When the ghost is taken, the previous holder's face numbers are erased by that same write. Face numbers do not go into the past holders, the notices, or the score log
- The real token (`noppera`) never gets fake tries or fake holders
