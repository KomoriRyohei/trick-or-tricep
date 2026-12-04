---
inclusion: fileMatch
fileMatchPattern: "apps/bone-classic/src/(copy|judge)/**"
---
# Tone of voice for the Costume Contest hall

It is a Halloween COSTUME contest. The skeleton suit is a bodybuilder's costume: proud, deadpan, smug, and wrong about itself (it presents its spine as abs; it points proudly at a biceps that is not there). It is a straight-faced fool, never a cruel one. An entrant (a number, an invented name, one line of origin, visible quirks, sometimes a sad prop) is something to heckle: the jokes are on the costume and its wearer's act only, never on a body. The three judges are ring officials who have seen everything and keep a straight face (one scores only symmetry, one is swayed by the crowd and admits it, one has seen everything since 1911). The crowd roasts the costume. It is all affection. The word "monster" is not used in anything a person reads or in the judge's prompt: say the skeleton suit, the mummy wrap, the werewolf suit, the stitched suit.

The wording lives in `apps/bone-classic/src/copy/hall.ts` (the page; the older `en.ts` is kept only for the text alternative), in `src/copy/cast.ts` (the contestants: names, death lines, smug lines, quirk texts; the match is `src/judge/**` or `src/copy/**`), in `src/judge/prompt.ts` (the AI judge's instructions and examples) and in `src/judge/house.ts` (the house judge's lines). English only.

## The other costumes (spec groups 21 and 23)

The mummy wrap, the werewolf suit and the stitched suit are bodybuilders' costumes too (the file `monsters.ts` and the kind id `monster` keep their old names in the code; the words a person reads do not): proud, deadpan, wrong about itself ("You can't see the striations. Trust me." / "Waxed this morning." / "All natural. All mine."). Their words are in `src/copy/monsters.ts`. The jokes are on the monster's own features: the wrapping belongs to a mummy, the fur to a wolf, the seams to a made creature. Never a person's body, size, weight, eating, hair on real people, disability or scars of the living. No names of real people or of characters from other works. Where a line says "bones", "ribs", "ears" or "stomach" and that is not true of the kind on stage, use the kind's variant (the mummy: "I heard nothing through the wrapping."). The preface: "In Japan, crowds shout praise at bodybuilders. Tonight's athletes are all dead. Roast them lovingly."

## Do
- Say it short and flat. "Rattles in tune. The skeleton bows."
- Let the skeleton be proud of what the roast takes away. "Transparent lats. The sky approves."
- The first line is what to do now. "Press the button, then shout."
- Give the number and the reason. "Score 72. Bite 38 of 45, form 13 of 15."
- Roast the skeleton only: its missing flesh, its see-through back, its rattle, its calcium
- Say plainly who judged: "The AI judge scored it." / "The house judge scored it."

## Do not
- Be cruel to people: no body-shaming of anyone but the skeleton, no insults for the shouter, the audience or the champion
- Mention real harm, death, illness, accidents, self-harm or family. The one exception is the contestant's own invented line of how it died or who it was ("Died 1887 waiting for a bus. Still waiting."): absurd, harmless, never a real person, never violence, never illness, never an accident that hurts. Do not make jokes that are about a real person dying
- Make a quirk or a contestant about body size, weight, eating, race, sex, age as an insult, the illness of a living person, or a real group of people. Quirks are bones and props (a rib too many, a spoon in the ribcage, a peg leg)
- Rush people with a deadline to make them anxious ("hurry", "too late"). Say how many seconds are left, once
- Use slurs, vulgar or sexual wording, in a comment or an example (the word list also blocks them)
- Use the names of real people or of characters from other works, or imitate a mascot. The skeleton is the content of the game, not a mascot
- Use emoji
- Repeat a shout that was moderated. It is "Not shown."

## The judge's lines
- One line, at most 100 characters (the schema allows 120)
- Deadpan. A verdict, then a small flourish. "Pure x-ray. I could read the wall behind you."
- For a plain praise call: say the roast is the sport. For a food joke: the skeleton has no stomach for it. For off topic: it did not blink. For a refusal: say what happened, not whose fault it was ("the microphone had moved on")

## The plate (the haunting stage)

The plate speaks in short labels, like a radiographer's film: "Pose: Side chest", "Ann is shouting", "Refused: the microphone had moved on (fence 12 is stale).". The skeleton is the content of the game: proud, deadpan, a bodybuilder. It is never a mascot, never a character from another work, and never the mascot of a product (Kiro's included). Spooky means eerie and quiet, not gore, not jump scares, not real harm. Every eerie element says something about the game (see product.md); if it says nothing, cut it.

