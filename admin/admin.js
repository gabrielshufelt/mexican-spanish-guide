import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { CONFIG } from "../config.js?v=3";

const $app = document.getElementById("app");
const configured = !CONFIG.SUPABASE_URL.startsWith("PASTE");
const sb = configured ? createClient(new URL(CONFIG.SUPABASE_URL.trim()).origin, CONFIG.SUPABASE_KEY.trim()) : null;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y, m - 1, d + n)); };
const fmtDay = (s) => new Date(s + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
const needFor = (L) => 100 * (L - 1) * L / 2;
const levelOf = (xp) => { let L = 1; while (xp >= needFor(L + 1)) L++; return L; };
let DECK_SIZE = 977;

async function boot() {
  if (!configured) { $app.innerHTML = `<div class="card"><h2>Not set up yet</h2><p>Paste your Supabase URL and key into config.js (see SETUP.md).</p></div>`; return; }
  try { DECK_SIZE = (await (await fetch("../deck.json")).json()).length; } catch (_) {}
  const { data } = await sb.auth.getSession();
  if (!data.session) return viewLogin();
  const { data: ok } = await sb.rpc("is_admin");
  if (!ok) return viewLogin("This account isn't an admin. Add your email to the admins table (SETUP.md, step 3).");
  viewDashboard();
}

function viewLogin(msg = "") {
  $app.innerHTML = `
    <h1 style="margin-top:6vh">Apapachos · Admin</h1>
    <form class="card" id="f">
      <label for="em">Email</label><input id="em" type="email" autocomplete="username" required>
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required>
      <p class="error" id="err">${esc(msg)}</p>
      <button class="btn" type="submit">Sign in</button>
    </form>`;
  $app.querySelector("#f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: $app.querySelector("#em").value.trim(), password: $app.querySelector("#pw").value });
    if (error) { $app.querySelector("#err").textContent = error.message; return; }
    boot();
  });
}

