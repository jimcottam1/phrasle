import { formatDuration } from './game.js';

/** Trims a user-entered name, falling back to 'Anonymous' when blank. */
export function resolveDisplayName(rawName) {
  const trimmed = (rawName ?? '').trim();
  return trimmed || 'Anonymous';
}

export function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/**
 * Body for the submit-score Edge Function, which validates + writes
 * server-side. timezoneOffsetMinutes (Date.prototype.getTimezoneOffset())
 * lets the function file the score under the player's *local* calendar day
 * instead of its own UTC clock's day — otherwise anyone playing within an
 * hour or so of midnight gets a score dated one day off from what their own
 * leaderboard view (which is local-date-based) asks for, and it silently
 * never appears. It's an offset, not an arbitrary date, so the function can
 * still bound it to real-world values rather than trusting it blindly.
 */
export function buildSubmitScorePayload(playerId, name, wrongCount, elapsedMs) {
  return {
    playerId,
    name: resolveDisplayName(name),
    wrongCount,
    elapsedMs: Math.round(elapsedMs),
    timezoneOffsetMinutes: new Date().getTimezoneOffset(),
  };
}

/** PostgREST path for today's top scores, ranked by fewest wrong guesses then fastest time. */
export function buildLeaderboardPath(date, limit = 10) {
  return `scores?date=eq.${date}&select=wrong_count,elapsed_ms,users(name)&order=wrong_count.asc,elapsed_ms.asc&limit=${limit}`;
}

const WRONG_LABEL = 'Wrong';
const TIME_LABEL = 'Time';

export function renderLeaderboardRows(rows) {
  if (rows.length === 0) return '';
  // Sizes the name column to the longest name actually on the board (capped,
  // with ellipsis as a fallback) instead of stretching it to fill the row —
  // otherwise a short name like "Jim" leaves a wide dead gap before the stats.
  const nameWidth = Math.min(20, Math.max(1, ...rows.map((row) => (row.users?.name ?? 'Anonymous').length)));
  // Both stat columns are sized to fit whichever is wider — the column
  // label or the longest value actually in the list — so the header always
  // lines up with the numbers/times beneath it. Labels get +2ch of slack for
  // the header's uppercase transform, which renders wider per character than
  // the digits/colons the "ch" unit is calibrated against (+1 still collided).
  const wrongWidth = Math.max(WRONG_LABEL.length + 1, ...rows.map((row) => String(row.wrong_count).length)) + 1;
  const timeWidth = Math.max(TIME_LABEL.length + 1, ...rows.map((row) => formatDuration(row.elapsed_ms).length)) + 1;
  const header = `
    <div class="leaderboard-row leaderboard-row--header">
      <span class="leaderboard-rank"></span>
      <span class="leaderboard-name" style="max-width: ${nameWidth}ch"></span>
      <span class="leaderboard-wrong" style="width: ${wrongWidth}ch">${WRONG_LABEL}</span>
      <span class="leaderboard-time" style="width: ${timeWidth}ch">${TIME_LABEL}</span>
    </div>
  `;
  const body = rows.map((row, i) => `
    <div class="leaderboard-row">
      <span class="leaderboard-rank">${i + 1}</span>
      <span class="leaderboard-name" style="max-width: ${nameWidth}ch">${escapeHtml(row.users?.name ?? 'Anonymous')}</span>
      <span class="leaderboard-wrong" style="width: ${wrongWidth}ch">${row.wrong_count}</span>
      <span class="leaderboard-time" style="width: ${timeWidth}ch">${formatDuration(row.elapsed_ms)}</span>
    </div>
  `).join('');
  return header + body;
}

// ---------------------------------------------------------------------------
// Weekly leaderboard — a Postgres function (not a plain table/view) since it
// takes a "weeks ago" parameter: 0 = the current, still-in-progress week
// (Mon 00:00 so far), 1 = the most recently completed Mon-Sun week, whose
// result is final and never changes again once that week is over.
// ---------------------------------------------------------------------------

export function buildWeeklyLeaderboardPath(weeksAgo, limit = 10) {
  return `rpc/weekly_leaderboard?weeks_ago=${weeksAgo}&limit=${limit}`;
}

// Kept short so each stat column is only as wide as its numbers need,
// leaving the room for names on a narrow phone.
// The header is uppercase, whose letters run wider than a "ch", so label
// widths get an extra ch below.
const GAMES_LABEL = 'Games';
const AVG_WRONG_LABEL = 'Wrong';
const AVG_TIME_LABEL = 'Time';

// The Games column is hidden on narrow screens (see main.css); there, players
// still short of the prize threshold get a small "2/5" badge by their name
// instead, so the one thing the count is needed for stays visible.
export function renderWeeklyLeaderboardRows(rows, minGamesForPrize = 5) {
  if (rows.length === 0) return '';
  const nameWidth = Math.min(20, Math.max(1, ...rows.map((row) => (row.name ?? 'Anonymous').length)));
  const gamesWidth = Math.max(GAMES_LABEL.length + 1, ...rows.map((row) => String(row.games_played).length)) + 1;
  const wrongWidth = Math.max(AVG_WRONG_LABEL.length + 1, ...rows.map((row) => Number(row.avg_wrong).toFixed(1).length)) + 1;
  const timeWidth = Math.max(AVG_TIME_LABEL.length + 1, ...rows.map((row) => formatDuration(row.avg_elapsed_ms).length)) + 1;
  const header = `
    <div class="leaderboard-row leaderboard-row--header">
      <span class="leaderboard-rank"></span>
      <span class="leaderboard-name" style="max-width: ${nameWidth}ch"></span>
      <span class="leaderboard-games" style="width: ${gamesWidth}ch">${GAMES_LABEL}</span>
      <span class="leaderboard-wrong" style="width: ${wrongWidth}ch">${AVG_WRONG_LABEL}</span>
      <span class="leaderboard-time" style="width: ${timeWidth}ch">${AVG_TIME_LABEL}</span>
    </div>
  `;
  const body = rows.map((row, i) => `
    <div class="leaderboard-row">
      <span class="leaderboard-rank">${i + 1}</span>
      <span class="leaderboard-name" style="max-width: ${nameWidth}ch">${escapeHtml(row.name ?? 'Anonymous')}</span>
      ${row.games_played < minGamesForPrize ? `<span class="leaderboard-games-badge">${row.games_played}/${minGamesForPrize}</span>` : ''}
      <span class="leaderboard-games" style="width: ${gamesWidth}ch">${row.games_played}</span>
      <span class="leaderboard-wrong" style="width: ${wrongWidth}ch">${Number(row.avg_wrong).toFixed(1)}</span>
      <span class="leaderboard-time" style="width: ${timeWidth}ch">${formatDuration(row.avg_elapsed_ms)}</span>
    </div>
  `).join('');
  return header + body;
}
