import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { CONFIG } from "./config.js?v=3";

const configured = !CONFIG.SUPABASE_URL.startsWith("PASTE");
const sb = configured ? createClient(new URL(CONFIG.SUPABASE_URL.trim()).origin, CONFIG.SUPABASE_KEY.trim()) : null;
const $app = document.getElementById("app");
const LS_STATE = "apapachos-state";
const LS_INTRO = "apapachos-intro";
let DECK = [];
let S = null;      // learner state
let user = null;
let revealed = false;

/* ---------- dates ---------- */
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y, m - 1, d + n)); };
const weekKey = (s) => { const [y, m, d] = s.split("-").map(Number); const dt = new Date(y, m - 1, d); dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); return ymd(dt); };
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Toronto";

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const html = (s) => { $app.innerHTML = s; window.scrollTo(0, 0); };
const on = (sel, fn, ev = "click") => { const el = $app.querySelector(sel); if (el) el.addEventListener(ev, fn); };

/* ---------- speech (Mexican voice if the phone has one) ---------- */
let voice = null;
function pickVoice() {
  const vs = window.speechSynthesis?.getVoices() || [];
  voice = vs.find((v) => v.lang === "es-MX") || vs.find((v) => v.lang === "es-US") || vs.find((v) => v.lang?.startsWith("es")) || null;
}
if ("speechSynthesis" in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function say(text) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "es-MX"; if (voice) u.voice = voice; u.rate = 0.9;
  speechSynthesis.speak(u);
}
const spokenWord = (w) => w.replace(/\(.*?\)/g, "").replace(/\s*\/\s*/g, ", ").replace(/\.\.\./g, "").trim();

/* ---------- levels & badges ---------- */
const LEVEL_NAMES = ["Principiante", "Curiosa", "Aprendiz", "Platicadora", "Chambeadora", "Echada pa'lante", "Bien chida", "Experta en tacos", "Casi chilanga", "Mexicana de corazón"];
const needFor = (L) => 100 * (L - 1) * L / 2; // XP needed to reach level L
function levelOf(xp) { let L = 1; while (xp >= needFor(L + 1)) L++; return L; }
const levelName = (L) => L <= LEVEL_NAMES.length ? LEVEL_NAMES[L - 1] : `Leyenda ${L}`;

const learnedCount = () => Object.values(S.cards).filter((c) => c.i >= 1).length;
const masteredCount = () => Object.values(S.cards).filter((c) => c.i >= 21).length;
const BADGES = [
  { id: "first", ic: "💗", name: "Primer apapacho", test: () => S.daysDone >= 1 },
  { id: "s3", ic: "🔥", name: "3 días", test: () => S.best >= 3 },
  { id: "s7", ic: "🌶️", name: "1 semana", test: () => S.best >= 7 },
  { id: "s14", ic: "🌵", name: "2 semanas", test: () => S.best >= 14 },
  { id: "s30", ic: "🌮", name: "1 mes", test: () => S.best >= 30 },
  { id: "s100", ic: "🏆", name: "100 días", test: () => S.best >= 100 },
  { id: "w25", ic: "🌱", name: "25 palabras", test: () => learnedCount() >= 25 },
  { id: "w100", ic: "📚", name: "100 palabras", test: () => learnedCount() >= 100 },
  { id: "w250", ic: "🪅", name: "250 palabras", test: () => learnedCount() >= 250 },
  { id: "w500", ic: "🦜", name: "500 palabras", test: () => learnedCount() >= 500 },
  { id: "m10", ic: "🎓", name: "10 Memrise", test: () => (S.memriseCount || 0) >= 10 },
  { id: "all", ic: "👑", name: "Todo el mazo", test: () => learnedCount() >= DECK.length },
];

/* ---------- state & sync ---------- */
const fresh = () => ({ v: 1, cards: {}, nextNew: 0, xp: 0, streak: 0, best: 0, lastDone: null, freezeWeek: null,
  onboarded: false, badges: [], session: null, daysDone: 0, memriseCount: 0, updatedAt: 0 });

async function loadState() {
  let local = null;
  try { local = JSON.parse(localStorage.getItem(LS_STATE)); } catch (_) {}
  if (local && local.uid !== user.id) local = null;
  const { data } = await sb.from("learner_state").select("state").eq("user_id", user.id).maybeSingle();
  const remote = data?.state;
  S = [remote, local].filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || fresh();
  S = { ...fresh(), ...S, uid: user.id };
}

