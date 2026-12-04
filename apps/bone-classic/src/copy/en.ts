/**
 * All the words of the page. English only. The voice is proud and deadpan, and never cruel to people (.kiro/steering/voice.md).
 */
export const en = {
  title: "Bone Classic",
  preface: "In Japan, crowds shout praise at bodybuilders. Tonight's athletes are all dead. Roast them lovingly.",
  skip: "Skip",
  arenaNote: (arena: string) => `Arena “${arena}”. This is not the world arena: its microphone, belt and hall are its own.`,
  beltLine: (name: string, score: number, shout: string | null) => (shout ? `Belt: ${name}, ${score}. “${shout}”` : `Belt: ${name}, ${score}. Nobody has taken it yet.`),
  beltYou: "You hold the belt.",
  challenge: (beat: number, by: string) => `Beat ${beat}. Set by ${by}.`,
  challengeBeaten: (beat: number) => `You beat ${beat}.`,
  challengeTied: (beat: number) => `You tied ${beat}. It has to be higher.`,
  challengeShort: (beat: number, score: number) => `${score} is ${beat - score} short of ${beat}.`,
  pose: (name: string) => `Pose: ${name}`,
  button: {
    take: "Take the mic",
    yourTurn: "Your turn: take the mic",
    measuring: "Listening to the room…",
    done: "Done",
    waiting: (position: number) => `In line: number ${position}`,
    working: "One moment…",
    cheer: "Cheer",
    unavailable: "This browser cannot hear words",
  },
  name: { label: "Your name", placeholder: "Skeleton #…" },
  status: {
    idle: "Press the button, then shout.",
    free: "The microphone is free.",
    held: (who: string, secs: number) => `${who} has the microphone. ${secs} s left.`,
    waiting: (n: number) => (n === 1 ? "1 is waiting for the microphone." : `${n} are waiting for the microphone.`),
    nobodyWaiting: "Nobody is waiting.",
    hush: "Hush. Listening to the room for a second…",
    taking: "Taking the microphone…",
    shoutNow: "Shout now.",
    inLine: (position: number) => `You are number ${position} in line. Press again when it is your turn.`,
    yourTurn: "Your turn. Press the button within 8 seconds.",
    lost: "Someone else has the microphone.",
    sending: "The judge is listening…",
    blocked: "The microphone is blocked. Allow it in the browser to shout.",
    noRecognition: "This browser cannot turn voice into words. Try Chrome or Edge.",
    installing: "Getting the on-device speech pack. Press again in a moment.",
    heard: (text: string) => `Heard: “${text}”`,
    nothingHeard: "Nothing came out as words.",
    refused: (fence: number) => `Refused: the microphone had moved on (fence ${fence} is stale).`,
    error: "Something went wrong. Try again.",
    typedRunning: "Sending a typed shout (test).",
    typedReady: (text: string) => `Typed shout (test) ready: “${text}”. Press the button to send it.`,
  },
  result: {
    total: "Score",
    bite: "Bite",
    form: "Form",
    fit: "Fit",
    volume: "Volume",
    judgeAi: "The AI judge scored it.",
    judgeHouse: "The house judge scored it.",
    notShown: "Not shown.",
    tookBelt: (score: number) => `You took the belt with ${score}.`,
    keptBelt: (belt: number) => `The belt stays at ${belt}.`,
    beat: (score: number) => `Beat my ${score}`,
    summary: (total: number, bite: number, form: number, fit: number, volume: number) => `Score ${total}. Bite ${bite} of 45, form ${form} of 15, fit ${fit} of 10, volume ${volume} of 30.`,
  },
  audience: { here: (n: number) => (n === 1 ? "1 skeleton here" : `${n} skeletons here`), cheers: (n: number) => `Cheers: ${n}` },
  record: { title: "The baton’s record", empty: "Nothing has happened yet.", note: "The kit’s operations on the microphone and the belt, newest first." },
  hall: { title: "Hall of fame", empty: "No past champions yet." },
  notice: {
    local: "Your voice is turned into words on this device. This site never receives audio: only the words and one loudness number.",
    cloud: "Your browser itself may send your audio to its maker to recognise the words. This site never receives audio: only the words and one loudness number.",
    unknown: "Your browser turns your voice into words. Some browsers send the audio to their maker to do that; this site never receives audio, only the words and one loudness number.",
  },
  footer: "Built with Kiro on One Baton Kit.",
  howto: {
    steps: ["Take the mic", "Shout a roast (5 s)", "Beat the belt"],
    step: (n: number, text: string) => `${n} ${text}`,
    /** Three example calls per kind, each about that kind's OWN flaw (requirements 22.1). A call that fits a skeleton scores badly on a wolf. */
    examples: {
      skeleton: ["Abs? That's a xylophone!", "I can see through your back!", "Zero percent body fat... zero percent body!"],
      mummy: ["Unwrap one arm, we still can't see a bicep!", "Four thousand years of cardio, all of it linen!", "Nice wrapping! Your biceps are a bandage!"],
      werewolf: ["Nice fur! The razor gave up!", "Full moon pump! The coat hides every vein!", "Those claws are the only thing getting shorter!"],
      monster: ["Two arms, two sizes, zero refunds!", "Nice seams! The left arm is a loan!", "Bolts tight, arms uneven, calves on backorder!"],
    } as Record<string, string[]>,
    /** The examples of the kind on stage; a kind this table does not know gets the skeleton's. */
    examplesFor: (kind?: string): string[] => kind !== undefined && Object.hasOwn(en.howto.examples, kind) ? en.howto.examples[kind]! : en.howto.examples.skeleton!,
    quote: (text: string) => `“${text}”`,
  },
  plate: {
    shouting: (name: string) => `${name} is shouting`,
    timeUp: "Time is up. The plate goes dark.",
    beltMoved: (from: string, to: string, score: number) => `The belt moved from ${from} to ${to}, with ${score}.`,
    kept: (score: number) => `The belt did not move. The skeleton points at ${score}, the number to beat.`,
    turned: "The skeleton turns its back.",
    /** The same two lines for any kind: `noun` is "skeleton", "mummy", "werewolf" or "monster" (requirements 21.13). */
    keptOf: (noun: string, score: number) => `The belt did not move. The ${noun} points at ${score}, the number to beat.`,
    turnedOf: (noun: string) => `The ${noun} turns its back.`,
  },
  sound: { on: "Sound on", off: "Sound off", label: "Sound" },
  /** The contestants (requirements 19). The names, lines and quirks themselves are in copy/cast.ts. */
  entry: {
    line: (n: number) => `Entry number ${n}…`,
    say: (n: number, name: string) => `Entry number ${n}. ${name}.`,
    announce: (n: number, name: string, death: string) => `Entry number ${n}, ${name}. ${death}`,
  },
  card: {
    no: (n: number) => `No. ${n}`,
  },
  /** The text alternative of the skeleton: the pose, the contestant, what to see, what it gets wrong, and what the plate does. */
  alt: {
    /** `noun` names the kind: "skeleton" (the default), "mummy", "werewolf" or "monster". */
    pose: (pose: string, noun = "skeleton") => `The ${noun} strikes the pose: ${pose}.`,
    contestant: (n: number, name: string, death: string) => `Entry number ${n}, ${name}. ${death}`,
    quirks: (list: string[]) => `To be seen: ${list.join("; ")}.`,
    side: "Seen side-on, a skeleton is nearly one line. That is the joke.",
    prop: (plain: string) => `It has ${plain}.`,
    smug: (line: string) => `It says: “${line}”`,
    still: "With reduced motion, the moving parts stand still.",
  },
  /** After the first shout the three steps fade to this one line. */
  howtoLine: "Take the mic, shout a roast, beat the belt.",
  mischief: {
    nudge: "Press the button below.",
    listen: "Louder. The skeleton is listening.",
    listenOf: (noun: string) => `Louder. The ${noun} is listening.`,
    counting: (n: number) => (n === 1 ? "1 is waiting. The skeleton counts on its finger bones." : `${n} are waiting. The skeleton counts on its finger bones.`),
  },
  /**
   * Every error state: ONE deadpan joke, on the skeleton and never on the player, then in plain words what happened and what to do.
   * The joke never replaces the instruction (voice.md).
   */
  trouble: {
    busy: { joke: "Patience. I have been waiting 200 years.", plain: "Someone else has the microphone. Wait for your turn, then press the button again." },
    quiet: { joke: "Was that a shout? My ribs did not even hum.", plain: "Your voice was too quiet to earn volume points. Stand closer and shout louder." },
    nothingHeard: { joke: "That was wind. I know wind: it goes straight through me.", plain: "Nothing came out as words, so the score is 0. Speak clearly and try again." },
    late: { joke: "The plate went dark. So did your moment.", plain: (fence: number) => `Refused: the microphone had moved on (fence ${fence} is stale). Press the button again. The microphone is yours for 5 seconds.` },
    moderated: { joke: "I have no stomach for that. Literally.", plain: "Not shown. The shout broke the word list and scored 0. Try another roast." },
    micDenied: { joke: "No microphone, no roast. I will stand here looking magnificent.", plain: "The microphone is blocked. Allow it in the browser, then press the button again." },
    noRecognition: { joke: "This browser cannot hear you. I cannot either: no ears.", plain: "This browser cannot turn voice into words. Try Chrome or Edge." },
    judgeResting: { joke: "The judge stepped out. The house rules will do; they have no heart either.", plain: "The AI judge did not answer, so the house judge scored it. The score counts." },
    network: { joke: "The line went dead. Fitting.", plain: "The page could not reach the server. Check your connection and try again." },
    /** A shout that is not an intelligible call (requirements 20.4): the score is shown, the belt stays, nothing is written to the hall or the record. */
    notACall: { joke: "I listened with the ears I do not have. That was not a call.", plain: "It did not make sense as a call, so the belt stays and the shout is not entered. Your score is shown above. Try again." },
  },
  /**
   * The error jokes that say something about the body of the contestant on stage, for the other kinds (requirements 21.13).
   * The skeleton's are in `trouble` above. A kind or a key that is missing here uses the skeleton's line. The instruction
   * that follows each joke is the same for every kind.
   */
  kindJokes: {
    mummy: {
      quiet: "Was that a shout? I heard nothing through the wrapping.",
      nothingHeard: "That was sand. I know sand: it gets in everywhere.",
      moderated: "I have no stomach for that. It is in a jar.",
      noRecognition: "This browser cannot hear you. Neither can I: too much linen.",
      judgeResting: "The judge stepped out. The house rules will do; they keep well.",
      notACall: "I listened through the wrapping. That was not a call.",
    },
    werewolf: {
      quiet: "Was that a shout? My ears did not even twitch.",
      nothingHeard: "That was wind. I know wind: it ruffles my fur.",
      moderated: "That one stays in the kennel.",
      noRecognition: "This browser cannot hear you. I can, but I only howl.",
      judgeResting: "The judge stepped out. The house rules will do; they do not shed.",
      notACall: "I pricked up my ears. That was not a call.",
    },
    monster: {
      quiet: "Was that a shout? My bolts did not even hum.",
      nothingHeard: "That was wind. It whistled through a seam.",
      moderated: "I have no stomach for that. It was borrowed.",
      noRecognition: "This browser cannot hear you. I wired my ears backwards.",
      judgeResting: "The judge stepped out. The house rules will do; they come with a warranty.",
      notACall: "I listened with borrowed ears. That was not a call.",
    },
  } as Record<string, Record<string, string>>,
  day: (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC",
} as const;

export type Copy = typeof en;
