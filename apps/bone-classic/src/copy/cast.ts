/**
 * The words of the contestants (requirements 19). Data only; the logic is in shared/contestant.ts.
 * The skeleton is smug, deadpan and wrong about itself. Jokes are on bones and props only (voice.md).
 * Every string here passes the fixed word list (test/contestant.pbt.test.ts and test/copy.test.ts check it).
 * The names are made from invented parts; a coincidence with a real person cannot be ruled out, only avoided on purpose.
 * The quirks have no caption on the plate (requirements 19.30): `plain` is for the judge and the text alternative only.
 */
export const cast = {
  titles: ["Sir", "Dame", "Lord", "Lady", "Baron", "Count", "Doctor", "Captain", "Major", "Professor"],
  /** "Sir <nick> of <place>" */
  nicks: ["Rattle", "Clatter", "Gristle", "Marrow", "Knuckle", "Creak", "Chalk", "Brittle", "Hinge", "Dusty", "Splinter", "Rickety", "Thud", "Jangle"],
  places: ["Leeds", "Hull", "Bath", "Dover", "Crewe", "Wigan", "Ely", "Rhyl", "Derby", "Truro", "Wells", "Ripon", "Perth", "Stoke", "Lancaster", "Norwich", "Exeter", "Cardiff", "Carlisle"],
  given: ["Brenda", "Gordon", "Maureen", "Clive", "Doreen", "Trevor", "Edith", "Norman", "Phyllis", "Barry", "Gladys", "Cedric", "Mavis", "Percy", "Winifred", "Hector"],
  /** "<given> 'The <bone>' <surname>" */
  bones: ["Clavicle", "Sternum", "Tibia", "Humerus", "Patella", "Femur", "Phalanx", "Scapula", "Mandible", "Cranium"],
  surnames: ["Hollowell", "Marrowby", "Knucklebury", "Rattlesford", "Gristlewick", "Calcott", "Pelvington", "Thistlebone", "Ribbleton", "Crumbley", "Bleachwell", "Dustwick", "Chalkley", "Boneham"],
  /** One line of how they died or who they were. Absurd, never real harm, never a real person. */
  deaths: [
    "Died 1887 waiting for a bus. Still waiting.",
    "Lost a staring contest in 1923. Still staring.",
    "Took up posing in 1904. Never stopped.",
    "Won the regional hide and seek in 1951. Never found.",
    "Fell out of an argument in 1911. Landed badly.",
    "Rented a body for 70 years. Returned it early.",
    "Went out for milk in 1932. Came back like this.",
    "Was a mime. Nobody noticed the difference.",
    "Died at a surprise party. Was surprised.",
    "Taught geometry for 40 years. Is now mostly angles.",
    "Lost an argument with a revolving door in 1948.",
    "Spent a lifetime in a library. Overdue since 1876.",
    "Held the county record for standing still. Still holds it.",
    "Rehearsed for a funeral so hard it happened.",
    "Retired lighthouse keeper. Still keeps the light off.",
    "Won a bet with the tide in 1899. The tide disputes it.",
    "Was told to break a leg in 1934. Complied.",
    "Played a corpse in a school play. Stayed in role.",
    "Died 1902 of a draught. The draught is fine.",
    "Champion of nothing in 1957. Defends the title yearly.",
    "Waited for the kettle in 1899. The kettle won.",
    "Bell ringer. Still hears the bells. Nobody else does.",
    "Sundial repairman. Died at a quarter to dusk.",
    "Entered the marathon in 1921. Is still on lap two.",
    "Told a long joke in 1888. Nobody has finished listening.",
    "Practised the limbo for decades. Went under.",
  ],
  /** The skeleton's smug line, at least three per pose. Under side poses it knows it. */
  smug: {
    "front-double-biceps": ["Feel the gains.", "Look at this peak.", "Two guns, fully loaded.", "Go on. Squeeze the biceps."],
    "front-lat-spread": ["Wingspan, sir. Wingspan.", "Wide as a door frame.", "Mind the cape.", "I need a bigger doorway."],
    "side-chest": ["Check the side view.", "I am still here.", "Side-on, obviously. Chest like a barrel.", "You cannot see my depth. Nor can I."],
    "back-double-biceps": ["Admire the rear.", "Spine like a steel cable.", "Back there, that is all me.", "Every vertebra earned."],
    "back-lat-spread": ["Wings out.", "Nothing to see here but greatness.", "A back like a bridge.", "Take a photo. It will be a good one."],
    "side-triceps": ["Check the side view.", "I am still here.", "Side-on, I am pure triceps.", "Do not blink. You will lose me."],
    "abs-and-thighs": ["Abs of steel.", "Count the rows.", "Thighs like pillars.", "Not one crunch skipped."],
    "most-muscular": ["Maximum mass.", "Nothing but muscle, sir.", "Bulk, as far as the eye can see.", "I am enormous. Check again."],
  } as Record<string, string[]>,
  /** What the skeleton gets wrong about a pose (drawn on the plate; said in the text alternative). */
  misread: {
    "abs-and-thighs": "It presents its spine as abs.",
    "most-muscular": "It strains until a rib pops out, then tucks it back.",
    "front-double-biceps": "It points proudly at its biceps. There is nothing there.",
  } as Record<string, string>,
  /** The sad props, in words (for the text alternative). */
  props: {
    shaker: { plain: "a protein shaker at its jaw, and the contents pour straight out through the ribcage", still: "The pouring is not animated." },
    towel: { plain: "a towel hanging on one rib", still: "The towel does not sway." },
    oil: { plain: "oil that drips from its elbow to the floor", still: "The drips are not animated." },
  } as Record<string, { plain: string; still: string }>,
  /**
   * Quirks. `plain`: for the judge and the text alternative. `words`: what a shout may say to pick it up (the house judge matches
   * them as whole words, lower case).
   */
  quirks: {
    "extra-rib": { plain: "one rib too many", words: ["extra rib", "spare rib", "one rib too many", "eleventh rib", "11th rib", "too many ribs", "rib count"] },
    "dog-femur": { plain: "one thigh bone is a dog bone, short and chewed", words: ["dog bone", "dog", "puppy", "fetch", "chewed", "chew toy", "woof"] },
    "taped-skull": { plain: "a cracked skull mended with sticky tape", words: ["tape", "taped", "sticky tape", "duct tape", "crack", "cracked", "patched", "glued"] },
    "gold-tooth": { plain: "a gold front tooth", words: ["gold tooth", "gold", "golden", "tooth", "teeth", "glint", "glints", "bling"] },
    "tan-line": { plain: "a tan line on the thighs where shorts used to be", words: ["tan line", "tan", "tanned", "shorts", "sunbathing", "holiday", "beach", "bronzed"] },
    "baggy-trunks": { plain: "baggy posing trunks sliding off the pelvis", words: ["trunks", "pants", "falling down", "sliding", "slipping", "baggy", "trousers"] },
    "tiny-wig": { plain: "a wig that is too small", words: ["wig", "hair", "toupee", "hairpiece", "hat", "fringe", "haircut", "scalp"] },
    pacemaker: { plain: "a pacemaker in the chest", words: ["pacemaker", "heart", "battery", "wire", "wires", "ticker", "circuit"] },
    spoon: { plain: "a spoon in the ribcage", words: ["spoon", "cutlery", "soup", "ladle", "stirring", "teaspoon"] },
    "missing-finger": { plain: "a missing finger bone", words: ["finger", "fingers", "four fingers", "digit", "thumb", "missing finger"] },
    "bow-tie": { plain: "a bow tie on the neck bones", words: ["bow tie", "bowtie", "tie", "dapper", "formal", "gentleman", "black tie"] },
    "peg-leg": { plain: "a peg leg", words: ["peg leg", "peg", "pirate", "wooden leg", "wooden", "timber", "splinter"] },
    medal: { plain: "a medal wedged between two ribs", words: ["medal", "gold medal", "ribbon", "trophy", "award", "prize", "wedged"] },
    "uneven-arms": { plain: "one arm longer than the other", words: ["long arm", "longer arm", "one arm", "uneven", "lopsided", "mismatched", "wonky arm", "odd arms", "different lengths"] },
    "birds-nest": { plain: "a bird's nest in the ribcage", words: ["nest", "bird", "birds", "egg", "eggs", "robin", "sparrow", "feathers", "chirp"] },
    monocle: { plain: "a monocle on one eye socket", words: ["monocle", "eyeglass", "glasses", "lens", "posh", "fancy eye"] },
  } as Record<string, { plain: string; words: string[] }>,
} as const;
