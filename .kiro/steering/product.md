---
inclusion: always
---
# Product

One work: **Costume Contest** (`apps/bone-classic`, spec group 23 "The hall"), entered in the hackathon's **Costume Contest** category ("show us a haunting user interface that's polished and unforgettable; spooky design elements that enhance your app's function"). The eerie look must therefore do work for the game: every haunting element tells the player something. The folder keeps its old name, `bone-classic`.

It is a Halloween bodybuilding contest for COSTUMES, played on two or more SEPARATE phones, and it is built on the kit (`packages/kit`): the five places on stage are kit batons. One link is one contest (`/?c=<id>`, made by the page when the address has none). People on stage wear a costume (the skeleton suit, the mummy wrap, the werewolf suit, the stitched suit) and pose in front of their camera. People in the seats pick a favourite among the five on stage and shout a cheer for it. Three judges react and then score, and the round ends with a placing. There are no accounts, no matchmaking and no lobby list.

The roast is at the COSTUME and its wearer's act (bones, wrapping, a wolf's fur, a made creature's seams), never at a person's body, size, weight, eating, race, sex, age or illness. The word "monster" does not appear in the page's wording or in the judge's prompt. Crowd calls at Japanese bodybuilding contests are the inspiration. Praising thinness in a bodybuilding call is an existing comedy routine and is not claimed; say so in one honest line.

## The hall

- **Five places on stage, each a baton of the kit** (`packages/kit`, not edited): exactly one holder per place. When two claims arrive at the same instant, one wins and the other is offered the next free place. A place is held by a lease (10 s) that the athlete's phone renews with a heartbeat while it is open and visible; when the lease runs out, the place goes back to the house. A place nobody holds is filled by a HOUSE ENTRANT, a generated costume, labelled "house" on every screen. A person holds at most one place. The entry number is the place number (1 to 5).
- **Fence.** A place's fence goes up whenever its entrant changes (a person takes the place, leaves it, or the lease runs out). A cheer carries the fence it was aimed at and is refused if the fence is out of date.
- **The athlete's view (the view from the stage):** the judges' table in front with three judges, and behind it the rows of seats, with one small skull-masked head and a name per person seated. Footlights run along the bottom edge, and the athlete's own costume is in a stage monitor at the side. Cheers from the seats arrive here: the words fly up from the seat of the person who shouted, with the name, and the judges' heads turn toward a good one.
- **The audience's view (the view from the seats):** the stage with the five in a row (number cards, names, house entrants labelled) and the judges' backs at their table below. Tap a favourite, then press and shout. Each seat has its own microphone and a cool-down of 6 s between cheers, kept by the server.
- **A round** is three pose calls of 15 s on the server's clock (about 45 s, after a short number call). The head judge calls the pose in large type on every screen. Athletes hold it and seats cheer. The judges watch both and REACT FIRST (lean, nod, wince, scribble, 1.2 s), then hold up their marks. At the end the three judges announce the placing, with the swayed judge's admission. Anyone on stage or seated may press "Start the round" when none is running.
- **The three judges** each have a manner of their own: one scores only symmetry, one is swayed by the crowd and says so, and one has seen everything since 1911.
- **Scores.** A cheer is scored as follows: bite 45, form 15, fit 10 (against the chosen entrant's costume, quirks and the pose now called) and volume 30 (from the loudness number), with moderation and "makes sense as a call". A person's total is exactly the sum of their real pose scores and the cheers they received. A house entrant's total, and the pose score of an athlete without a camera, are STAGED: made for the show, labelled on screen, never stored as a result and never presented as a person's result.

## What each eerie element tells the player

| Element | What it tells the player |
|---|---|
| The head judge's call in large type | Which pose is called now, and which of the three calls it is |
| Judges leaning toward an entrant | Who is being cheered most in this call |
| Judges react, then hold up marks | The cheering and the pose have been seen; now come the numbers |
| Words flying up from a seat, with the name | Who cheered, and what they said |
| A costume moving like the athlete | The athlete's camera works and the hall sees them |
| "house" under a costume | Nobody holds this place; it is the game's own costume |
| A place going back to the house | An athlete's phone went quiet |
| Footlights, skull heads in the rows | Who is here |
| "(not shown)" | A cheer was moderated or was not a call; only you see this |

Everything the look says is also said in text (`aria-live`). With `prefers-reduced-motion` nothing flies or leans, and the same facts come as text. The look is a pop, loud, friendly Halloween party (requirements group 24: purple night sky, pumpkin, lime and hot pink, thick near-black outlines, sticker cards with hard shadows, tilted signs; all CSS and inline SVG, one same-origin web font, no emoji, no outside images). The pink-red danger tone is for refusals, "taken", "stale" and "(not shown)" only, always with words. Text contrast is at least 4.5:1. The skeleton and the other costumes are content, drawn from strokes; they must not resemble an existing character or the mascot of any product.

## The rest

- **The voice** is used for a cheer only. The browser's speech recognition makes words on the device (on-device processing is required where the browser offers it; where it does not, the page says plainly that the browser itself may send audio to its maker, and that this site never receives audio). Loudness is measured on the device and sent as one number.
- **The camera** is used for one thing: finding the athlete's joints on the device. Before the camera starts, the page says: "your joints leave this phone as numbers so the hall can see your costume move; no picture ever does". A camera that is refused or missing says so with a costume joke and plain words, and the show goes on (the costume strikes the called pose by itself, and its pose score is staged and labelled). `TAG_CAMERA=off` removes the option.
- **The judge:** Workers AI through a binding (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, temperature 0, JSON output that the server validates and clamps). A deterministic house judge answers when the AI is unavailable or when a contest's daily cap (60) or the free allocation is used up. Nothing may start costing money.
- **Where it runs:** locally (memory) and publicly on Cloudflare Workers with one Durable Object per contest (`apps/edge`). The container (`apps/host`, `Dockerfile`) is a fallback that has never been run in production.
- **Testing without devices:** `/?c=<id>&role=stage&pose=auto&acc=NN` (a simulated athlete) and `/?c=<id>&role=seat&say=<text>&loud=NN&for=<place>` (one typed cheer). Both are marked "simulated" or "typed (test)" in the contest's record and are allowed in any contest. The server cannot prove a voice or a camera: an honest limit.
- **Removed:** the world belt, the hall of fame, "Beat my N", the belt on the pelvis, `WORLD_SEASON`, the single world microphone with its queue, the arena and the world arena, and the tag team on one device (its pose pipeline is reused). Earlier samples that shared the kit (a faceless ghost, a deploy-time baton and an on-call example) have been removed from the repository.
- **Out of scope:** recording, storing or uploading audio; showing, storing or sending video or images; Kiro's character or any mascot; precise location; storing personal information.

When in doubt, keep the kit general. Do not put game needs into the kit; solve them in `payload` or on the app side.