let saveTimer = null;
function save(now = false) {
  S.updatedAt = Date.now();
  localStorage.setItem(LS_STATE, JSON.stringify(S));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(pushRemote, now ? 0 : 1200);
}
async function pushRemote() {
  if (!user) return;
  try {
    await sb.from("learner_state").upsert({ user_id: user.id, state: S, updated_at: new Date().toISOString() });
    const s = S.session;
    if (s) await sb.from("daily_log").upsert({ user_id: user.id, day: s.day, cards: s.done, new_words: s.newLearned,
      memrise: s.memrise, completed: s.completed, xp: s.xp, updated_at: new Date().toISOString() });
  } catch (e) { console.warn("sync failed, will retry", e); }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && S) pushRemote(); });

/* ---------- daily session ---------- */
function ensureSession() {
  const t = today();
  if (S.session && S.session.day === t) return;
  const leftoverNew = (S.session?.queue || []).filter((id) => !S.cards[id]);
  const due = Object.entries(S.cards).filter(([, c]) => c.d && c.d <= t)
    .sort((a, b) => a[1].d.localeCompare(b[1].d)).map(([id]) => Number(id)).slice(0, 20);
  const want = Math.min(Math.max(CONFIG.NEW_PER_DAY, 20 - due.length), 30 - due.length);
  const newIds = [...new Set(leftoverNew)].slice(0, want);
  while (newIds.length < want && S.nextNew < DECK.length) newIds.push(S.nextNew++);
  const queue = shuffle([...due, ...newIds]);
  S.session = { day: t, queue, total: queue.length, newIds, done: 0, newLearned: 0, memrise: false,
    completed: false, xp: 0, msg: null, freezeUsed: false, newBadges: [] };
  save();
}

function displayStreak() {
  const t = today();
  if (S.lastDone === t || S.lastDone === addDays(t, -1)) return S.streak;
  if (S.lastDone === addDays(t, -2) && S.freezeWeek !== weekKey(t)) return S.streak;
  return 0;
}

function addXP(n) {
  S.xp += n; S.session.xp += n;
  const el = document.createElement("div");
  el.className = "xp-pop"; el.textContent = `+${n} XP`;
  document.body.appendChild(el); setTimeout(() => el.remove(), 800);
}

function nextInterval(c, r) {
  if (r === "med") return c.i < 1 ? 1 : Math.max(2, Math.round(c.i * 1.5));
  return c.i < 5 ? 5 : Math.round(c.i * 2.5);
}
const intervalLabel = (d) => d === 1 ? "mañana" : `${d} días`;

function rate(r) {
  const s = S.session;
  const id = s.queue.shift();
  const c = S.cards[id] || { i: 0, d: null, r: 0, l: 0 };
  c.r++;
  if (r === "hard") {
    if (c.i > 0) c.l++;
    c.i = 0; c.d = today();
    s.queue.splice(Math.min(5, s.queue.length), 0, id);
    addXP(2);
  } else {
    c.i = nextInterval(c, r);
    c.d = addDays(today(), c.i);
    s.done++;
    let gain = 5;
    if (s.newIds.includes(id)) { s.newLearned++; gain += 5; }
    addXP(gain);
  }
  S.cards[id] = c;
  save();
  if (s.queue.length === 0) {
    if (s.memrise) return completeDay();
    return viewMemrise();
  }
  viewCard();
}

async function completeDay() {
  const s = S.session; const t = today();
  if (!s.completed) {
    if (S.lastDone === addDays(t, -1)) S.streak++;
    else if (S.lastDone === addDays(t, -2) && S.freezeWeek !== weekKey(t)) { S.streak++; S.freezeWeek = weekKey(t); s.freezeUsed = true; }
    else if (S.lastDone !== t) S.streak = 1;
    S.lastDone = t; S.best = Math.max(S.best, S.streak); S.daysDone = (S.daysDone || 0) + 1;
    s.completed = true;
    S.xp += 50; s.xp += 50;
    for (const b of BADGES) if (!S.badges.includes(b.id) && b.test()) { S.badges.push(b.id); s.newBadges.push(b.id); }
    try {
      const { data } = await sb.rpc("claim_daily_message", { p_day: t });
      s.msg = data ? { body: data, from: CONFIG.FROM_NAME } : null;
    } catch (_) { s.msg = null; }
    save(true);
    viewRewards(true);
    return;
  }
  viewRewards(false);
}

