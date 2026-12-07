// shared.js — small helpers used by both pages (app.js = public page, admin.js = admin page).

export const MAX_TEAMS = 14;

// Used until you save your own settings in admin.html
export const DEFAULT_SETTINGS = {
  name: "White Rainbow Codenames Cup",
  info: "Games are played in person on two play sets. Agree on a time with the other team, request a free slot in the schedule, and Vaclav, the organiser, approves it.",
  chatLink: "",
  registrationOpen: true,
  firstDay: "2026-12-07",
  lastDay: "2026-12-12",
  startTime: "00:00", // 00:00 until 00:00 = the whole day
  endTime: "00:00",   // "until 00:00" means until midnight
  slotMinutes: 60,
};

// Makes text safe to put into HTML, so a team called "<b>hi</b>" can't break the page
export function esc(text) {
  const safe = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(text ?? "").replace(/[&<>"']/g, (c) => safe[c]);
}

// ---------- dates and times ----------
// Times are saved as simple text like "2026-12-07T18:00" (local time in Romania).

function pad(n) {
  return String(n).padStart(2, "0");
}
function toDate(day) {            // "2026-12-07" -> Date
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function toDay(date) {            // Date -> "2026-12-07"
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function toMinutes(time) {        // "18:30" -> 1110
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}
function toTime(minutes) {        // 1110 -> "18:30"
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// Every time slot from the settings: ["2026-12-07T18:00", "2026-12-07T19:00", ...]
export function makeSlots(s) {
  const slots = [];
  const length = Number(s.slotMinutes) || 60;
  const start = toMinutes(s.startTime);
  let end = toMinutes(s.endTime);
  if (end <= start) end = 24 * 60; // "until 00:00" = until midnight
  const last = toDate(s.lastDay);
  for (let day = toDate(s.firstDay); day <= last && slots.length < 1000; day.setDate(day.getDate() + 1)) {
    for (let t = start; t + length <= end; t += length) {
      slots.push(`${toDay(day)}T${toTime(t)}`);
    }
  }
  return slots;
}

// "2026-12-07" -> "Mon 7 Dec"
export function dayLabel(day) {
  return toDate(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

// "2026-12-07T18:00" -> "Mon 7 Dec, 18:00–19:00"
export function slotLabel(slot, s) {
  const [day, time] = slot.split("T");
  const end = toTime(toMinutes(time) + (Number(s.slotMinutes) || 60));
  return `${dayLabel(day)}, ${time}–${end}`;
}

// The current time in the same text format, moved by some minutes
export function nowSlot(moveMinutes = 0) {
  const n = new Date(Date.now() + moveMinutes * 60000);
  return `${toDay(n)}T${toTime(n.getHours() * 60 + n.getMinutes())}`;
}

// Can't put this match at this time if another match already uses the same set then,
// or if one of its teams already plays another match at that time.
export function clashes(match, slot, set, matches) {
  return matches.some((other) =>
    other.id !== match.id && other.slot === slot &&
    (other.set === set || [other.teamA, other.teamB].some((id) => id && (id === match.teamA || id === match.teamB)))
  );
}

// ---------- results ----------

// Score of a match as numbers, e.g. { a: 2, b: 1 }, or null if it has no result yet.
// A disqualified team always loses 0–2.
export function score(match, teamsById) {
  const a = teamsById[match.teamA];
  const b = teamsById[match.teamB];
  if (!a || !b) return null;
  if (a.disqualified && !b.disqualified) return { a: 0, b: 2 };
  if (b.disqualified && !a.disqualified) return { a: 2, b: 0 };
  if (!match.result) return null;
  const [x, y] = match.result.split("-").map(Number);
  return { a: x, b: y };
}

// id of the team that won the match, or "" if nobody has won yet
export function winnerId(match, teamsById) {
  const sc = score(match, teamsById);
  if (!sc) return "";
  return sc.a > sc.b ? match.teamA : match.teamB;
}

// Group table, best team first.
// Order: matches won, then game difference, then games won. Disqualified teams are always last.
export function standings(group, teams, matches) {
  const teamsById = Object.fromEntries(teams.map((t) => [t.id, t]));
  const rows = teams
    .filter((t) => t.group === group)
    .map((t) => ({ team: t, played: 0, won: 0, lost: 0, gamesWon: 0, gamesLost: 0 }));
  const rowOf = (id) => rows.find((r) => r.team.id === id);

  for (const m of matches) {
    if (m.stage !== "group" || m.group !== group) continue;
    const sc = score(m, teamsById);
    const a = rowOf(m.teamA);
    const b = rowOf(m.teamB);
    if (!sc || !a || !b) continue;
    a.played++; b.played++;
    a.gamesWon += sc.a; a.gamesLost += sc.b;
    b.gamesWon += sc.b; b.gamesLost += sc.a;
    if (sc.a > sc.b) { a.won++; b.lost++; } else { b.won++; a.lost++; }
  }

  rows.sort((x, y) =>
    (x.team.disqualified ? 1 : 0) - (y.team.disqualified ? 1 : 0) ||
    y.won - x.won ||
    (y.gamesWon - y.gamesLost) - (x.gamesWon - x.gamesLost) ||
    y.gamesWon - x.gamesWon ||
    x.team.name.localeCompare(y.team.name)
  );
  return rows;
}
