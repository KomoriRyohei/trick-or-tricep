# Requirements Document

## Introduction

The Faceless Ghost (Noppera) is sample 1 of One Baton Kit. There is only one ghost in the world (a noppera-bo, a faceless ghost from Japanese folklore), and it wears the face of whoever copied it last. If you copy a stranger's funny face well enough to reach the threshold score, you take the ghost. After taking it, you put your own funny face on it and send it off, and the app counts how many people you turned away until someone else takes it.

The ghost is a single token of the kit (`policy: "pick"`). The holder's face lives in the token's `payload`. The try counts, the number of people turned away, the past holders, and the notices live in app records, and the kit's `appWrites` puts them into the same transaction as the try.

This document matches the implementation (`apps/noppera`, the localhost demo). Whatever is not built yet (delivery to production, showing the city, re-deciding the threshold with real faces) is left unchecked in tasks.md. The threshold values (60, 70 for sliders, strength 1.5, 3 tries, 10 minutes) are all provisional, and have been tried only with a fake camera.

## Glossary

- **Noppera**: this app (the browser screen and the server that computes scores)
- **The ghost**: the one token in the world. An egg-shaped faceless mask on which only the parts of the holder's face float
- **Holder**: the person who holds the ghost right now. Exactly one person
- **Pose (face numbers)**: the 57 numbers that describe one face (51 expression values + 6 head-turn values, each 0 to 255), as the difference from the person's resting face. Not video
- **Resting face**: the average of about the first second after the camera opens. The person's usual face
- **Target face**: the pose the ghost is wearing right now
- **Match score**: how close the imitated face is to the target face. 0 to 100 (`matchScore`)
- **Strength**: how far a face is from the resting face (`strength`). The lower limit is 1.5
- **Threshold**: the match score needed to take the ghost. 60 for the camera (environment variable `NOPPERA_THRESHOLD`), and +10 for the sliders
- **Try**: one scored attempt, made by pressing "Try it" and scored by the server
- **Turned away**: a challenger tried the same holder 3 times and fell short all 3 times. It becomes a point for the holder
- **Reign**: from the moment one holder takes the ghost until it is taken from them
- **Arranging**: the state right after a take, until the new holder sets the target face
- **Stand-in face**: the face the taker was imitating when they took it, used when the new holder does not pick a face within 10 minutes
- **Hand-made face**: a face made with 7 sliders instead of the camera

## Requirements

### Requirement 1: When it opens

**User Story:** As a visitor, I want to know, as soon as it opens, what to do now and whose face I am up against.

#### Acceptance Criteria

1. WHEN a participant opens the page, THE Noppera SHALL show the ghost as a mask (still) wearing the target face.
2. THE Noppera SHALL show what to do now on the first line ("Copy this face. Take the ghost."), the threshold and the tries left below it, and above it which reign this is, the holder's nickname, and the number of people turned away.
3. THE Noppera SHALL show the notices and the table of past holders below.
4. WHILE the ghost is "arranging" and the deadline has not passed, THE Noppera SHALL show the mask blank, show "The new holder is picking a face", and not accept tries. If the deadline has passed, it shows the stand-in face (Requirement 5.5).
5. WHILE the viewer is the holder, THE Noppera SHALL show "You" instead of a nickname, and show their own face and the number of people turned away instead of the try controls.
6. WHILE the screen is in the look, wait, or holder state, THE Noppera SHALL re-read the state every few seconds and update the display when the face or the holder changes.

### Requirement 2: Copy (try)

**User Story:** As a challenger, I want to copy the face while looking at the target face and my own side by side, and to know in numbers how close I am.

#### Acceptance Criteria

1. WHEN a participant taps "Copy it (camera)", THE Noppera SHALL open the camera, show "Relax and look straight ahead", and capture the resting face in about 1 second.
2. WHEN the resting face is captured, THE Noppera SHALL show the target mask on the left, the participant's own mask on the right, and the match score below, in real time.
3. WHEN a participant taps "Try it", THE Noppera SHALL count down 3, 2, 1, send the median of the pose values of the last 8 frames to the server as a single pose, and stop the camera.
4. THE Noppera SHALL compute the score on the server, against the stored target face. It does not send a score from the device, and it rejects a request that carries one.
5. WHEN the server's score is at or above the threshold, THE Noppera SHALL let the participant take the ghost (Requirement 4).
6. WHEN the score falls short of the threshold, THE Noppera SHALL name the one part that is most off (and also a part that was close, if there was one), and show the tries left (example: "Your brows are close, but your mouth is off. 2 tries left.").
7. THE Noppera SHALL limit one person to 3 tries against the same holder. IF a 4th try arrives, THEN THE Noppera SHALL write nothing and reject it ("You can't try this holder again. Wait for the next holder.").
8. IF fewer than 3 frames of pose values were captured at the time of the try, THEN THE Noppera SHALL not count that attempt and have the participant try again.
9. IF the holder themselves sends a try, THEN THE Noppera SHALL write nothing and reject it.

