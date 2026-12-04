---
inclusion: always
---
# Product

One work: **Trick or Tricep** (`apps/bone-classic`, spec groups 23 to 25: the hall, the party look, the hall as a real contest), entered in the hackathon's **Costume Contest** category ("show us a haunting user interface that's polished and unforgettable; spooky design elements that enhance your app's function"). The eerie look must therefore do work for the game: every haunting element tells the player something. The folder keeps its old name, `bone-classic`.

It is a Halloween bodybuilding contest for COSTUMES, played on two or more SEPARATE phones, and it is built on the kit (`packages/kit`): the five places on stage are kit batons. One link is one contest (`/?c=<id>`, made by the page when the address has none). People on stage wear a costume (the skeleton suit, the mummy wrap, the werewolf suit, the stitched suit) and pose in front of their camera. People in the seats pick a favourite among the five on stage and shout a cheer for it. Three judges react to each call and hold up their marks, and the round ends with the awards: the placing, announced from fifth place up. There are no accounts, no matchmaking and no lobby list.

The roast is at the COSTUME and its wearer's act (bones, wrapping, a wolf's fur, a made creature's seams), never at a person's body, size, weight, eating, race, sex, age or illness. The word "monster" does not appear in the page's wording or in the judge's prompt. Crowd calls at Japanese bodybuilding contests are the inspiration. Praising thinness in a bodybuilding call is an existing comedy routine and is not claimed; say so in one honest line.

## The hall

- **Five places on stage, each a baton of the kit** (`packages/kit`, not edited): exactly one holder per place. When two claims arrive at the same instant, one wins and the other is offered the next free place. A place is held by a lease (10 s) that the athlete's phone renews with a heartbeat while it is open and visible. When the lease runs out, the place goes back to the house. A place nobody holds is filled by a HOUSE ENTRANT, a generated costume, labelled "house" on every screen. A person holds at most one place. The entry number is the place number (1 to 5).
- **Fence.** A place's fence goes up whenever its entrant changes (a person takes the place, leaves it, or the lease runs out). A cheer carries the fence it was aimed at and is refused if the fence is out of date.
- **Two first-person views**, both drawn as layers in one CSS perspective scene (a far layer is smaller and darker, a near layer is larger and blurred):
  - **The view from the stage (the athlete):** overhead back-lights shine into the athlete's eyes from the top edge. The three judges sit at their table in front, facing the athlete. Behind them, rows of seats rise into the dark. The rows hold a crowd with paper fans and phone lights, and the people seated are small costume characters, each in a fixed seat with a name. A seated person whose favourite is the athlete is lit and holds up a fan with the athlete's number. Footlights run along the bottom edge. The athlete's own costume stands in a floor monitor in the corner, and a line-up strip at the athlete's feet shows the five numbers in their current order. Cheers from the seats arrive here: the shout pops out of the seat of the person who shouted, with the name, and the judges' heads turn toward a good one.
  - **The view from the seats (the audience):** the backs of the heads of the row in front, large and dark, with a few fans and phones held up. The three judges' backs at their table. The bright stage far away, with the five entrants in one line (number cards, names, house entrants labelled). Tap a favourite, then press and shout. Each seat has its own microphone and a cool-down of 6 s between cheers, kept by the server.
