// app.js — the public page (index.html).
// It listens to the database and redraws the page whenever something changes.
// Visitors can do two things here: register a team, and request a time slot for their match.

import { db, configured, doc, collection, onSnapshot, addDoc } from "./firebase.js";
import { DEFAULT_SETTINGS, MAX_TEAMS, esc, makeSlots, dayLabel, slotLabel, nowSlot, clashes, score, winnerId, standings } from "./shared.js";

let settings = { ...DEFAULT_SETTINGS };
let teams = [];      // [{ id, name, players, group, disqualified, createdAt }]
let matches = [];    // [{ id, stage, group, label, teamA, teamB, result, slot, set, order }]
let requests = [];   // [{ id, matchId, slot, set, teamId, createdAt }] waiting for the organiser
let teamsById = {};  // { teamId: team }
let chosen = null;   // the slot someone is requesting: { slot, set }
let openDays = null; // days that are opened in the schedule

const $ = (id) => document.getElementById(id);

drawBoard();
$("regForm").addEventListener("submit", register);
$("scheduleBody").addEventListener("click", openRequest);
// remember which days are open, so they stay open when the page redraws
$("scheduleBody").addEventListener("toggle", (event) => {
  const day = event.target.dataset.day;
  if (event.target.open) openDays.add(day); else openDays.delete(day);
}, true);
$("reqMatch").addEventListener("change", fillTeamChoice);
$("reqForm").addEventListener("submit", sendRequest);
$("reqClose").addEventListener("click", () => $("reqDialog").close());

if (!configured) {
  $("setup").hidden = false;
} else {
  // onSnapshot = "call me now and every time this changes"
  onSnapshot(doc(db, "settings", "main"), (snap) => {
    settings = { ...DEFAULT_SETTINGS, ...snap.data() };
    render();
  }, showError);
  onSnapshot(collection(db, "teams"), (snap) => {
    teams = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    teams.sort((a, b) => a.createdAt - b.createdAt);
    render();
  }, showError);
  onSnapshot(collection(db, "matches"), (snap) => {
    matches = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    matches.sort((a, b) => a.order - b.order);
    render();
  }, showError);
  onSnapshot(collection(db, "requests"), (snap) => {
    requests = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    render();
  }, showError);
}

function showError(err) {
  $("loadError").textContent = "Could not load data: " + err.message;
  $("loadError").hidden = false;
}

function registrationOpen() {
  return settings.registrationOpen && teams.length < MAX_TEAMS;
}

// ---------- drawing the page ----------

function render() {
  teamsById = Object.fromEntries(teams.map((t) => [t.id, t]));
  renderHeader();
  renderSchedule();
  renderGroups();
  renderPlayoffs();
  renderTeams();
}

function renderHeader() {
  document.title = settings.name;
  $("title").textContent = settings.name;
  $("brand").textContent = settings.name;
  $("info").textContent = settings.info;

  const chat = $("chat");
  chat.hidden = !settings.chatLink.startsWith("https://");
  chat.href = settings.chatLink;

  const chips = [
    `${teams.length} / ${MAX_TEAMS} teams`,
    registrationOpen() ? "Registration open" : "Registration closed",
    `${dayLabel(settings.firstDay)} – ${dayLabel(settings.lastDay)}`,
    "Best of 3",
  ];
  $("chips").innerHTML = chips.map((c) => `<span class="chip">${esc(c)}</span>`).join("");

  $("regBtn").disabled = !registrationOpen();
}

// One team name, coloured red (team A) or blue (team B)
function side(match, which) {
  const team = teamsById[match["team" + which]];
  const name = team ? team.name : match["placeholder" + which] || "Removed team";
  const colour = which === "A" ? "red-t" : "blue-t";
  return `<b class="${colour}${team?.disqualified ? " dq" : ""}">${esc(name)}</b>`;
}

// When a match is played, as text
function whenText(match, finished) {
  if (match.slot) return `${slotLabel(match.slot, settings)} · Set ${match.set}`;
  if (finished) return "Finished";
  const request = requests.find((r) => r.matchId === match.id);
  if (request) return `Requested ${slotLabel(request.slot, settings)} · Set ${request.set}, waiting for approval`;
  return "Not booked yet";
}

// A match as a small card: red team, score, blue team, and when it is
function matchCard(match) {
  const sc = score(match, teamsById);
  const winner = winnerId(match, teamsById);
  return `<li class="match">
    <span class="${winner && winner !== match.teamA ? "lose" : ""}">${side(match, "A")}</span>
    <span class="score">${sc ? `${sc.a}–${sc.b}` : "vs"}</span>
    <span class="right ${winner && winner !== match.teamB ? "lose" : ""}">${side(match, "B")}</span>
    <span class="meta"><span>${esc(match.label)}</span><span>${esc(whenText(match, !!sc))}</span></span>
  </li>`;
}

