import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getTodayPhrase } from '../data/phrases.js';
import { getLetterSet, todayKey } from '../js/game.js';

// ---------------------------------------------------------------------------
// Drives the actual DOM (index.html) + main.js bootstrap, with fetch mocked,
// to confirm the leaderboard flow actually works end to end: play a game,
// get opt-in-prompted, join (via the submit-score Edge Function), see the
// leaderboard, leave, rejoin, and get bounced back on a rejected name.
// ---------------------------------------------------------------------------

const HTML_PATH = path.resolve(__dirname, '../index.html');
const SUBMIT_URL_FRAGMENT = '/functions/v1/submit-score';

function loadIndexBody() {
  const html = fs.readFileSync(HTML_PATH, 'utf-8');
  const body = html.match(/<body>([\s\S]*)<\/body>/)[1];
  // The real bootstrap script is imported manually per test instead.
  document.body.innerHTML = body.replace(/<script[^>]*src="js\/main\.js"[^>]*><\/script>/, '');
}

async function importMain() {
  // Pin the normal skin so these tests don't change with the calendar
  // (the Christmas skin adds a greeting for players who haven't joined).
  window.history.replaceState(null, '', '/?theme=none');
  vi.resetModules();
  return import('../js/main.js');
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function click(id) {
  document.getElementById(id).click();
}

/** Guesses every unique letter in today's phrase so the game ends in a clean win. */
async function playToWin(phrase) {
  for (const letter of getLetterSet(phrase)) {
    const key = document.querySelector(`.key[data-letter="${letter}"]`);
    key.click();
  }
  await wait(700); // covers endGame's setTimeout(showEndPanel/promptLeaderboard, 500)
}

describe('leaderboard flow (integration)', () => {
  let fetchMock;
  let postCalls;
  let submitScoreResult; // { ok: true } or { ok: false, status, error }
  const mockRows = [
    { wrong_count: 0, elapsed_ms: 12000, users: { name: 'Alice' } },
    { wrong_count: 1, elapsed_ms: 9000, users: { name: 'Bob' } },
  ];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('phrasle_stats', JSON.stringify({ played: 1, won: 1, streak: 1, maxStreak: 1, totalWrong: 0 }));
    loadIndexBody();

    postCalls = [];
    submitScoreResult = { ok: true };

    fetchMock = vi.fn(async (url, options = {}) => {
      if (url.includes(SUBMIT_URL_FRAGMENT)) {
        postCalls.push({ url, options });
        return submitScoreResult.ok
          ? { ok: true, status: 200, json: async () => ({ ok: true }) }
          : { ok: false, status: submitScoreResult.status, json: async () => ({ error: submitScoreResult.error }) };
      }
      // GET leaderboard reads straight from PostgREST.
      return { ok: true, text: async () => JSON.stringify(mockRows) };
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  it('prompts to join on first win, submits via the Edge Function, and shows it on the leaderboard', async () => {
    const { phrase } = getTodayPhrase();
    await importMain();

    // Not opted in yet -> no header greeting.
    expect(document.getElementById('header-greeting').hidden).toBe(true);

    await playToWin(phrase);

    // 1. Never asked before -> opt-in modal appears.
    expect(document.getElementById('modal-optin').hidden).toBe(false);
    expect(localStorage.getItem('phrasle_leaderboard_optin')).toBeNull();

    // 2. Join in as "Jim".
    document.getElementById('optin-name').value = 'Jim';
    click('btn-optin-yes');
    await wait(10);

    expect(document.getElementById('modal-optin').hidden).toBe(true);
    expect(localStorage.getItem('phrasle_leaderboard_optin')).toBe('true');

    // Opted in -> header greets the player by name.
    expect(document.getElementById('header-greeting').hidden).toBe(false);
    expect(document.getElementById('header-greeting').textContent).toContain('Jim');

    // 3. One POST to the Edge Function — not a direct table insert — with
    // the right auth header and body shape.
    expect(postCalls).toHaveLength(1);
    const [submitCall] = postCalls;
    expect(submitCall.url).toContain(SUBMIT_URL_FRAGMENT);
    expect(submitCall.options.headers.apikey).toBeTruthy();
    expect(submitCall.options.headers.Authorization).toMatch(/^Bearer /);

    const body = JSON.parse(submitCall.options.body);
    expect(body.name).toBe('Jim');
    expect(body.playerId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(body.wrongCount).toBe(0); // only correct letters were guessed
    expect(body.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(body.timezoneOffsetMinutes)).toBe(true); // lets the function file it under the player's local day

    // 4. Player id/name persist locally.
    expect(localStorage.getItem('phrasle_player_id')).toBe(body.playerId);
    expect(localStorage.getItem('phrasle_player_name')).toBe('Jim');

    // 5. Open the leaderboard — mocked GET returns two rows, rendered in order.
    click('btn-leaderboard');
    await wait(10);

    const content = document.getElementById('leaderboard-content').innerHTML;
    expect(content.indexOf('Alice')).toBeLessThan(content.indexOf('Bob'));
    expect(content).toContain('Wrong');
    expect(content).toContain('Time');

    const getCall = fetchMock.mock.calls.find(([url]) => !url.includes(SUBMIT_URL_FRAGMENT));
    expect(getCall[0]).toContain('order=wrong_count.asc,elapsed_ms.asc');

    // 6. Currently opted in -> "leave" button shows, "join" button hidden.
    expect(document.getElementById('btn-leaderboard-optout').hidden).toBe(false);
    expect(document.getElementById('btn-leaderboard-optin').hidden).toBe(true);

    // 7. Leave the leaderboard.
    click('btn-leaderboard-optout');
    expect(localStorage.getItem('phrasle_leaderboard_optin')).toBe('false');
    expect(document.getElementById('modal-leaderboard').hidden).toBe(true);

    // Header greeting disappears once opted out.
    expect(document.getElementById('header-greeting').hidden).toBe(true);

    // 8. Reopening shows the "join" button instead, since we're now opted out.
    click('btn-leaderboard');
    await wait(10);
    expect(document.getElementById('btn-leaderboard-optout').hidden).toBe(true);
    expect(document.getElementById('btn-leaderboard-optin').hidden).toBe(false);

    // 9. Rejoin from the leaderboard modal itself.
    postCalls.length = 0;
    click('btn-leaderboard-optin');
    expect(document.getElementById('modal-optin').hidden).toBe(false);
    expect(document.getElementById('optin-name').value).toBe('Jim'); // remembers the prior name

    click('btn-optin-yes');
    await wait(10);
    expect(localStorage.getItem('phrasle_leaderboard_optin')).toBe('true');
    expect(postCalls).toHaveLength(1); // resubmits today's already-finished score
  });

  it('does not submit a score or re-prompt once the player declines', async () => {
    const { phrase } = getTodayPhrase();
    await importMain();

    await playToWin(phrase);
    expect(document.getElementById('modal-optin').hidden).toBe(false);

    click('btn-optin-no');
    expect(localStorage.getItem('phrasle_leaderboard_optin')).toBe('false');
    expect(postCalls).toHaveLength(0);

    // Opening the leaderboard should offer to join, not to leave.
    click('btn-leaderboard');
    await wait(10);
    expect(document.getElementById('btn-leaderboard-optin').hidden).toBe(false);
    expect(document.getElementById('btn-leaderboard-optout').hidden).toBe(true);
  });

  it('keeps the opt-in modal open and shows an error when the Edge Function rejects a profane name', async () => {
    const { phrase } = getTodayPhrase();
    await importMain();

    await playToWin(phrase);

    submitScoreResult = { ok: false, status: 422, error: 'profane_name' };
    document.getElementById('optin-name').value = 'RudeWord';
    click('btn-optin-yes');
    await wait(10);

    // Rejected -> modal stays open, nothing gets persisted as opted-in.
    expect(document.getElementById('modal-optin').hidden).toBe(false);
    expect(localStorage.getItem('phrasle_leaderboard_optin')).toBeNull();
    expect(localStorage.getItem('phrasle_player_name')).toBeNull();

    const toast = document.getElementById('toast');
    expect(toast.textContent).toMatch(/isn't allowed/i);
    expect(toast.classList.contains('toast--visible')).toBe(true);

    // Fix the name and retry — now it goes through.
    submitScoreResult = { ok: true };
    document.getElementById('optin-name').value = 'Jim';
    click('btn-optin-yes');
    await wait(10);

    expect(document.getElementById('modal-optin').hidden).toBe(true);
    expect(localStorage.getItem('phrasle_leaderboard_optin')).toBe('true');
    expect(localStorage.getItem('phrasle_player_name')).toBe('Jim');
  });

  it('greets with "best of luck" before playing and switches to a wrap-up line once today\'s game is over', async () => {
    const { phrase } = getTodayPhrase();

    // Already opted in from a previous day, game not yet played today.
    localStorage.setItem('phrasle_leaderboard_optin', 'true');
    localStorage.setItem('phrasle_player_name', 'Jim');
    await importMain();

    const greeting = document.getElementById('header-greeting');
    expect(greeting.hidden).toBe(false);
    expect(greeting.textContent).toContain('best of luck');

    await playToWin(phrase);

    expect(greeting.hidden).toBe(false);
    expect(greeting.textContent).toContain('nice game today');
    expect(greeting.textContent).not.toContain('best of luck');
  });

  it('shows the wrap-up greeting on reload when today\'s game was already finished', async () => {
    const { phrase } = getTodayPhrase();

    localStorage.setItem('phrasle_leaderboard_optin', 'true');
    localStorage.setItem('phrasle_player_name', 'Jim');
    localStorage.setItem('phrasle_state', JSON.stringify({
      phrase, guessedLetters: [...getLetterSet(phrase)], wrongCount: 0,
      won: true, gameOver: true, elapsedMs: 12000, shareText: 'x', date: todayKey(),
    }));
    await importMain();

    const greeting = document.getElementById('header-greeting');
    expect(greeting.hidden).toBe(false);
    expect(greeting.textContent).toContain('nice game today');
  });
});

// ---------------------------------------------------------------------------
// Weekly prize requires 5+ games so a single lucky game can't win it — see
// MIN_GAMES_FOR_PRIZE in main.js.
// ---------------------------------------------------------------------------

describe('weekly leaderboard prize threshold (integration)', () => {
  let lastWeekMock;

  beforeEach(() => {
    localStorage.clear();
    loadIndexBody();
    lastWeekMock = [];

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.includes('weeks_ago=1')) return { ok: true, text: async () => JSON.stringify(lastWeekMock) };
      return { ok: true, text: async () => JSON.stringify([]) }; // this week, unused here
    }));
  });

  it("skips a one-game lucky score and names the best-ranked player who reached the games threshold as last week's winner", async () => {
    // Already sorted best-avg-first, as the SQL function returns it.
    lastWeekMock = [
      { name: 'Lucky', games_played: 1, avg_wrong: 0, avg_elapsed_ms: 3000 },
      { name: 'Regular', games_played: 5, avg_wrong: 1.2, avg_elapsed_ms: 20000 },
    ];
    await importMain();
    click('btn-open-weekly');
    await wait(10);

    const banner = document.getElementById('weekly-winner-banner').textContent;
    expect(banner).toContain('Regular');
    expect(banner).not.toContain('Lucky');
  });

  it('awards no prize when nobody reached the games threshold, instead of picking the best of the ineligible', async () => {
    lastWeekMock = [
      { name: 'Lucky', games_played: 1, avg_wrong: 0, avg_elapsed_ms: 3000 },
      { name: 'AlsoFewGames', games_played: 2, avg_wrong: 1.0, avg_elapsed_ms: 5000 },
    ];
    await importMain();
    click('btn-open-weekly');
    await wait(10);

    const banner = document.getElementById('weekly-winner-banner').textContent;
    expect(banner).not.toContain('Lucky');
    expect(banner).not.toContain('AlsoFewGames');
    expect(banner).toMatch(/no prize/i);
  });
});