/* ---------- push reminders ---------- */
function urlB64(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((ch) => ch.charCodeAt(0)));
}
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
async function enableReminders() {
  if (!pushSupported()) throw new Error(isIOS() && !isStandalone()
    ? "Primero agrega Apapachos a tu pantalla de inicio y ábrelo desde ahí."
    : "Este navegador no soporta notificaciones.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Las notificaciones están bloqueadas. Actívalas en Ajustes → Notificaciones → Apapachos.");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(CONFIG.VAPID_PUBLIC_KEY) });
  const { error } = await sb.from("push_subscriptions").upsert({ endpoint: sub.endpoint, user_id: user.id, sub: sub.toJSON(), tz: TZ });
  if (error) throw new Error(error.message);
}
async function resyncReminders() {
  try {
    if (!pushSupported() || Notification.permission !== "granted") return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sb.from("push_subscriptions").upsert({ endpoint: sub.endpoint, user_id: user.id, sub: sub.toJSON(), tz: TZ });
  } catch (_) {}
}
const remindersOn = () => pushSupported() && Notification.permission === "granted";

/* ---------- views: onboarding ---------- */
function viewNotConfigured() {
  html(`<div class="card center"><h1>Apapachos</h1><p>Almost ready! Finish the Supabase setup in <b>SETUP.md</b> and paste your keys into <b>config.js</b>.</p></div>`);
}

function viewWelcome() {
  html(`
    <div style="margin-top:8vh" class="center">
      <img src="icons/icon-192.png" alt="" width="110" height="110" style="border-radius:26px;box-shadow:var(--shadow)">
      <h1 style="margin-top:18px">Apapachos</h1>
      <p class="muted">Español mexicano, un apapacho al día.</p>
    </div>
    <div class="card">
      <h3>¡Hola, ${esc(CONFIG.HER_NAME)}! 💗</h3>
      <p>${esc(CONFIG.FROM_NAME)} made this just for you. Every day takes about 20 minutes:</p>
      <ul class="steps">
        <li><span class="dot">1</span><span>Flashcards with real Mexican sentences</span></li>
        <li><span class="dot">2</span><span>One Memrise lesson (Spanish · Mexico)</span></li>
        <li><span class="dot">3</span><span>Your rewards and a little note</span></li>
      </ul>
    </div>
    <button class="btn" id="go">¡Vamos!</button>`);
  on("#go", () => { localStorage.setItem(LS_INTRO, "1"); route(); });
}

function viewInstall() {
  html(`
    <h2>Add it to your Home Screen</h2>
    <p>This lets Apapachos open like a real app and send you your daily reminder.</p>
    <div class="card">
      <ol class="how">
        <li>In Safari, tap the <b>Share</b> button
          <svg class="ios-share" viewBox="0 0 24 24" fill="none" stroke="#127C7C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>
          at the bottom of the screen.</li>
        <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        <li>Close Safari and open <b>Apapachos</b> from your Home Screen. 💗</li>
      </ol>
    </div>
    <button class="btn ghost" id="skip">Continue in the browser for now</button>`);
  on("#skip", () => { sessionStorage.setItem("skipInstall", "1"); route(); });
}

function viewLogin() {
  html(`
    <h1 style="margin-top:6vh">Inicia sesión</h1>
    <p class="muted">Use the email and password ${esc(CONFIG.FROM_NAME)} gave you. You only do this once.</p>
    <form class="card" id="f">
      <label for="em">Email</label><input id="em" type="email" autocomplete="username" required>
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required>
      <p class="error" id="err"></p>
      <button class="btn" type="submit">Entrar</button>
    </form>`);
  on("#f", async (e) => {
    e.preventDefault();
    const btn = $app.querySelector("button[type=submit]"); btn.disabled = true;
    const { data, error } = await sb.auth.signInWithPassword({ email: $app.querySelector("#em").value.trim(), password: $app.querySelector("#pw").value });
    if (error) { $app.querySelector("#err").textContent = "Hmm, that didn't work. Check your email and password."; btn.disabled = false; return; }
    user = data.user; await loadState(); route();
  }, "submit");
}

function viewOnbReminders() {
  html(`
    <h2 style="margin-top:4vh">🔔 Daily reminder</h2>
    <p>Every night at <b>10 pm</b> you'll get a little nudge, but only if you haven't practiced yet that day.</p>
    <div class="card center">
      <div style="font-size:60px">🌙</div>
      <p class="error" id="err"></p>
      <button class="btn" id="on">Turn on reminders</button>
      <button class="btn ghost" id="skip">Maybe later</button>
    </div>`);
  on("#on", async () => {
    try { await enableReminders(); S.remindersAsked = true; save(); viewOnbMemrise(); }
    catch (e) { $app.querySelector("#err").textContent = e.message; }
  });
  on("#skip", () => { S.remindersAsked = true; save(); viewOnbMemrise(); });
}