function renderSchedule() {
  // only slots that haven't finished yet
  const endedBefore = nowSlot(-(Number(settings.slotMinutes) || 60));
  const slots = makeSlots(settings).filter((s) => s >= endedBefore);

  const booked = {};  // "2026-12-07T18:00|1" -> match
  for (const m of matches) if (m.slot) booked[`${m.slot}|${m.set}`] = m;
  const pending = {}; // "2026-12-07T18:00|1" -> request
  for (const r of requests) pending[`${r.slot}|${r.set}`] = r;

  const days = [...new Set(slots.map((s) => s.split("T")[0]))];
  if (!openDays) openDays = new Set(days.slice(0, 1)); // at the start, only the first day is open

  $("scheduleBody").innerHTML = days.map((day) => {
    const daySlots = slots.filter((s) => s.startsWith(day));
    const free = daySlots.flatMap((s) => [`${s}|1`, `${s}|2`]).filter((k) => !booked[k] && !pending[k]).length;
    return `<details data-day="${day}" ${openDays.has(day) ? "open" : ""}>
      <summary><b>${esc(dayLabel(day))}</b> <span class="muted">${free} free</span></summary>
      <table class="slots">
        <thead><tr><th>Time</th><th>Play set 1</th><th>Play set 2</th></tr></thead>
        <tbody>
          ${daySlots.map((s) => `<tr>
            <td class="time">${esc(s.split("T")[1])}</td>
            ${[1, 2].map((set) => slotCell(s, set, booked[`${s}|${set}`], pending[`${s}|${set}`])).join("")}
          </tr>`).join("")}
        </tbody>
      </table>
    </details>`;
  }).join("") || `<p class="muted">No time slots left.</p>`;
}

// One cell of the schedule: a booked match, a request waiting for approval, or a free slot
function slotCell(slot, set, match, request) {
  if (match) {
    return `<td><span class="tag">${esc(match.label)}</span>${side(match, "A")} <span class="muted">vs</span> ${side(match, "B")}</td>`;
  }
  if (request) {
    const m = matches.find((x) => x.id === request.matchId);
    return `<td><span class="tag wait">Waiting for approval</span>${m ? `${side(m, "A")} <span class="muted">vs</span> ${side(m, "B")}` : ""}</td>`;
  }
  return `<td><span class="free">Free</span><button class="btn small ghost" data-slot="${slot}" data-set="${set}">Request</button></td>`;
}

function renderGroups() {
  $("groupsBody").innerHTML = ["A", "B"].map((g) => {
    const rows = standings(g, teams, matches);
    const groupMatches = matches.filter((m) => m.stage === "group" && m.group === g);
    const table = rows.length
      ? `<table class="table">
          <thead><tr><th>Team</th><th title="Matches played">Played</th><th title="Matches won">Won</th><th title="Matches lost">Lost</th><th title="Games won–lost">Games</th></tr></thead>
          <tbody>${rows.map((r, i) => `<tr>
            <td><span class="${r.team.disqualified ? "dq" : ""}">${i + 1}. ${esc(r.team.name)}</span>${r.team.disqualified ? ' <span class="badge">Disqualified</span>' : ""}</td>
            <td>${r.played}</td><td>${r.won}</td><td>${r.lost}</td><td>${r.gamesWon}–${r.gamesLost}</td>
          </tr>`).join("")}</tbody>
        </table>`
      : `<p class="muted">The groups haven't been drawn yet.</p>`;
    return `<div><h3>Group ${g}</h3>${table}<ul class="matches">${groupMatches.map(matchCard).join("")}</ul></div>`;
  }).join("");
}

function renderPlayoffs() {
  const get = (id) => matches.find((m) => m.id === id);
  const semis = [get("semi1"), get("semi2")].filter(Boolean);
  const final = get("final");
  if (!final) {
    $("playoffsBody").innerHTML = `<p class="muted">The semifinals and the final appear here once the group matches are made.</p>`;
    return;
  }
  const champion = teamsById[winnerId(final, teamsById)];
  $("playoffsBody").innerHTML = `
    ${champion ? `<div class="champ"><span>Champions</span><strong>${esc(champion.name)}</strong></div>` : ""}
    <div class="bracket">
      <ul class="matches">${semis.map(matchCard).join("")}</ul>
      <ul class="matches">${matchCard(final)}</ul>
    </div>`;
}

function renderTeams() {
  $("teamsBody").innerHTML = teams.map((t) => `
    <li class="team">
      <h3 class="${t.disqualified ? "dq" : ""}">${esc(t.name)}</h3>
      <p class="muted">${t.group ? "Group " + esc(t.group) : "Group not drawn yet"}${t.disqualified ? ' · <span class="badge">Disqualified</span>' : ""}</p>
      <p>${t.players.map(esc).join(", ")}</p>
    </li>`).join("") || `<li class="muted">No teams yet. Be the first.</li>`;
}