### Requirement 3: The holder's points

**User Story:** As a holder, I want to count how many people my face turned away, as points.

#### Acceptance Criteria

1. WHEN a challenger falls short on the 3rd try against the same holder, THE Noppera SHALL add 1 to that holder's number of people turned away.
2. THE Noppera SHALL commit the update of the try count and of the number of people turned away in the same transaction as the try (the kit's `appWrites`). Neither the count nor the points are counted twice because of a crash or a resend.
3. THE Noppera SHALL not count a challenger who succeeded on the 3rd try in the number of people turned away. It does not count a challenger who stopped after 2 tries or fewer either.
4. WHEN a try that fell short is committed, THE Noppera SHALL change neither the holder nor the target face.

### Requirement 4: Take it

**User Story:** As a challenger, I want, once I have copied it well enough, the ghost to be surely mine alone.

#### Acceptance Criteria

1. WHEN the score of a try is at or above the threshold, THE Noppera SHALL change the holder to the challenger and record one hop (the `handover` of the kit's `pick`).
2. WHEN the ghost is taken, THE Noppera SHALL flash the screen red and vibrate the device if it supports it.
3. WHEN the ghost is taken, THE Noppera SHALL close the previous holder's reign (the end time and the taker's match score), start a new reign, and write one notice for the previous holder.
4. WHEN the ghost is taken, THE Noppera SHALL erase the previous holder's face numbers from `payload` in that same write.
5. WHEN the ghost is taken, THE Noppera SHALL put the ghost in the "arranging" state and set the deadline 10 minutes later.
6. IF two or more people reach the threshold at the same time, THEN THE Noppera SHALL make only the one that committed first the holder, and show the others who took it: "One step too late. <nickname> took it first." The nickname is the new holder's name code from the refreshed state, turned into words by the names copy.
7. THE Noppera SHALL show the taker "Pick your face".

### Requirement 5: Arrange your own face

**User Story:** As a new holder, I want to put a funny face of my own that is hard to copy on the ghost, and send it off.

#### Acceptance Criteria

1. WHEN a new holder taps "Pick your face", THE Noppera SHALL open the camera and show their own mask and the strength of their face in real time.
2. WHEN "Send it off" is tapped, THE Noppera SHALL count down 3, 2, 1, and send the median of the last 8 frames as the target face.
3. IF the strength of the target face is below the lower limit (1.5), THEN THE Noppera SHALL show "That's a blank face" and have the participant try again. The server also rejects it at the same lower limit.
4. WHEN the strength is sufficient, THE Noppera SHALL store the target face (only the holder can write it; the kit's `arrange`), clear the "arranging" state, and accept tries.
5. IF no face is set by the deadline (10 minutes), THEN THE Noppera SHALL, the next time it is read or tried (lazy evaluation), use the taker's own imitated face as the stand-in face and accept tries. It does not use the previous holder's face.
6. THE Noppera SHALL let the holder re-arrange their face at any time, even after the deadline. Re-arranging erases the stand-in face.

### Requirement 6: Without a camera (sliders)

**User Story:** As someone who cannot or does not want to use the camera, I want to make a face by hand and play the same way.

#### Acceptance Criteria

1. IF the camera is denied, unavailable, or finds no face, THEN THE Noppera SHALL show the reason in a few words and switch to the sliders automatically.
2. THE Noppera SHALL let the participant choose "No camera" even when the camera is available, and SHALL allow starting with the sliders from the beginning with `?nocam`.
3. WHEN copying with the sliders, THE Noppera SHALL move the mask on the right with 7 sliders (brows, eyes, gaze, mouth corners, pucker / purse, mouth open, head turn), and show the match score in real time.
4. THE Noppera SHALL compare a slider try only with the part of the target face that the sliders can express, and set the threshold 10 higher than for the camera. The number of tries is the same, up to 3.
5. IF the target face has almost no part that the sliders can express, THEN THE Noppera SHALL show "Sliders can't make this face" and not reduce the tries.
6. WHEN arranging one's own face with the sliders, THE Noppera SHALL have the participant make it with the same sliders, use the same lower limit on strength, and show "made by hand" on the target face.

### Requirement 7: A judge tries alone

**User Story:** As a judge, I want to experience all of taking, turning away, and being taken from within 3 minutes, even with no other player.

#### Acceptance Criteria

1. THE Noppera SHALL let one person finish this in 3 minutes: open, copy, take, arrange a face, send it off, turn someone away, be taken from, and take it back.
2. THE Noppera SHALL make the first target face one that the sliders can build exactly (and show it as "made by hand").
3. WHEN the participant has sent the ghost off, THE Noppera SHALL show "Fast-forward (demo)". Pressing it creates a separate `demo-*` token wearing the participant's face, fast-forwards the clock, and has three sample challengers each fall short 3 times and be turned away, and a fourth take it and put their own face on it. The screen shows "Fast-forward demo. The real ghost is not affected."
4. THE Noppera SHALL never put fake tries or fake holders on the real token `noppera`.
5. WHEN the ghost has been taken from the participant, THE Noppera SHALL show "Go take it back", and make the target face the taker's face.

### Requirement 8: Notices

**User Story:** As a holder, I want to know whom I turned away and who took the ghost from me.

#### Acceptance Criteria

1. WHEN a challenger is turned away, THE Noppera SHALL notify the holder ("Someone who can't take hot drinks in Nairobi: match 37, turned away (1 so far)"). The match score is the best of that challenger's 3 tries.
2. WHEN the ghost is taken, THE Noppera SHALL notify the previous holder ("Someone who went back to sleep in Seoul took the ghost from you (match 91). Turned away: 3").
3. THE Noppera SHALL show the notices inside the screen (newest first, at most 20). It does not use push notifications.
4. THE Noppera SHALL not put face numbers in a notice.

### Requirement 9: Past holders

**User Story:** As a visitor, I want to see whose hands the ghost has passed through.

#### Acceptance Criteria

1. THE Noppera SHALL show one row per reign, "which reign, nickname, number turned away, and the match score of the one who took it", newest first.
2. THE Noppera SHALL not put face numbers in the record of past holders.
3. THE Noppera SHALL not delete the record of past holders.

### Requirement 10: English display

**User Story:** As someone who does not read Japanese, I want to read everything in English.

#### Acceptance Criteria

1. WHERE `?lang=en` is present, or `?lang` is absent and the browser language is not Japanese, THE Noppera SHALL show every string, the title, the nicknames, and the cities on the screen in English. `?lang=ja` shows Japanese.
2. THE Noppera SHALL store a nickname as a language-independent code, and turn it into text when displaying it.
3. THE Noppera SHALL keep the Japanese and English strings aligned under the same keys, and SHALL not put any Japanese characters in the English strings.

### Requirement 11: Privacy

**User Story:** As a participant, I want to be sure that no video of my face is kept anywhere, and that I can play without giving my name.

#### Acceptance Criteria

1. THE Noppera SHALL not use the browser geolocation API.
2. THE Noppera SHALL choose a nickname by ID from a fixed set of candidates, and SHALL not have a free-text name.
3. THE Noppera SHALL open the camera only when the participant taps "Copy it" or "Pick your face". It does not open when the page opens, at the moment of a take, or when the ghost is taken from them.
4. THE Noppera SHALL do face analysis only inside the browser, and only the face numbers (57 bytes) leave the device.
5. THE Noppera SHALL never show, store, or send video, images, or face shape (landmark coordinates). The `<video>` is not shown on screen, and app code does not draw to a canvas.
6. WHEN a try or a face recording ends, or the page is hidden or left, THE Noppera SHALL stop every camera track immediately.
7. THE Noppera SHALL, before opening the camera, show "The image is never shown or stored. Only numbers for how your face moves are used.", and show the participant's own face only as a mask.
8. THE Noppera SHALL serve the analysis model and the wasm from its own origin.
9. WHEN a try is scored, THE Noppera SHALL discard the face numbers of the try (only a try that took the ghost stays, in `payload`, as the stand-in face, and it is erased once that person arranges their face).
10. IF the face numbers that arrive are not in the fixed shape of exactly 57 bytes, or the request has a key that is not allowed, THEN THE Noppera SHALL reject the request.
11. THE Noppera SHALL leave one line per committed try in the log, holding only the time, whether it was the demo, camera or sliders, the score, the threshold, the outcome, the tries left, and "copying / not copying". It leaves no face numbers and no ID. A resend of the same request does not add a line.

### Requirement 12: Look and wording

**User Story:** As a player, I want a place that is a little creepy and funny, and never threatening.

#### Acceptance Criteria

1. THE Noppera SHALL use night black and paper masks for color, and use red only for the main button to press now, the threshold line, the moment of a take, and the marks of a loss or a rejection.
2. THE Noppera SHALL keep its wording within `voice.md`, and SHALL not use words that suggest real harm, death, illness, or self-harm.
3. THE Noppera SHALL draw the mask exactly as the recorded numbers say, and SHALL not distort it or process it to mock the face.
4. THE Noppera SHALL not create a character or a mascot. The mask is the holder's own face movement.