function viewOnbMemrise() {
  html(`
    <h2 style="margin-top:4vh">Set up Memrise</h2>
    <p>Step 2 every day is one Memrise lesson. Let's set it up now, it's free:</p>
    <div class="card">
      <ol class="how">
        <li>Tap the button below to open Memrise (or download the Memrise app from the App Store).</li>
        <li>Create a free account.</li>
        <li>When it asks which language, choose <b>Spanish (Mexico)</b> 🇲🇽.</li>
        <li>Pick your level and finish your <b>first lesson</b>.</li>
        <li>Come back here and tap <b>“I did my first lesson”</b>.</li>
      </ol>
      <a class="btn secondary" href="${esc(CONFIG.MEMRISE_URL)}" target="_blank" rel="noopener">Open Memrise</a>
    </div>
    <button class="btn" id="done">I did my first lesson ✓</button>`);
  on("#done", () => {
    ensureSession();
    S.onboarded = true; S.session.memrise = true; S.memriseCount = (S.memriseCount || 0) + 1;
    S.xp += 30; S.session.xp += 30;
    save(true);
    viewHome(true);
  });
}

/* ---------- views: main ---------- */
function viewHome(firstTime = false) {
  ensureSession();
  const s = S.session;
  const L = levelOf(S.xp), lo = needFor(L), hi = needFor(L + 1);
  const pct = Math.round(((S.xp - lo) / (hi - lo)) * 100);
  const streak = displayStreak();
  const cardsDone = s.queue.length === 0;
  let cta, action;
  if (!cardsDone) { cta = s.done > 0 ? `Continuar tarjetas (${s.queue.length} left)` : "Empezar tarjetas"; action = viewCard; }
  else if (!s.memrise) { cta = "Lección de Memrise"; action = viewMemrise; }
  else { cta = "Ver mis premios 🎉"; action = () => completeDay(); }
  const hour = new Date().getHours();
  const hi_ = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
  html(`
    <div class="top"><span class="brand">Apapachos</span><span class="pill">🔥 ${streak}</span></div>
    <h2>${hi_}, ${esc(CONFIG.HER_NAME)} 💗</h2>
    ${firstTime ? `<p class="muted">You're all set! Now let's do your first flashcards.</p>` : ""}
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px">
        <b>Nivel ${L} · ${esc(levelName(L))}</b><span class="muted small">${S.xp} XP</span>
      </div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <p class="small muted" style="margin:8px 0 0">${hi - S.xp} XP to level ${L + 1}</p>
    </div>
    <div class="card">
      <h3>Hoy</h3>
      <ul class="steps">
        <li class="${cardsDone ? "done" : ""}"><span class="dot">${cardsDone ? "✓" : "1"}</span><span class="label">Flashcards · ${s.done}/${s.total}</span></li>
        <li class="${s.memrise ? "done" : ""}"><span class="dot">${s.memrise ? "✓" : "2"}</span><span class="label">One Memrise lesson</span></li>
        <li class="${s.completed ? "done" : ""}"><span class="dot">${s.completed ? "✓" : "3"}</span><span class="label">Rewards</span></li>
      </ul>
    </div>
    ${s.completed ? `<p class="center"><b>¡Terminaste por hoy! 🎉</b><br><span class="muted">Come back tomorrow for more.</span></p>` : ""}
    <button class="btn" id="cta">${cta}</button>
    <button class="btn ghost" id="prog">Mi progreso</button>`);
  on("#cta", action);
  on("#prog", viewProgress);
}