// ---------- requesting a time slot ----------

// Matches that could be played at this slot
function matchesFor(slot, set) {
  return matches.filter((m) =>
    teamsById[m.teamA] && teamsById[m.teamB] &&      // both teams are known
    !score(m, teamsById) &&                           // not finished yet
    !requests.some((r) => r.matchId === m.id) &&      // not already waiting for approval
    !clashes(m, slot, set, matches)                   // nobody else uses this slot, and both teams are free
  );
}

// Someone pressed "Request" on a free slot
function openRequest(event) {
  const button = event.target.closest("button[data-slot]");
  if (!button) return;
  chosen = { slot: button.dataset.slot, set: Number(button.dataset.set) };
  const options = matchesFor(chosen.slot, chosen.set);
  $("reqWhen").textContent = `${slotLabel(chosen.slot, settings)} · Play set ${chosen.set}`;
  $("reqMatch").innerHTML = options.map((m) => {
    const moving = m.slot ? " (moves your booking)" : "";
    return `<option value="${esc(m.id)}">${esc(m.label)}: ${esc(teamsById[m.teamA].name)} vs ${esc(teamsById[m.teamB].name)}${moving}</option>`;
  }).join("") || `<option value="">No open match fits this time</option>`;
  $("reqSend").disabled = !options.length;
  fillTeamChoice();
  $("reqDialog").showModal();
}

// "Your team" shows the two teams of the chosen match
function fillTeamChoice() {
  const m = matches.find((x) => x.id === $("reqMatch").value);
  $("reqTeam").innerHTML = m
    ? [m.teamA, m.teamB].map((id) => `<option value="${esc(id)}">${esc(teamsById[id].name)}</option>`).join("")
    : "";
}

async function sendRequest(event) {
  event.preventDefault();
  const matchId = $("reqMatch").value;
  if (!matchId || !chosen) return;
  $("reqSend").disabled = true;
  try {
    await addDoc(collection(db, "requests"), {
      matchId, slot: chosen.slot, set: chosen.set, teamId: $("reqTeam").value, createdAt: Date.now(),
    });
    sayIn("reqMsg", "Request sent. The organiser will approve it, and then it shows in the schedule.", "ok");
  } catch (err) {
    sayIn("reqMsg", "Could not send the request: " + err.message, "err");
  }
  $("reqDialog").close();
  $("reqSend").disabled = false;
}

// ---------- registering a team ----------

async function register(event) {
  event.preventDefault(); // stop the browser from reloading the page
  const name = $("teamName").value.trim();
  const players = [...document.querySelectorAll(".player")].map((input) => input.value.trim()).filter(Boolean);

  if (!configured) return say("The website isn't connected to Firebase yet.", "err");
  if (!registrationOpen()) return say("Sorry, registration is closed.", "err");
  if (!name) return say("Please give your team a name.", "err");
  if (players.length < 2) return say("A team needs at least 2 players.", "err");
  if (teams.some((t) => t.name.toLowerCase() === name.toLowerCase())) return say("That team name is already taken.", "err");

  $("regBtn").disabled = true;
  try {
    await addDoc(collection(db, "teams"), { name, players, group: "", disqualified: false, createdAt: Date.now() });
    event.target.reset();
    say(`Team ${name} is registered. Good luck, agents.`, "ok");
    if (settings.chatLink.startsWith("https://")) {
      const link = document.createElement("a");
      link.href = settings.chatLink;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "Join the group chat";
      $("regMsg").append(" ", link);
    }
  } catch (err) {
    say("Could not register: " + err.message, "err");
  }
  $("regBtn").disabled = !registrationOpen();
}

// Show a green (ok) or red (err) message box
function sayIn(id, text, kind) {
  $(id).className = "msg " + kind;
  $(id).textContent = text;
  $(id).hidden = false;
}
function say(text, kind) {
  sayIn("regMsg", text, kind);
}

// ---------- the word board picture in the header ----------

function drawBoard() {
  const words = "RAINBOW SPY MOUNTAIN WHITE AGENT SNOW BRIDGE CLUE ROMANIA FOREST KEY CASTLE PIANO GHOST RIVER MOON ROCKET CROWN TRAIN WINTER CARD CODE STAR LOCK MASK".split(" ");
  // r = red agent, b = blue agent, n = bystander, x = assassin, . = not guessed yet
  const colours = "r.b.n.r..xb.rn..b.r.b..n.";
  $("board").innerHTML = words.map((word, i) => {
    const c = colours[i] === "." ? "" : colours[i];
    return `<div class="word ${c}" style="animation-delay:${i * 35}ms">${word}</div>`;
  }).join("");
}
