// admin.js — the organiser page (admin.html).
// Only the Google account in ADMIN_EMAIL can change anything (firestore.rules checks this too).

import {
  db, auth, configured, ADMIN_EMAIL,
  doc, collection, onSnapshot, setDoc, updateDoc, deleteDoc, writeBatch,
  GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} from "./firebase.js";
import { DEFAULT_SETTINGS, esc, makeSlots, slotLabel, nowSlot, clashes, winnerId, standings } from "./shared.js";

let settings = { ...DEFAULT_SETTINGS };
let teams = [];
let matches = [];
let requests = [];
let teamsById = {};
let started = false;
let loadedTeams = false;
let loadedMatches = false;
let seenRequests = null; // request ids we already know about (null = page just opened)

const $ = (id) => document.getElementById(id);
const matchRef = (id) => doc(db, "matches", id);
const teamRef = (id) => doc(db, "teams", id);
const requestRef = (id) => doc(db, "requests", id);
const settingsRef = () => doc(db, "settings", "main");

// ---------- signing in ----------

if (!configured) {
  $("status").textContent = "Firebase isn't set up yet. Paste your config into firebase.js (see SETUP.md).";
} else {
  $("loginBtn").onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch((err) => toast(err.message, true));
  $("logoutBtn").onclick = () => signOut(auth);

  onAuthStateChanged(auth, (user) => {
    const isAdmin = !!user && user.email === ADMIN_EMAIL;
    $("loginBtn").hidden = !!user;
    $("logoutBtn").hidden = !user;
    $("panel").hidden = !isAdmin;
    if (!user) $("status").textContent = "Sign in with the organiser's Google account.";
    else if (!isAdmin) $("status").textContent = `${user.email} is not the organiser account.`;
    else $("status").textContent = `Signed in as ${user.email}.`;
    if (isAdmin && !started) start();
  });
}

// Start listening to the database (only after the organiser signed in)
function start() {
  started = true;
  onSnapshot(settingsRef(), (snap) => {
    if (!snap.exists()) {
      setDoc(settingsRef(), DEFAULT_SETTINGS); // first time: save the default settings
      return;
    }
    settings = { ...DEFAULT_SETTINGS, ...snap.data() };
    fillSettingsForm();
    render();
  });
  onSnapshot(collection(db, "teams"), (snap) => {
    teams = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    teams.sort((a, b) => a.createdAt - b.createdAt);
    loadedTeams = true;
    render();
  });
  onSnapshot(collection(db, "matches"), (snap) => {
    matches = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    matches.sort((a, b) => a.order - b.order);
    loadedMatches = true;
    render();
  });
  onSnapshot(collection(db, "requests"), (snap) => {
    requests = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    requests.sort((a, b) => a.createdAt - b.createdAt);
    notifyAboutNewRequests();
    render();
  });
}

function render() {
  teamsById = Object.fromEntries(teams.map((t) => [t.id, t]));
  renderRequests();
  renderMatches();
  renderTeams();
  updateFinal();
}

// ---------- booking requests from teams ----------

function renderRequests() {
  $("reqCount").textContent = requests.length;
  $("reqCount").hidden = !requests.length;
  document.title = requests.length ? `(${requests.length}) Organiser · Codenames Cup` : "Organiser · Codenames Cup";

  $("requestList").innerHTML = requests.map((r) => {
    const m = matches.find((x) => x.id === r.matchId);
    const who = teamsById[r.teamId]?.name || "a team";
    const problem = !m ? "This match no longer exists."
      : clashes(m, r.slot, r.set, matches) ? "This time is taken now, or one of the teams already plays then."
      : m.slot ? `Moves the booking from ${slotLabel(m.slot, settings)} · Set ${m.set}.` : "";
    return `<div class="request">
      <div><b>${m ? esc(m.label) : "Unknown match"}</b>${m ? `: <b class="red-t">${esc(teamName(m, "A"))}</b> vs <b class="blue-t">${esc(teamName(m, "B"))}</b>` : ""}</div>
      <div>${esc(slotLabel(r.slot, settings))} · Play set ${r.set} <span class="muted">· asked by ${esc(who)}</span></div>
      ${problem ? `<div class="muted">${esc(problem)}</div>` : ""}
      <div class="row">
        <button class="btn small" data-act="approve" data-id="${esc(r.id)}">Approve</button>
        <button class="btn small ghost" data-act="decline" data-id="${esc(r.id)}">Decline</button>
      </div>
    </div>`;
  }).join("") || `<p class="muted">No requests waiting.</p>`;
}

