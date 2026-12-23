// Hand-authored starter cases for the murder-mystery mode. Plain data, validated by validateCase() in ./mystery.ts
// (a test proves both pass). `/loudroll-start mystery --case hollowmere` (or kettle) seals one straight from here, so the
// truth never appears in a tool call the player could expand.
//
// SPOILERS below. Do not read before playing.

import type { MysteryCase } from '../types'

export const HOLLOWMERE: MysteryCase = {
  v: 1,
  key: 'hollowmere',
  title: 'Murder at Hollowmere Manor',
  setting: 'A storm-wrapped autumn night at Hollowmere Manor. Lord Hollowmere gathered his household and guests for dinner and promised to "settle accounts" in the morning. He never saw it.',
  victim: { name: 'Lord Edmund Hollowmere', role: 'master of the manor', found: 'Found by the cook at eleven, slumped over his study desk, stabbed once. The cocoa she brought him is still warm.' },
  rooms: ['parlor', 'study', 'library', 'kitchen', 'garden', 'cellar'],
  startRoom: 'parlor',
  clock: '23:10',
  suspects: [
    { id: 'pembrook', name: 'Mr. Pembrook', tag: 'Pembrook', role: 'the butler', sprite: 'butler', look: "tall, silver-white hair, spotless black butler's coat, white gloves", personality: 'Precise, dry, devoted to the house; answers exactly what is asked and not a word more.', alibi: 'Polishing the silver in the kitchen from ten until the scream, with Mrs. Bramble.', secret: 'He has been quietly selling bottles from the wine cellar to pay his sister\'s debts.', motive: 'The lord had noticed bottles missing and might have dismissed him.' },
    { id: 'vesper', name: 'Lady Vesper Hollowmere', tag: 'Lady Vesper', role: 'the lord\'s wife', sprite: 'lady', look: "slim, dark hair in a high knot, midnight-blue silk gown with a high collar, a pearl", personality: 'Cool, elegant, sharp-tongued; meets every question with a question.', alibi: 'Playing cards in the parlor with Colonel Ashgrove from a quarter past ten.', secret: 'She is in love with Dr. Lark and takes his sleeping draught to quiet her nerves.', motive: 'Her husband\'s new will would have cut her allowance in half.' },
    { id: 'ashgrove', name: 'Colonel Ashgrove', tag: 'Col Ashgrove', role: 'retired colonel, an old friend', sprite: 'knight', look: "stern, square shoulders, bushy grey moustache, tweed jacket, bald head", personality: 'Loud, blustering, sentimental; laughs too hard when cornered.', alibi: 'Cards in the parlor with Lady Vesper all evening.', secret: 'He lost two thousand crowns to the lord at cards and cannot pay.', motive: 'With the lord dead, the debt dies too.' },
    { id: 'crane', name: 'Silas Crane', tag: 'Silas Crane', role: 'the lord\'s business partner', sprite: 'merchant', look: "smooth, slick dark hair, thin moustache, waistcoat and a gold watch chain", personality: 'Smooth, charming, generous with compliments; never quite meets your eye.', alibi: 'Smoking a cigar alone in the garden from half past ten.', secret: 'He forged the lord\'s signature on the Calloway shipping contract.', motive: 'He says he had none: "Edmund and I were about to be rich together."' },
    { id: 'lark', name: 'Dr. Lark', tag: 'Dr. Lark', role: 'the family physician', sprite: 'noble', look: "thin, round glasses, rumpled brown suit, a doctor's bag, brown hair", personality: 'Gentle, nervous, kind; apologises constantly.', alibi: 'Reading alone in the library after dinner.', secret: 'His affair with Lady Vesper, and that he gives her his sleeping draught.', motive: 'The lord had begun to suspect the affair.' },
    { id: 'bramble', name: 'Mrs. Bramble', tag: 'Mrs. Bramble', role: 'the cook', sprite: 'cook', look: "stout, white apron, white cap, rosy cheeks, grey hair in a bun", personality: 'Warm, chatty, a terrible gossip who notices everything.', alibi: 'In the kitchen with Mr. Pembrook until she took up the lord\'s cocoa at eleven.', secret: 'She saw someone cross the lawn toward the study window at twenty to eleven and is afraid to say so.', motive: 'None that anyone can name.' },
  ],
  culprit: 'crane',
  method: 'Crane lit a cigar in the garden and left it burning on the bench as an alibi, slipped through the study\'s unlatched French window at 10:40, stabbed the lord with the silver letter opener from the desk, took the incriminating contract, burned it in the garden brazier and hid his stained glove in the cellar through the coal hatch.',
  weapon: 'the silver letter opener',
  weaponWords: ['letter opener', 'opener', 'knife', 'blade', 'paper knife'],
  motive: 'The lord had discovered that Crane forged his signature on the Calloway contract and meant to hand the proof to the magistrate at dawn.',
  motiveWords: ['forgery', 'forged', 'contract', 'signature', 'calloway', 'expose', 'magistrate', 'fraud'],
  timeline: [
    '9:00 PM: dinner. The lord says he will "settle accounts" in the morning.',
    '10:15 PM: Lady Vesper and the Colonel begin cards in the parlor, keeping score in two hands.',
    '10:30 PM: Crane lights a cigar on the garden bench and leaves it to burn.',
    '10:40 PM: Crane enters the study by the French window (Mrs. Bramble glimpses a figure on the lawn) and stabs the lord with the letter opener.',
    '10:50 PM: Crane burns the contract in the brazier and drops his stained glove down the coal hatch into the cellar.',
    '11:00 PM: Mrs. Bramble finds the body when she brings the cocoa.',
  ],
  clues: [
    { id: 'mud', title: 'Muddy footprints', icon: 'boot', room: 'study', found: 'Fresh garden mud on the study carpet: prints from the French window to the desk and back again. A man\'s fine-soled shoe.', reveals: 'The killer came in from the garden, not through the house.', implicates: ['crane'], proves: ['opportunity'] },
    { id: 'opener', title: 'Empty desk slot', icon: 'knife', room: 'study', found: 'The silver desk set has an empty slot where the letter opener belongs. The wound is narrow, like its blade.', reveals: 'The weapon was the lord\'s own letter opener: the killer needed nothing but a moment alone with him.', proves: ['means'] },
    { id: 'contract', title: 'Burnt contract', icon: 'scroll', room: 'garden', found: 'In the cold brazier: a half-burnt page of the Calloway shipping contract. Under the lord\'s inked signature, faint pencil lines trace the same name.', reveals: 'Someone forged the lord\'s signature and tried to burn the proof tonight.', implicates: ['crane'], proves: ['motive'] },
    { id: 'cigar', title: 'Unsmoked cigar', icon: 'coin', room: 'garden', found: 'On the garden bench, a fine cigar burned down to ash in one long unbroken column. Nobody drew on it.', reveals: 'The "half hour smoking in the garden" was staged; whoever left it was elsewhere.', implicates: ['crane'], proves: ['opportunity'] },
    { id: 'notebook', title: 'Lord\'s notebook', icon: 'book', room: 'library', found: 'Tucked behind a ledger, the lord\'s pocket notebook. Tonight\'s entry: "Calloway signature not mine. S.C. Magistrate at dawn."', reveals: 'The lord knew about the forgery and named the forger by his initials.', implicates: ['crane'], proves: ['motive'] },
    { id: 'glove', title: 'Stained glove', icon: 'glove', room: 'cellar', found: 'Below the coal hatch, among the coal: a kid-leather glove, dark stains on the palm, the monogram S.C. stitched inside the cuff.', reveals: 'The killer wore gloves and dropped one through the hatch from the garden.', implicates: ['crane'], proves: ['means'] },
    { id: 'tally', title: 'Card score sheet', icon: 'scroll', room: 'parlor', found: 'The parlor card table: a score sheet with entries every few minutes from 10:15 to 11:05, alternating between two hands.', reveals: 'Lady Vesper and the Colonel were at the table together the whole time.', clears: ['vesper', 'ashgrove'] },
    { id: 'silver', title: 'Polished silver', icon: 'crown', room: 'kitchen', found: 'Twenty-one spoons laid out gleaming, with a list in Mrs. Bramble\'s hand: "polished 10:05 to 10:55, Mr. P."', reveals: 'Pembrook and Mrs. Bramble were in the kitchen together until eleven.', clears: ['pembrook', 'bramble'] },
    { id: 'vial', title: 'Empty vial', icon: 'potion', room: 'library', found: 'Under the library armchair: Dr. Lark\'s little brown vial of sleeping draught, empty.', reveals: 'Someone has been taking the doctor\'s sleeping draught. The lord was stabbed, not drugged.', implicates: ['lark'], redHerring: true },
    { id: 'racks', title: 'Gaps in the racks', icon: 'key', room: 'cellar', found: 'Whole rows of the best vintages are missing from the wine racks, and a pawnbroker\'s ticket is pinned behind a cask.', reveals: 'Someone in the household has been selling the lord\'s wine.', implicates: ['pembrook'], redHerring: true },
  ],
  solution: 'Silas Crane killed Lord Hollowmere with the silver letter opener because the lord had found out Crane forged his signature on the Calloway contract and meant to go to the magistrate at dawn. Crane\'s garden alibi was staged with a cigar left burning on the bench (it was never smoked); garden mud tracks lead into the study through the French window; the forged contract was burned in the garden brazier; the lord\'s notebook names "S.C."; and Crane\'s stained, monogrammed glove went down the coal hatch into the cellar. The card sheet clears Lady Vesper and the Colonel, the silver list clears Pembrook and Mrs. Bramble; the vial and the wine are secrets, not murder.',
  table: {
    motive: 'To bury a forged contract',
    weapons: ['a hatpin', 'a pair of garden shears', 'a shard of a broken decanter'],
    motives: ['A halved allowance under the new will', 'Wiping out a gambling debt', 'Hiding the stolen wine', 'Keeping a love affair secret'],
  },
}

