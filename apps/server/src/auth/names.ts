import {randomInt} from 'node:crypto';

/*
 * Word lists for generated wallet names, such as "Amber Falcon". Neutral
 * words from nature and colour, chosen so that no pairing reads as awkward or
 * offensive. A name tells the user's wallets apart in their passkey manager;
 * it is not an identifier, so repeats are harmless.
 */
export const ADJECTIVES = [
  'Amber', 'Azure', 'Bright', 'Breezy', 'Calm', 'Clear', 'Cobalt', 'Copper', 'Coral', 'Cosmic', 'Crisp', 'Emerald',
  'Frosty', 'Gentle', 'Golden', 'Hazel', 'Indigo', 'Ivory', 'Jade', 'Lively', 'Lucky', 'Lunar', 'Mellow', 'Merry',
  'Misty', 'Nimble', 'Noble', 'Olive', 'Polar', 'Quiet', 'Rosy', 'Sage', 'Scarlet', 'Serene', 'Silver', 'Snowy',
  'Solar', 'Steady', 'Stellar', 'Sunny', 'Swift', 'Teal', 'Tidal', 'Velvet', 'Vivid', 'Warm', 'Windy', 'Woven'
] as const;

export const NOUNS = [
  'Anchor', 'Aspen', 'Beacon', 'Birch', 'Breeze', 'Brook', 'Canyon', 'Cedar', 'Clover', 'Comet', 'Compass', 'Cove',
  'Dune', 'Ember', 'Falcon', 'Fern', 'Finch', 'Fox', 'Glacier', 'Grove', 'Harbor', 'Heron', 'Island', 'Kite',
  'Lagoon', 'Lake', 'Lantern', 'Lotus', 'Lynx', 'Maple', 'Meadow', 'Nova', 'Orbit', 'Orchid', 'Otter', 'Pebble',
  'Pine', 'Planet', 'Prairie', 'Quartz', 'Reef', 'Ridge', 'River', 'Robin', 'Sparrow', 'Summit', 'Valley', 'Willow'
] as const;

/** A friendly name for a new wallet. `pick(n)` returns a whole number below n; tests pass their own. */
export function generateWalletName(pick: (n: number) => number = randomInt): string {
  return `${ADJECTIVES[pick(ADJECTIVES.length)]} ${NOUNS[pick(NOUNS.length)]}`;
}
