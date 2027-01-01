export const MAX_WRONG = 6;

/** Set of unique A-Z letters that appear in the phrase. */
export function getLetterSet(phrase) {
  return new Set([...phrase.toUpperCase()].filter(c => c >= 'A' && c <= 'Z'));
}

/** True if the letter (case-insensitive) appears in the phrase. */
export function isLetterInPhrase(letter, phrase) {
  return phrase.toUpperCase().includes(letter.toUpperCase());
}

/** True when every required letter has been guessed. */
export function isWin(guessedLetters, phrase) {
  return [...getLetterSet(phrase)].every(l => guessedLetters.has(l));
}

/**
 * Apply a guess to the current state.
 * Returns a new state object (does not mutate).
 */
export function makeGuess(letter, state, phrase) {
  const l = letter.toUpperCase();
  if (state.guessedLetters.has(l) || state.gameOver) return state;

  const guessedLetters = new Set(state.guessedLetters);
  guessedLetters.add(l);

  const inPhrase  = isLetterInPhrase(l, phrase);
  const wrongCount = inPhrase ? state.wrongCount : state.wrongCount + 1;
  const won       = isWin(guessedLetters, phrase);
  const gameOver  = won || wrongCount >= MAX_WRONG;

  return { ...state, guessedLetters, wrongCount, won, gameOver };
}

// ---------------------------------------------------------------------------
// Share text
// ---------------------------------------------------------------------------

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Seasonal skins
// ---------------------------------------------------------------------------

/**
 * Which seasonal skin is on: 'xmas' through December, 'newyear' 1-6 January,
 * otherwise null.
 * (Separate from the Christmas phrase category's own dates in data/phrases.js.)
 * `?theme=xmas` / `?theme=newyear` / `?theme=none` in the page URL force one
 * on, or all off, for previewing.
 */
export function seasonalTheme(date = new Date(), search = '') {
  const forced = new URLSearchParams(search).get('theme');
  if (forced === 'xmas' || forced === 'newyear') return forced;
  if (forced === 'none') return null;
  if (date.getMonth() === 11) return 'xmas';
  if (date.getMonth() === 0 && date.getDate() <= 6) return 'newyear';
  return null;
}

// Share icon by result: index = wrong guesses on a win (0..MAX_WRONG-1).
export const WIN_ICONS = ['🏆', '🌟', '😎', '🙂', '😅', '😬'];
export const LOSS_ICON = '💀';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-19" → "19 Dec". Anything else is returned unchanged. */
export function shortDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr ?? '');
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : dateStr;
}

function resultLine(wrongCount, won) {
  if (!won) return `${LOSS_ICON} Too many wrong guesses`;
  const icon = WIN_ICONS[Math.min(wrongCount, WIN_ICONS.length - 1)];
  if (wrongCount === 0) return `${icon} Solved — no wrong guesses!`;
  return `${icon} Solved — ${wrongCount} wrong guess${wrongCount !== 1 ? 'es' : ''}`;
}

export function buildShareText(phraseObj, wrongCount, won, dateStr, elapsedMs) {
  const time = elapsedMs != null ? ` ⏱️ ${formatDuration(elapsedMs)}` : '';
  return `Phrasle ${shortDate(dateStr)} · ${phraseObj.category}\n`
    + `${resultLine(wrongCount, won)}${time}\n`
    + `Play today's Phrasle! https://jimcottam1.github.io/phrasle/`;
}

// ---------------------------------------------------------------------------
// localStorage persistence
// ---------------------------------------------------------------------------

const STATE_KEY = 'phrasle_state';
const STATS_KEY = 'phrasle_stats';
const PLAYER_ID_KEY = 'phrasle_player_id';
const PLAYER_NAME_KEY = 'phrasle_player_name';
const LEADERBOARD_OPTIN_KEY = 'phrasle_leaderboard_optin';

export function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function serializeState(state) {
  return { ...state, guessedLetters: [...state.guessedLetters] };
}

function deserializeState(raw) {
  return { ...raw, guessedLetters: new Set(raw.guessedLetters ?? []) };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.date !== todayKey()) return null;
    return deserializeState(parsed);
  } catch {
    return null;
  }
}

export function saveState(state, extra = {}) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({
      ...serializeState(state),
      ...extra,
      date: todayKey(),
    }));
  } catch { /* ignore */ }
}

export function loadStats() {
  try {
    return JSON.parse(localStorage.getItem(STATS_KEY) ?? 'null') ?? defaultStats();
  } catch {
    return defaultStats();
  }
}

function defaultStats() {
  return { played: 0, won: 0, streak: 0, maxStreak: 0, totalWrong: 0 };
}

export function saveStats(stats) {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch { /* ignore */ }
}

export function updateStats(stats, won, wrongCount) {
  const next = { ...stats };
  next.played++;
  if (won) {
    next.won++;
    next.streak++;
    next.maxStreak = Math.max(next.maxStreak, next.streak);
    next.totalWrong += wrongCount;
  } else {
    next.streak = 0;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Leaderboard identity — a per-browser anonymous id, separate from the
// player's chosen display name so a rename doesn't orphan past scores.
// ---------------------------------------------------------------------------

export function getPlayerId() {
  let id = localStorage.getItem(PLAYER_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(PLAYER_ID_KEY, id);
  }
  return id;
}

export function getPlayerName() {
  return localStorage.getItem(PLAYER_NAME_KEY) ?? '';
}

export function setPlayerName(name) {
  localStorage.setItem(PLAYER_NAME_KEY, name);
}

/** true/false once the player has answered, null if never asked. */
export function getLeaderboardOptIn() {
  const raw = localStorage.getItem(LEADERBOARD_OPTIN_KEY);
  return raw === null ? null : raw === 'true';
}

export function setLeaderboardOptIn(optedIn) {
  localStorage.setItem(LEADERBOARD_OPTIN_KEY, optedIn ? 'true' : 'false');
}