function highlight(sentence, word) {
  const base = word.split("/")[0].replace(/\(.*?\)/g, "").replace(/[¿?¡!.]/g, "").trim().toLowerCase().split(" ")[0];
  if (!base) return esc(sentence);
  const stem = base.length > 4 && /(ar|er|ir|se)$/.test(base) ? base.slice(0, Math.max(3, base.length - 2)) : base;
  const norm = (t) => t.toLowerCase().replace(/[¿?¡!.,;:—"«»]/g, "");
  let doneHL = false;
  return sentence.split(" ").map((tok) => {
    if (!doneHL && norm(tok).startsWith(stem)) { doneHL = true; return `<b>${esc(tok)}</b>`; }
    return esc(tok);
  }).join(" ");
}

function viewCard() {
  const s = S.session;
  if (!s.queue.length) return viewHome();
  const id = s.queue[0];
  const card = DECK[id];
  const c = S.cards[id];
  const isNew = !c;
  revealed = false;
  const base = c || { i: 0 };
  const medD = nextInterval(base, "med"), easyD = nextInterval(base, "easy");
  const pct = Math.round((s.done / Math.max(1, s.total)) * 100);
  html(`
    <div class="progress-row">
      <button class="speak" id="back" aria-label="Back">✕</button>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <b class="small">${s.done}/${s.total}</b>
    </div>
    <div class="card flash">
      ${isNew ? `<span class="tag">NUEVA</span>` : ""}
      <div class="word">${esc(card.w)}</div>
      <div class="sentence">${highlight(card.s, card.w)}</div>
      <div style="margin-top:12px">
        <button class="speak" id="sw">🔊 palabra</button><button class="speak" id="ss">🔊 frase</button>
      </div>
      <div class="answer hidden" id="ans">
        <div class="meaning">${esc(card.m)}</div>
        <p class="muted" style="margin:0">${esc(card.t)}</p>
      </div>
    </div>
    <div id="controls">
      <button class="btn" id="show">Ver respuesta</button>
    </div>
    <p class="center small muted" style="margin-top:14px">How easily did you remember it?</p>`);
  on("#back", () => viewHome());
  on("#sw", () => say(spokenWord(card.w)));
  on("#ss", () => say(card.s));
  on("#show", () => {
    revealed = true;
    $app.querySelector("#ans").classList.remove("hidden");
    $app.querySelector("#controls").innerHTML = `
      <div class="rate">
        <button class="hard" data-r="hard">Difícil<small>otra vez</small></button>
        <button class="med" data-r="med">Más o menos<small>${intervalLabel(medD)}</small></button>
        <button class="easy" data-r="easy">Fácil<small>${intervalLabel(easyD)}</small></button>
      </div>`;
    $app.querySelectorAll(".rate button").forEach((b) => b.addEventListener("click", () => rate(b.dataset.r)));
  });
}

function viewMemrise() {
  const s = S.session;
  html(`
    <div class="top"><span class="brand">Apapachos</span><span class="pill">🔥 ${displayStreak()}</span></div>
    <div class="card center">
      <div style="font-size:54px">🎧</div>
      <h2>¡Tarjetas listas!</h2>
      <p>Now do <b>one lesson</b> of Spanish (Mexico) on Memrise. When you're done, come back and tap the button.</p>
      <a class="btn secondary" href="${esc(CONFIG.MEMRISE_URL)}" target="_blank" rel="noopener">Open Memrise</a>
    </div>
    <button class="btn" id="done">I did my lesson ✓</button>
    <button class="btn ghost" id="home">Back</button>`);
  on("#done", () => {
    if (!s.memrise) { s.memrise = true; S.memriseCount = (S.memriseCount || 0) + 1; addXP(30); save(); }
    if (s.queue.length === 0) completeDay(); else viewHome();
  });
  on("#home", () => viewHome());
}

const FALLBACK_NOTES = ["Cada palabra cuenta. ¡Estoy muy orgulloso de ti!", "Poquito a poquito se llega lejos. 💗", "¡Qué chido verte practicar todos los días!", "Hoy aprendiste algo nuevo. ¡Eso es todo!"];

function viewRewards(celebrate) {
  const s = S.session;
  const L = levelOf(S.xp), lo = needFor(L), hi = needFor(L + 1);
  const pct = Math.round(((S.xp - lo) / (hi - lo)) * 100);
  const note = s.msg || { body: FALLBACK_NOTES[new Date().getDate() % FALLBACK_NOTES.length], from: "Apapachos" };
  const newB = BADGES.filter((b) => s.newBadges.includes(b.id));
  html(`
    <div class="center" style="margin-top:2vh">
      <div style="font-size:56px">🔥</div>
      <div class="big-num">${S.streak}</div>
      <p class="muted" style="font-weight:800">día${S.streak === 1 ? "" : "s"} seguido${S.streak === 1 ? "" : "s"}</p>
      ${s.freezeUsed ? `<p class="small">❄️ A streak freeze saved your streak this week.</p>` : ""}
    </div>
    <div class="stats" style="margin:14px 0 16px">
      <div class="card"><b>${s.done}</b><span>tarjetas</span></div>
      <div class="card"><b>${s.newLearned}</b><span>palabras nuevas</span></div>
      <div class="card"><b>+${s.xp}</b><span>XP hoy</span></div>
    </div>
    <div class="card">
      <div style="display:flex;justify-content:space-between;margin-bottom:8px"><b>Nivel ${L} · ${esc(levelName(L))}</b><span class="muted small">${S.xp} XP</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>
    ${newB.length ? `<div class="card center"><h3>¡Nueva insignia!</h3><div class="badges" style="grid-template-columns:repeat(${Math.min(4, newB.length)},1fr)">${newB.map((b) => `<div class="badge on"><div class="ic">${b.ic}</div>${esc(b.name)}</div>`).join("")}</div></div>` : ""}
    <div class="note">
      <p>${esc(note.body)}</p>
      <div class="from">— ${esc(note.from)}</div>
    </div>
    <button class="btn" id="home" style="margin-top:18px">Listo 💗</button>`);
  on("#home", () => viewHome());
  if (celebrate) confetti();
}

function viewProgress() {
  const learned = learnedCount(), mastered = masteredCount();
  html(`
    <div class="top"><span class="brand">Mi progreso</span><button class="speak" id="home">✕</button></div>
    <div class="stats" style="margin-bottom:16px">
      <div class="card"><b>${learned}</b><span>palabras aprendidas</span></div>
      <div class="card"><b>${mastered}</b><span>dominadas</span></div>
      <div class="card"><b>${S.best}</b><span>mejor racha</span></div>
    </div>
    <div class="card">
      <h3>Tu mazo</h3>
      <div class="bar"><i style="width:${Math.round((learned / DECK.length) * 100)}%"></i></div>
      <p class="small muted" style="margin:8px 0 0">${learned} of ${DECK.length} words · “dominadas” = you won't see them for 3+ weeks</p>
    </div>
    <div class="card">
      <h3>Insignias</h3>
      <div class="badges">${BADGES.map((b) => `<div class="badge ${S.badges.includes(b.id) ? "on" : ""}"><div class="ic">${b.ic}</div>${esc(b.name)}</div>`).join("")}</div>
    </div>
    <div class="card small">
      <p><b>🔔 Reminders:</b> ${remindersOn() ? "on (10 pm)" : "off"}</p>
      ${remindersOn() ? "" : `<button class="btn secondary" id="rem">Turn on reminders</button><p class="error" id="err"></p>`}
      <p class="muted" style="margin-top:12px">❄️ One streak freeze per week: if you miss a single day, your streak is saved automatically.</p>
      <button class="btn ghost" id="exp">Download a backup</button>
      <button class="btn ghost" id="out">Sign out</button>
    </div>`);
  on("#home", () => viewHome());
  on("#rem", async () => { try { await enableReminders(); viewProgress(); } catch (e) { $app.querySelector("#err").textContent = e.message; } });
  on("#exp", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: "application/json" }));
    a.download = `apapachos-backup-${today()}.json`; a.click();
  });
  on("#out", async () => { await pushRemote(); await sb.auth.signOut(); localStorage.removeItem(LS_STATE); user = null; S = null; route(); });
}

