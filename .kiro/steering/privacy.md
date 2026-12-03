---
inclusion: always
---
# Privacy

Participants stay anonymous. A face is kept only as numbers. Every app follows this.

- A participant ID is a random string made in the browser (in the demo, it can also be set with `?me=` so one machine can try two participants). Real names, emails, phone numbers, IP addresses, and User-Agent strings are not stored. They are not logged either
- A nickname is picked by ID from a fixed set of candidates. There is no free-text name
- The browser geolocation API (`navigator.geolocation`) is not used. When a place is shown, it goes no finer than the city estimated by the serving origin, and latitude and longitude are rounded to one decimal place (the kit's `sanitizePlace`, INV-7). The current localhost demo has no place
- The real token (`noppera`) never gets fake tries or fake holders. The fast-forward demo runs on a separate `demo-*` token

## Faces (The Faceless Ghost)

- The camera opens only when the participant taps "Copy it" or "Pick your face". It stops all tracks as soon as the try or the recording ends (also when the page is hidden or left)
- Face analysis happens only inside the browser. One face is 57 numbers (51 expression values + 6 head-turn values, each 0 to 255), measured as the difference from the person's own resting face
- Only those 57 bytes (76 characters in base64) leave the device. The server rejects anything other than exactly that shape. It also rejects requests with extra keys (including a score sent by the client)
- Video, images, and face shape (landmark coordinates) are never shown, stored, or sent. App code does not use `MediaRecorder`, drawing to a canvas, `toDataURL`, `toBlob`, or `getImageData`. `scripts/guard-privacy.sh` searches the `.ts`, `.tsx`, `.html`, and `.mjs` files under `apps/` for a fixed set of words (`MediaRecorder`, `captureStream`, `ImageCapture`, `toDataURL`, `toBlob`, `getImageData`, `putImageData`, `drawImage`, `createImageBitmap`, `getContext(`, and the geolocation API) and the hook blocks the change if any is found (tests and e2e are excluded)
- The analysis model and the wasm are loaded from our own origin
- When the ghost is taken, the previous holder's face numbers are erased by that same write. A challenger's face is thrown away once it is scored (only the taker's face stays, in `payload`, as the stand-in face for the 10-minute rule, and it is erased once that person arranges their face)
- Face numbers do not go into the past holders, the notices, or the score log. The score log (`dist/noppera/attempts.jsonl`) holds only the time, whether it was the demo, camera or sliders, the score, the threshold, the outcome, the tries left, and "copying / not copying". It holds no face numbers and no ID
- The score is computed on the server, against the stored target face
- The seed face is made by having a friend who gave consent actually play. A face made that way is not entered as a real one (the first face was made with the sliders, and it is shown as a "hand-made face")
