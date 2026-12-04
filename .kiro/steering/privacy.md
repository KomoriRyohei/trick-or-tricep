---
inclusion: always
---
# Privacy

Participants stay anonymous. Nothing about a body, a face or a voice is kept: a voice becomes words and one number, and they are the only things that leave the device. Every app follows this.

- A participant ID is a random string made in the browser (it can also be set with `?me=` so one machine can try two participants). Real names, emails, phone numbers, IP addresses, and User-Agent strings are not stored. They are not logged either
- A name is the optional name field of Bone Classic (letters, digits and a few marks, at most 20 characters, checked against the fixed word list; empty or refused means "Skeleton #<number>"). It is the only free text a visitor types. Deploy Baton's names are labels, not accounts
- The browser geolocation API (`navigator.geolocation`) is not used. When a place is shown, it goes no finer than the city estimated by the serving origin, and latitude and longitude are rounded to one decimal place (the kit's `sanitizePlace`, INV-7). No sample stores a place

## Voice (Bone Classic, `apps/bone-classic`)

- The shout is turned into words by the browser's speech recognition (Web Speech API), on the device. Where the browser offers on-device recognition (`SpeechRecognition.available` with `processLocally`), the page requires it. Where it does not, the page uses the browser's own recognition and says plainly, before the first use, that the browser itself may send the audio to its maker to recognise it, and that this site never receives audio
- Our code never records: no `MediaRecorder`, no audio blob, no raw samples kept, no upload of audio, nothing stored. The microphone stream feeds only a Web Audio analyser (`getUserMedia({ audio })`, the one allowed use, with a comment saying why) and is stopped as soon as the hold ends
- Loudness is measured on the device: about one second of the room's level first, then the peak and average of the shout above that level. Only a number from 0 to 100 is sent
- What leaves the device and reaches the server: a random id, the name, the recognised words (at most 400 characters; cut to 140 for the judge), the loudness number. The server rejects any other key in a request body
- Sounds that did not become words score 0: no text, no score, no judge call
- A shout that fails moderation (the fixed word list, or the AI judge's own moderation) scores 0, is shown to nobody, and is not stored, cached or written to the record or the hall. The shouter sees "Not shown." The words of a shout are stored only when they sit on the belt or in the hall, and only if they passed
- The AI judge (Workers AI) receives the cut words as delimited data and the pose's name. It receives no id, no name and no number from the device
- The record shows names, scores and fence numbers, never ids
- The audience (who is here, cheers) is memory in the arena's object. It is not written to storage
- A typed shout (`?say=`) is allowed only outside the `world` arena and is marked `typed (test)` in the record. The server cannot prove a voice; that is an honest limit, written in the spec

## Faces (The Faceless Ghost, archived in `archive/noppera`)

The ghost is off the routes, but its code stays and its rules hold if it is run again.

- The camera opens only when the participant taps "Copy it" or "Pick your face". It stops all tracks as soon as the try or the recording ends (also when the page is hidden or left)
- Face analysis happens only inside the browser. One face is 57 numbers, measured as the difference from the person's own resting face. Only those 57 bytes leave the device; the server rejects anything else and any extra key
- Video, images, and face shape (landmark coordinates) are never shown, stored, or sent
- When the ghost is taken, the previous holder's face numbers are erased by that same write. Face numbers do not go into the past holders, the notices, or the score log
- The real token (`noppera`) never gets fake tries or fake holders

## The guard

`scripts/guard-privacy.sh` searches the `.ts`, `.tsx`, `.html` and `.mjs` files under `apps/` and `archive/` (tests and e2e excluded) and the hook blocks the change if it finds:

- images: `MediaRecorder`, `captureStream`, `ImageCapture`, `toDataURL`, `toBlob`, `getImageData`, `putImageData`, `drawImage`, `createImageBitmap`, `getContext(`, the geolocation API
- sound: `createMediaStreamDestination`, `createScriptProcessor`, `AudioWorklet`, `getChannelData`, `getFloatTimeDomainData`, `decodeAudioData`, `AudioBuffer`, `OfflineAudioContext`, `ondataavailable`, `MediaStreamTrackProcessor`, `MediaStreamTrackGenerator`, `new Blob(`, `new File(`, `FileReader`, `FormData`, `sendBeacon`, `new WebSocket`, `RTCPeerConnection`, audio MIME types, and a `fetch` whose `body:` is audio, samples or a buffer
- allowed on purpose: `getUserMedia({ audio })` and `getByteTimeDomainData` on an `AnalyserNode`, which measure loudness on the device

## The tag team's camera (Bone Classic, `apps/bone-classic`, spec group 22)

The camera is used for one thing: to find the athlete's joints on the device (MediaPipe Tasks Vision `PoseLandmarker`). No picture leaves the device or is kept.

- It opens only after the player taps "Use the camera", in `src/client/camera.ts`, the one place that opens a camera. It stops every track when the show ends and when the page is hidden or left
- The video element is kept off-screen. Its picture goes to the landmarker and nowhere else: never shown, never drawn into a canvas, never read as pixels, never recorded, never sent. What exists is a short list of joint numbers, in the page's memory
- What reaches the server from the tag team is one pose SCORE, a number from 0 to 100, in the same request as a shout, and nothing else about the athlete. The server clamps it, keeps it nowhere and lets it decide nothing (not the belt, the hall or the record)
- The wasm runtime and the lite pose model are served from this site (`/vendor/`, fetched at build time by `scripts/build-site.sh`). No request to a third party at run time
- A rival's total in the placing is a STAGED number for the show, generated from the arena, the start of the round and the rival's card. It is shown with the label "rivals' scores are part of the show". It is never sent to the server, never written to the hall, the belt or the record, and never presented as another player's result
- `TAG_CAMERA` ("on" by default; `vars` in `apps/edge/wrangler.jsonc`, an environment variable on the Node host) set to `off` does not offer the camera at all. The rest of the game does not need it
- Without a camera (refused, missing, the model did not load, or `TAG_CAMERA=off`) the game goes on as plain Bone Classic. In an arena other than `world`, `/?pose=auto` (with `&acc=0..100`) feeds synthetic landmarks instead, and the record marks it `simulated pose (test)`. In `world` it is refused, like a typed shout

What `scripts/guard-privacy.sh` allows on purpose, and why: `getUserMedia({ video })` in `apps/bone-classic/src/client/camera.ts` ONLY (and in the archived ghost's own folder), because the landmarker needs the picture to find joints. It still refuses, everywhere and in that file too: `getContext(`, `drawImage`, `getImageData`, `putImageData`, `toDataURL`, `toBlob`, `createImageBitmap`, `MediaRecorder`, `captureStream`, `ImageCapture`, video MIME types, and any `body:` that is a frame, video, image, pixels, landmarks or joints. `test/guard.test.ts` runs the script on small fixtures.
