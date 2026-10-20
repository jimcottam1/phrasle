// Admin/debug helper: prints the answer for a given day by running the
// same deterministic logic the game uses. Reads data/phrases.js — the
// plain source, not the obfuscated dist/ build — so this only works
// where you have the repo checked out, not against the deployed site.
//
// Usage:
//   node scripts/reveal-answer.mjs            today
//   node scripts/reveal-answer.mjs +3          3 days from today
//   node scripts/reveal-answer.mjs 2026-08-20  a specific date
import { getTodayPhrase } from '../data/phrases.js';

const arg = process.argv[2];
let date = new Date();

if (arg) {
  const offsetMatch = arg.match(/^([+-]\d+)$/);
  if (offsetMatch) {
    date.setDate(date.getDate() + parseInt(offsetMatch[1], 10));
  } else {
    date = new Date(`${arg}T00:00:00`);
    // new Date() silently rolls 2026-11-31 over to 1 Dec, so check it round-trips.
    const [y, m, d] = arg.split('-').map(Number);
    if (isNaN(date) || date.getFullYear() !== y || date.getMonth() + 1 !== m || date.getDate() !== d) {
      console.error(`Not a valid date/offset: ${arg}`);
      process.exit(1);
    }
  }
}

if (date < new Date('2026-06-29T00:00:00')) {
  console.error('That date is before Phrasle launched (29 June 2026).');
  process.exit(1);
}

const { phrase, category, tier } = getTodayPhrase(date);
const label = date.toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

console.log(`${label}`);
console.log(`  ${tier} · ${category}`);
console.log(`  ${phrase}`);