/* ---------- confetti ---------- */
function confetti() {
  const cv = document.getElementById("confetti"); cv.classList.remove("hidden");
  const ctx = cv.getContext("2d"); const dpr = devicePixelRatio || 1;
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.scale(dpr, dpr);
  const cols = ["#E4007C", "#F2A900", "#127C7C", "#C65D3B", "#FFB3D9"];
  const ps = Array.from({ length: 140 }, () => ({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.5,
    vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3,
    w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, c: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of ps) { p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); }
    if (t - t0 < 3200) requestAnimationFrame(frame); else cv.classList.add("hidden");
  })(t0);
}

/* ---------- routing ---------- */
function route() {
  if (!configured) return viewNotConfigured();
  if (!user) {
    if (!localStorage.getItem(LS_INTRO)) return viewWelcome();
    if (isIOS() && !isStandalone() && !sessionStorage.getItem("skipInstall")) return viewInstall();
    return viewLogin();
  }
  if (!S.onboarded) return S.remindersAsked ? viewOnbMemrise() : viewOnbReminders();
  return viewHome();
}

async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  DECK = await (await fetch("deck.json")).json();
  if (configured) {
    const { data } = await sb.auth.getSession();
    user = data.session?.user || null;
    if (user) { await loadState(); resyncReminders(); }
  }
  route();
  // if she leaves the app open overnight, start a fresh day when she comes back
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && S?.session && S.session.day !== today() && !revealed) route();
  });
}
boot();