export const KETTLE: MysteryCase = {
  v: 1,
  key: 'kettle',
  title: 'The Last Course at the Crooked Kettle',
  setting: 'The Crooked Kettle, a cozy roadside inn on a rainy night. The famous food critic Renard Vale came for the tasting menu. He collapsed at the last course, in front of everyone.',
  victim: { name: 'Renard Vale', role: 'a famous travelling food critic', found: 'Collapsed at his table in the taproom during dessert. His plum tart is untouched; his cider cup is empty.' },
  rooms: ['taproom', 'kitchen', 'cellar', 'garden', 'study'],
  roomNames: { garden: 'The Herb Yard', study: 'The Office' },
  startRoom: 'taproom',
  clock: '21:40',
  suspects: [
    { id: 'marrow', name: 'Chef Marrow', tag: 'Chef Marrow', role: 'the head cook', sprite: 'cook', look: "big, red beard, tall white chef's hat, stained apron", personality: 'Proud, quick to anger, tender about his food; bangs pots when upset.', alibi: 'At the stove all evening; the kitchen was never empty.', secret: 'His famous recipes are copied from his late mentor\'s notebook.', motive: 'A bad review from Vale could end his career.' },
    { id: 'hettie', name: 'Hettie Quill', tag: 'Hettie', role: 'the innkeeper', sprite: 'villager', look: "small, brown hair in a bun, plain green dress and apron, anxious face", personality: 'Anxious, practical, kind to everyone; talks fast when worried.', alibi: 'Counting the evening\'s takings in the office.', secret: 'The inn is deep in debt and she is weeks from losing it.', motive: 'A poor review would empty her rooms.' },
    { id: 'finn', name: 'Finn Ashby', tag: 'Finn', role: 'the serving lad', sprite: 'rogue', look: "lanky, messy red hair, freckles, green cap, patched jerkin", personality: 'Cheeky, quick, eager to please; lies badly.', alibi: 'Carrying plates between the kitchen and the taproom.', secret: 'He pinched three coins from Vale\'s purse while helping with his coat.', motive: 'Vale had been rude to him all night.' },
    { id: 'odette', name: 'Odette Fane', tag: 'Odette Fane', role: 'Vale\'s assistant', sprite: 'lady', look: "elegant, black hair in a sleek bun, long black dress, a silver brooch", personality: 'Elegant, precise, cutting; grief worn like a good coat.', alibi: 'Dining alone at the corner table all evening.', secret: 'She writes half of Vale\'s reviews, which he signs as his own.', motive: 'She claims she had none: "Without Renard I have no job."' },
    { id: 'pike', name: 'Bartholomew Pike', tag: 'Mr. Pike', role: 'the wine merchant', sprite: 'merchant', look: "round, red-faced, bald with white whiskers, plum coat and a top hat", personality: 'Jovial, red-faced, loud; slaps backs and changes the subject.', alibi: 'Down in the cellar checking his casks.', secret: 'He waters the wine he sells to the inn.', motive: 'Vale had remarked that the wine "tasted of the well".' },
    { id: 'wendeline', name: 'Old Wendeline', tag: 'Wendeline', role: 'the herbalist', sprite: 'mage', look: "old, long white hair, purple shawl, pointed hat, a walking stick", personality: 'Dreamy, odd, honest to a fault; speaks to her plants.', alibi: 'Cutting herbs in the yard by lantern light.', secret: 'She grows nightshade for her rheumatism tonic.', motive: 'Vale once called her herbs "weeds with ambitions".' },
  ],
  culprit: 'odette',
  method: 'During the toast at 9:05, Finn left the dessert tray on the sideboard beside Odette\'s corner table. She tipped a vial of bitter-almond poison into Vale\'s spiced cider, then hid the empty vial in her powder compact in her coat in the office.',
  weapon: 'bitter-almond poison in his cider',
  weaponWords: ['poison', 'vial', 'almond', 'cider', 'cup', 'drink'],
  motive: 'Vale was about to dismiss Odette and keep publishing her writing as his own, and his publisher had promised her his column if anything befell him.',
  motiveWords: ['column', 'publisher', 'reviews', 'credit', 'dismiss', 'fired', 'ghost', 'writing'],
  timeline: [
    '8:00 PM: Vale arrives and orders the tasting menu.',
    '8:30 PM: Odette steps into the herb yard to read a letter from Vale\'s publisher.',
    '9:05 PM: the toast. Finn leaves the dessert tray on the sideboard by Odette\'s table for about a minute.',
    '9:06 PM: Odette tips the vial into Vale\'s cider cup.',
    '9:20 PM: Vale drinks and collapses at the last course.',
    '9:25 PM: Odette hides the empty vial in her powder compact, in her coat in the office.',
  ],
  clues: [
    { id: 'cup', title: 'Vale\'s cider cup', icon: 'cup', room: 'taproom', found: 'Vale\'s cider cup smells faintly of bitter almonds. His plum tart has not been touched.', reveals: 'The poison was in the drink, not the food: it was added after the cup left the kitchen.', clears: ['marrow'], proves: ['means'] },
    { id: 'tray', title: 'The toast tray', icon: 'coin', room: 'anywhere', found: 'Finn admits, red-faced, that during the toast he left the dessert tray on the sideboard right beside the corner table for about a minute.', reveals: 'Only the person at the corner table could reach Vale\'s cup unseen.', implicates: ['odette'], proves: ['opportunity'] },
    { id: 'compact', title: 'Powder compact', icon: 'gem', room: 'study', found: 'In the pocket of a grey coat on the office hook: a silver powder compact. Inside, under the puff, a tiny empty glass vial that smells of bitter almonds.', reveals: 'Whoever owns the grey coat carried the poison.', implicates: ['odette'], proves: ['means'] },
    { id: 'draft', title: 'Draft review', icon: 'scroll', room: 'study', found: 'Vale\'s satchel on the office desk: a draft review in a woman\'s neat hand, with Vale\'s scrawl across it: "My words now. O. dismissed Monday."', reveals: 'Odette wrote Vale\'s reviews and was about to be thrown out.', implicates: ['odette'], proves: ['motive'] },
    { id: 'letter', title: 'Publisher\'s letter', icon: 'book', room: 'garden', found: 'Crumpled under the rosemary: a letter to Miss Fane from Vale\'s publisher. "Should anything befall Mr. Vale, the column is yours."', reveals: 'Odette had a reason to want Vale gone, and knew she would gain by it.', implicates: ['odette'], proves: ['motive'] },
    { id: 'stove', title: 'Order slips', icon: 'key', room: 'kitchen', found: 'The order slips on the pass: every course plated by Chef Marrow and carried out by Finn, the cider poured in the taproom, not here.', reveals: 'The kitchen never touched the cider.', clears: ['marrow'] },
    { id: 'nightshade', title: 'Cut nightshade', icon: 'glove', room: 'garden', found: 'Wendeline\'s nightshade bed, freshly cut, and her gardening glove stained purple.', reveals: 'Someone harvested a poisonous plant tonight.', implicates: ['wendeline'], redHerring: true },
    { id: 'casks', title: 'Watered casks', icon: 'chest', room: 'cellar', found: 'Pike\'s casks have been topped up: a bucket and a funnel stand beside them, still wet.', reveals: 'The wine merchant is cheating the inn.', implicates: ['pike'], redHerring: true },
    { id: 'ledger', title: 'Debt ledger', icon: 'book', room: 'study', found: 'Hettie\'s ledger lies open: the Kettle owes three hundred crowns, due at the month\'s end.', reveals: 'The inn is in trouble, and a scandal could finish it.', implicates: ['hettie'], redHerring: true },
    { id: 'coins', title: 'Monogrammed coins', icon: 'coin', room: 'kitchen', found: 'In Finn\'s apron pocket on the kitchen peg: three silver coins stamped with an R.V. monogram.', reveals: 'Finn has been in Vale\'s purse.', implicates: ['finn'], redHerring: true },
  ],
  solution: 'Odette Fane poisoned Renard Vale with bitter-almond poison in his cider. Vale was about to dismiss her and keep signing her reviews as his own, and the publisher had promised her his column if anything befell him. During the toast Finn left the tray beside her corner table; she tipped the vial into the cup, which smells of almonds while the tart is untouched. The empty vial was in her powder compact in her coat in the office, beside the draft review that proves the dismissal; the publisher\'s letter lay in the herb yard. The nightshade, the watered casks, the debts and the coins are other people\'s secrets, not murder.',
  table: {
    motive: 'Credit for the reviews, and the column',
    weapons: ['a dose of foxglove', 'a sleeping draught', 'a splash of lamp oil'],
    motives: ['A ruinous review of the kitchen', 'Saving the inn from its debts', 'Revenge for a night of insults', 'Hiding the watered wine'],
  },
}

export const STARTER_CASES: Record<string, MysteryCase> = { hollowmere: HOLLOWMERE, kettle: KETTLE }
/** Accepts "hollowmere", "Hollowmere Manor", "kettle", "crooked kettle". */
export function starterCase(name: string): MysteryCase | null {
  const q = name.toLowerCase()
  if (Object.hasOwn(STARTER_CASES, q)) return STARTER_CASES[q]!
  return Object.values(STARTER_CASES).find(c => c.title.toLowerCase().includes(q) || (c.key && q.includes(c.key))) ?? null
}