async function approve(id) {
  const r = requests.find((x) => x.id === id);
  const m = matches.find((x) => x.id === r.matchId);
  if (!m) return toast("That match doesn't exist any more. Decline the request.", true);
  if (clashes(m, r.slot, r.set, matches)) return toast("That time is taken now, or one of the teams already plays then. Decline the request.", true);
  const batch = writeBatch(db);
  batch.update(matchRef(m.id), { slot: r.slot, set: r.set }); // book the match
  batch.delete(requestRef(id));                                // and remove the request
  await batch.commit();
  toast("Approved and booked.");
}

// A pop-up on your device (while this page is open) when a new request arrives
function notifyAboutNewRequests() {
  const fresh = seenRequests ? requests.filter((r) => !seenRequests.includes(r.id)) : [];
  seenRequests = requests.map((r) => r.id);
  if (!fresh.length) return;
  const text = fresh.length === 1
    ? `${teamsById[fresh[0].teamId]?.name || "A team"} wants ${slotLabel(fresh[0].slot, settings)} · Set ${fresh[0].set}`
    : `${fresh.length} new booking requests`;
  toast("New request: " + text);
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("Codenames Cup: booking request", { body: text });
  }
}

$("notifyBtn").onclick = async () => {
  if (!("Notification" in window)) return toast("This browser can't show notifications.", true);
  const answer = await Notification.requestPermission();
  toast(answer === "granted" ? "Notifications are on." : "Notifications are blocked in this browser.", answer !== "granted");
};

// ---------- matches: booking, cancelling, results ----------

function teamName(match, which) {
  const team = teamsById[match["team" + which]];
  return team ? team.name : match["placeholder" + which] || "Removed team";
}

// Dropdown to choose a semifinal team by hand
function teamSelect(match, which) {
  const current = match["team" + which];
  const options = [`<option value="">${esc(match["placeholder" + which] || "—")}</option>`]
    .concat(teams.map((t) => `<option value="${esc(t.id)}" ${t.id === current ? "selected" : ""}>${esc(t.name)}</option>`));
  return `<select data-act="team${which}" data-id="${esc(match.id)}" aria-label="Team ${which}">${options.join("")}</select>`;
}

function slotSelect(match) {
  const options = [`<option value="">— not booked —</option>`];
  // only slots that haven't finished yet
  const endedBefore = nowSlot(-(Number(settings.slotMinutes) || 60));
  const slots = makeSlots(settings).filter((s) => s >= endedBefore);
  // keep the current booking in the list even if its time is over or not in the settings any more
  if (match.slot && !slots.includes(match.slot)) slots.unshift(match.slot);
  for (const slot of slots) {
    for (const set of [1, 2]) {
      const mine = match.slot === slot && match.set === set;
      if (!mine && clashes(match, slot, set, matches)) continue;
      options.push(`<option value="${slot}|${set}" ${mine ? "selected" : ""}>${esc(slotLabel(slot, settings))} · Set ${set}</option>`);
    }
  }
  return `<select data-act="slot" data-id="${esc(match.id)}" aria-label="Time">${options.join("")}</select>`;
}

function resultSelect(match) {
  const a = teamName(match, "A");
  const b = teamName(match, "B");
  const choices = [
    ["", "Not played yet"],
    ["2-0", `${a} wins 2–0`],
    ["2-1", `${a} wins 2–1`],
    ["1-2", `${b} wins 2–1`],
    ["0-2", `${b} wins 2–0`],
  ];
  const options = choices.map(([value, text]) =>
    `<option value="${value}" ${match.result === value ? "selected" : ""}>${esc(text)}</option>`);
  return `<select data-act="result" data-id="${esc(match.id)}" aria-label="Result">${options.join("")}</select>`;
}