async function viewDashboard() {
  const me = (await sb.auth.getUser()).data.user;
  const [{ data: states }, { data: msgs }, { data: subs }] = await Promise.all([
    sb.from("learner_state").select("user_id,state,updated_at").neq("user_id", me.id).order("updated_at", { ascending: false }).limit(1),
    sb.from("messages").select("*").order("id"),
    sb.from("push_subscriptions").select("user_id,tz,last_sent,created_at"),
  ]);
  const row = states?.[0];
  const S = row?.state;
  let logs = [];
  if (row) {
    const since = addDays(ymd(new Date()), -29);
    logs = (await sb.from("daily_log").select("*").eq("user_id", row.user_id).gte("day", since).order("day")).data || [];
  }
  const today = ymd(new Date());
  const todayLog = logs.find((l) => l.day === today);
  const learned = S ? Object.values(S.cards || {}).filter((c) => c.i >= 1).length : 0;
  const mastered = S ? Object.values(S.cards || {}).filter((c) => c.i >= 21).length : 0;
  const streakAlive = S && (S.lastDone === today || S.lastDone === addDays(today, -1) || (S.lastDone === addDays(today, -2)));
  const queued = (msgs || []).filter((m) => !m.shown_on && !m.pin_date);
  const pinned = (msgs || []).filter((m) => !m.shown_on && m.pin_date).sort((a, b) => a.pin_date.localeCompare(b.pin_date));
  const shown = (msgs || []).filter((m) => m.shown_on).sort((a, b) => b.shown_on.localeCompare(a.shown_on));
  const hasPush = (subs || []).some((s) => !row || s.user_id === row.user_id);

  $app.innerHTML = `
    <div class="top"><span class="brand">Apapachos · Admin</span><button class="x" id="out">Sign out</button></div>

    ${!S ? `<div class="card"><h3>No progress yet</h3><p class="muted">Once she signs in on her phone and does her first session, her progress shows up here.</p></div>` : `
    <div class="card">
      <h3>Today · ${fmtDay(today)}</h3>
      <p style="margin:0">
        <span class="status">${todayLog?.completed ? "✅ Done for today" : todayLog?.cards ? "⏳ In progress" : "💤 Not started yet"}</span>
        <span class="muted"> · ${todayLog?.cards || 0} cards · Memrise ${todayLog?.memrise ? "✓" : "—"}</span>
      </p>
      <p class="small muted" style="margin:6px 0 0">Last activity: ${new Date(row.updated_at).toLocaleString()}</p>
    </div>
    <div class="grid4" style="margin-bottom:16px">
      <div class="card"><b>🔥 ${streakAlive ? S.streak : 0}</b><span>streak (best ${S.best || 0})</span></div>
      <div class="card"><b>${learned}</b><span>words learned / ${DECK_SIZE}</span></div>
      <div class="card"><b>${mastered}</b><span>mastered (3+ wks)</span></div>
      <div class="card"><b>Lv ${levelOf(S.xp || 0)}</b><span>${S.xp || 0} XP</span></div>
    </div>
    <div class="card">
      <h3>Cards reviewed · last 30 days</h3>
      <p class="small muted" style="margin:0 0 10px">✓ under a bar = she finished the whole day (cards + Memrise).</p>
      <div class="chart" id="chart"></div>
    </div>`}

    <div class="card">
      <h3>Write a message</h3>
      <p class="small muted">She gets one message as a reward each day she finishes. Messages go out in order, unless you pin one to a date (birthdays, anniversaries…).</p>
      <label for="body">Message</label>
      <textarea id="body" rows="3" placeholder="¡Estoy muy orgulloso de ti! 💗"></textarea>
      <div class="row">
        <div><label for="pin">Show on a specific date (optional)</label><input id="pin" type="date"></div>
        <div class="addc"><button class="btn" id="add">Add</button></div>
      </div>
      <p class="error" id="merr"></p>
    </div>

    <div class="card">
      <h3>Up next (${queued.length + pinned.length})</h3>
      ${queued.length < 3 ? `<p class="small" style="color:var(--terracotta);font-weight:800">⚠️ Only ${queued.length} message${queued.length === 1 ? "" : "s"} left in the queue. Add a few more!</p>` : ""}
      ${pinned.map((m) => msgRow(m, `📌 ${fmtDay(m.pin_date)}`, true)).join("")}
      ${queued.map((m, i) => msgRow(m, `#${i + 1}`, true)).join("")}
      ${!queued.length && !pinned.length ? `<p class="muted">Nothing queued. On days with no message she sees a generic note instead.</p>` : ""}
    </div>

    <div class="card">
      <h3>Already seen</h3>
      ${shown.slice(0, 30).map((m) => msgRow(m, fmtDay(m.shown_on), false)).join("") || `<p class="muted">None yet.</p>`}
    </div>

    <div class="card">
      <h3>🔔 Reminders</h3>
      <p>${hasPush ? `Her phone is subscribed. Reminder goes out at 10 pm (${esc(subs.find((s) => !row || s.user_id === row.user_id)?.tz || "")}) on days she hasn't finished.` : "Her phone hasn't turned on reminders yet."}</p>
      <button class="btn secondary" id="test" ${hasPush ? "" : "disabled"}>Send her a test reminder now</button>
      <p class="small muted" id="tres"></p>
    </div>`;

  if (S) drawChart(logs, today);
  $app.querySelector("#out").onclick = async () => { await sb.auth.signOut(); boot(); };
  $app.querySelector("#add").onclick = async () => {
    const body = $app.querySelector("#body").value.trim();
    const pin = $app.querySelector("#pin").value || null;
    if (!body) { $app.querySelector("#merr").textContent = "Write something first 🙂"; return; }
    const { error } = await sb.from("messages").insert({ body, pin_date: pin });
    if (error) { $app.querySelector("#merr").textContent = error.message; return; }
    viewDashboard();
  };
  $app.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!confirm("Delete this message?")) return;
    await sb.from("messages").delete().eq("id", b.dataset.del);
    viewDashboard();
  });
  $app.querySelector("#test").onclick = async () => {
    const out = $app.querySelector("#tres"); out.textContent = "Sending…";
    const { data, error } = await sb.functions.invoke("daily-reminder", { body: { test: true } });
    out.textContent = error ? `Failed: ${error.message}` : `Sent to ${data.results.filter((r) => r.sent).length} device(s).`;
  };
}

function msgRow(m, meta, canDelete) {
  return `<div class="msg"><span class="meta">${esc(meta)}</span><p>${esc(m.body)}</p>${canDelete ? `<button class="x" data-del="${m.id}">Delete</button>` : ""}</div>`;
}

function drawChart(logs, today) {
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, i - 29));
  const by = Object.fromEntries(logs.map((l) => [l.day, l]));
  const vals = days.map((d) => by[d]?.cards || 0);
  const max = Math.max(10, ...vals);
  const el0 = document.getElementById("chart"); const W = Math.max(300, el0.clientWidth || 600), H = 200, padL = 30, padB = 34, padT = 8;
  const plotW = W - padL, plotH = H - padB - padT;
  const slot = plotW / days.length, bw = slot - 2; // 2px surface gap between bars
  const y = (v) => padT + plotH - (v / max) * plotH;
  const ticks = [0, Math.round(max / 2), max];
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cards reviewed per day, last 30 days">`;
  for (const t of ticks) svg += `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="#F0DCCB" stroke-width="1"/><text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="#8A6A60">${t}</text>`;
  days.forEach((d, i) => {
    const v = vals[i], x = padL + i * slot + 1, top = y(v), h = padT + plotH - top;
    if (v > 0) {
      const r = Math.min(4, h, bw / 2);
      svg += `<path d="M${x},${padT + plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${padT + plotH} Z" fill="#127C7C"/>`;
    }
    svg += `<rect x="${padL + i * slot}" y="${padT}" width="${slot}" height="${plotH + padB}" fill="transparent" data-i="${i}"/>`;
    if (by[d]?.completed) svg += `<text x="${x + bw / 2}" y="${padT + plotH + 14}" text-anchor="middle" font-size="11" fill="#3A1F1A" font-weight="800">✓</text>`;
    if ((29 - i) % 7 === 0) svg += `<text x="${x + bw / 2}" y="${H - 2}" text-anchor="middle" font-size="11" fill="#8A6A60">${fmtDay(d)}</text>`;
  });
  svg += `</svg>`;
  const table = `<table class="sr"><tr><th>Day</th><th>Cards</th><th>New words</th><th>Memrise</th><th>Finished</th></tr>${days.map((d) => `<tr><td>${d}</td><td>${by[d]?.cards || 0}</td><td>${by[d]?.new_words || 0}</td><td>${by[d]?.memrise ? "yes" : "no"}</td><td>${by[d]?.completed ? "yes" : "no"}</td></tr>`).join("")}</table>`;
  const el = document.getElementById("chart");
  el.innerHTML = svg + table + `<div class="tip hidden"></div>`;
  const tip = el.querySelector(".tip");
  el.querySelectorAll("rect[data-i]").forEach((r) => {
    const show = () => {
      const i = +r.dataset.i, d = days[i], l = by[d];
      tip.innerHTML = `${fmtDay(d)} · ${vals[i]} cards${l ? ` · ${l.new_words} new · Memrise ${l.memrise ? "✓" : "—"}${l.completed ? " · finished" : ""}` : ""}`;
      const box = el.getBoundingClientRect(), rb = r.getBoundingClientRect();
      tip.classList.remove("hidden");
      const half = tip.offsetWidth / 2;
      tip.style.left = `${Math.min(Math.max(rb.left - box.left + rb.width / 2, half), box.width - half)}px`;
      tip.style.top = `${(y(vals[i]) / H) * box.height}px`;
      tip.classList.remove("hidden");
    };
    r.addEventListener("mouseenter", show); r.addEventListener("click", show);
    r.addEventListener("mouseleave", () => tip.classList.add("hidden"));
  });
}

boot();