- **A round** runs on the server's clock. First the number call (`INTRO_MS`, 7 s: "No.1, No.2, step forward.", then "No.3, No.4, No.5, step forward."), when no cheer is taken. Then three scored calls of 15 s each, always in this order: Front double biceps, Back double biceps, and the Posedown (free posing, when the crowd is at its liveliest). The head judge calls each pose in large type on every screen. Athletes hold it and seats cheer. The judges watch both and REACT FIRST (lean, nod, wince, scribble, 1.2 s), then hold up their marks. After each call's marks the line-up moves: the entrant with the highest running total stands in the centre (the numbers never change, only the positions). After the posedown come the awards: the placing is announced from fifth place up, one place at a time, with the winner last, and with the swayed judge's admission. Anyone on stage or seated may press "Start the round" when none is running.
- **The three judges** each have a manner of their own: one scores only symmetry, one is swayed by the crowd and says so, and one has seen everything since 1911.
- **Scores.** A cheer is scored as follows: bite 45, form 15, fit 10 (against the chosen entrant's costume, quirks and the pose now called) and volume 30 (from the loudness number), with moderation and "makes sense as a call". A person's total is exactly the sum of their real pose scores and the cheers they received. A house entrant's total, and the pose score of an athlete without a camera, are STAGED: made for the show, labelled on screen, never stored as a result and never presented as a person's result.

## What each eerie element tells the player

| Element | What it tells the player |
|---|---|
| The head judge's call in large type | Which pose is called now, and which of the three calls it is |
| The number call, in a caption and aloud | The round has started; the entrants are being called by number, and cheers are not open yet |
| Judges leaning toward an entrant | Who is being cheered most in this call |
| Judges react, then hold up marks | The cheering and the pose have been seen; now come the numbers |
| The line-up moving, with the leader in the centre | Who leads after this call (the numbers on the entrants never change) |
| Words popping out of a seat, with the name | Who cheered, and what they said |
| A lit seat with a fan showing the athlete's number | That person's favourite is you |
| Every fan up and the phone lights swaying | The posedown: the time to cheer |
| A costume moving like the athlete | The athlete's camera works and the hall sees them |
| "house" under a costume | Nobody holds this place; it is the game's own costume |
| A place going back to the house | An athlete's phone went quiet |
| Footlights, seated costume characters with names | Who is here |
| The awards, from fifth place up, then the confetti | The placing; the winner is announced last |
| "(not shown)" | A cheer was moderated or was not a call; only you see this |

Everything the look says is also said in text (`aria-live`). With `prefers-reduced-motion` nothing flies, leans or moves, and the same facts come as text. The look is a pop, loud, friendly Halloween party (requirements group 24: purple night sky, pumpkin, lime and hot pink, thick near-black outlines, sticker cards with hard shadows, tilted signs), staged as a first-person scene with depth (group 25). It is all CSS and inline SVG, with one same-origin web font, no emoji and no outside images. The pink-red danger tone is for refusals, "taken", "stale" and "(not shown)" only, always with words. Text contrast is at least 4.5:1. The costumes are content, drawn as chunky cartoon figures with thick outlines; they must not resemble an existing character or the mascot of any product.

## The rest

- **The voice** is used for a cheer only. The browser's speech recognition makes words on the device. On-device processing is required where the browser offers it. Where it does not, the page says plainly that the browser itself may send audio to its maker, and that this site never receives audio. Loudness is measured on the device and sent as one number.
- **The camera** is used for one thing: finding the athlete's joints on the device. Before the camera starts, the page says: "your joints leave this phone as numbers so the hall can see your costume move; no picture ever does". A camera that is refused or missing says so with a costume joke and plain words, and the show goes on (the costume strikes the called pose by itself, and its pose score is staged and labelled). `TAG_CAMERA=off` removes the option.
- **The judge:** Workers AI through a binding (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, temperature 0, JSON output that the server validates and clamps). A deterministic house judge answers when the AI is unavailable or when a contest's daily cap (60) or the free allocation is used up. Nothing may start costing money.
- **Where it runs:** locally (memory) and publicly on Cloudflare Workers with one Durable Object per contest (`apps/edge`). The container (`apps/host`, `Dockerfile`) is a fallback that has never been run in production.
- **Testing without devices:** `/?c=<id>&role=stage&pose=auto&acc=NN` (a simulated athlete) and `/?c=<id>&role=seat&say=<text>&loud=NN&for=<place>` (one typed cheer). Both are marked "simulated" or "typed (test)" in the contest's record and are allowed in any contest. The server cannot prove a voice or a camera: an honest limit.
- **Removed:** the world belt, the hall of fame, "Beat my N", the belt on the pelvis, `WORLD_SEASON`, the single world microphone with its queue, the arena and the world arena, and the tag team on one device (its pose pipeline is reused). Earlier samples that shared the kit (a faceless ghost, a deploy-time baton and an on-call example) have been removed from the repository.
- **Out of scope:** recording, storing or uploading audio; showing, storing or sending video or images; Kiro's character or any mascot; precise location; storing personal information.

When in doubt, keep the kit general. Do not put game needs into the kit; solve them in `payload` or on the app side.