function renderMatches() {
  $("matchRows").innerHTML = matches.map((m) => {
    const teamsHtml = m.stage === "semi"
      ? `<div class="row">${teamSelect(m, "A")} vs ${teamSelect(m, "B")}</div>`
      : `<b class="red-t">${esc(teamName(m, "A"))}</b> vs <b class="blue-t">${esc(teamName(m, "B"))}</b>`;
    const cancel = m.slot ? `<button class="btn ghost small" data-act="cancel" data-id="${esc(m.id)}">Cancel booking</button>` : "";
    return `<tr>
      <td><b>${esc(m.label)}</b><br>${teamsHtml}</td>
      <td><div class="row">${slotSelect(m)}${cancel}</div></td>
      <td>${resultSelect(m)}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="3" class="muted">No matches yet. Put the teams into groups, then press "Create group matches + playoffs".</td></tr>`;
}

// The final always has the two semifinal winners in it
function updateFinal() {
  const final = matches.find((m) => m.id === "final");
  if (!final || !loadedTeams || !loadedMatches) return;
  const winnerOf = (id) => {
    const semi = matches.find((m) => m.id === id);
    return semi ? winnerId(semi, teamsById) : "";
  };
  const a = winnerOf("semi1");
  const b = winnerOf("semi2");
  if (a !== final.teamA || b !== final.teamB) updateDoc(matchRef("final"), { teamA: a, teamB: b });
}

$("createBtn").onclick = async () => {
  const a = teams.filter((t) => t.group === "A");
  const b = teams.filter((t) => t.group === "B");
  if (a.length < 2 || b.length < 2) return toast("Each group needs at least 2 teams first (see Teams below).", true);
  if (matches.length && !confirm("This deletes ALL current matches, bookings and results, and makes new ones. Continue?")) return;

  const batch = writeBatch(db); // all changes are saved together
  const newIds = [];
  let order = 0;
  for (const [group, groupTeams] of [["A", a], ["B", b]]) {
    let number = 1;
    // everyone plays everyone: every pair of teams once
    for (let i = 0; i < groupTeams.length; i++) {
      for (let j = i + 1; j < groupTeams.length; j++) {
        const id = `${group}${number}`;
        newIds.push(id);
        batch.set(matchRef(id), {
          stage: "group", group, label: `Group ${group} · Match ${number}`,
          teamA: groupTeams[i].id, teamB: groupTeams[j].id, result: "", slot: "", set: 0, order: order++,
        });
        number++;
      }
    }
  }
  const playoffs = [
    ["semi1", "semi", "Semifinal 1", "Winner of group A", "Runner-up of group B"],
    ["semi2", "semi", "Semifinal 2", "Winner of group B", "Runner-up of group A"],
    ["final", "final", "Final", "Winner of semifinal 1", "Winner of semifinal 2"],
  ];
  for (const [id, stage, label, placeholderA, placeholderB] of playoffs) {
    newIds.push(id);
    batch.set(matchRef(id), { stage, group: "", label, teamA: "", teamB: "", placeholderA, placeholderB, result: "", slot: "", set: 0, order: 100 + order++ });
  }
  for (const m of matches) if (!newIds.includes(m.id)) batch.delete(matchRef(m.id));
  for (const r of requests) batch.delete(requestRef(r.id)); // old requests belong to old matches
  await batch.commit();
  toast("Matches created.");
};

$("semisBtn").onclick = async () => {
  const a = standings("A", teams, matches);
  const b = standings("B", teams, matches);
  if (!matches.some((m) => m.id === "semi1")) return toast("Create the matches first.", true);
  if (a.length < 2 || b.length < 2) return toast("Each group needs at least 2 teams.", true);
  await updateDoc(matchRef("semi1"), { teamA: a[0].team.id, teamB: b[1].team.id });
  await updateDoc(matchRef("semi2"), { teamA: b[0].team.id, teamB: a[1].team.id });
  toast("Semifinals filled from the group tables.");
};

// ---------- teams ----------

function renderTeams() {
  $("teamRows").innerHTML = teams.map((t) => `<tr>
    <td><b class="${t.disqualified ? "dq" : ""}">${esc(t.name)}</b>${t.disqualified ? ' <span class="badge">Disqualified</span>' : ""}<br>
      <span class="muted">${t.players.map(esc).join(", ")}</span></td>
    <td><select data-act="group" data-id="${esc(t.id)}" aria-label="Group">
      ${["", "A", "B"].map((g) => `<option value="${g}" ${t.group === g ? "selected" : ""}>${g ? "Group " + g : "No group"}</option>`).join("")}
    </select></td>
    <td><div class="row">
      <button class="btn small ${t.disqualified ? "ghost" : "red"}" data-act="dq" data-id="${esc(t.id)}">${t.disqualified ? "Undo disqualification" : "Disqualify"}</button>
      <button class="btn small ghost" data-act="editTeam" data-id="${esc(t.id)}">Edit</button>
      <button class="btn small ghost" data-act="deleteTeam" data-id="${esc(t.id)}">Delete</button>
    </div></td>
  </tr>`).join("") || `<tr><td colspan="3" class="muted">No teams yet.</td></tr>`;
}

// Change a team's name and players. Two small boxes pop up, one after the other.
async function editTeam(id) {
  const team = teamsById[id];

  const nameText = prompt("Team name:", team.name);
  if (nameText === null) return; // you pressed Cancel
  const playersText = prompt("Players, separated by commas:", team.players.join(", "));
  if (playersText === null) return;

  const name = nameText.trim().slice(0, 30);
  const players = playersText.split(",").map((p) => p.trim().slice(0, 30)).filter(Boolean);

  if (!name) return toast("The team name can't be empty.", true);
  if (players.length < 2 || players.length > 3) return toast("A team needs 2 or 3 players.", true);
  const sameName = teams.some((t) => t.id !== id && t.name.toLowerCase() === name.toLowerCase());
  if (sameName) return toast("Another team already has that name.", true);

  await updateDoc(teamRef(id), { name, players });
  toast("Team saved.");
}

$("drawBtn").onclick = async () => {
  if (teams.some((t) => t.group) && !confirm("Draw the groups again? The current groups will be replaced.")) return;
  const shuffled = teams.filter((t) => !t.disqualified).sort(() => Math.random() - 0.5);
  const batch = writeBatch(db);
  shuffled.forEach((t, i) => batch.update(teamRef(t.id), { group: i % 2 === 0 ? "A" : "B" }));
  await batch.commit();
  toast("Groups drawn. Now press \"Create group matches + playoffs\".");
};

// ---------- what happens when you change a dropdown ----------

document.addEventListener("change", async (event) => {
  const { act, id } = event.target.dataset;
  const value = event.target.value;
  try {
    if (act === "group") await updateDoc(teamRef(id), { group: value });
    if (act === "result") await updateDoc(matchRef(id), { result: value });
    if (act === "teamA") await updateDoc(matchRef(id), { teamA: value });
    if (act === "teamB") await updateDoc(matchRef(id), { teamB: value });
    if (act === "slot") {
      const [slot, set] = value ? value.split("|") : ["", "0"];
      await updateDoc(matchRef(id), { slot, set: Number(set) });
      toast(slot ? "Booked." : "Booking cancelled.");
    }
  } catch (err) {
    toast(err.message, true);
  }
});

// ---------- what happens when you click a button in a table ----------

document.addEventListener("click", async (event) => {
  const { act, id } = event.target.dataset;
  if (!act) return;
  try {
    if (act === "approve") await approve(id);
    if (act === "decline") {
      await deleteDoc(requestRef(id));
      toast("Request declined.");
    }
    if (act === "cancel") {
      await updateDoc(matchRef(id), { slot: "", set: 0 });
      toast("Booking cancelled.");
    }
    if (act === "dq") {
      const team = teamsById[id];
      if (!team.disqualified && !confirm(`Disqualify ${team.name}? All their matches will count as 0–2 losses.`)) return;
      await updateDoc(teamRef(id), { disqualified: !team.disqualified });
    }
    if (act === "editTeam") await editTeam(id);
    if (act === "deleteTeam") {
      if (!confirm(`Delete ${teamsById[id].name}? Their matches will show "Removed team".`)) return;
      await deleteDoc(teamRef(id));
    }
  } catch (err) {
    toast(err.message, true);
  }
});

// ---------- settings ----------

function fillSettingsForm() {
  $("sName").value = settings.name;
  $("sChat").value = settings.chatLink;
  $("sInfo").value = settings.info;
  $("sOpen").checked = settings.registrationOpen;
  $("sFirst").value = settings.firstDay;
  $("sLast").value = settings.lastDay;
  $("sStart").value = settings.startTime;
  $("sEnd").value = settings.endTime;
  $("sLen").value = settings.slotMinutes;
}

$("settingsForm").onsubmit = async (event) => {
  event.preventDefault();
  const chatLink = $("sChat").value.trim();
  if (chatLink && !chatLink.startsWith("https://")) return toast("The chat link must start with https://", true);
  if ($("sLast").value < $("sFirst").value) return toast("The last day can't be before the first day.", true);
  try {
    await setDoc(settingsRef(), {
      name: $("sName").value.trim() || DEFAULT_SETTINGS.name,
      info: $("sInfo").value.trim(),
      chatLink,
      registrationOpen: $("sOpen").checked,
      firstDay: $("sFirst").value || DEFAULT_SETTINGS.firstDay,
      lastDay: $("sLast").value || DEFAULT_SETTINGS.lastDay,
      startTime: $("sStart").value || DEFAULT_SETTINGS.startTime,
      endTime: $("sEnd").value || DEFAULT_SETTINGS.endTime,
      slotMinutes: Number($("sLen").value) || 60,
    });
    toast("Settings saved.");
  } catch (err) {
    toast(err.message, true);
  }
};

// ---------- small message at the bottom of the screen ----------

let toastTimer;
function toast(text, isError = false) {
  $("toast").textContent = text;
  $("toast").className = "toast" + (isError ? " err" : "");
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 3500);
}