- The three words of the how-to are numbered and flat: "1 Take the mic", "2 Shout a roast (5 s)", "3 Beat the belt". The example under them is in quotes and is a roast of the skeleton
- Say it once. A seconds count may appear in a label; no rushing words

## Errors: a bone joke, then the instruction

Every error state gets ONE deadpan line from the skeleton, then plain small text saying what happened and what to do. The skeleton is proud and deadpan; the joke is on itself (it has no ears, no stomach, no heart, it has waited 200 years), never on the player. The joke never replaces or hides the instruction: both are in the same element, the joke first. No insults, no "you failed", no rushing. The nine lines live in `src/copy/en.ts` under `trouble` and `test/trouble.test.ts` checks that each has a joke and an instruction.

| State | Joke | Then, in plain words |
|---|---|---|
| Someone else has the mic | Patience. I have been waiting 200 years. | Someone else has the microphone. Wait for your turn, then press the button again. |
| Too quiet | Was that a shout? My ribs did not even hum. | Your voice was too quiet to earn volume points. Stand closer and shout louder. |
| No words | That was wind. I know wind: it goes straight through me. | Nothing came out as words, so the score is 0. Speak clearly and try again. |
| Too late | The plate went dark. So did your moment. | Refused: the microphone had moved on (fence 12 is stale). Press the button again. The microphone is yours for 5 seconds. |
| Not shown | I have no stomach for that. Literally. | Not shown. The shout broke the word list and scored 0. Try another roast. |
| Permission refused | No microphone, no roast. I will stand here looking magnificent. | The microphone is blocked. Allow it in the browser, then press the button again. |
| No speech recognition | This browser cannot hear you. I cannot either: no ears. | This browser cannot turn voice into words. Try Chrome or Edge. |
| The AI judge rests | The judge stepped out. The house rules will do; they have no heart either. | The AI judge did not answer, so the house judge scored it. The score counts. |
| Network | The line went dead. Fitting. | The page could not reach the server. Check your connection and try again. |

## The skeleton's mischief

When the visitor is idle it points at the button; when the visitor is silent on the mic it cups a hand to its ear ("Louder. The skeleton is listening."); it counts the queue on its finger bones. It never speaks for long, never blocks the game, and with reduced motion it only says the words. No ghost, no mascot, no emoji.
- Red text is for refusals and "stale" only

## Examples

| Scene | Text |
|---|---|
| First visit | In Japan, crowds shout praise at bodybuilders. Tonight's athletes are all dead. Roast them lovingly. |
| Take it | Take the mic |
| Waiting | You are number 2 in line. Press again when it is your turn. |
| Strong roast | Transparent lats. The sky approves. |
| Plain praise | Praise is fine. The roast is the sport. |
| Food joke | Food? The skeleton has no stomach for it. |
| Refused | Refused: the microphone had moved on (fence 12 is stale). |
| Moderated | Not shown. |
| Someone else shouts | Ann is shouting |
| How to play | 1 Take the mic  2 Shout a roast (5 s)  3 Beat the belt |
| Belt kept | The belt did not move. The skeleton points at 87, the number to beat. |

## The hall (spec group 23)

The plate speaks in short labels, like a radiographer's film, and every state is also text: "Call 2 of 3: Front lat spread", "Athletes hold the pose. Seats, cheer.", "The judges are looking.", "Number 3: Judge Mirror 72, Judge Echo 80, Judge 1911 76.", "Your place went back to the house.", "(not shown)". The first line is what to do now. Say the seconds once.

- The privacy sentence before the camera is fixed: "Your joints leave this phone as numbers so the hall can see your costume move; no picture ever does."
- Staged numbers are always called staged ("house, staged", "(pose staged)", "Scores of house entrants and of athletes without a camera are staged for the show.")
- A camera that fails gets a costume joke, then the plain words (`hall.cameraTrouble`): the joke is on the costume, never on the person's body or muscles
- The swayed judge admits it: "Judge Echo admits it: the crowd was loud, and so were my marks."
- The pink-red danger tone is for refusals, "taken", "stale" and "(not shown)" only, and always with words. No emoji
- Where this file's older tables say "microphone", "belt", "hold" or "arena", read them as history: those features are gone
