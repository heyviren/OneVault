export interface GeneratorOptions {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
}

export const DEFAULT_GENERATOR: GeneratorOptions = {
  length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true,
};

const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>?/~',
};
const AMBIGUOUS = /[Il1O0o]/g;

/** Uniform random integer in [0, max) using rejection sampling (no modulo bias). */
export function randomInt(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % max;
}

export function generatePassword(o: GeneratorOptions): string {
  const groups = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => o[k])
    .map((k) => (o.avoidAmbiguous ? SETS[k].replace(AMBIGUOUS, '') : SETS[k]));
  if (groups.length === 0) return '';
  const all = groups.join('');
  const length = Math.max(o.length, groups.length);
  // Guarantee at least one char from each chosen group, then fill and shuffle.
  const chars = groups.map((g) => g[randomInt(g.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

// 256 short, distinct words: 8 bits of entropy each.
const WORDS = (
  'acid acorn actor agent alarm album alley amber anchor angle ankle apple apron arch arena armor arrow atlas attic audio ' +
  'badge bagel baker bamboo banjo barn basil basin beach beard beaver bell bench berry bison blade blanket bloom board boat ' +
  'bolt bonus book boot bottle bowl brain branch bread brick bridge broom brush bubble bucket cabin cable cactus camel candle ' +
  'canoe canyon carbon cargo carpet carrot castle cedar cello chalk cherry chess circle citrus clay cliff clock cloud clover ' +
  'cobra cocoa comet compass copper coral cotton cradle crane crayon creek cricket crown crystal cube curtain daisy dance desert ' +
  'diamond dolphin donkey dragon drum eagle earth echo elbow ember engine falcon feather fern fiddle flame flute forest fossil ' +
  'fox galaxy garden garlic ginger glacier globe goat grape gravel guitar hammer harbor hazel helmet heron honey horizon ice ' +
  'igloo island ivory jacket jaguar jelly jungle kettle kiwi koala ladder lagoon lantern laser lemon lentil library lily lizard ' +
  'lobster lotus magnet mango maple marble meadow melon meteor mirror monkey mountain muffin museum nectar needle nickel ' +
  'nutmeg oasis ocean olive onion orange orbit orchid otter oyster paddle palace panda paper parrot peach pearl pebble pencil ' +
  'pepper piano pigeon pillow pilot planet plum pocket poem pony poppy potato prism pumpkin puzzle quartz rabbit radar radio ' +
  'raven ribbon river robin rocket saddle salmon sandal satin shadow shell silver sketch spider sponge spruce squid stone ' +
  'summit sunset tiger timber tulip turtle umbrella valley velvet violin walnut whale willow window yogurt zebra zipper ' +
  'anvil bishop cobalt dagger falafel gazelle hornet kayak lava mustard noodle'
).split(' ');

/** Random words joined by hyphens, e.g. "Otter-comet-basil-lantern-7". Easier to type and remember. */
export function generatePassphrase(words: number): string {
  const picked = Array.from({ length: words }, () => WORDS[randomInt(WORDS.length)]);
  picked[0] = picked[0][0].toUpperCase() + picked[0].slice(1);
  return `${picked.join('-')}-${randomInt(10)}`;
}

export const generateUsername = () => `${WORDS[randomInt(WORDS.length)]}${WORDS[randomInt(WORDS.length)]}${randomInt(9000) + 1000}`;

/** "me@mail.com" becomes "me+k3x9ab2q@mail.com", which most providers deliver to the same inbox. */
export function generateEmailAlias(email: string): string {
  const at = email.lastIndexOf('@');
  const tag = generatePassword({ length: 8, lower: true, upper: false, digits: true, symbols: false, avoidAmbiguous: true });
  return `${email.slice(0, at).split('+')[0]}+${tag}${email.slice(at)}`;
}

/** True entropy: an attacker is assumed to know the word list. */
export const passphraseBits = (words: number) => Math.floor(words * Math.log2(WORDS.length) + Math.log2(10));

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  bits: number;
}

/** Rough entropy estimate based on character pool and length, penalising repetition. */
export function estimateStrength(pw: string): Strength {
  if (!pw) return { score: 0, label: 'Empty', bits: 0 };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 32;
  const unique = new Set(pw).size;
  const effectiveLen = Math.min(pw.length, unique * 2);
  const bits = Math.round(effectiveLen * Math.log2(pool || 1));
  return strengthFromBits(bits);
}

export function strengthFromBits(bits: number): Strength {
  const score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  const label = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][score];
  return { score: score as Strength['score'], label, bits };
}
