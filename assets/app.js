"use strict";
const L = window.IeltsLogic;
const Sync = window.IeltsSync;
const account = window.IeltsAccount.createAccount(window.IELTS_CONFIG || {});
const $app = document.getElementById("app");
const LS_KEY = "ielts7-state-v1";
const LS_VER = "ielts7-version-v1";
/* Version of THIS shell (the code actually running), embedded at build
   time and bumped with index.html ?v= / sw CACHE_VERSION / version.json.
   checkUpdate must compare the remote version against this, NOT against
   VERSION: VERSION is fetched network-first from version.json at boot,
   so comparing remote to it compared the server to itself and the
   update banner could never appear -- stale cached shell, new version
   number displayed ("假新版", caught 2026-12-22 friends page). */
const SHELL_VERSION = "1.3.552";
/* iOS Safari private mode / full storage: localStorage.setItem throws
   QuotaExceededError. Bookkeeping writes (version marker, sync meta,
   update-dismissed) must never break boot, the update button, or an
   action that already succeeded — the unguarded boot write used to land
   in the content-load catch and show a false 课本没打开 retry loop, and
   the unguarded update-button write left it stuck on 更新中… forever. */
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
function lsRemove(k) { try { localStorage.removeItem(k); } catch (e) {} }
/* 夜晚护眼 (boss 2026-12-23 11:57): default white; toggle in 我的
   switches whole app to warm low-brightness dark. Persisted on
   this device; applied before first render, kept across reloads. */
const LS_NIGHT = "ielts7-night-v1";
function nightOn() { return lsGet(LS_NIGHT) === "1"; }
function applyNight() {
  const on = nightOn();
  if (document.documentElement) document.documentElement.dataset.night = on ? "1" : "0";
  if (document.querySelectorAll) document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    m.setAttribute("content", on ? "#211D19" : "#F2F2F7");
  });
}
applyNight();
let CONTENT = null, QUIZ = null, VERSION = null;
let syncConflict = null, syncStatus = "", authMsg = "";
/* True while the last localStorage write failed (private mode / quota):
   bannered on every page by render(), cleared by the next good save. */
let storageFailed = false;
let view = { name: "home" };
/* Normal app navigation (1.2.4): four root tabs (home/courses/records/mine)
   switch by replacing history, never stacking. Sub-pages (resource detail,
   bedtime, account, profile, privacy, learning flow) push onto navStack and
   browser history, so the on-screen ← 返回 and the phone/browser back
   gesture both return to the previous page. */
const TAB_VIEWS = ["home", "courses", "records", "mine"];
/* Boss 2026-12-24: swipe left/right across the four main pages.
   更多功能 is a 负一屏 half-screen drawer pulled from the left
   (right-swipe on 学习, ☰ entry, or the 我的 row) — not a page. */
const SWIPE_PAGES = ["home", "courses", "records", "mine"];
let drawerOpen = false, drawerP = 0, widgetWord = null, widgetFlipped = false,
  widgetPattern = null;
const LS_GUEST = "ielts7-guest-v1";
let navStack = [], historyDepth = 0, suppressPop = false, authBusy = false,
  authMode = "otp", otpEmail = "", otpCooldownUntil = 0, otpTick = null,
  deleteBusy = "", lastRunSyncMode = "", deleteLocalStamp = null,
  deleteLocalAborted = false;
function isTab(name) { return TAB_VIEWS.includes(name); }
function activeTab() {
  if (isTab(view.name)) return view.name;
  if (["flow", "welcome"].includes(view.name)) return null;
  /* Sub-pages entered from more than one tab (睡前听力 from both
     学习 and 我的) must light the tab the user actually came from —
     a fixed mapping lit 学习 even when entered from 我的 (boss
     screenshot self-check 2026-12-21). Walk the nav stack back to
     the nearest root tab; fall back to the fixed mapping only when
     there is no stack (deep link / restored history). */
  for (let i = navStack.length - 1; i >= 0; i--) {
    if (isTab(navStack[i].name)) return navStack[i].name;
  }
  if (view.name === "bedtime" || view.name === "more") return "home";
  if (["resource", "lesson"].includes(view.name)) return "courses";
  if (["account", "profile", "privacy", "privacy-policy", "terms", "about", "friends", "friend-profile",
       "spotcheck", "reviewlist"].includes(view.name)) return "mine";
  return null;
}
function guestChosen() { try { return localStorage.getItem(LS_GUEST) === "1"; } catch (e) { return false; } }
function hasAnyProgress() { return !!(S.started || Sync.hasProgress(S)); }
/* Login first: a brand-new, logged-out user who has not chosen guest mode
   sees the welcome screen. Logged-in, guest-chosen, or anyone with existing
   (e.g. imported) progress goes straight in — data is never held hostage. */
function shouldWelcome() {
  /* No-login local mode (boss 2026-12-24): open straight into 学习. */
  return false;
}
function historySnapshot() { return { ielts: true, view: view, stack: navStack, depth: historyDepth }; }
function writeHistory(push) {
  try {
    if (typeof history === "undefined") return;
    const url = (typeof location !== "undefined" && location.pathname)
      ? location.pathname + (location.search || "") : undefined;
    history[push ? "pushState" : "replaceState"](historySnapshot(), "", url);
  } catch (e) { /* file:// etc: in-app stack still works */ }
}
/* Scroll position (1.2.5): opening any sub-page or switching tabs starts
   at the top (title + ← 返回 visible); going back restores where the
   previous page was scrolled to. Positions live on the view objects in
   navStack/history snapshots, plus a per-view map for root tabs. */
let scrollPositions = {};
/* Last flow step/question context flowShell scrolled to the top for. */
let lastFlowScrollKey = null;
function viewScrollKey(v) {
  return v.name + (v.id != null ? ":" + v.id : "") +
    (v.name === "flow" ? ":" + v.day + ":" + v.stepIdx : "");
}
function currentScrollY() {
  return (typeof window !== "undefined" && (window.scrollY || window.pageYOffset)) || 0;
}
function scrollPageTo(y) {
  if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, y || 0);
}
function rememberScroll() {
  const y = currentScrollY();
  view.scrollY = y; scrollPositions[viewScrollKey(view)] = y;
}
function restoreScroll(v) {
  scrollPageTo(v && typeof v.scrollY === "number" ? v.scrollY
    : (scrollPositions[viewScrollKey(v)] || 0));
}
function navigate(next, opts) {
  opts = opts || {};
  /* Deleted login/account/friends routes: stale entries land safely. */
  if (next.name === "welcome") next = { name: "home" };
  if (["account", "friends", "friend-profile"].includes(next.name))
    next = { name: "mine" };
  if (next.name === "more") { openDrawer(); return; }
  if (drawerOpen) closeDrawer();
  stopRecording(); /* leaving the page must never leave the mic running */
  stopSpeech(); /* nor leave the old page's voice reading over the new one */
  /* Bedtime started from the 负一屏 widget plays while view is still
     home/mine: leaving for any non-bedtime page must stop it too,
     or it reads over the flow/other tabs with no stop button. */
  if (next.name !== "bedtime") stopBedtime();
  rememberScroll();
  if (opts.tab || (isTab(next.name) && !opts.push)) {
    navStack = []; view = next; writeHistory(false);
  } else {
    /* Stamp the outgoing page's scroll into its history entry first, so
       the phone/browser back gesture restores it too. */
    writeHistory(false);
    navStack.push(view); view = next; historyDepth++; writeHistory(true);
  }
  render();
  scrollPageTo(0);
}
function goBack() {
  /* Back with the 负一屏 open closes the drawer, it must not also
     navigate the page hiding underneath it. */
  if (drawerOpen) { closeDrawer(); return; }
  stopRecording();
  stopSpeech();
  stopBedtime();
  rememberScroll();
  if (navStack.length) {
    view = navStack.pop();
    if (view.name === "welcome" && !shouldWelcome()) view = { name: "home" };
    render();
    restoreScroll(view);
    if (historyDepth > 0) {
      historyDepth--; suppressPop = true;
      try { history.back(); } catch (e) { suppressPop = false; }
      setTimeout(() => { suppressPop = false; }, 300);
    } else writeHistory(false);
  } else if (isTab(view.name) && view.name !== "home") {
    /* Root tabs do not stack, but back from 课程/记录/我的 lands on 学习:
       学习 → 课程 → 资料详情 → 返回 → 返回 ends back at 学习. */
    view = { name: "home" }; writeHistory(false); render(); restoreScroll(view);
  } else if (!isTab(view.name)) {
    view = { name: "home" }; writeHistory(false); render(); restoreScroll(view);
  }
}
function backHeader(title) {
  return `<div class="back-row"><button class="back-btn" data-act="back"
    aria-label="返回上一页">← 返回</button>${title ? `<h2>${esc(title)}</h2>` : ""}</div>`;
}
function renderWelcome() {
  /* Login/welcome interface deleted: go straight to 学习. */
  view = { name: "home" }; renderHome();
}
let noSound = false, bedtimeTimer = null, bedtimeTick = null, gameTimer = null, recallTick = null, readingTick = null, recorder = null, recChunks = [], recUrl = null, recUrlKey = null;
function stopRecallTick() {
  if (recallTick) { clearInterval(recallTick); recallTick = null; }
}
function updateRecallClock(deadline) {
  const el = document.getElementById("recall-clock");
  if (!el) return;
  const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const text = `还剩约 ${left} 秒，超时没关系，这个词会再出现。`;
  if (el.textContent !== text) el.textContent = text;
}
/* Same static-countdown trap in the reading step: "约 X 秒后「下一段」
   按钮会自动出现" was computed once at render and never ticked, so it
   still promised the full wait right up to the button appearing. Tick
   only that line, like the recall clock. */
function stopReadingTick() {
  if (readingTick) { clearInterval(readingTick); readingTick = null; }
}
/* Same trap on the bedtime clock: picking 20 minutes showed a static
   "20:00", then playback replaced it with just the current word, so
   how much time was left (and when it would auto-stop) was invisible.
   Tick only that line, like the recall/reading clocks. */
function clearBedtimeTick() {
  if (bedtimeTick) { clearInterval(bedtimeTick); bedtimeTick = null; }
}
/* pass 71: the clock is time only — the current word used to be
   glued into the 56px timer line and wrapped it. Now-playing is
   its own quiet row, updated by the same tick. */
function bedtimeClockText() {
  if (!bedtimeState.playing) return bedtimeState.minutes + ":00";
  const left = Math.max(0, Math.ceil((bedtimeState.endsAt - Date.now()) / 1000));
  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
  return mm + ":" + ss;
}
function updateBedtimeClock() {
  const el = document.getElementById("bedtime-clock");
  if (!el) return;
  const text = bedtimeClockText();
  if (el.textContent !== text) el.textContent = text;
  const now = document.getElementById("bedtime-now");
  if (now) {
    const label = bedtimeState.playing
      ? (bedtimeState.label || "播放中…") : "今晚清单";
    if (now.textContent !== label) now.textContent = label;
  }
}
function updateReadingClock(readAt, needSec) {
  const el = document.getElementById("reading-clock");
  if (!el) return;
  const left = Math.max(1,
    needSec - Math.floor((Date.now() - readAt) / 1000));
  const text = `慢慢读这一段，约 ${left} 秒后「下一段」按钮会自动出现。也可以点上面的播放听一遍。`;
  if (el.textContent !== text) el.textContent = text;
}

function freshState() {
  return { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0, gameCorrect: 0, byCategory: [] },
    quizDone: {}, notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [], resume: null, seeded: false, started: false,
    phonemeOffset: null, hidePhonetic: false,
    profile: Sync.defaultProfile(), _meta: { updatedAt: null } };
}
/* The exact localStorage copy this window last read or wrote. Two
   windows/tabs share localStorage: without tracking the base copy, an
   idle window holding stale in-memory state would save it over the
   progress just made in the other window (and upload it to the cloud). */
let lastStateRaw = null;
let S = loadState();
function loadState() {
  try { const raw = localStorage.getItem(LS_KEY);
    lastStateRaw = raw;
    if (raw) return Sync.sanitizeState(JSON.parse(raw), freshState()) || freshState(); }
  catch (e) { /* corrupted storage -> fresh */ }
  return freshState();
}
const LS_SYNC = "ielts7-sync-v1";
function syncMeta() {
  try { const m = JSON.parse(localStorage.getItem(LS_SYNC) || "{}");
    return m && typeof m === "object" && !Array.isArray(m) ? m : {}; }
  catch (e) { return {}; }
}
function setSyncMeta(m) { lsSet(LS_SYNC, JSON.stringify(m)); }
/* save() stamps the local change time used by sync merge; save(false) is for
   applying cloud state / bookkeeping that must not look like a local edit. */
function save(stamp) {
  if (stamp !== false) {
    S._meta = S._meta || {};
    S._meta.updatedAt = new Date().toISOString();
  }
  const raw = JSON.stringify(S);
  try { localStorage.setItem(LS_KEY, raw); lastStateRaw = raw; storageFailed = false; }
  /* Not syncStatus: that renders as small muted text on 我的/账号 only,
     so a guest in private mode learned a whole lesson with no visible
     warning and lost it on close. render() banners storageFailed on
     whatever page is showing until a save succeeds again. */
  catch (e) { storageFailed = true; }
  if (stamp !== false) scheduleSync();
}
/* Another window wrote newer progress. Adopt it only when it was built
   on top of the exact copy this window last saw (storage event
   oldValue === lastStateRaw): a stale window overwriting storage has a
   fresh timestamp but an older base, and adopting that would throw
   away this window's newer progress. On visibility resume the chain is
   unknown (events may have been missed while frozen), so there the
   stored copy must be strictly newer than ours. Adoption is a state
   replacement like an import: bump stateGen and cancel queued sync so
   this window does not upload the adopted copy or clear a hold the
   other window set; the window that made the change syncs it itself. */
function adoptExternalState(raw, oldRaw) {
  if (!raw || raw === lastStateRaw) return false;
  if (oldRaw !== undefined && oldRaw !== lastStateRaw) return false;
  let incoming = null;
  try { incoming = Sync.sanitizeState(JSON.parse(raw), freshState()); }
  catch (e) { return false; }
  if (!incoming) return false;
  const ts = v => { const t = Date.parse(v && v._meta && v._meta.updatedAt);
    return isNaN(t) ? 0 : t; };
  if (oldRaw === undefined ? ts(incoming) <= ts(S) : ts(incoming) < ts(S))
    return false;
  /* State replacement under playing audio: a bedtime loop started in
     this window holds its pre-adoption item list in a closure, so it
     kept speaking words the adopted progress has unlearned or due
     today (answers read aloud before their test). Stop audio first,
     like navigate/goBack do. */
  stopBedtime(); stopSpeech(); stopRecording();
  S = incoming;
  lastStateRaw = raw;
  stateGen++;
  clearTimeout(syncTimer);
  if (syncQueued) {
    const waiters = syncWaiters;
    syncQueued = false; syncQueuedMode = null; syncWaiters = [];
    queuedPullStamp = null; queuedSyncUserId = null;
    waiters.forEach(w => w.resolve(false));
  }
  migratePhonemeQueue();
  if (view.name === "flow") {
    const r = S.resume;
    if (r && (r.day !== view.day || r.stepIdx !== view.stepIdx))
      view = { name: "flow", day: r.day, stepIdx: r.stepIdx };
    else if (!r) view = { name: "home" };
  }
  if (view.name === "welcome" && !shouldWelcome()) view = { name: "home" };
  if (CONTENT) { render(); if (drawerOpen) refreshDrawer(); }
  return true;
}
function touchActivity() {
  const t = L.todayStr();
  if (!S.activityDates.includes(t)) S.activityDates.push(t);
}
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

/* ---------- speech ---------- */
let cachedVoices = [];
function refreshVoices() {
  try { cachedVoices = speechSynthesis.getVoices() || []; } catch (e) { cachedVoices = []; }
}
if ("speechSynthesis" in window) {
  refreshVoices(); /* iOS loads voices async; warm the cache early */
  speechSynthesis.onvoiceschanged = refreshVoices;
  /* iOS only unlocks speech inside a user gesture: resume on first tap. */
  document.addEventListener("pointerdown", function unlock() {
    try { speechSynthesis.resume(); refreshVoices(); } catch (e) {}
    document.removeEventListener("pointerdown", unlock);
  });
}
function pickVoice() {
  if (!cachedVoices.length) refreshVoices();
  const norm = v => (v.lang || "").replace("_", "-").toLowerCase();
  return cachedVoices.find(v => norm(v) === S.voice.toLowerCase()) ||
         cachedVoices.find(v => norm(v).startsWith(S.voice.toLowerCase())) ||
         cachedVoices.find(v => norm(v).startsWith("en")) || null;
}
/* Only the latest speak() may report success/failure: tapping another play
   button cancels the previous utterance, and its "interrupted" error used
   to raise a false 没听到声音 banner that stayed up while the new one played. */
let speakSeq = 0;
/* Leaving a page/step stops its narration: a long listening text kept
   reading over the next step/tab after 下一步/返回/切页签, with no stop
   button anywhere to silence it. speakSeq++ so the cancelled utterance
   cannot raise a false 没听到声音 banner on the new page. */
function stopSpeech() {
  speakSeq++;
  if ("speechSynthesis" in window) { try { speechSynthesis.cancel(); } catch (e) {} }
}
function speak(text, slow, onDone) {
  /* Nothing the English voice can say (empty / punctuation / Chinese
     only): an utterance for it errors or stays silent and the failure
     path raises a false 没听到声音 banner (and would stop the bedtime
     loop). Report success without touching the banner state. */
  if (!/[A-Za-z0-9]/.test(String(text || ""))) {
    if (onDone) onDone(true); return; }
  /* Tapping listen while the mic is still recording fed the TTS voice
     straight into the clip, so the playback comparison compared
     against a mix of both voices. End the recording first (its clip
     is kept), and pause any clip playback for the same reason. A
     recording still waiting on the mic permission prompt counts too:
     granting it after tapping listen started the mic mid-sentence. */
  if (isRecording() || recStarting) stopRecording();
  const recPlay = document.getElementById("rec-play");
  if (recPlay && typeof recPlay.pause === "function") recPlay.pause();
  const seq = ++speakSeq;
  if (!("speechSynthesis" in window)) { noSound = true; if (onDone) onDone(false);
    render(); if (drawerOpen) refreshDrawer(); return; }
  try {
    const wasSpeaking = speechSynthesis.speaking || speechSynthesis.pending;
    speechSynthesis.cancel();
    speechSynthesis.resume(); /* iOS leaves the queue paused after calls */
    /* Queue sentence-sized chunks: one long utterance stalls mid-sentence
       in Chrome, so the tail of long listening texts was never heard. */
    const chunks = L.speechChunks(text);
    const v = pickVoice();
    let done = false, started = false, ended = 0, queuedAt = 0;
    const finish = ok => { if (!done && seq === speakSeq) { done = true;
      const wasNoSound = noSound;
      noSound = !ok; /* a successful play clears the no-sound banner */
      /* The cap/never-started timeouts declare this read over while a
         hung engine may still hold it queued/speaking: cancel before
         onDone so the voice cannot keep reading behind the next item
         (and a synchronous onDone speak is not cancelled by us). */
      try { speechSynthesis.cancel(); } catch (err) {}
      if (onDone) onDone(ok);
      /* Failure must surface the banner even when the caller passed onDone
         (every play button does): gating render on !onDone meant tapping
         ▶ with broken TTS set noSound silently and showed nothing, so the
         user just kept tapping a dead button. Bedtime renders itself. */
      if (CONTENT && !bedtimeState.playing &&
          ((ok && wasNoSound) || (!ok && !wasNoSound))) {
        render(); if (drawerOpen) refreshDrawer(); } } };
    const utterances = chunks.map(chunk => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.lang = S.voice; u.rate = slow ? 0.6 : 0.92;
      if (v) u.voice = v;
      u.onstart = () => { started = true; };
      /* Some engines with no voice data fire onend instantly without
         ever starting: counting that as success cleared the 没声音
         banner and hid every audio-skip escape while nothing was
         heard. A real read of 4+ chars cannot finish in <250ms, and
         engines that skip onstart but do speak take longer. */
      u.onend = () => { if (++ended >= utterances.length)
        finish(started || String(text || "").length < 4 ||
          Date.now() - queuedAt >= 250); };
      u.onerror = e => {
        if (e && e.error === "interrupted") { if (started && seq !== speakSeq) return;
          if (++ended >= utterances.length) finish(started); return; }
        /* A real failure: drop the queued remainder instead of speaking
           on behind the no-sound banner. */
        if (seq === speakSeq) { try { speechSynthesis.cancel(); } catch (err) {} }
        finish(false);
      };
      return u;
    });
    setTimeout(() => { if (!done && !started && !speechSynthesis.speaking &&
      !speechSynthesis.pending) finish(false); }, 4000);
    /* Some engines fire onstart then never onend/onerror: without a cap the
       bedtime loop (and any onDone chain) hangs forever on "播放中…".
       Generous per-character budget so real long reads are not cut off. */
    setTimeout(() => { if (!done) finish(started); },
      10000 + String(text || "").length * (slow ? 450 : 320));
    /* iOS drops an utterance spoken in the same tick as cancel(); the seq
       guard stops superseded delayed utterances speaking out of turn. */
    /* speechSynthesis.speak() itself can throw mid-queue (engine gone
       after a call/interruption): unguarded, the delayed queueAll threw
       uncaught and onDone waited for the 10s+ cap, stalling bedtime;
       the immediate path landed in catch below, which reported failure
       but left already-queued chunks to finish later and call onDone
       a second time. Route both through finish/cancel exactly once. */
    const queueAll = () => { queuedAt = Date.now();
      try { utterances.forEach(u => speechSynthesis.speak(u)); }
      catch (err) { finish(false); } };
    if (wasSpeaking) setTimeout(() => { if (seq === speakSeq) queueAll(); }, 60);
    else queueAll();
  } catch (e) { if (seq === speakSeq) { speakSeq++;
    try { speechSynthesis.cancel(); } catch (err) {}
    noSound = true; if (onDone) onDone(false);
    if (CONTENT && !bedtimeState.playing) { render();
      if (drawerOpen) refreshDrawer(); } } }
}
function playBtns(text) {
  return `<div class="row"><button data-act="speak" data-text="${esc(text)}" data-slow="1">${inlineIcon("slow")}慢速听</button>
  <button data-act="speak" data-text="${esc(text)}">▶ 正常速听</button></div>`;
}
function soundBanner() {
  return noSound ? `<div class="feedback bad">${inlineIcon("mute")}没听到声音？先检查：手机是不是静音、音量开大一点。
    然后点任意一个播放按钮再试。实在没声音也不耽误学：先看文字自己读，听力题会留到下次补听，答案不会提前露出来。</div>` : "";
}
/* Recording state lives outside the DOM: render() rebuilds the page on many
   taps, so the button/playback are re-derived from recorder/recUrl each time
   instead of resetting to 录我的发音 while the mic is still running.
   recSeq invalidates a permission prompt answered after leaving the page;
   recStarting stops a double-tap opening two mic streams, one orphaned. */
let recStarting = false, recSeq = 0, recTimer = null;
const REC_MAX_MS = 60000; /* a pronunciation clip, not an open mic */
function isRecording() { return !!(recorder && recorder.state === "recording"); }
/* The clip belongs to the card it was recorded on (key = that word /
   symbol): it used to stay in the player under the next word or symbol,
   so comparing playback against the card on screen actually compared
   against the previous card. Same card re-renders keep the clip. */
function recordUi(key) {
  /* While re-recording the same card the previous clip's player stayed
     visible and playable: pressing play fed the old clip straight into
     the new recording (the start-of-recording pause cannot stop a
     later tap on the native controls). Hide it until onstop swaps in
     the new clip. */
  const show = recUrl && recUrlKey === key && !isRecording();
  return `<button data-act="record" data-rec-key="${esc(key || "")}">${isRecording() ? inlineIcon("stop") + "停止录音" : inlineIcon("mic") + "录我的发音"}</button>
    <audio id="rec-play" controls ${show ? `src="${recUrl}"` : "hidden"} style="width:100%"></audio>`;
}
function stopRecording() {
  recSeq++;
  clearTimeout(recTimer); recTimer = null;
  if (isRecording()) { try { recorder.stop(); } catch (e) {} }
}
async function toggleRecord(btn) {
  if (isRecording()) { clearTimeout(recTimer); recTimer = null;
    recorder.stop(); btn.innerHTML = inlineIcon("mic") + "录我的发音"; return; }
  if (recStarting) return;
  /* Mirror of speak(): starting to record while TTS (or the previous
     clip) is still playing records that voice into the new clip.
     Cancel/pause before the mic opens; speakSeq++ so the cancelled
     utterance cannot report 没声音 afterwards. Bedtime started from
     the 负一屏 widget can still be looping over this card: cancelling
     the current utterance alone left its between-items timer to speak
     the next item straight into the clip, so stop the loop itself. */
  if (bedtimeState.playing) stopBedtime();
  speakSeq++;
  if ("speechSynthesis" in window) { try { speechSynthesis.cancel(); } catch (e) {} }
  const recPlay = document.getElementById("rec-play");
  if (recPlay && typeof recPlay.pause === "function") recPlay.pause();
  recStarting = true;
  const recKey = btn && btn.dataset ? btn.dataset.recKey : "";
  const seq = ++recSeq;
  let stream = null, started = false;
  try {
    if (!navigator.mediaDevices || typeof MediaRecorder === "undefined")
      throw new Error("recording unsupported");
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (seq !== recSeq) { stream.getTracks().forEach(t => t.stop()); return; }
    const chunks = [], rec = new MediaRecorder(stream);
    recorder = rec; recChunks = chunks;
    rec.ondataavailable = e => chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      /* A newer recording may already be running (stop, then immediately
         record again): this stale onstop must not swap in the old clip
         or reset the button to 录我的发音 while the mic is live. */
      if (recorder !== rec) return;
      recorder = null;
      clearTimeout(recTimer); recTimer = null;
      if (recUrl) URL.revokeObjectURL(recUrl);
      recUrl = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
      recUrlKey = recKey;
      const b = document.querySelector('[data-act="record"]');
      /* Advanced to another card while recording: its player must not
         inherit this clip (recordUi keys it out on the next render,
         but this direct DOM write would show it right now). */
      if (b && b.dataset && b.dataset.recKey === recKey) {
        const a = document.getElementById("rec-play");
        if (a) { a.src = recUrl; a.hidden = false; }
      }
      if (b) b.innerHTML = inlineIcon("mic") + "录我的发音";
    };
    rec.onerror = () => { try { rec.stop(); } catch (e) {
      /* stop() itself failed: never leave the mic tracks open. */
      stream.getTracks().forEach(t => t.stop());
      if (recorder === rec) recorder = null; } };
    rec.start(); started = true; btn.innerHTML = inlineIcon("stop") + "停止录音";
    /* No render happens at record start, so hide/pause the previous
       clip's player in the live DOM too (recordUi covers re-renders):
       it may have been started during the permission prompt, and its
       native controls must not be playable into the open mic. */
    const livePlay = document.getElementById("rec-play");
    if (livePlay) { if (typeof livePlay.pause === "function") livePlay.pause();
      livePlay.hidden = true; }
    /* A re-render while permission was pending replaced the button:
       update the visible one too, or it still says 录我的发音 while
       the mic is live and the next tap stops instead of starts. */
    const liveBtn = document.querySelector('[data-act="record"]');
    if (liveBtn) liveBtn.innerHTML = inlineIcon("stop") + "停止录音";
    /* Forgotten recording = mic left open, chunks growing in memory.
       One minute is plenty to compare a word or symbol. */
    clearTimeout(recTimer);
    recTimer = setTimeout(() => { if (recorder === rec) stopRecording(); },
      REC_MAX_MS);
  } catch (e) {
    /* The stream is acquired before the recorder exists: if creating
       or starting it throws, the mic tracks must be stopped here or
       the microphone stays open with no UI to close it. A failure
       landing after leaving the page (seq superseded) stays silent
       instead of alerting on whatever page is now showing. */
    if (!started) {
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (recorder && !isRecording()) recorder = null;
      clearTimeout(recTimer); recTimer = null;
    }
    if (seq === recSeq && !started)
      alert("没拿到麦克风权限，没关系——录音只是帮你对比发音，跳过它照常跟读就行。想用的话去手机设置里允许麦克风。");
  }
  finally { recStarting = false; }
}

/* ---------- lesson / queue ---------- */
const STEPS = [
  ["review", "第1步 先复习一下"], ["phoneme", "第2步 学发音"], ["vocab", "第3步 学新词"],
  ["pattern", "第4步 学句型"], ["listening", "第5步 练听力"], ["reading", "第6步 读短文"],
  ["quiz", "第7步 做题检查"], ["game", "第8步 玩游戏记词"], ["notes", "第9步 记笔记"]];
/* One plain sentence per step: what am I doing and why. */
const STEP_GUIDE = {
  review: "先测一下学过的，忘了没关系。",
  phoneme: "一次学 3 个声音：听一听，跟读，再选一选。",
  vocab: "一个词一个词学：听、跟读、记意思。",
  pattern: "学一句能直接用的话，再换个词说一句。",
  listening: "先只听，再看字跟读。",
  reading: "读一小段，再答几个问题。",
  quiz: "做几道题，看看学会没有。",
  game: "玩游戏记词，错的会再出现。",
  notes: "写下最难的词，和错的原因。" };
/* One inline-SVG line icon per step (no emoji, no external assets):
   24px, stroke 2, round caps; colour identity comes from the circle. */
const STEP_ICONS = {
  review: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 3v4h-4"/>',
  phoneme: '<path d="M4 10v4h3l5 4V6l-5 4H4z"/><path d="M15.5 9.5a4 4 0 0 1 0 5"/><path d="M18 7a7.5 7.5 0 0 1 0 10"/>',
  vocab: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="m9.5 14.5 2.5-6 2.5 6M10.4 12.3h3.2"/>',
  pattern: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 8h8M8 12h5"/>',
  listening: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="2"/><rect x="17" y="14" width="4" height="7" rx="2"/>',
  reading: '<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2z"/><path d="M12 6v14"/>',
  quiz: '<path d="M5 12.5l4.5 4.5L19 7.5"/><path d="M4 20h16"/>',
  game: '<rect x="3" y="8" width="18" height="10" rx="5"/><path d="M8 11v4M6 13h4"/><path d="M15.5 11.5h.01M18 14h.01"/>',
  notes: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/>' };
function stepIcon(key, done) {
  const inner = done ? '<path d="M5.5 12.5l4.5 4.5L18.5 7.5"/>' : STEP_ICONS[key];
  return `<svg class="step-svg" viewBox="0 0 24 24" width="24" height="24" fill="none"
    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">${inner}</svg>`;
}
/* Hand-drawn Lucide-style line icons (volume-2 / lightbulb), 24px stroke 2. */
function speakerIcon() {
  return `<svg class="icon-svg" viewBox="0 0 24 24" width="24" height="24" fill="none"
    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>
    <path d="M18.6 5.4a9 9 0 0 1 0 13.2"/></svg>`;
}
/* Monochrome line UI icons (boss 2026-12-21: no emoji UI icons).
   One stroke weight (1.8), currentColor: accent when active, grey else. */
const UI_ICONS = {
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 8h8M8 12h5"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  flame: '<path d="M12 3c1 3-2 4.5-2 7a4 4 0 0 0 8 0c0-1.5-.5-2.5-1-4 2 1.5 3 3.5 3 6a8 8 0 1 1-16 0c0-4 3-6 5-9 1 1.5 2 2.5 3 3z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  cloud: '<path d="M17.5 19a4.5 4.5 0 0 0 .4-9A7 7 0 0 0 4.3 12 3.5 3.5 0 0 0 6 19z"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  x: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 3v4h-4"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="2"/><rect x="17" y="14" width="4" height="7" rx="2"/>',
  type: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9.5 2.5h5M12 2.5V5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/>',
  alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 9.5V14M12 17.2h.01"/>',
  slow: '<path d="M4 16a8 6.5 0 0 1 15-2.5A6.5 6.5 0 0 1 20 16z"/><circle cx="21" cy="13.5" r="1.6"/><path d="M7 16v2.5M16 16v2.5M8.5 11.5c1.5 1.2 5.5 1.2 7 0"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m5 19 5-5 3 3 3-3 3 3"/>',
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="14" r="3.5"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5 3.5-5 3.5z"/>',
  shuffle: '<path d="M4 6h4l8 12h4M20 6h-4l-2.5 3.8M4 18h4l2.5-3.8M18 4l2 2-2 2M18 16l2 2-2 2"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 15.2c2.4.3 4.2 1.9 4.9 4.8"/>' };
function uiIcon(name, size) {
  const px = size || 20;
  return `<span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${UI_ICONS[name] || ""}</svg></span>`;
}
/* Small in-text icon (buttons, status labels): same line icons, no tile. */
function inlineIcon(name) {
  return `<span class="inline-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${UI_ICONS[name] || ""}</svg></span>`;
}
function bareIcon(name, size) {
  const px = size || 24;
  return `<svg viewBox="0 0 24 24" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${UI_ICONS[name] || ""}</svg>`;
}
/* Completion encouragement, rotated so it does not go stale. */
const PRAISE = ["太棒了，今天又往前走了一步！", "坚持得真好，积少成多就是这样。",
  "你比昨天的自己多会了一点点。", "慢慢来、不断线，这就是最快的路。",
  "今天的努力，明天的你会感谢。", "一步一个脚印，雅思 7.0 在前面等你。"];
function praiseFor(seed) { return PRAISE[Math.abs(seed || 0) % PRAISE.length]; }
function shanghaiHour() {
  try { return Number(new Intl.DateTimeFormat("en-GB",
    { timeZone: "Asia/Shanghai", hour: "numeric", hour12: false })
    .format(new Date())) % 24; }
  catch (e) { return new Date().getHours(); }
}
/* lastSyncAt is stored as a UTC ISO string; slicing it raw showed a time
   8 hours behind Beijing, so "上次同步" looked like it happened long ago. */
function formatSyncTime(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return String(iso || "").replace("T", " ").slice(0, 16);
  try { return new Intl.DateTimeFormat("sv-SE",
    { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .format(d); }
  catch (e) { return String(iso).replace("T", " ").slice(0, 16); }
}
function greetingWord() {
  const h = shanghaiHour();
  return h >= 5 && h < 12 ? "早上好" : h >= 12 && h < 18 ? "下午好"
       : h >= 18 ? "晚上好" : "夜深了";
}
/* Consecutive study days ending today (or yesterday, if today not yet
   started — the streak is not broken until a whole day is missed). */
function streakDays() {
  const days = new Set(S.activityDates || []);
  let cursor = L.todayStr();
  if (!days.has(cursor)) cursor = L.addDays(cursor, -1);
  let n = 0;
  while (days.has(cursor)) { n++; cursor = L.addDays(cursor, -1); }
  return n;
}
function lessonProgress(day) {
  if (!S.lessonsProgress[day]) S.lessonsProgress[day] = { doneSteps: [] };
  return S.lessonsProgress[day];
}
function currentLesson() {
  return CONTENT.lessons.find(l => lessonProgress(l.day).doneSteps.length < STEPS.length) || null;
}
/* Queued carry words with no lesson left to teach them, including a
   catch-up already in progress (entering it clears the queue into the
   breakpoint, so the queue alone no longer shows them). */
function finalCarryPending() {
  if ((S.carryVocab || []).length) return true;
  const last = CONTENT.lessons[CONTENT.lessons.length - 1];
  const r = S.resume;
  return !!(last && r && r.day === last.day && r.stepIdx === 2 &&
    r.sub && Array.isArray(r.sub.words) && r.sub.words.length);
}
function nextStepIdx(lesson) {
  const done = lessonProgress(lesson.day).doneSteps;
  const i = STEPS.findIndex(([k]) => !done.includes(k));
  return i < 0 ? STEPS.length : i;
}
/* Symbol queue migration (1.2.21): old progress has no phonemeOffset.
   Infer it once from finished 学发音 steps / breakpoint (boss finished
   Day1's 12 symbols and is mid-vocab -> offset 12, breakpoint untouched,
   nothing repeated); a breakpoint inside the old 12-symbol step is
   remapped into its 3-symbol batch. Imported/cloud states go through
   the same path. Idempotent: a stored offset is never re-inferred. */
function migratePhonemeQueue() {
  if (!CONTENT || S.phonemeOffset != null) return;
  S.phonemeOffset = L.inferPhonemeOffset(S, CONTENT.lessons);
  const r = S.resume;
  if (r && r.stepIdx === 1 && r.sub && typeof r.sub.idx === "number" &&
      r.sub.batchOffset == null) {
    r.sub.batchOffset = S.phonemeOffset;
    r.sub.idx = r.sub.idx % L.PHONEME_PER_DAY;
    r.sub.opts = null; r.sub.optsFor = null;
    r.sub.percept = {}; r.sub.perceptWrong = false;
  }
  save(false);
}
/* Phonetic symbols are small auxiliary print next to a word, never the
   main event, and can be hidden entirely. */
function phoneticHtml(w) {
  return !S.hidePhonetic && w && w.phonetic
    ? `<div class="phonetic">${esc(w.phonetic)}</div>` : "";
}
function phoneticSmall(text) {
  return !S.hidePhonetic && text
    ? `<span class="phonetic-small">${esc(text)}</span>` : "";
}
function guideFirstSentence(guide) {
  const first = String(guide || "").split("。")[0].trim();
  return first ? first + "。" : "";
}
/* The one key sound in this word, matched from the symbol queue data:
   longest symbol contained in the word's phonetic spelling wins, so
   hello matches /əʊ/ (go's o), not the weaker /ə/. */
function keySoundFor(w) {
  if (!w || !w.phonetic || !CONTENT) return null;
  let best = null;
  for (const p of L.phonemeQueue(CONTENT.lessons)) {
    const core = String(p.symbol || "").replace(/\//g, "");
    if (core && w.phonetic.includes(core) &&
        (!best || core.length > best.core.length)) best = { p, core };
  }
  return best && best.p;
}
function correspondenceLine(p) {
  return `这个符号 <b>${esc(p.symbol)}</b> = <b>${esc(p.example)}</b>（${esc(p.meaning)}）里的 ` +
    `<b>${esc(p.letters || "")}</b> 发的声音`;
}
function dueItems() {
  const today = L.todayStr(), items = [];
  for (const w of S.wrong) if (w.status === "active" && w.nextDate && w.nextDate <= today)
    items.push({ kind: "wrong", id: w.id, nextDate: w.nextDate, data: w });
  for (const t in S.weak) { const w = S.weak[t];
    /* Retired words stay retired even if a stale date rides along. */
    /* A weak word with no meaning (gallery manual label added before
       the zh guard) cannot be tested: the prompt would be 「」. */
    if (w.status !== "retired" && w.meaning && w.nextDate && w.nextDate <= today)
      items.push({ kind: "weak", id: "weak:" + t, nextDate: w.nextDate, data: w }); }
  /* The ledger is the shared co-learning ledger and grows every day,
     but a learner who is behind (missed a day, still on Day1) has not
     been taught its newer entries: due review used to test the whole
     ledger by dueDate alone, so a fresh/behind user was graded on
     words, grammar and symbols never taught to them (and the masking
     locked content they had no test for). Only entries this user
     actually reached come due. */
  for (const item of learnedLedgerItems()) {
    const sch = S.reviewSchedule[item.id];
    const next = sch ? sch.nextDate : item.dueDate;
    if (next && next <= today && !(sch && sch.retired))
      items.push({ kind: "ledger", id: "ledger:" + item.id, nextDate: next, data: item });
  }
  return items;
}
/* Everything that would give away a due answer — grammar patterns,
   pronunciation examples and wrong answers too, not just vocab words.
   Used wherever content is shown/heard before today's test. */
function dueMaskTerms() { return L.maskTermsForDue(dueItems()); }
/* ---------- 学习 (home tab): one thing only — greeting, today's lesson
   title, one big start button, one small line. Stats/streak/ring live in
   记录; no pace/minutes choice anywhere (fixed normal amount inside). --- */
/* Lesson titles can name earlier words (Day 68: must/can't), so the
   home/courses titles go through lessonTitle()+due terms like the
   catalog and overview already did — otherwise a due word leaks on
   the home screen before the closed-book review step starts. */
function progressRing(done,total,label){
  const pct=total?Math.max(0,Math.min(1,done/total)):0;
  const c=2*Math.PI*54;
  return `<div class="big-ring" role="img" aria-label="${label} ${done} / ${total}">
    <svg viewBox="0 0 132 132" aria-hidden="true"><circle class="ring-track" cx="66" cy="66" r="54"/>
    <circle class="ring-arc" cx="66" cy="66" r="54" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c*(1-pct)).toFixed(1)}"/></svg>
    <span class="ring-center"><b>${done}<small>/${total}</small></b><small>${label}</small></span></div>`;
}
function renderHome() {
  /* pass 136 teardown: home-v7 (see app.css pass 136). */
  const lesson = currentLesson();
  /* Boss 2026-12-21: home is greeting + today's lesson card + one
     start button + bedtime/tomorrow only. No streak/due capsules,
     no task list — stats live in 记录. pass 74 teardown: the old
     DAY pill + three big stat columns + bold step line + duration
     small print stacked four competing layers in the hero while
     courses (pass 73) already run one clean summary card. Home now
     uses that same iOS Fitness skeleton: plain indigo kicker,
     title, flat segments, one quiet meta line, a hairline
     next-step row, one solid button, duration as a footnote. */
  const dateLine = new Intl.DateTimeFormat("zh-CN",
    { timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "long" })
    .format(new Date());
  let html = soundBanner() + `<section class="home-v2 four-v3 home-v3 home-v4 home-v5 home-v6 home-v7 home-v8 home-v9 home-v10 home-v11 home-v12 home-v13 home-v14 home-v15 home-v16 home-v17 home-v18 pass156">
    <div class="home-head"><div class="home-head-row">
    <button class="more-entry" data-act="open-more" aria-label="打开更多功能">${bareIcon("menu",20)}<span>更多</span></button>
    <p class="home-date">${dateLine} · ${greetingWord()}</p></div>
    <p class="home-greeting">今天</p>${moreHintHtml()}</div>`;
  if (!lesson) {
    /* pass 101: completed state runs the same skeleton as the
       normal hero instead of the old bare card. */
    html += `<div class="home-hero home-hero-v2">
      <div class="home-hero-top"><p class="home-kicker">全部课程</p><span class="home-step-pill">已完成</span></div>
      <h1 class="home-title">已学课程全部完成</h1>
      <div class="hero-split">${progressRing(STEPS.length,STEPS.length,"步")}
      <div class="hero-metrics"><div><b>${CONTENT.lessons.length}</b><span>课全部学完</span></div>
      <div><b>全部</b><span>按间隔复习</span></div></div></div>
      <button class="big-start primary" data-act="start">${finalCarryPending() ? "学完最后排队的词" : "开始复习"}</button>
      <p class="home-footnote">大概一到两个小时，可以拆开学，累了关掉下次接着学</p></div>`;
  } else {
    const idx = nextStepIdx(lesson);
    const done = lessonProgress(lesson.day).doneSteps.length;
    const next = CONTENT.lessons.find(l => l.day === lesson.day + 1);
    /* pass 97 teardown: ring + nine segments reported the same
       progress twice and squeezed the title; one summary card
       now — kicker with right-aligned step count, big title,
       meta, flat segments only, hairline next-step row, solid
       button, duration footnote inside the card. */
    /* pass 101 teardown: hero reported progress three times
       (1/9 步 count + segments + 下一步 hairline row) under a
       meta line, footnote sat inside the card, and 今晚和明天
       kept icon tiles with subtitles against the plain-row
       language of pass 94/95/100. Now: kicker row carries the
       word/pattern meta on the right, title, segments, one
       quiet next-step line, solid button; duration is a quiet
       footnote under the card; tonight/tomorrow are plain
       single-line grouped rows with right grey values. */
    /* pass 106 teardown: home was the last tab still running the
       pass 102 band verbatim — progress three times (segments +
       next-step row + done count), duration footnote floating
       between band and list, a 22px head competing with 今天,
       and tonight/tomorrow rows with no icon tiles unlike every
       other tab. Now: step count is one white pill on the kicker
       row, meta sits under the title, next step is one inset
       translucent row inside the band, duration is a quiet line
       inside the band under the button, and tonight/tomorrow is
       a quiet 13px head over grouped rows with solid-blue tiles
       like records/mine/courses. */
    html += `<div class="home-hero home-hero-v2 focus-panel pass160-hero">
      <div class="hero-split">${progressRing(done,STEPS.length,"步")}
      <div class="hero-main">
        <p class="home-kicker">第 ${lesson.day} 课 · ${done ? "正在学" : "今天开始"}</p>
        <h1 class="home-title">${esc(lessonTitle(lesson, dueMaskTerms()))}</h1>
        <p class="hero-meta">${(lesson.vocab || []).length} 个新词 · ${(lesson.patterns || []).length} 个句型</p>
      </div></div>
      <div class="hero-next"><span>下一步</span><b>${STEPS[idx][1].replace(/^第\d+步 /,"")}</b></div>
      <button class="big-start primary" data-act="start">${idx ? "继续学习" : "开始学习"}</button>
    </div>
    <h2 class="home-quiet-head home-group-title">这一课的九步</h2>
    <div class="home-rows home-steps">${STEPS.map(([k,label],i)=>{
      const st=lessonProgress(lesson.day).doneSteps.includes(k)?"done":i===idx?"now":"todo";
      return `<div class="home-row home-step-row ${st}">${uiIcon(["refresh","volume","book","type","headphones","note","check","grid","doc"][i] || "book")}<span class="home-row-text"><span class="home-row-label">${label.replace(/^第\d步 /,"")}</span></span>${st==="done"?'<span class="step-done-check" aria-hidden="true">✓</span>':st==="now"?'<span class="menu-value step-continue">继续</span>':""}</div>`;}).join("")}</div>
    <h2 class="home-quiet-head home-group-title">今晚和明天</h2>
    <div class="home-rows">
      <button class="home-row" data-act="nav" data-view="bedtime">${uiIcon("moon")}
        <span class="home-row-text"><span class="home-row-label">睡前听一听</span><small>只听学过的，循环播放</small></span>
        <span class="menu-arrow">›</span></button>
      ${next ? `<p class="home-tomorrow">${uiIcon("sun")}<span class="home-row-text"><span class="home-row-label">明日预览</span><small>第 ${next.day} 课 · ${esc(lessonTitle(next, dueMaskTerms()))}</small></span></p>` : ""}
    </div>`;
  }
  $app.innerHTML = html + `</section>`; bind();
}

/* ---------- 课程 (courses tab): simple step list + bedtime entry +
   resources folded into one entry, never tiled out. --- */
function renderCourses() {
  /* Resource titles/notes name due example words (sheep/cat/bed), so
     they get the same closed-book masking as resource bodies. */
  const dueTerms = dueMaskTerms();
  const lesson = currentLesson() || CONTENT.lessons[CONTENT.lessons.length - 1];
  const idx = nextStepIdx(lesson);
  const doneSteps = lessonProgress(lesson.day).doneSteps;
  const doneCount = doneSteps.length;
  /* pass 85 teardown: courses page owns the catalog only — the nine
     steps live on home, repeating them here made this a copy of
     home (browser round 2026-12-22). One compact continue card,
     then the full 180-lesson catalog as the page's main body.
     pass 73: one summary card owns today's lesson (kicker,
     title, segments, next step, solid button); the nine steps and
     the catalog no longer repeat it in a pill row. Resources become
     grouped rows like every other list. */
  const totalDone = CONTENT.lessons.filter(l =>
    lessonStatus(l, lesson.day)[0] === "done").length;
  /* pass 100 teardown: the page had four competing titles
     (课程 / hero title / 全部课程 / level names), total progress
     reported in the hero AND the catalog head, and the bottom
     更多/资料 still used the old fold-card language. Now one
     compact continue card (kicker + step count on one row,
     overall progress reported once under its hairline), level
     sections are the only catalog headers, and bedtime +
     resources are one inset grouped card of single-line rows. */
  /* pass 105 teardown: blue band carried two progress systems
     (nine segments + overall bar) and five level heads floated
     bare on grey while the open level sat in a white card.
     Now band = today only, overall progress heads the catalog
     once as a quiet row, every level is one white inset card
     (summary + lessons inside), 更多 quiet like mine page. */
  /* pass 109 teardown: step count was bare text on the band,
     next step a bare line, overall progress floated on grey
     as a label + thin track, level cards showed no progress.
     Now: step pill + vocab/pattern meta + inset next-step row
     (home/records band language), overall progress one white
     overview card (big count, track, A1→C1 route), level
     summary carries its own track, current lesson inset. */
  /* pass 118 teardown: last blue-band tab. Home/mine/records
     are white compact skeletons (115-117); courses still had
     gradient band + white-on-blue button + solid badges.
     Now white summary card, black title, pale tiles, plain
     grey values, 56px rows — same language as the other tabs. */
  const curLevel = levelOf(lesson);
  /* pass 137 teardown: courses-v7 — home got the iOS Fitness
     skeleton in pass 136 (eyebrow + 34px title + one summary
     card); courses still ran a bare 30px title over TWO stacked
     white cards reporting progress twice (today card + overall
     card + route). Now one head (level eyebrow, 34px title, one
     quiet sub-line) and ONE summary card: today, nine segments
     (done solid / now ring / rest grey, same as home), next
     step, capsule button, then a hairline overall row. Catalog
     below is the page body. Glass only top/tab layers + lens. */
  const dots = STEPS.map(([k], i) =>
    `<i class="${doneSteps.includes(k) ? "done" : i === idx ? "now" : ""}"></i>`).join("");
  const levelLabel = (LEVELS.find(([c]) => c === curLevel) || [])[1] || "";
  $app.innerHTML = soundBanner() + `<div class="courses-v2 four-v3 courses-v3 courses-v4 courses-v5 courses-v6 courses-v7 courses-v8 courses-v9 courses-v10 courses-v11 courses-v12 courses-v13 courses-v14 courses-v15 courses-v16 courses-v17 courses-v18 pass156">
    <div class="courses-head"><p class="courses-eyebrow">${curLevel} ${levelLabel} · 第 ${lesson.day} 课</p>
    <h1 class="courses-title">课程</h1></div>
    <h2 class="courses-quiet-head library-head">资料库</h2>
    <section class="course-all focus-panel library-card">
      <button class="library-now" data-act="start">
        <span class="library-art" aria-hidden="true">${lesson.day}</span>
        <span class="library-main"><small>正在学 · 第 ${lesson.day} 课</small>
        <b>${esc(lessonTitle(lesson, dueTerms))}</b>
        <small>${doneCount}/${STEPS.length} 步 · ${(lesson.vocab||[]).length} 个新词</small></span>
        <span class="library-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>
      </button>
      <div class="course-overall"><span>全部课程<small>按顺序解锁</small></span>
        <b>${totalDone}<small> / ${CONTENT.lessons.length}</small></b></div>
      <div class="catalog-progress" role="img" aria-label="已学完 ${totalDone} / ${CONTENT.lessons.length} 课"><i style="width:${Math.round(totalDone / CONTENT.lessons.length * 100)}%"></i></div>
    </section>
    ${catalogHtml(dueTerms)}
    <h2 class="courses-quiet-head">更多</h2>
    <div class="courses-more">
    <button class="menu-item courses-more-row" data-act="nav" data-view="bedtime">${uiIcon("moon")}<span>睡前听一听</span><span class="menu-value">只听学过的</span><span class="menu-arrow">›</span></button>
    <details class="fold courses-more-fold"><summary>${uiIcon("book")}<span>资料</span><span class="menu-value">${CONTENT.resources.length} 份</span><span class="fold-arrow">›</span></summary>
      <div class="resource-list">${CONTENT.resources.map(r => `<button class="resource-row" data-act="resource" data-id="${r.id}">
        <span class="resource-text"><b>${esc(L.maskInline(r.title, dueTerms))}</b><small>${esc(L.maskInline(r.stage, dueTerms))} · ${esc(L.maskInline(r.note, dueTerms))}</small></span><span class="menu-arrow">›</span></button>`).join("")}</div>
    </details></div>
    <p class="courses-footnote">资料全在应用内，不用跳转。排队中的课按顺序自动解锁。</p></div>`;
  bind();
}

/* ---------- 全部课程目录 (180 课规划): 级别 A1-C1 折叠分组, 默认只
   展开当前级别, 180 行也只是普通 DOM。lesson 带 level/unit 就用它,
   旧课没有就按课号推导 (A1:1-30 A2:31-60 B1:61-100 B2:101-140
   C1:141-180; 单元缺省每 10 课一个)。点课只看概览: 目标主题 +
   词/句型个数, 不露未学词表与答案; 排队课不能跳过前面直接学,
   开始按钮只出现在当前课概览 (startFlow 本来也只开当前课)。
   状态只读 S.lessonsProgress, 不调用 lessonProgress() 免得给
   180 课都造空进度条目存进备份/云端。 --- */
const LEVELS = [
  ["A1", "入门", 1, 30], ["A2", "基础", 31, 60], ["B1", "进阶", 61, 100],
  ["B2", "中高阶", 101, 140], ["C1", "高阶", 141, 180]];
function levelOf(l) {
  const raw = l.level && typeof l.level === "object"
    ? (l.level.code || l.level.name) : l.level;
  const m = String(raw || "").toUpperCase().match(/[ABC][12]/);
  if (m && LEVELS.some(([c]) => c === m[0])) return m[0];
  const hit = LEVELS.find(([, , lo, hi]) => l.day >= lo && l.day <= hi);
  return hit ? hit[0] : (l.day > 180 ? "C1" : "A1");
}
function unitLabelOf(l) {
  const raw = l.unit && typeof l.unit === "object"
    ? (l.unit.title || l.unit.name || l.unit.id) : l.unit;
  if (raw != null && String(raw).trim() !== "") {
    const t = String(raw).trim();
    return /^\d+$/.test(t) ? "单元 " + t : t;
  }
  const [, , lo] = LEVELS.find(([c]) => c === levelOf(l));
  return "单元 " + (Math.floor((l.day - lo) / 10) + 1);
}
function lessonStatus(l, curDay) {
  const done = ((S.lessonsProgress || {})[l.day] || {}).doneSteps || [];
  if (done.length >= STEPS.length) return ["done", "已学完"];
  if (curDay != null && l.day === curDay) return ["now", "当前在学"];
  return ["queued", "排队中"];
}
function lessonTitle(l, dueTerms) {
  return L.maskInline(String(l.title || "")
    .replace(/^第\s*\d+\s*[天课][:：]\s*/, ""), dueTerms);
}
function catalogHtml(dueTerms) {
  const lessons = [...CONTENT.lessons].sort((a, b) => a.day - b.day);
  const cur = currentLesson();
  const curDay = cur ? cur.day : null;
  const openLevel = levelOf(cur || lessons[lessons.length - 1]);
  /* pass 100: no 全部课程 head here — overall progress is
     reported once in the continue card; levels head the catalog. */
  let html = "";
  for (const [code, label, lo, hi] of LEVELS) {
    const inLevel = lessons.filter(l => levelOf(l) === code);
    if (!inLevel.length) continue;
    const doneCount = inLevel.filter(l => lessonStatus(l, curDay)[0] === "done").length;
    html += `<details class="fold catalog-level"${code === openLevel ? " open" : ""}>
      <summary><span class="level-badge lv-${code.toLowerCase()}">${code}</span><span class="fold-text">${label}<small>第 ${lo}–${hi} 课</small></span><span class="level-count">${doneCount} / ${inLevel.length}</span><span class="fold-arrow">›</span><span class="level-track" aria-hidden="true"><i style="width:${Math.round(doneCount / inLevel.length * 100)}%"></i></span></summary>
      <div class="level-lessons">`;
    let lastUnit = null;
    for (const l of inLevel) {
      const unit = unitLabelOf(l);
      if (unit !== lastUnit) { html += `<h3 class="catalog-unit">${esc(unit)}</h3>`; lastUnit = unit; }
      const [state, stateText] = lessonStatus(l, curDay);
      html += `<button class="catalog-lesson ${state}" data-act="lesson" data-day="${l.day}" aria-label="第 ${l.day} 课 ${esc(lessonTitle(l, dueTerms))}，${stateText}">
        <span class="catalog-day">${state === "done" ? "✓" : state === "now" ? '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>' : l.day}</span>
        <span class="catalog-main"><span class="catalog-name">${esc(lessonTitle(l, dueTerms))}</span><small>${(l.vocab || []).length} 个新词 · ${(l.patterns || []).length} 个句型</small></span>
        <span class="catalog-state">${state === "now" ? stateText : ""}</span><span class="catalog-chev">›</span></button>`;
    }
    html += `</div></details>`;
  }
  return html;
}
function renderLessonOverview(day) {
  const l = CONTENT.lessons.find(x => x.day === day);
  if (!l) { view = { name: "courses" }; navStack = []; writeHistory(false); renderCourses(); scrollPageTo(0); return; }
  const dueTerms = L.maskTermsForDue(dueItems());
  const cur = currentLesson();
  const [state, stateText] = lessonStatus(l, cur ? cur.day : null);
  const doneSteps = ((S.lessonsProgress || {})[l.day] || {}).doneSteps || [];
  const est = L.estimateMinutes(l.focusedMinutes &&
    (l.focusedMinutes["60"] || l.focusedMinutes[60]));
  let action = "";
  if (state === "now")
    action = `<button class="big-start primary lesson-start" data-act="start">${doneSteps.length ? "继续学习" : "开始学习"}</button>`;
  else if (state === "done")
    action = `<p class="lesson-state-note">这一课已经学完了。里面的内容会按间隔复习自动安排再测，不用自己排。</p>`;
  else
    action = `<p class="lesson-state-note">${inlineIcon("lock")}这一课还在排队，前面还有 ${Math.max(0, l.day - (cur ? cur.day : l.day))} 课。按顺序学完前面的课，它会自动解锁，不能跳课直接学——这样复习节奏才不会乱。</p>`;
  const nextIdx = state === "now" ? STEPS.findIndex(([key]) => !doneSteps.includes(key)) : -1;
  const timeline = STEPS.map(([key, label], i) => {
    const st = doneSteps.includes(key) ? "done" : i === nextIdx ? "now" : "todo";
    const stText = st === "done" ? "学完了" : st === "now" ? "现在学" : "待学";
    return `<li class="tl-item ${st}"><span class="tl-dot">${stepIcon(key, st === "done")}</span>
      <span class="tl-name">${label.replace(/^第\d步 /, "")}</span>
      <span class="tl-state">${stText}</span></li>`;
  }).join("");
  /* pass 121 teardown: lesson overview was the oldest sub-page
     skeleton (pass 47/87 indigo era) — bare kicker/title on grey,
     separate meta card, tinted step states. Now same white system
     as tabs/welcome 116-120: one white summary card owns kicker,
     title, goal, meta, segments, estimate and the solid action;
     nine steps one white grouped card, pale-blue tiles, plain
     grey/blue states. Copy/actions/masking unchanged. */
  $app.innerHTML = soundBanner() + backHeader("") + `
    <section class="lesson-v2">
    <section class="lesson-card lesson-hero">
      <div class="lesson-kicker">${levelOf(l)} · ${esc(unitLabelOf(l))} · 第 ${l.day} 课</div>
      <h1 class="page-title lesson-title">${esc(lessonTitle(l, dueTerms))}</h1>
      ${l.goal ? `<p class="page-lede lesson-goal">${esc(L.maskInline(l.goal, dueTerms))}</p>` : ""}
      <div class="lesson-meta"><span class="lesson-state">${stateText}</span><span>新词 <b>${(l.vocab || []).length}</b></span><span>句型 <b>${(l.patterns || []).length}</b></span><span>已完成 <b>${doneSteps.length}/${STEPS.length} 步</b></span></div>
      <div class="step-dots lesson-segs" aria-label="已完成 ${doneSteps.length} / ${STEPS.length} 步">${STEPS.map(([k], i) => `<i class="${doneSteps.includes(k) ? "done" : i === nextIdx ? "now" : ""}"></i>`).join("")}</div>
      ${est ? `<p class="lesson-est">预计专注学习约 ${est.focused} 分钟<small>走神休息也算上大概 ${est.low}–${est.high} 分钟，可以拆开学，漏学一天也不会删进度</small></p>` : ""}
      ${action}
    </section>
    <h2 class="section-title lesson-steps-title">这一课的九步</h2>
    <div class="group-card steps-card lesson-steps"><ol class="timeline">${timeline}</ol></div>
    <p class="lesson-note">概览只报主题和个数，不提前显示未学单词和答案，免得闭卷复习时提前看到。</p>
    </section>`;
  bind();
}

/* ---------- flow shell ---------- */
function startFlow() {
  const lesson = currentLesson();
  const entry = isTab(view.name) ? view : { name: "home" };
  let target;
  /* Finished every lesson but carry words are still queued (queued by
     the last lesson before 1.3.62 taught them all): catch those up in
     the vocab step first, review-only after that. */
  if (!lesson) { target = { name: "flow", day: CONTENT.lessons[CONTENT.lessons.length - 1].day,
    stepIdx: finalCarryPending() ? 2 : 0, reviewOnly: true }; }
  else target = { name: "flow", day: lesson.day, stepIdx: nextStepIdx(lesson) };
  const prog = lesson ? lessonProgress(lesson.day) : {};
  if (lesson && target.stepIdx > 0 && dueItems().length && S.lastReviewDate !== L.todayStr()) {
    /* Cross-day due review goes first, but the interrupted step's breakpoint
       must survive: keep it as returnResume and restore it after review. */
    const prev = S.resume;
    const returnResume = prev && prev.insertReview && prev.returnResume ? prev.returnResume
      : prev && prev.day === lesson.day && prev.stepIdx === target.stepIdx ? prev : null;
    const keepQueue = prev && prev.insertReview && prev.day === lesson.day ? prev.sub : {};
    target = { name: "flow", day: lesson.day, stepIdx: 0, insertReview: true };
    S.resume = { day: target.day, stepIdx: 0, sub: keepQueue || {}, insertReview: true,
      returnStepIdx: target.returnStepIdx || (returnResume ? returnResume.stepIdx : nextStepIdx(lesson)),
      returnResume: returnResume };
    if (prev && prev.insertReview && prev.returnStepIdx != null)
      S.resume.returnStepIdx = prev.returnStepIdx;
  } else if (!S.resume || S.resume.day !== target.day || S.resume.stepIdx !== target.stepIdx) {
    const sub0 = {};
    if (prog.resume && STEPS[target.stepIdx][0] === prog.resume.step)
      sub0.idx = prog.resume.vocabIndex || 0;
    S.resume = { day: target.day, stepIdx: target.stepIdx, sub: sub0 };
  }
  save();
  /* Learning flow is a pushed sub-page: ← 返回 / back gesture returns to
     the tab it was entered from (学习 or 课程). */
  view = entry; navigate(target);
}
function sub() { if (!S.resume) S.resume = { day: view.day, stepIdx: view.stepIdx, sub: {} }; return S.resume.sub; }
/* Cached options in a breakpoint are keyed only by position (idx/pos), so
   after a content update corrects/removes a word — or an old backup is
   imported — the saved options can belong to a different question and not
   contain the correct answer at all: every pick is graded wrong and the
   step can never be finished. Regenerate whenever the answer is missing
   (or options repeat). */
function optsStale(opts, answer) {
  return !Array.isArray(opts) || !opts.includes(answer) ||
    new Set(opts).size !== opts.length;
}
/* Vocab meaning options cached before the overlap guard can still hold
   a second right meaning (like=喜欢 beside enjoy=享受；喜欢）: treat
   any option sharing a gloss component with the answer as stale. */
function meaningOptsStale(opts, meaning) {
  return optsStale(opts, meaning) ||
    opts.some(o => o !== meaning && L.meaningOverlap(o, meaning));
}
/* Pattern/listening/reading breakpoints are purely positional (idx/qIdx/
   seg/phase + played/shadowed maps + tries/qWrong): if a content update
   removes or reorders items mid-step, the saved position lands on a
   different item — unanswered questions get skipped, played/shadowed
   ticks credit lines never heard, and tries>=2 / qWrong>=2 reveal the
   NEW item's answer before it is attempted. Fingerprint the step's own
   lesson content in the breakpoint; on a mismatch restart just that
   step's micro-progress (lesson progress and other steps untouched).
   A breakpoint from before this guard has no key: adopt the current
   content once, then it is protected like any other. */
/* Stored options put the answer first far too often (reading 368/543,
   listening 335/483, 3-option quiz ~49%), and quiz/reading/listening/
   review rendered them in stored order: always tapping the first
   option scored ~50-69% without knowing anything, so real gaps never
   reached the wrong book. Shuffle once per presentation and keep the
   order in the breakpoint, so a wrong pick or a background re-render
   never reshuffles under the user's finger. The cached order is only
   reused when it is still a permutation of this question's options. */
function presentedOptions(s, key, options) {
  const cached = Array.isArray(s.opts) && s.optsFor === key &&
    s.opts.length === options.length &&
    options.every(o => s.opts.filter(x => x === o).length ===
      options.filter(x => x === o).length);
  if (!cached) { s.opts = L.shuffle(options); s.optsFor = key; save(); }
  return s.opts;
}
function stepContentKey(parts) {
  const text = JSON.stringify(parts);
  let h = 5381;
  for (let i = 0; i < text.length; i++)
    h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return text.length + ":" + h.toString(36);
}
function guardStepContent(s, parts, reset) {
  const key = stepContentKey(parts);
  if (s.contentKey && s.contentKey !== key) reset();
  s.contentKey = key;
}
function completeStep() {
  stopRecording();
  stopSpeech(); /* next step must not inherit this step's narration */
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const key = STEPS[view.stepIdx][0];
  const done = lessonProgress(lesson.day).doneSteps;
  if (!done.includes(key)) done.push(key);
  if (key === "review") S.lastReviewDate = L.todayStr();
  if (key === "phoneme") {
    /* Advance the symbol queue past today's batch exactly once. */
    migratePhonemeQueue();
    /* Advance from the learned offset itself, never from a breakpoint
       value that could sit ahead of it and skip unlearned symbols. */
    const batch = L.phonemeBatch(CONTENT.lessons, S.phonemeOffset);
    S.phonemeOffset = Math.max(S.phonemeOffset || 0,
      batch.offset + batch.items.length);
  }
  touchActivity();
  if (key === "review" && S.resume && S.resume.insertReview &&
      S.resume.returnStepIdx != null && S.resume.returnStepIdx < STEPS.length) {
    const back = S.resume.returnResume;
    view.stepIdx = S.resume.returnStepIdx;
    S.resume = back && back.day === lesson.day && back.stepIdx === view.stepIdx
      ? back : { day: lesson.day, stepIdx: view.stepIdx, sub: {} };
    save(); render(); return;
  }
  const next = nextStepIdx(lesson);
  if (next >= STEPS.length) {
    S.resume = null; save();
    /* pass 129: done/rest teardown — header joins summary in one
       white card like tabs/subpages pass 116-128. */
    $app.innerHTML = `<div class="done-page done-v3">
      <section class="done-hero">
      <div class="done-head"><span class="done-tile">${uiIcon("check")}</span>
      <div class="done-head-text"><p class="done-kicker">第 ${lesson.day} 课 · 九步完成</p>
      <h1 class="done-title">今天学完了</h1></div></div>
      <p class="done-praise">${praiseFor(lesson.day + S.activityDates.length)}</p>
      <div class="done-summary">
        <div class="done-meta"><span class="done-state">已完成</span><span><b>9/9</b> 步</span><span>${currentLesson() ? "下一课已排好" : "新课会自动更新"}</span></div>
        <div class="done-segs" aria-hidden="true">${STEPS.map(() => "<i class=\"done\"></i>").join("")}</div>
        <p class="done-note">今天的九步全部学完了，辛苦啦。${currentLesson() ? "休息一下再学、或者明天再来都行。哪天没学也没关系，课程只往后排，学过的不会删。" : "新课好了会自动更新到这里。"}</p>
      </div></section>
      <button class="big-start primary done-btn" data-act="back">回到学习页</button></div>`;
    bind(); scrollPageTo(0); return;
  }
  view.stepIdx = next;
  S.resume = { day: view.day, stepIdx: next, sub: {} };
  save();
  /* Mid-lesson rest points after step 3 / step 6: celebrate, offer a break.
     Resume already points at the next step, so resting never loses place. */
  if (key === "vocab" || key === "reading") return renderRestPoint(lesson);
  render();
}
function renderRestPoint(lesson) {
  const doneSteps = lessonProgress(lesson.day).doneSteps;
  const doneCount = doneSteps.length;
  /* Imported/cloud progress can hold non-prefix doneSteps (notes done,
     quiz not): deriving the next step from the done count named the
     game step while 继续学下一步 actually opens the quiz. completeStep
     already put the real next step in view.stepIdx; segments use
     per-key membership like the lesson overview. */
  const nextTitle = STEPS[view.stepIdx][1];
  $app.innerHTML = `<div class="done-page done-v3">
    <section class="done-hero">
    <div class="done-head"><span class="done-tile">${uiIcon("check")}</span>
    <div class="done-head-text"><p class="done-kicker">第 ${lesson.day} 课 · 已完成 ${doneCount}/9 步</p>
    <h1 class="done-title">先歇一歇</h1></div></div>
    <p class="done-praise">${praiseFor(lesson.day + doneCount)}</p>
    <div class="done-summary">
      <div class="done-meta"><span class="done-state">进度已保存</span><span><b>${doneCount}/9</b> 步</span><span>下一步 · ${nextTitle}</span></div>
      <div class="done-segs" aria-hidden="true">${STEPS.map(([k], i) => `<i class="${doneSteps.includes(k) ? "done" : i === view.stepIdx ? "now" : ""}"></i>`).join("")}</div>
      <p class="done-note">可以歇一歇。进度存好了，关掉下次接着学，不会丢。</p>
    </div></section>
    <button class="big-start primary done-btn" data-act="rest-continue">继续学下一步</button>
    <button class="big-start done-btn done-btn-quiet" data-act="back">先休息，回去</button></div>`;
  bind(); scrollPageTo(0);
}
function flowShell(inner, canComplete, completeLabel, prog) {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const [key, title] = STEPS[view.stepIdx];
  const doneCount = lessonProgress(lesson.day).doneSteps.length;
  const pct = prog && prog.pct != null ? prog.pct : doneCount / STEPS.length * 100;
  const progText = (prog && prog.text) || `${view.stepIdx + 1}/9`;
  const guide = `<p class="guide-line">${STEP_GUIDE[key]}</p>`;
  const segs = STEPS.map((_, i) => {
    const f = Math.max(0, Math.min(1, pct / 100 * STEPS.length - i)) * 100;
    return `<span class="flow-seg"><i style="width:${f}%"></i></span>`;
  }).join("");
  /* pass 124: flow teardown — header (back/count/title/guide/
     nine segments) becomes one white summary card like tabs
     pass 116-123, question below is the one focus. */
  $app.innerHTML = soundBanner() + `<div class="card flow-card flow-v2${inner.includes("feedback-sheet") ? " has-sheet" : ""}">
    <section class="flow-head">
    <div class="flow-top"><button class="back-btn" data-act="back"
      aria-label="返回上一页，先休息">← 返回</button>
    <span class="progress-count">${progText}</span></div>
    <div class="step-title"><span class="step-badge">${stepIcon(key, false)}</span>
    <h2>${title}</h2></div>
    ${guide}
    <div class="progress-row flow-segs" role="progressbar"
      aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}">${segs}</div>
    </section>
    ${inner}
    ${canComplete ? `<button class="big-start btn-teal sticky-cta" data-act="complete-step">${completeLabel || inlineIcon("check") + "这一步学完了，下一步"}</button>` : ""}
    </div>`;
  bind();
  /* Only a NEW step/question opens at the top. Scrolling on every render
     yanked the page up on each spell-letter / shadow tap and on every
     background re-render (sync finishing) while typing, taking the
     tapped button / focused input off screen. Same context = keep the
     reader where they are; navigate()/goBack() still own page-level
     scroll, and pos/feedback cover game advances inputContextKey omits. */
  const fs = S.resume && S.resume.sub ? S.resume.sub : {};
  const scrollKey = inputContextKey() + "|" + fs.pos + "|" +
    (fs.feedback ? 1 : "");
  if (scrollKey !== lastFlowScrollKey) scrollPageTo(0);
  lastFlowScrollKey = scrollKey;
}

/* ---------- step 1: review ---------- */
function wordMeaning(term) {
  const t = L.normalize(term || "");
  if (!t || !CONTENT) return "";
  const vocab = CONTENT.lessons.flatMap(l => l.vocab)
    .find(w => L.normalize(w.term) === t);
  if (vocab) return String(vocab.meaning).replace(/[（(].*$/, "").trim();
  const ph = L.phonemeQueue(CONTENT.lessons)
    .find(p => L.normalize(p.example) === t);
  if (ph) return ph.meaning;
  const led = CONTENT.ledger.find(x => x.kind === "vocab" &&
    L.normalize(x.term) === t);
  return led ? String(led.meaning).replace(/[（(].*$/, "").trim() : "";
}
/* Old wrong items that tested pure IPA symbols (hello 重音选音标 etc.)
   are re-presented as listen + shadow + choose the meaning. The wrong
   record itself is never edited or deleted — only how it is asked and
   graded changes, so the boss's mistake history stays intact. */
function downgradeIpaWrong(d) {
  const opts = d.options || [];
  const ipaOpts = opts.length && opts.every(o => /^\/[^/]+\/$/.test(String(o).trim()));
  if (!ipaOpts && !/音标|双元音/.test(d.prompt || "")) return null;
  const word = String(d.audioText || "").trim() ||
    (String(d.prompt || "").match(/[A-Za-z][A-Za-z ]*[A-Za-z]/) || [""])[0];
  const meaning = wordMeaning(word);
  if (!word || !meaning) return null;
  const pool = CONTENT.lessons.flatMap(l => l.vocab)
    .map(w => String(w.meaning).replace(/[（(].*$/, "").trim())
    .filter(m => m && m !== meaning);
  const distractors = word === "hello" ? ["再见", "谢谢"]
    : [...new Set(pool)].slice(0, 2);
  const options = [meaning, ...distractors.filter(m => m !== meaning)];
  /* Deterministic order (answer not always first), stable across renders. */
  const rot = word.length % options.length;
  return { prompt: "听一听，跟着读一遍，再选意思：点播放，听到的是什么意思？",
    audio: word, options: options.slice(rot).concat(options.slice(0, rot)),
    answer: meaning, accept: [] };
}
/* Sounds of each symbol-queue example word. Distractors picked by fixed
   queue offsets (+3/+7) sometimes named a sound that is ALSO in the
   example — boy offered /b/, tour /t/, book /k/, measure /m/, sing
   /ɪ/, we /iː/ — so a correct hearing was graded wrong and the learner
   had to guess which of two right symbols the card meant. Both symbol
   tests below skip any distractor whose sound occurs in the example
   (diphthong/affricate parts count: /e/ inside day, /ʃ/ inside chair). */
const PHONEME_EXAMPLE_SOUNDS = {
  sheep: "ʃiːp", ship: "ʃɪp", bed: "bed", cat: "kæt", car: "kɑː",
  hot: "hɒt", door: "dɔː", book: "bʊk", food: "fuːd", cup: "kʌp",
  bird: "bɜːd", about: "əbaʊt", day: "deɪ", my: "maɪ", boy: "bɔɪ",
  go: "gəʊ", now: "naʊ", here: "hɪə", hair: "heə", tour: "tʊə",
  pen: "pen", tea: "tiː", dog: "dɒg", fish: "fɪʃ", very: "veri",
  think: "θɪŋk", this: "ðɪs", see: "siː", zoo: "zuː", she: "ʃiː",
  measure: "meʒə", chair: "tʃeə", job: "dʒɒb", mother: "mʌðə",
  nine: "naɪn", sing: "sɪŋ", love: "lʌv", red: "red", we: "wiː",
  yes: "jes", hello: "hələʊ"
};
function symbolInExample(symbol, example) {
  const sounds = PHONEME_EXAMPLE_SOUNDS[String(example || "").toLowerCase()];
  const core = String(symbol || "").replace(/\//g, "");
  return !!sounds && !!core && sounds.includes(core);
}
/* Pronunciation ledger entries become symbol <-> word correspondence
   recognition (choose the word), never spelling or IPA dictation. */
function pronunciationReview(d) {
  const m = String(d.term || "").match(/^(\/[^/]+\/)\s*(.*)$/);
  if (!m || !CONTENT) return null;
  const queue = L.phonemeQueue(CONTENT.lessons);
  const i = queue.findIndex(p => p.symbol === m[1]);
  if (i < 0) return null;
  const p = queue[i];
  const label = x => `${x.example}（${x.meaning}）`;
  /* A distractor word that also contains this sound (here for /ə/)
     is a second right answer; scan onward for clean distractors. */
  const others = [];
  for (let off = 3; others.length < 2 && off < queue.length + 3; off += 4) {
    const x = queue[(i + off) % queue.length];
    if (x && x.example !== p.example &&
        !others.some(o => label(o) === label(x)) &&
        !symbolInExample(p.symbol, x.example)) others.push(x);
  }
  const options = [label(p), ...others.map(label)];
  const rot = i % options.length;
  return { prompt: `符号 ${p.symbol} 是哪个词里的声音？听一听，选一个`,
    audio: p.example,
    options: options.slice(rot).concat(options.slice(0, rot)),
    answer: label(p), accept: [] };
}
function reviewPrompt(it) {
  const d = it.data;
  if (it.kind === "wrong") return downgradeIpaWrong(d) ||
    { prompt: d.prompt, audio: d.audioText,
      /* Snapshot options missing the answer would grade every pick
         wrong forever; typed input keeps the item answerable. */
      options: Array.isArray(d.options) && d.options.includes(d.answer)
        ? d.options : [],
      answer: d.answer, accept: d.accept || [] };
  if (it.kind === "weak") return { prompt: `再试一次，写出英文：「${d.meaning}」`, answer: d.term,
    accept: L.synonymAccepts(CONTENT.lessons.flatMap(l => l.vocab), d.meaning, d.term) };
  const r = L.reviewAnswerFor(d);
  if (d.kind === "vocab") return { prompt: `不看答案，写出英文：「${d.meaning}」`, answer: r.answer,
    accept: L.synonymAccepts(CONTENT.lessons.flatMap(l => l.vocab), d.meaning, r.answer) };
  if (d.kind === "grammar") return { prompt: `不看答案，用这个句型造一句：「${d.meaning}」`,
    answer: r.answer, skeletonWords: r.skeletonWords };
  return pronunciationReview(d) ||
    { prompt: `这个音 ${d.term} 是哪个词里面的？写出那个词`,
      answer: r.answer, accept: r.accept };
}
function applyReviewResult(it, correct) {
  const today = L.todayStr();
  /* Source item gone (content update / cleaned state): nothing to
     reschedule — grading must never crash on the missing record. */
  if (!it.data) { touchActivity(); save(); return; }
  if (it.kind === "ledger") {
    const sch = S.reviewSchedule[it.data.id] || { stage: 0 };
    const r = L.reschedule(sch.stage || 0, correct, today);
    S.reviewSchedule[it.data.id] = { stage: r.stage, nextDate: r.nextDate, retired: r.retired };
  } else if (it.kind === "weak") {
    const w = S.weak[it.data.term];
    if (!w) { touchActivity(); save(); return; }
    w.streak = correct ? (w.streak || 0) + 1 : 0;
    if (correct) w.correctCount = (w.correctCount || 0) + 1; else w.wrongCount = (w.wrongCount || 0) + 1;
    if (w.streak >= 3) w.status = "conquered"; else if (!correct) w.status = "active";
    const r = L.reschedule(w.stage || 0, correct, today);
    w.stage = r.stage; w.nextDate = r.nextDate; if (r.retired) w.status = "retired";
  } else {
    const w = S.wrong.find(x => x.id === it.id);
    if (w) { const r = L.reschedule(w.stage || 0, correct, today);
      w.stage = r.stage; w.nextDate = r.nextDate; if (!correct) w.wrongCount++;
      if (r.retired) w.status = "conquered"; }
  }
  touchActivity(); save();
}

/* Split a review prompt into small label / big word / gloss, e.g.
   不看答案，写出英文：「早上好（中午之前）」. Falls back to plain question. */
function reviewQuestionHtml(prompt) {
  const text = String(prompt || "");
  const m = text.match(/^(.+?)[:：]「(.+?)」\s*$/);
  if (m) {
    const inner = m[2].match(/^([^（(]+)(?:[（(](.+)[）)])?$/);
    if (inner) return `<div class="q-label">${esc(m[1])}</div>
      <div class="q-main">${esc(inner[1].trim())}</div>
      ${inner[2] ? `<div class="q-note">${esc(inner[2].trim())}</div>` : ""}`;
  }
  const ph = text.match(/^这个音\s+(\S+)\s+是哪个词里面的？写出那个词$/);
  if (ph) return `<div class="q-label">这个音是哪个词里面的？写出那个词</div>
    <div class="q-main">${esc(ph[1])}</div>`;
  return `<h3 class="question">${esc(text)}</h3>`;
}
function editDistance(a, b) {
  a = L.normalize(a).replace(/\s+/g, ""); b = L.normalize(b).replace(/\s+/g, "");
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
      dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
/* Meaning of the word the user actually wrote, only if really in our
   ledger / lesson vocab / weak list — never invent a gloss. */
function givenMeaning(given) {
  const g = L.normalize(given || "");
  if (!g || !CONTENT) return "";
  const hit = CONTENT.ledger.find(x => x.kind === "vocab" && L.normalize(x.term) === g) ||
    CONTENT.lessons.flatMap(l => l.vocab).find(w => L.normalize(w.term) === g) ||
    Object.values(S.weak).find(w => L.normalize(w.term) === g);
  return hit ? String(hit.meaning || "").replace(/[（(].*$/, "").trim() : "";
}
/* Hand-picked confusable groups (near form / near meaning in our ledger
   and upcoming lessons). Only these earn the "这两个容易混" title; any
   other wrong word is just shown as the correct answer. */
const CONFUSABLE_GROUPS = [
  ["good morning", "good afternoon", "good evening", "good night"],
  ["hello", "hi", "goodbye"],
  ["a", "an", "the"],
  ["see", "sea"], ["sheep", "ship"], ["sit", "seat"], ["bed", "bad"],
  ["full", "fool"], ["cat", "cut"], ["book", "look"],
  ["two", "to", "too"], ["one", "won"], ["eight", "ate"], ["four", "for"],
  ["thirteen", "thirty"], ["fourteen", "forty"], ["fifteen", "fifty"],
  ["sixteen", "sixty"], ["seventeen", "seventy"], ["eighteen", "eighty"],
  ["nineteen", "ninety"], ["six", "sixteen"], ["seven", "seventeen"],
  ["please", "sorry", "excuse me"], ["thank you", "thanks"],
  ["i am", "you are", "he is", "she is"]];
function confusablePair(given, answer) {
  const norm = v => L.normalize(String(v || "").split(/[·/]/)[0]).replace(/\.+$/g, "").trim();
  const g = norm(given), a = norm(answer);
  if (!g || !a || g === a) return false;
  return CONFUSABLE_GROUPS.some(group => group.includes(g) && group.includes(a));
}
function feedbackTitle(fb) {
  if (fb.ok) return "答对了！";
  if (!fb.given) return "差一点点";
  /* Exact other word from a confusable group beats spelling distance:
     sea/see and a/an are mix-ups, not typos. */
  if (confusablePair(fb.given, fb.answer)) return "这两个容易混";
  return editDistance(fb.given, fb.answer) <= 2 ? "差一点点" : "正确答案是";
}
/* Bottom-sheet style feedback: big answer + speaker, your own input shown,
   no threatening wording. Snapshot fields only (never next item). */
function feedbackSheet(fb, nextAct, nextLabel) {
  /* Wrong-book answers are often Chinese meanings (729 of 1830 quiz
     answers have no Latin letters, likewise many reading/listening
     ones): the English voice cannot read them — silence or garble,
     then a false 没听到声音 banner. Speak only the English part
     (patternSpeakText strips Chinese annotations: sheep（羊） ->
     sheep); when the answer carries no English at all, hide the
     speaker instead of offering a dead button. */
  let speakText = L.patternSpeakText(fb.answer || "")
    .replace(/^[^A-Za-z0-9]+/, "");
  if (!/[A-Za-z0-9]/.test(speakText)) {
    /* 拜访了（visit 的过去式）: the English word sits inside the
       Chinese annotation patternSpeakText drops — salvage the
       longest Latin run so it can still be heard. */
    const runs = String(fb.answer || "").match(/[A-Za-z][A-Za-z' -]*/g) || [];
    speakText = runs.map(r => r.trim()).filter(r => r.length >= 2)
      .sort((a, b) => b.length - a.length)[0] || "";
  }
  const canSpeak = /[A-Za-z0-9]/.test(speakText);
  const contrast = !fb.ok && fb.given ? givenMeaning(fb.given) : "";
  return `<div class="feedback-sheet ${fb.ok ? "good" : "bad"}" role="status">
    <div class="fb-title">${feedbackTitle(fb)}</div>
    <div class="fb-answer-row"><span class="fb-answer">${esc(fb.answer)}</span>
      ${canSpeak ? `<button class="fb-speak" data-act="speak" data-text="${esc(speakText)}"
        aria-label="听一听正确答案">${speakerIcon()}</button>` : ""}</div>
    ${!fb.ok && fb.given != null && fb.given !== "" ? `<p class="fb-given">你写的：${esc(fb.given)}${contrast ? `（${esc(contrast)}）` : ""}</p>` : ""}
    <p class="fb-note">${canSpeak
      ? (fb.ok ? "记得很牢。先点喇叭，听一遍，跟着读两遍。" : "先点喇叭，听一遍，跟着读两遍。这个词稍后再练一次，不用担心。")
      : (fb.ok ? "记得很牢，继续下一项。" : "没关系，这个稍后再练一次，不用担心。")}</p>
    <button class="big-start btn-teal" data-act="${nextAct}">${nextLabel}</button></div>`;
}
function renderReview() {
  const s = sub();
  /* Normalize an impossible overshoot idx before the cross-day merge:
     with idx=999 on a short queue, room below would be huge, a full
     cap of fresh items would append, and only then would idx reset —
     leaving more than the review cap to test at once. */
  if (Array.isArray(s.queue) && Number.isInteger(s.idx) &&
      s.idx > s.queue.length) {
    s.idx = 0; s.feedback = null; s.current = null; save();
  }
  if (!s.queue) {
    const { queue, deferred } = L.buildReviewQueue(dueItems());
    s.queue = queue.map(it => ({ kind: it.kind, id: it.id, data: it.data }));
    s.deferred = deferred.length; s.idx = 0; s.again = []; s.feedback = null;
    s.queueDate = L.todayStr(); save();
  } else if (s.queueDate !== L.todayStr() && !s.secondRound) {
    /* Queue built on an earlier day (left mid-review, came back tomorrow):
       merge in items that became due since, still capped, so today's new
       due items are not skipped a whole extra day. */
    const inQueue = new Set([...s.queue, ...(s.again || [])]
      .map(x => x.kind + ":" + x.id));
    const fresh = dueItems().filter(it => !inQueue.has(it.kind + ":" + it.id));
    const room = Math.max(0, L.capForTier() - (s.queue.length - (s.idx || 0)));
    const { queue: add } = L.buildReviewQueue(fresh);
    s.queue = s.queue.concat(add.slice(0, room)
      .map(it => ({ kind: it.kind, id: it.id, data: it.data })));
    s.deferred = fresh.length - Math.min(room, add.length);
    s.queueDate = L.todayStr(); save();
  }
  /* sanitizeSub drops a junk idx (negative / non-numeric) but keeps the
     queue it belonged to, so an imported/cloud breakpoint reached here
     with idx undefined and queue[undefined] crashed review on every
     open. A missing again list likewise crashed the first wrong answer. */
  if (!Number.isInteger(s.idx) || s.idx < 0) s.idx = 0;
  if (!Array.isArray(s.again)) s.again = [];
  /* Queue entries are snapshots: if the source item is gone (a content
     update removed the ledger entry, or weak/wrong state was cleaned),
     rendering from the snapshot tests a deleted item and answering
     crashed rescheduling the missing record. Prune removed items,
     keep idx on the surviving current item (never skip it), and drop
     feedback that belonged to a removed current item. */
  const reviewItemExists = ref => ref && (
    ref.kind === "ledger" ? CONTENT.ledger.some(x => "ledger:" + x.id === String(ref.id))
    : ref.kind === "weak" ? !!S.weak[String(ref.id).slice(5)]
    : ref.kind === "wrong" ? S.wrong.some(x => String(x.id) === String(ref.id))
    : false);
  if (Array.isArray(s.again)) s.again = s.again.filter(reviewItemExists);
  const currentRef = s.queue[s.idx || 0];
  const survivingBefore = s.queue.slice(0, s.idx || 0).filter(reviewItemExists).length;
  const prunedQueue = s.queue.filter(reviewItemExists);
  if (prunedQueue.length !== s.queue.length) {
    s.queue = prunedQueue;
    s.idx = survivingBefore;
    if (!currentRef || !reviewItemExists(currentRef) || !s.queue.length) {
      s.feedback = null; s.current = null; s.emptyWarn = false;
    }
    save();
  }
  /* The cap binds what is LEFT to test, not the stored queue length:
     cross-day merges legitimately grow the total past the cap while
     idx advances (29 stored, 14 done, 15 left). But a queue restored
     from an old backup/import can arrive with far more than the cap
     still ahead (sanitize keeps up to 10000 well-shaped items), and
     nothing downstream re-capped it — one sitting would test them
     all, breaking the missed-day rule. Trim the tail back to the
     cap; trimmed items stay due in their source records and are
     counted as deferred, never deleted. The again (practice) list
     is capped the same way; its excess was already tested once and
     stays scheduled, so it is not deferred. */
  let capTrimmed = false;
  if (s.again.length > L.capForTier()) {
    s.again = s.again.slice(0, L.capForTier()); capTrimmed = true;
  }
  if (s.queue.length - s.idx > L.capForTier()) {
    const excess = s.queue.length - s.idx - L.capForTier();
    s.queue = s.queue.slice(0, s.idx + L.capForTier());
    if (!s.secondRound) s.deferred = (s.deferred || 0) + excess;
    capTrimmed = true;
  }
  if (capTrimmed) save();
  /* An empty queue is not "nothing due" when items are due today: an
     imported/cloud breakpoint (or pruning every queued item) left
     queue:[] with today's queueDate, so the step completed untested
     and the stale deferred count (sanitize caps it only at 9999)
     read "还有 9999 项这次没测". Rebuild from today's due items,
     capped as usual. secondRound is exempt: its practiced items stay
     due by design, and rebuilding would loop the practice forever. */
  if (!s.queue.length && !s.feedback && !s.secondRound) {
    const due = dueItems();
    if (due.length) {
      const built = L.buildReviewQueue(due);
      s.queue = built.queue.map(it => ({ kind: it.kind, id: it.id, data: it.data }));
      s.deferred = built.deferred.length;
      s.idx = 0; s.queueDate = L.todayStr(); save();
    }
  }
  /* An idx past the queue end is impossible from real use (== length
     is the legit done screen); an imported/cloud 999 completed the
     review untested. Restart this queue instead of skipping it. */
  if (s.idx > s.queue.length) { s.idx = 0; s.feedback = null; s.current = null; save(); }
  const total = s.queue.length;
  if (s.feedback && s.feedback.answer) {
    /* Answered item is already rescheduled (no longer due); show the
       snapshot feedback for THIS question, never the next item's answer. */
    return flowShell(`<section class="vocab-card step-q-card">${reviewQuestionHtml(s.feedback.prompt || "")}</section>
      ${feedbackSheet(s.feedback, "review-next", "下一项 →")}`, false, null,
      { text: `本步 ${Math.min(s.idx + 1, total)}/${total}`,
        pct: total ? (s.idx + 1) / total * 100 : 100 });
  }
  if (s.idx >= total) {
    if (s.again && s.again.length) { s.queue = s.again; s.again = []; s.idx = 0; s.secondRound = true; save(); }
    else if (s.secondRound && s.queueDate && s.queueDate !== L.todayStr()) {
      /* Practice round left overnight: the cross-day merge above exempts
         secondRound, so finishing practice used to end the step and skip
         everything that became due today for a whole extra day (with
         yesterday's stale deferred count). Roll into today's fresh due
         queue instead, capped as usual; the just-practiced items stay
         due tomorrow, practice still never reschedules them. A future
         stamp (fast-clock device, imported backup, clock corrected
         back while open) is the same stale queue, not today. */
      const practiced = new Set(s.queue.map(x => x.kind + ":" + x.id));
      const fresh = dueItems().filter(it => !practiced.has(it.kind + ":" + it.id));
      if (fresh.length) {
        const built = L.buildReviewQueue(fresh);
        s.queue = built.queue.map(it => ({ kind: it.kind, id: it.id, data: it.data }));
        s.deferred = built.deferred.length;
        s.idx = 0; s.again = []; s.secondRound = false;
        s.queueDate = L.todayStr(); s.feedback = null; s.current = null;
        save(); return renderReview();
      }
      s.secondRound = false; s.queueDate = L.todayStr(); s.deferred = 0; save();
      return flowShell(`<section class="vocab-card step-done-card"><p>复习测完了，做得好 </p></section>`, true);
    }
    else {
      /* Deferred items are exactly the ones still due, so the count
         can never exceed today's due list (junk breakpoint: 9999). */
      s.deferred = Math.min(s.deferred || 0, dueItems().length);
      return flowShell(`<section class="vocab-card step-done-card"><p>${total ? "复习测完了，做得好 " : "今天没有要复习的，直接学新内容。"}</p>
      ${s.deferred ? `<p class="vocab-hint">还有 ${s.deferred} 项这次没测，留到下次，不会删，也不会一次全砸给你。</p>` : ""}</section>`, true);
    }
  }
  const ref = s.queue[s.idx];
  const it = dueItems().find(x => x.kind === ref.kind && String(x.id) === String(ref.id)) ||
    { kind: ref.kind, id: ref.id, data: ref.data || {} };
  if (!it.data || !Object.keys(it.data).length) { s.idx++; save(); return renderReview(); }
  const q = reviewPrompt(it);
  const segN = Math.min(total, 20);
  const segDone = total ? Math.round(s.idx / total * segN) : 0;
  let inner = `<div class="vocab-head"><span class="vocab-count">复习 ${s.idx + 1}/${total} 项</span><span class="vocab-phase">${s.secondRound ? "答错的再来一遍" : "先自己想"}</span></div>
    <div class="vocab-segs" aria-hidden="true">${Array.from({length: segN}, (_, i) =>
      `<span class="${i < segDone ? "done" : i === segDone ? "now" : ""}"></span>`).join("")}</div>
    ${s.secondRound ? `<p class="vocab-lede">刚才答错的，再来一遍 · 先自己想，想不起来也没关系</p>` : ""}
    <section class="vocab-card step-q-card">${reviewQuestionHtml(q.prompt)}</section>`;
  if (q.audio) inner += `<div class="vocab-actions">${playBtns(q.audio)}</div>`;
  if (s.feedback) {
    inner += feedbackSheet({ ...s.feedback, answer: q.answer }, "review-next", "下一项 →");
  } else if (q.options && q.options.length) {
    inner += `<div class="vocab-opts">${presentedOptions(s, s.idx, q.options).map(o => `<button class="opt" data-act="review-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
  } else {
    inner += `<input class="vocab-input" type="text" id="review-input" aria-label="写下你的答案" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="写下你的答案">
      <p class="vocab-note">写英文就行，大小写不用管。</p>
      ${s.emptyWarn ? `<div class="feedback bad vocab-feedback">先写点什么再提交；实在想不起来，点「想不起来，看答案」，不算你偷懒。</div>` : ""}
      <button class="big-start btn-teal vocab-next" data-act="review-submit">写好了，看对不对</button>
      <button class="vocab-ghost" data-act="review-giveup">想不起来，看答案</button>`;
  }
  /* No-sound escape for listening review items (补听 dictation, 听音选词):
     without it the user must blind-guess, gets marked wrong, stage resets
     and the answer is revealed — the deferral loop never ends. Skipping
     leaves the item due (no reschedule, no second round) for a day with
     sound. */
  /* Gate on audio alone, not /听/ in the prompt: listening-comprehension
     wrong items carry the dialogue as audio but prompts like "Tom 来自哪里？"
     (481 of them) contain no 听, so they got no skip and forced a blind
     guess that reset the item's stage. */
  if (noSound && q.audio && !s.feedback)
    inner += `<p class="vocab-note">现在没声音，这项先跳过不算错，明天有声音了再补听。</p>
      <button class="vocab-ghost" data-act="review-skip-audio">没声音，先跳过这一项</button>`;
  s.current = { kind: it.kind, id: it.id, answer: q.answer, prompt: q.prompt,
    accept: q.accept || [], skeletonWords: q.skeletonWords || null };
  save();
  flowShell(inner, false, null,
    { text: `本步 ${s.idx + 1}/${total}`, pct: total ? s.idx / total * 100 : 0 });
}
function reviewAnswer(given) {
  const s = sub(), cur = s.current;
  if (s.feedback) return; /* double-tap must not grade twice */
  if (given !== null && !String(given).trim()) {
    s.emptyWarn = true; save(); render(); return;
  }
  s.emptyWarn = false;
  const it = { kind: cur.kind, id: cur.id,
    data: cur.kind === "ledger" ? CONTENT.ledger.find(x => "ledger:" + x.id === cur.id)
        : cur.kind === "weak" ? S.weak[cur.id.slice(5)] : S.wrong.find(x => x.id === cur.id) };
  let ok;
  if (given === null) ok = false;
  else if (cur.skeletonWords) ok = L.skeletonSentenceOk(given, cur.skeletonWords);
  else ok = L.gradeAnswer({ answer: cur.answer, accept: cur.accept || [] }, given);
  /* Second round is practice only: the answer was just shown, so a correct
     re-answer must not cancel the first round's "wrong -> tomorrow". */
  if (!s.secondRound) applyReviewResult(it, ok);
  if (!ok && !s.secondRound) s.again.push({ kind: cur.kind, id: cur.id, data: it.data });
  s.feedback = { ok, answer: cur.answer, prompt: cur.prompt, given: given == null ? "" : given }; save(); render();
}

/* ---------- step 2: sound symbols, 3 a day, one card each ---------- */
function renderPhoneme() {
  migratePhonemeQueue();
  const s = sub();
  /* The batch must start exactly at the learned offset. A breakpoint
     ahead of it (imported/cloud state that disagrees with phonemeOffset)
     used to skip the symbols in between forever; one behind it repeats
     finished symbols. Either way restart the batch at the offset, and
     clear the per-symbol answers so a previous batch's correct picks
     cannot pre-pass this batch's little test. */
  if (s.batchOffset !== (S.phonemeOffset || 0)) {
    s.batchOffset = S.phonemeOffset || 0; s.idx = 0; s.shadow = 0;
    s.opts = null; s.optsFor = null; s.percept = {}; s.perceptWrong = false;
    save();
  }
  s.idx = s.idx || 0; s.shadow = Math.min(2, s.shadow || 0); s.percept = s.percept || {};
  const batch = L.phonemeBatch(CONTENT.lessons, s.batchOffset);
  /* Same positional-breakpoint guard as pattern/listening/reading: if a
     content update changes this batch's symbols mid-step, the saved
     idx/shadow/percept positions land on different symbols — the old
     batch's shadow count and percept passes would pre-pass symbols
     never heard. Restart just this batch's micro-progress. */
  guardStepContent(s, batch.items, () => {
    s.idx = 0; s.shadow = 0; s.opts = null; s.optsFor = null;
    s.percept = {}; s.perceptWrong = false;
  });
  if (s.idx > batch.items.length) {
    s.idx = 0; s.shadow = 0; s.opts = null; s.optsFor = null;
    s.percept = {}; s.perceptWrong = false; save();
  }
  if (!batch.items.length)
    return flowShell(`<section class="vocab-card step-done-card"><p>声音符号都学完了 以后在新词下面点「这个词怎么读」，还能随时回看每个符号对应哪个声音。</p></section>`, true);
  if (s.idx >= batch.items.length)
    return flowShell(`<section class="vocab-card step-done-card"><p>今天的 ${batch.items.length} 个符号学完了 ${batch.remaining ? " 后面的明天再学，不用一次学完。" : ""}</p></section>`, true);
  const p = batch.items[s.idx];
  const queue = L.phonemeQueue(CONTENT.lessons);
  const qi = queue.findIndex(x => x.symbol === p.symbol);
  /* Cached options from before this guard can still hold a distractor
     that is also a sound in the example (book -> /k/): regenerate. */
  if (optsStale(s.opts, p.symbol) || s.optsFor !== s.batchOffset + s.idx ||
      s.opts.some(o => o !== p.symbol && symbolInExample(o, p.example))) {
    const others = [];
    for (let off = 3; others.length < 2 && off < queue.length + 3; off += 4) {
      const x = queue[(qi + off) % queue.length];
      if (x && x.symbol !== p.symbol && !others.includes(x.symbol) &&
          !symbolInExample(x.symbol, p.example)) others.push(x.symbol);
    }
    s.opts = L.shuffle([p.symbol, ...others]);
    s.optsFor = s.batchOffset + s.idx; save();
  }
  const perceptOk = s.percept[s.idx];
  const shadowed = s.shadow >= 2;
  const inner = `<div class="vocab-head"><span class="vocab-count">符号 ${s.idx + 1}/${batch.items.length} 个</span><span class="vocab-phase">已学 ${s.batchOffset + s.idx}/${batch.total}</span></div>
    <div class="vocab-segs" aria-hidden="true">${batch.items.map((_, i) =>
      `<span class="${i < s.idx ? "done" : i === s.idx ? "now" : ""}"></span>`).join("")}</div>
    <p class="vocab-lede">今天学 ${batch.items.length} 个符号，这是第 ${s.idx + 1} 个 · 一共已学 ${s.batchOffset + s.idx}/${batch.total} 个，后面排队的不用急</p>
    <section class="vocab-card step-symbol-card"><div class="symbol-big">${esc(p.symbol)}</div>
    <p class="correspondence">${correspondenceLine(p)}</p>
    <div class="step-mouth"><span>嘴巴这样放</span><b>${esc(guideFirstSentence(p.guide))}</b></div>
    ${p.confusable && !S.hidePhonetic ? `<p class="vocab-hint">容易混的：${phoneticSmall(p.confusable)}</p>` : ""}</section>
    <div class="vocab-actions">${playBtns(p.example)}</div>
    <p class="vocab-q">跟着读（要出声）</p>
    <div class="vocab-group"><button class="vocab-row-btn" data-act="phoneme-shadow"><span>我跟读了 1 遍</span><b class="${shadowed ? "is-done" : ""}">${s.shadow}/2</b></button></div>
    <div class="vocab-actions"><div class="row">${recordUi("phoneme:" + p.symbol + ":" + p.example)}</div></div>
    ${shadowed ? `<p class="vocab-q">小测一下：点播放听 ${esc(p.example)}，它里面的声音是哪个符号？</p>
    <div class="vocab-opts">${s.opts.map(o => `<button class="opt ${perceptOk && o === p.symbol ? "right" : ""}" data-act="phoneme-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>
    ${s.perceptWrong && !perceptOk ? `<div class="feedback bad vocab-feedback">差一点点，没关系。再听一遍 ${esc(p.example)}，想想它里面的 ${esc(p.letters || "")} 发什么声音，再选一次。</div>` : ""}
    ${perceptOk ? `<div class="feedback good vocab-feedback">${inlineIcon("check")}对上了！${correspondenceLine(p)}。</div>
    <button class="big-start btn-teal vocab-next" data-act="phoneme-next">${s.idx + 1 >= batch.items.length ? "今天的符号学完了" : "下一个符号"}</button>` : ""}`
    : `<p class="vocab-note">先跟着读 2 遍，读完这里会出现一个小测，选对就过。</p>`}`;
  flowShell(inner, false, null,
    { text: `本步 ${s.idx + 1}/${batch.items.length}`,
      pct: (s.idx + (perceptOk ? 1 : 0.5)) / batch.items.length * 100 });
}

/* ---------- step 3: vocab micro-cycle ---------- */
/* 357 terms recur in a later lesson with a new sense (book 书 day13 ->
   预订 day43, table 桌子 -> 表格 day115, left 左边 -> 离开了 day32).
   Resolving a term to its FIRST lesson entry taught the old sense and
   example while that lesson's quiz tested the new one. Every queued /
   in-step word therefore carries its source lesson day (carryVocabDays
   / sub.wordDays, aligned with the term lists); day 0 = unknown source
   (old backup) and falls back to the first entry. */
function vocabEntry(term, day) {
  const src = day && CONTENT.lessons.find(l => l.day === day);
  const hit = src && src.vocab.find(w => w.term === term);
  return hit || CONTENT.lessons.flatMap(l => l.vocab)
    .find(w => w.term === term) || null;
}
function lessonVocab(lesson) {
  const backlog = dueItems().length;
  const allVocab = CONTENT.lessons.flatMap(l => l.vocab);
  /* Drop carry terms no longer in any lesson; planVocab caps the total
     (carry first) and returns the exact queue left for next lesson.
     Source days ride along, filtered in lockstep with their terms. */
  const carryIn = (S.carryVocab || []).map((t, i) =>
    ({ t, day: (S.carryVocabDays || [])[i] || 0 }))
    .filter(x => allVocab.some(w => w.term === x.t));
  /* The carry queue is a permanent one-lesson lag, so on the LAST
     lesson the normal cap queued its final words (gap…evidence-based)
     for a next lesson that does not exist: course complete with words
     never taught. Teach everything remaining there (the breakpoint
     lets it split across days); if that step was already finished
     before this fix, catch up on just the queued words. */
  const isLast = lesson.day >=
    Math.max(...CONTENT.lessons.map(l => l.day));
  const vocabDone = ((S.lessonsProgress[lesson.day] || {}).doneSteps || [])
    .includes("vocab");
  const catchUpOnly = isLast && vocabDone;
  const count = isLast ? carryIn.length + lesson.vocab.length
    : L.vocabCountFor(lesson, backlog);
  /* Identity is term + source lesson: a lagging carry queue can hold
     an old sense of a spelling this lesson reteaches with a new one
     (left 左边 -> 离开了); planning by spelling alone dropped the
     new sense from both the taught list and the queue. */
  const plan = L.planVocab(
    catchUpOnly ? [] : lesson.vocab.map(w => ({ term: w.term, day: lesson.day })),
    carryIn.map(x => ({ term: x.t, day: x.day })), count);
  const taught = plan.words
    .map(e => ({ entry: vocabEntry(e.term, e.day), day: e.day }))
    .filter(x => x.entry);
  return { words: taught.map(x => x.entry),
    wordDays: taught.map(x => x.day),
    carry: plan.carry.map(e => e.term),
    carryDays: plan.carry.map(e => e.day),
    count, backlog };
}
/* Optional per-word expand: only this word's one key sound, in plain
   words, with a listen button. No symbol memorising, no IPA test. */
function howToReadHtml(w) {
  const s = sub();
  let html = `<div class="row"><button data-act="vocab-how">${s.showHow ? "收起" : "这个词怎么读？点开看"}</button></div>`;
  if (!s.showHow) return html;
  const p = keySoundFor(w);
  html += `<div class="how-read">` + (p
    ? `<p>${correspondenceLine(p)}。${esc(w.term)} 里也有这个声音。</p>
       <p><b>嘴巴这样放：</b>${esc(guideFirstSentence(p.guide))}</p>`
    : `<p>先点播放听几遍，跟着声音读。拆开是 ${esc(w.syllables || w.term)}，大写的部分读重一点。</p>`)
    + playBtns(w.term)
    + `<div class="row"><button data-act="phonetic-toggle">${S.hidePhonetic ? "把小符号显示出来" : "小符号看不懂？先藏起来"}</button></div></div>`;
  return html;
}
function renderVocab() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const s = sub();
  if (!s.words || !s.words.length) {
    /* An imported/cloud breakpoint can carry words:[] (sanitize keeps
       the empty array): that used to fall through to an empty retest,
       read "抽测全对" and complete the step without teaching any of
       this lesson's new words. Rebuild the list like a fresh entry,
       from the first word (any saved idx/phase belonged to no word). */
    const emptyVocabWords = Array.isArray(s.words);
    const { words, wordDays, carry, carryDays, backlog } = lessonVocab(lesson);
    s.words = words.map(w => w.term); s.wordDays = wordDays; s.idx = emptyVocabWords ? 0 : (s.idx || 0);
    /* Keep an interrupted word's micro-step: re-entering (or returning from
       an inserted review) must not restart the word from phase 0. */
    s.phase = emptyVocabWords ? 0 : (s.phase || 0);
    s.shadowSlow = emptyVocabWords ? 0 : (s.shadowSlow || 0);
    s.shadowNormal = emptyVocabWords ? 0 : (s.shadowNormal || 0);
    if (emptyVocabWords) { s.retest = null; s.exShadow = 0; s.revealed = false;
      s.guess = ""; s.showHow = false; s.quizOpts = null; s.quizFor = null; }
    s.missed = s.missed || []; if (!s.retest) s.retest = null; s.backlog = backlog;
    /* Always store the new queue, even when empty: otherwise carry words
       just learned stay queued and repeat in every later lesson. */
    S.carryVocab = carry; S.carryVocabDays = carryDays; save();
  }
  /* A content update (or an old backup) can leave a word in the breakpoint
     that no lesson contains any more. Render used to filter it out while
     the tap actions still indexed the unfiltered s.words, so shadow/quiz/
     spell taps crashed on the missing word — or graded a different word
     than the one on screen. Prune the breakpoint itself so render,
     actions and retest indices all agree; keep idx on the same surviving
     word, and if the current word is the one that vanished, the next
     surviving word starts from its first micro-step. A retest in flight
     indexed the old list, so it is rebuilt over the survivors. */
  const allVocab = CONTENT.lessons.flatMap(l => l.vocab);
  const knownIdx = s.words.map((t, i) => i)
    .filter(i => allVocab.some(w => w.term === s.words[i]));
  const knownWords = knownIdx.map(i => s.words[i]);
  if (knownWords.length !== s.words.length) {
    /* Track the current entry by index, not spelling: the list can
       hold one spelling in two senses, and indexOf(term) would jump
       back to the first sense. */
    const curPos = knownIdx.indexOf(s.idx);
    s.wordDays = knownIdx.map(i => (s.wordDays || [])[i] || 0);
    s.words = knownWords;
    if (!knownWords.length) {
      /* Every saved word vanished: rebuild this lesson's list instead
         of completing the step untested on an empty retest. */
      const rebuilt = lessonVocab(lesson);
      s.words = rebuilt.words.map(w => w.term); s.wordDays = rebuilt.wordDays;
      s.idx = 0; s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0;
      s.exShadow = 0; s.revealed = false; s.guess = ""; s.showHow = false;
      s.quizOpts = null; s.quizFor = null; s.quizWrong = false;
      s.spellWrong = false; s.spellEmpty = false;
      s.retest = null; s.backlog = rebuilt.backlog;
      S.carryVocab = rebuilt.carry; S.carryVocabDays = rebuilt.carryDays;
    }
    else if (s.retest) { s.retest = null; s.idx = knownWords.length; }
    else if (curPos >= 0) s.idx = curPos;
    else {
      s.idx = Math.min(s.idx || 0, knownWords.length);
      s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0; s.exShadow = 0;
      s.revealed = false; s.guess = ""; s.showHow = false;
      s.quizOpts = null; s.quizFor = null; s.quizWrong = false;
      s.spellWrong = false; s.spellEmpty = false;
    }
    save();
  }
  /* Breakpoint from before source days existed: words belonging to
     this lesson take this lesson's sense (the old first-entry sense is
     what made day43 teach book=书）; a retest in flight keeps the sense
     it was taught with. */
  if (!s.retest && (!Array.isArray(s.wordDays) ||
      s.wordDays.length !== s.words.length))
    s.wordDays = s.words.map(t =>
      lesson.vocab.some(w => w.term === t) ? lesson.day : 0);
  const words = s.words.map((t, i) => vocabEntry(t, (s.wordDays || [])[i]))
    .filter(Boolean);
  if (s.retest) return renderVocabRetest(words, lesson);
  /* An idx that indexes no word (negative/fractional from a bad
     prog.resume, or past the end — idx === length is the legit retest
     point, beyond it never happens) crashed this step on every open
     or skipped straight to retest with nothing taught. Restart the
     step's micro-progress; lesson progress is untouched. */
  /* Words without a phase (junk phase dropped by sanitizeSub) fell into
     the last micro-step branch with a NaN progress bar and skipped the
     teaching phases for that word; start the word from listen instead. */
  if (!Number.isInteger(s.phase) || s.phase < 0 || s.phase > 6) s.phase = 0;
  /* Shadow counts cap at their requirement: replaying the sound after
     reaching 3/3 used to show 4/3 (an imported 99 showed 99/3). */
  s.shadowSlow = Math.min(3, s.shadowSlow || 0);
  s.shadowNormal = Math.min(1, s.shadowNormal || 0);
  s.exShadow = Math.min(2, s.exShadow || 0);
  if (!Number.isInteger(s.idx) || s.idx < 0 || s.idx > words.length) {
    s.idx = 0; s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0;
    s.exShadow = 0; s.revealed = false; s.guess = ""; s.showHow = false;
    s.quizOpts = null; s.quizFor = null; s.quizWrong = false;
    s.spellWrong = false; s.spellEmpty = false; save();
  }
  if (s.idx >= words.length) {
    s.retest = { order: L.shuffle(words.map((_, i) => i)), pos: 0, wrong: [] }; save();
    return renderVocab();
  }
  const w = words[s.idx], phase = s.phase;
  const phaseNames = ["听一听", "拆开看", "跟着读", "想意思", "选意思", "拼一拼", "读例句"];
  /* pass 51 teardown: word step as iOS system skeleton — quiet head
     row (count left, micro-step right), seven flat segments so the
     place inside this word reads without words, one white word card
     (term is the only big thing), grouped action rows, one solid
     primary. Same phases, same actions, same grading. */
  let inner = `<div class="vocab-head"><span class="vocab-count">新词 ${s.idx + 1}/${words.length} 个</span><span class="vocab-phase">${phase + 1}/7 · ${phaseNames[phase]}</span></div>
    <div class="vocab-segs" aria-hidden="true">${phaseNames.map((_, i) =>
      `<span class="${i < phase ? "done" : i === phase ? "now" : ""}"></span>`).join("")}</div>
    ${s.backlog >= 10 ? `<p class="vocab-note">要复习的比较多，今天新词少学几个，学扎实。</p>` : ""}`;
  const wordCard = extra => `<section class="vocab-card"><div class="vocab-term">${esc(w.term)}</div>${phoneticHtml(w)}${extra || ""}</section>`;
  if (phase === 0) inner += `${wordCard()}
    <p class="vocab-lede">先点播放听几遍，中文意思等会儿再揭晓。</p>
    <div class="vocab-actions">${playBtns(w.term)}${howToReadHtml(w)}</div>
    <button class="big-start btn-teal vocab-next sticky-cta" data-act="vocab-next">听好了，下一步</button>`;
  else if (phase === 1) inner += `${wordCard(`<div class="vocab-syll"><span>拆开读</span><b>${esc(w.syllables)}</b><small>大写的部分读重一点</small></div>`)}
    <div class="vocab-actions">${playBtns(w.term)}${howToReadHtml(w)}</div>
    <button class="big-start btn-teal vocab-next sticky-cta" data-act="vocab-next">看懂了，下一步</button>`;
  else if (phase === 2) inner += `${wordCard()}
    <p class="vocab-lede">跟着声音一起读：慢速读 3 遍，再正常速度读 1 遍。要出声，读错没关系。</p>
    <div class="vocab-group">
      <button class="vocab-row-btn" data-act="vocab-shadow-slow"><span>${inlineIcon("slow")}慢速跟读（${s.shadowSlow}/3）</span><b class="is-done">${s.shadowSlow >= 3 ? "完成" : ""}</b></button>
      <button class="vocab-row-btn" data-act="vocab-shadow-normal"><span>▶ 正常速跟读（${s.shadowNormal}/1）</span><b class="is-done">${s.shadowNormal >= 1 ? "完成" : ""}</b></button>
    </div>
    <div class="vocab-actions"><div class="row">${recordUi("vocab:" + w.term)}</div>${howToReadHtml(w)}</div>
    ${s.shadowSlow >= 3 && s.shadowNormal >= 1 ? `<button class="big-start btn-teal vocab-next" data-act="vocab-next">跟读完成，下一步</button>` : ""}`;
  else if (phase === 3) inner += s.revealed
    ? `${wordCard(`<div class="vocab-meaning"><span>意思</span><b>${esc(w.meaning)}</b></div>`)}
      ${s.guess ? `<p class="vocab-note">你猜的是：「${esc(s.guess)}」对一下，猜错很正常。</p>` : ""}
      <button class="big-start btn-teal vocab-next" data-act="vocab-next">记住了，下一步</button>`
    : `${wordCard()}
      <p class="vocab-lede">先自己想想：这个词是什么意思？把你猜的写下来，再看答案对一下。猜错很正常。</p>
      <input class="vocab-input" type="text" id="recall-input" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="我猜是…" aria-label="我猜的意思">
      <button class="big-start btn-teal vocab-next" data-act="vocab-reveal">看答案对一下</button>
      <button class="vocab-ghost" data-act="vocab-reveal">想不起来，直接看</button>`;
  else if (phase === 4) {
    if (meaningOptsStale(s.quizOpts, w.meaning) || s.quizFor !== s.idx) {
      const pool = words.length >= 4 ? words : lesson.vocab;
      const seenM = new Set([w.meaning]);
      /* Exclude gloss-overlapping synonyms too (like=喜欢 vs
         enjoy=享受；喜欢): that option is also a right meaning. */
      const others = L.shuffle(pool.filter(x => x.term !== w.term &&
        !L.meaningOverlap(x.meaning, w.meaning) &&
        !seenM.has(x.meaning) && seenM.add(x.meaning))).slice(0, 3);
      s.quizOpts = L.shuffle([w.meaning, ...others.map(x => x.meaning)]); s.quizFor = s.idx; s.quizWrong = false; save();
    }
    inner += `${wordCard()}<h3 class="vocab-q">${esc(w.term)} 是什么意思？</h3>
      <div class="vocab-opts">${s.quizOpts.map(o => `<button class="opt" data-act="vocab-quiz" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>
      ${s.quizWrong ? `<div class="feedback bad vocab-feedback">差一点。想想刚才看到的意思，再选一次，选对就过。</div>` : ""}`;
  }
  else if (phase === 5) inner += `<section class="vocab-card"><div class="vocab-kicker">拼出这个词</div>
      <div class="vocab-prompt">${esc(w.meaning)} ${phoneticSmall(w.phonetic)}</div>
      <p class="vocab-hint">第一个字母是 ${esc(w.term[0])} · 大小写不用管</p></section>
    <input class="vocab-input" type="text" id="spell-input" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="拼出这个词" aria-label="拼出这个词">
    ${s.spellEmpty ? `<div class="feedback bad vocab-feedback">先把词拼出来再提交，第一个字母是 ${esc(w.term[0])}。</div>` : ""}
    ${s.spellWrong ? `<div class="feedback bad vocab-feedback">拼错了，没关系，再试一次。提示：拆开是 ${esc(w.syllables)}。</div>` : ""}
    <button class="big-start btn-teal vocab-next" data-act="vocab-spell">提交拼写</button>`;
  else inner += `<section class="vocab-card"><div class="vocab-kicker">例句</div>
      <div class="vocab-sentence">${esc(w.example)}</div>
      <p class="vocab-sentence-zh">${esc(w.exampleZh)}</p></section>
    <p class="vocab-lede">最后把这句例句跟着读 2 遍，这个词就学完了。</p>
    <div class="vocab-actions">${playBtns(w.example)}</div>
    <div class="vocab-group"><button class="vocab-row-btn" data-act="vocab-example-shadow"><span>我跟读了 1 遍（${s.exShadow || 0}/2）</span><b class="is-done">${(s.exShadow || 0) >= 2 ? "完成" : ""}</b></button></div>
    ${(s.exShadow || 0) >= 2 ? `<button class="big-start btn-teal vocab-next" data-act="vocab-word-done">这个词学完，下一个</button>` : ""}`;
  flowShell(inner, false, null,
    { text: `本步 ${s.idx + 1}/${words.length}`, pct: (s.idx + (phase + 1) / 7) / words.length * 100 });
}
function renderVocabRetest(words, lesson) {
  const s = sub(), r = s.retest;
  /* sanitizeSub keeps a retest object whose order was junk/missing
     (retest:{}) and this crashed on r.order.filter every open; an
     all-junk order sanitized to [] and reported 抽测全对 without
     retesting anything. Rebuild the retest over all words then, and
     dedupe order/wrong so one word is not retested (or relearned)
     twice while another is never checked. */
  r.order = [...new Set((Array.isArray(r.order) ? r.order : [])
    .filter(i => words[i]))];
  r.wrong = [...new Set((Array.isArray(r.wrong) ? r.wrong : [])
    .filter(i => words[i]))];
  if (words.length && r.order.length !== words.length) {
    r.order = L.shuffle(words.map((_, i) => i));
    r.pos = 0; r.wrong = []; r.opts = null; r.optsFor = null; save();
  }
  if (!Number.isInteger(r.pos) || r.pos < 0) r.pos = 0;
  if (r.pos > r.order.length) { r.pos = 0; r.wrong = []; r.opts = null; r.optsFor = null; save(); }
  if (r.pos >= r.order.length) {
    if (r.wrong.length) {
      const missed = r.wrong.map(i => words[i].term);
      for (const i of r.wrong) {
        /* By index, not spelling: one spelling can be missed in two
           senses, and find(term) recorded the first sense for both. */
        const w = words[i], t = w.term;
        S.weak[t] = Object.assign(S.weak[t] || {}, { term: t, phonetic: w.phonetic, meaning: w.meaning,
          status: "active", streak: 0, stage: 0, nextDate: L.addDays(L.todayStr(), 1),
          wrongCount: ((S.weak[t] || {}).wrongCount || 0) + 1, correctCount: (S.weak[t] || {}).correctCount || 0 });
      }
      s.wordDays = r.wrong.map(i => (s.wordDays || [])[i] || 0);
      s.words = missed; s.idx = 0; s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0; s.retest = null;
      s.relearn = true; save();
      return flowShell(`<section class="vocab-card"><div class="vocab-kicker">抽测结果</div>
        <div class="vocab-prompt">有 ${missed.length} 个没记住</div>
        <p class="vocab-hint">${missed.map(esc).join("、")}</p></section>
        <p class="vocab-lede">很正常，已经帮你记下来了，现在再学一遍，稍后再练一次，不用担心。</p>
        <button class="big-start btn-teal vocab-next sticky-cta" data-act="rerender">再学一遍这几个</button>`, false);
    }
    return flowShell(`<p>抽测全对，新词都记住了 </p>`, true);
  }
  const w = words[r.order[r.pos]];
  if (meaningOptsStale(r.opts, w.meaning) || r.optsFor !== r.pos) {
    const pool = words.length >= 4 ? words : (lesson ? lesson.vocab : words);
    const seenM = new Set([w.meaning]);
    const others = L.shuffle(pool.filter(x => x.term !== w.term &&
      !L.meaningOverlap(x.meaning, w.meaning) &&
      !seenM.has(x.meaning) && seenM.add(x.meaning))).slice(0, 3);
    r.opts = L.shuffle([w.meaning, ...others.map(x => x.meaning)]); r.optsFor = r.pos; save();
  }
  flowShell(`<div class="vocab-head"><span class="vocab-count">最后抽测一下 ${r.pos + 1}/${r.order.length}</span><span class="vocab-phase">顺序打乱了，凭记忆选</span></div>
    <section class="vocab-card"><div class="vocab-term">${esc(w.term)}</div></section>
    <h3 class="vocab-q">什么意思？</h3>
    <div class="vocab-opts">${r.opts.map(o => `<button class="opt" data-act="vocab-retest" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>`, false);
}

/* ---------- step 4: patterns ---------- */
function renderPattern() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const s = sub();
  guardStepContent(s, lesson.patterns, () => {
    s.idx = 0; s.stage = 0; s.tries = 0;
    s.emptyWarn = false; s.subWrong = false; s.backAnswer = "";
  });
  s.idx = s.idx || 0; s.stage = s.stage || 0; s.tries = s.tries || 0;
  if (s.idx > lesson.patterns.length) {
    s.idx = 0; s.stage = 0; s.tries = 0; s.emptyWarn = false;
    s.subWrong = false; s.backAnswer = ""; save();
  }
  if (s.idx >= lesson.patterns.length) return flowShell(`<p>句型都练完了 能自己造句，比背单词管用。</p>`, true);
  const p = lesson.patterns[s.idx];
  /* Pass 52 teardown: quiet head + two flat segments (place inside the
     pattern without reading), white pattern card, grouped actions, one
     flat solid indigo primary — same skeleton as vocab pass 51. */
  const patSegs = [0, 1].map(i =>
    `<span class="${i < s.stage ? "done" : i === s.stage ? "now" : ""}"></span>`).join("");
  let inner = `<div class="vocab-head"><span class="vocab-count">句型 ${s.idx + 1}/${lesson.patterns.length}</span>
      <span class="vocab-phase">${s.stage + 1}/2 · ${s.stage === 0 ? "翻成英文" : "自己造句"}</span></div>
    <div class="vocab-segs">${patSegs}</div>
    <div class="vocab-card"><p class="vocab-kicker">句型</p>
      <div class="step-pattern">${esc(p.pattern)}</div>
      <p class="step-pattern-zh">${esc(p.zh)}</p></div>
    <div class="vocab-actions">${playBtns(L.patternSpeakText(p.pattern))}</div>`;
  if (s.stage === 0) {
    inner += `<p class="vocab-q">把这句翻成英文：${esc(p.backTranslation.zh)}</p>
      <input class="vocab-input" type="text" id="pattern-input" aria-label="用上面的句型把这句翻成英文" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="用上面的句型写出来">
      ${s.emptyWarn ? `<div class="feedback bad vocab-feedback">先写一句再提交，写错没关系，空着学不到。</div>` : ""}
      ${s.tries === 1 ? `<div class="feedback bad vocab-feedback">差一点点。提示：句子里按顺序用上 ${esc(p.skeleton.join(" "))}，再试一次。</div>` : ""}
      ${s.tries >= 2 ? `<div class="feedback vocab-feedback">答案是：<b>${esc(p.backTranslation.answers[0])}</b>。照着打一遍，再点提交，就记住了。</div>` : ""}
      <button class="vocab-next" data-act="pattern-back">写好了，看对不对</button>`;
  } else {
    inner += `<p class="vocab-q">自己造一句新的</p><p class="vocab-lede">${esc(p.substitutionHint)}</p>
      <input class="vocab-input" type="text" id="pattern-input" aria-label="换个词，造一句和刚才不一样的" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="换个词，造一句和刚才不一样的">
      ${s.subWrong ? `<div class="feedback bad vocab-feedback">还差一点：句子里要有 ${esc(p.skeleton.join(" "))}，后面还要补上词写成整句，而且不能和刚才那句一模一样。再试试。</div>` : ""}
      <button class="vocab-next" data-act="pattern-sub">写好了</button>`;
  }
  flowShell(inner, false);
}

/* ---------- step 5: listening ---------- */
function renderListening() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const li = lesson.listening, s = sub();
  guardStepContent(s, li, () => {
    s.phase = 0; s.qIdx = 0; s.played = {}; s.shadowed = {};
    s.qWrong = 0; s.dictWrong = 0; s.dictRecorded = false; s.dictEmpty = false;
    s.opts = null; s.optsFor = null;
  });
  /* phase is shared with the vocab step (0-6) in sanitizeSub, so a
     corrupt/imported 4-6 reached here and rendered "第 6/4 小步：undefined".
     Listening has four phases; clamp to the last real one. */
  s.phase = Math.min(3, s.phase || 0);
  /* qWrong used to be a boolean (one hint, then elimination over the
     3 options always reached the answer and nothing was recorded).
     It is a counter now, like reading; a legacy boolean breakpoint
     counts as the one miss it represented. */
  s.qWrong = s.qWrong === true ? 1 : (s.qWrong || 0);
  /* Same for dictation: a legacy boolean dictWrong counts as one miss. */
  s.dictWrong = s.dictWrong === true ? 1 : (s.dictWrong || 0);
  s.played = s.played || {}; s.qIdx = s.qIdx || 0; s.shadowed = s.shadowed || {};
  if (s.qIdx > li.questions.length) { s.qIdx = 0; s.qWrong = 0; s.opts = null; s.optsFor = null; save(); }
  /* Pass 52 teardown: same skeleton as vocab/pattern — quiet head,
     four flat segments, grouped white rows, one solid indigo primary. */
  const liSegs = [0, 1, 2, 3].map(i =>
    `<span class="${i < s.phase ? "done" : i === s.phase ? "now" : ""}"></span>`).join("");
  let inner = `<div class="vocab-head"><span class="vocab-count">${esc(li.title)}</span>
      <span class="vocab-phase">${s.phase + 1}/4 · ${["只听不看字", "回答问题", "看文字跟读", "听写一句"][s.phase]}</span></div>
    <div class="vocab-segs">${liSegs}</div>
`;
  if (s.phase === 0) {
    inner += `<p class="vocab-q">先只听，不看文字</p><p class="vocab-lede">一句一句点播放，听不懂的可以多听几遍，能听出几个词算几个。</p>
      <div class="vocab-group">` + li.lines.map((ln, i) =>
      `<button class="vocab-row-btn" data-act="listen-play" data-i="${i}"><span><span class="step-num">${i + 1}</span>听第 ${i + 1} 句</span><b class="${s.played[i] ? "is-done" : ""}">${s.played[i] ? "✓ 已听" : "▶ 播放"}</b></button>`).join("") + `</div>`;
    if (li.lines.every((_, i) => s.played[i]))
      inner += `<button class="vocab-next sticky-cta" data-act="listen-phase">都听过了，回答问题</button>`;
  } else if (s.phase === 1) {
    if (s.qIdx >= li.questions.length) { s.phase = 2; save(); return renderListening(); }
    const q = li.questions[s.qIdx];
    /* Replay must exist before answering, not only after a miss:
       resuming this breakpoint next day left nothing to hear again,
       so the learner guessed from stale memory and the miss counted.
       Buttons only — line text stays hidden until phase 2. */
    inner += `<p class="vocab-lede">忘了刚才听到的？先再听一遍，不扣分。</p>
      <div class="vocab-group">` +
      li.lines.map((ln, i) =>
        `<button class="vocab-row-btn" data-act="listen-play" data-i="${i}"><span><span class="step-num">${i + 1}</span>再听第 ${i + 1} 句</span><b>▶ 播放</b></button>`).join("") + `</div>`;
    inner += `<p class="vocab-q">问题 ${s.qIdx + 1}/${li.questions.length}：${esc(q.prompt)}</p>
      <div class="vocab-opts">${presentedOptions(s, s.qIdx, q.options).map(o => `<button class="opt" data-act="listen-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>
      ${s.qWrong === 1 ? `<div class="feedback bad vocab-feedback">差一点。提示：${esc(q.hint)} 回去再听一遍，听完再选。</div>
        <button class="vocab-ghost" data-act="listen-replay">回去重听</button>` : ""}
      ${s.qWrong >= 2 ? `<div class="feedback vocab-feedback">答案是 <b>${esc(q.answer)}</b>，已经记下来了，明天复习时会再听一遍。不用担心，点这个正确答案继续就行。</div>` : ""}`;
  } else if (s.phase === 2) {
    inner += `<p class="vocab-q">看着文字，跟着读</p><p class="vocab-lede">每句先点慢速听，再出声跟读，然后点「我跟读了」。</p>` + li.lines.map((ln, i) =>
      `<div class="vocab-card step-line-card"><div class="step-line-en">${esc(ln.en)}</div>
       <p class="step-pattern-zh">${esc(ln.zh)}</p>
       <div class="vocab-actions step-line-actions"><div class="row"><button data-act="speak" data-text="${esc(ln.en)}" data-slow="1">${inlineIcon("slow")}慢速</button>
       <button data-act="listen-shadow" data-i="${i}">我跟读了 ${s.shadowed[i] ? "✓" : ""}</button></div></div></div>`).join("");
    if (li.lines.every((_, i) => s.shadowed[i]))
      inner += `<button class="vocab-next sticky-cta" data-act="listen-phase">跟读完了，听写一句</button>`;
  } else {
    inner += `<p class="vocab-q">听写一句</p><p class="vocab-lede">点播放，把听到的整句写下来。可以反复听，大小写和标点不用管。</p>
      <div class="vocab-actions">${playBtns(li.dictation)}</div>
      <input class="vocab-input" type="text" id="dict-input" aria-label="把听到的整句写下来" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="听到的整句写下来">
      ${s.dictEmpty ? `<div class="feedback bad vocab-feedback">先听一遍，把听到的词写下来再提交。</div>` : ""}
      ${s.dictWrong === 1 ? `<div class="feedback bad vocab-feedback">还差一点，再听一遍，一个词一个词写。</div>` : ""}
      ${s.dictWrong >= 2 ? `<div class="feedback vocab-feedback">这句是：<b>${esc(li.dictation)}</b>。已经记下来了，明天复习时会再听写一遍。照着打一遍，就能继续了。</div>` : ""}
      ${noSound ? `<p class="vocab-note">现在没声音，这句先跳过不算错，明天复习时会再出现补听。</p>
        <button class="vocab-next" data-act="listen-defer">先跳过，完成这一步</button>` : ""}
      <button class="vocab-next" data-act="listen-dict">写好了，看对不对</button>`;
  }
  /* No-sound escape for the blind phases too (0 只听 / 1 答题): before, only
     dictation could skip, so with dead TTS the user had to blind-guess the
     questions and then phase 2 revealed the text anyway — the banner's
     "听力题留到下次补听、答案不提前露" was not true. listen-defer records a
    补听 item due tomorrow instead of silently completing the step. */
  if (noSound && (s.phase === 0 || s.phase === 1))
    inner += `<p class="vocab-note">现在没声音，不用瞎猜：先跳过这一步，明天复习时会再出现补听，答案不会提前露出来。</p>
      <button class="vocab-next" data-act="listen-defer">没声音，先跳过这一步</button>`;
  flowShell(inner, false, null,
    { text: `本步 ${s.phase + 1}/4`, pct: (s.phase + 1) / 4 * 100 });
}

/* ---------- step 6: reading ---------- */
function renderReading() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const rd = lesson.reading, s = sub();
  guardStepContent(s, rd, () => {
    s.seg = 0; s.qIdx = 0; s.readAt = null; s.qWrong = 0;
    s.opts = null; s.optsFor = null;
  });
  s.seg = s.seg || 0; s.qIdx = s.qIdx || 0; s.readAt = s.readAt || null;
  if (s.seg > rd.segments.length) {
    s.seg = 0; s.qIdx = 0; s.readAt = null; s.qWrong = 0;
    s.opts = null; s.optsFor = null; save();
  } else if (s.qIdx > rd.questions.length) {
    s.qIdx = 0; s.qWrong = 0; s.opts = null; s.optsFor = null; save();
  }
  /* Pass 53 teardown: quiet head + flat segments, white reading card,
     grouped options — same iOS skeleton as vocab/pattern/listening. */
  const rdSegs = rd.segments.map((_, i) =>
    `<span class="${i < s.seg ? "done" : i === s.seg ? "now" : ""}"></span>`).join("");
  let inner = `<div class="vocab-head"><span class="vocab-count">${esc(rd.title)}</span>
      <span class="vocab-phase">${s.seg < rd.segments.length
        ? `第 ${s.seg + 1}/${rd.segments.length} 段` : `问题 ${s.qIdx + 1}/${rd.questions.length}`}</span></div>
    <div class="vocab-segs">${rdSegs}</div>
    <p class="vocab-lede">慢慢读，不认识的词先猜，读完再看中文。</p>`;
  if (s.seg < rd.segments.length) {
    const seg = rd.segments[s.seg];
    const needSec = Math.max(8, Math.round(seg.en.split(/\s+/).length / 2.5));
    /* A readAt in the future (clock corrected after a fast-clock device
       synced/imported the breakpoint) made "left" hours-to-days long:
       the next-segment button effectively never appeared, and a far
       future stamp overflowed setTimeout into an immediate re-render
       loop. A future start is not a start: restart the reading wait.
       The long-leave reset must stay generous, though: at needSec+30s
       a careful reader (or a short interruption) who triggered any
       re-render after ~40s lost the already-earned next-segment
       button and had to wait again. Only an overnight-scale leave
       restarts the wait, so the segment gets re-read next day. */
    const nowMs = Date.now();
    if (!s.readAt || s.readAt > nowMs ||
        nowMs - s.readAt > 12 * 3600 * 1000) { s.readAt = nowMs; save(); }
    const left = Math.max(0, needSec - Math.floor((nowMs - s.readAt) / 1000));
    if (s.seg > 0) inner += `<div class="vocab-group step-read-done">` +
      rd.segments.slice(0, s.seg).map((g, i) =>
      `<div class="step-read-row"><span class="step-num">${i + 1}</span>
       <span class="step-read-text"><b>${esc(g.en)}</b><small>${esc(g.zh)}</small></span></div>`).join("") + `</div>`;
    inner += `<div class="vocab-card step-read-card"><p class="vocab-kicker">第 ${s.seg + 1} 段</p>
      <div class="step-read-en">${esc(seg.en)}</div></div>
      <div class="vocab-actions">${playBtns(seg.en)}</div>`;
    if (left > 0) setTimeout(() => {
      if (view.name === "flow" && STEPS[view.stepIdx][0] === "reading") render();
    }, left * 1000 + 300);
    inner += left > 0
      ? `<p class="vocab-note" id="reading-clock">慢慢读这一段，约 ${left} 秒后「下一段」按钮会自动出现。也可以点上面的播放听一遍。</p>`
      : `<button class="vocab-next sticky-cta" data-act="read-next">${s.seg + 1 >= rd.segments.length ? "读完了，回答问题" : "下一段 →"}</button>`;
    if (left > 0) {
      stopReadingTick();
      const readAtAtArm = s.readAt, segAtArm = s.seg;
      readingTick = setInterval(() => {
        const cur = S.resume && S.resume.sub;
        if (view.name !== "flow" || STEPS[view.stepIdx][0] !== "reading" ||
            !cur || cur.readAt !== readAtAtArm || cur.seg !== segAtArm) {
          stopReadingTick(); return;
        }
        updateReadingClock(readAtAtArm, needSec);
      }, 250);
      if (readingTick && readingTick.unref) readingTick.unref();
    }
  } else {
    if (s.qIdx >= rd.questions.length) return flowShell(`<p>短文读完了，问题也答完了 </p>`, true);
    const q = rd.questions[s.qIdx];
    /* The passage must stay reachable while answering: it used to vanish
       in the question phase while the hint said "回去看看那一段", leaving
       nowhere to go back to. Collapsed English-only look-back (no Chinese
       translation) keeps it a reading task, like IELTS reading. */
    inner += `<details class="fold step-fold"><summary>${uiIcon("book")}回看短文</summary>
      ${rd.segments.map((g, i) => `<div class="step-read-row"><span class="step-num">${i + 1}</span>
        <span class="step-read-text"><b>${esc(g.en)}</b></span></div>`).join("")}</details>
      <p class="vocab-q">问题 ${s.qIdx + 1}/${rd.questions.length}：${esc(q.prompt)}</p>
      <div class="vocab-opts">${presentedOptions(s, s.qIdx, q.options).map(o => `<button class="opt" data-act="read-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>
      ${s.qWrong === 1 ? `<div class="feedback bad vocab-feedback">差一点。提示：${esc(q.hint)} 点上面「回看短文」再看一遍，再选一次。</div>` : ""}
      ${s.qWrong >= 2 ? `<div class="feedback vocab-feedback">答案是 <b>${esc(q.answer)}</b>，稍后再练一次，不用担心。点这个正确答案继续就行。</div>` : ""}`;
  }
  flowShell(inner, false);
}

/* ---------- step 7: quiz ---------- */
function quizSelection(set) {
  const count = Math.min(L.quizCountForTier(), set.questions.length);
  const byCat = {};
  for (const q of set.questions) (byCat[q.category] = byCat[q.category] || []).push(q);
  const cats = Object.keys(byCat), picked = [];
  let round = 0;
  while (picked.length < count) {
    let added = false;
    for (const c of cats) {
      if (byCat[c][round] && picked.length < count) { picked.push(byCat[c][round]); added = true; }
    }
    if (!added) break;
    round++;
  }
  return picked;
}
/* 「看题目与讲解」 must not give away today's test: a question whose
   wrong-item is due today (or whose prompt/answer/explanation contains
   any due term) stays locked until it has been retested. Prompts often
   quote the answer verbatim ("姐妹用英语怎么说？（sister）"), so locking
   only the answer line would still leak it. */
/* Wrong-book identity is prompt + answer + audio, never prompt alone:
   generic prompts ("听音选意思：点播放，听到的话是什么意思？") are
   reused across lessons with different audio/answers, so prompt-only
   dedup merged a new failure into another lesson's entry — the new
   question never entered the wrong book and the old entry was reset
   to tomorrow carrying the new myAnswer. */
function sameWrongQuestion(w, q) {
  return w.prompt === q.prompt && w.answer === q.answer &&
    (w.audioText || "") === (q.audioText || "");
}
function quizReviewLocked(q) {
  const today = L.todayStr();
  if ((S.wrong || []).some(w => w.status === "active" && w.nextDate &&
      w.nextDate <= today && sameWrongQuestion(w, q))) return true;
  const text = q.prompt + " " + q.answer + " " + (q.explanation || "");
  return dueMaskTerms().some(t => t && L.containsTerm(text, t));
}
function renderQuiz() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const set = QUIZ.sets.find(x => x.day === lesson.day);
  const s = sub();
  if (!set) return flowShell(`<p>这一课的题目还没更新到，先完成这一步，题目好了会自动出现。</p>`, true);
  const done = S.quizDone[lesson.day];
  if (done && !s.retaking) {
    return flowShell(`<div class="vocab-card"><p class="vocab-kicker">这套题已经答完了</p>
      <div class="step-score">${done.score}<small>/${done.total}</small></div>
      <p class="step-pattern-zh">${done.date ? esc(done.date) + " · " : ""}${done.note ? esc(done.note) + " · " : ""}不用重答，错题已经记下来，之后会再练几次，不用担心。</p></div>
      <div class="vocab-actions"><div class="row"><button data-act="quiz-review">看题目与讲解</button></div></div>
      ${s.reviewing ? `<div class="vocab-group step-review">` + set.questions.map(q => quizReviewLocked(q)
        ? `<div class="step-review-row">${inlineIcon("lock")}<span>这道题今天要先测，测完再看讲解。</span></div>`
        : `<div class="step-review-row"><span><b>${esc(q.prompt)}</b>
        <small>答案：${esc(q.answer)}</small><small>${esc(q.explanation)}</small></span></div>`).join("") + `</div>` : ""}`, true);
  }
  if (!s.ids) { s.ids = quizSelection(set).map(q => q.id); s.idx = 0; s.score = 0; s.skipped = 0; s.feedback = null; save(); }
  /* Same dropped-junk-idx breakpoint as review: ids survived sanitizing
     without idx/score, so ids[undefined] crashed the quiz on every open
     and score++ would have gone NaN. Restart the counters, keep the ids. */
  if (!Number.isInteger(s.idx) || s.idx < 0) s.idx = 0;
  if (!Number.isInteger(s.score) || s.score < 0) s.score = 0;
  if (!Number.isInteger(s.skipped) || s.skipped < 0) s.skipped = 0;
  /* Content update may have removed questions the breakpoint points at.
     idx is positional, so merely filtering ids and clamping idx skips
     unanswered questions (answered ones before idx vanished) or re-asks
     answered ones, feedback for a removed question renders with the
     NEXT question's answer, and score can end up above the total
     (5/4). Recompute idx from which answered ids survive; a removed
     current question drops its feedback (already graded) and moves on. */
  const liveIds = [...new Set(s.ids)]
    .filter(id => set.questions.some(q => q.id === id));
  if (liveIds.length !== s.ids.length) {
    const answered = s.ids.slice(0, (s.idx || 0) + (s.feedback ? 1 : 0));
    const survivingAnswered = [...new Set(answered)]
      .filter(id => liveIds.includes(id)).length;
    const currentGone = s.feedback && !liveIds.includes(s.ids[s.idx || 0]);
    if (currentGone) s.feedback = null;
    s.ids = liveIds;
    s.idx = s.feedback ? Math.max(0, survivingAnswered - 1) : survivingAnswered;
    s.skipped = Math.min(s.skipped || 0, s.ids.length);
    save();
  }
  /* An empty selection is never a finished quiz: sanitizeSub turns
     all-junk ids into [], and a content update can remove every
     selected question while the set still has others. Both used to
     fall into the completion branch below, report "都是听音题，
     没声音先都跳过了" and let the step complete unanswered.
     Reselect from the live set and restart just this step's
     counters (already-graded stats/wrong items stay recorded).
     A legit all-skipped audio quiz has non-empty ids, so it still
     completes below. */
  if (!s.ids.length && set.questions.length) {
    s.ids = quizSelection(set).map(q => q.id);
    s.idx = 0; s.score = 0; s.skipped = 0;
    s.feedback = null; s.currentQ = null; s.emptyWarn = false;
    save();
  }
  if (s.idx > s.ids.length) {
    s.idx = 0; s.score = 0; s.skipped = 0; s.feedback = null;
    s.currentQ = null; s.emptyWarn = false; save();
  }
  if (s.idx >= s.ids.length) {
    const skipped = Math.min(s.skipped || 0, s.ids.length),
      attempted = s.ids.length - skipped;
    s.score = Math.min(s.score || 0, attempted);
    if (attempted > 0) {
      S.quizDone[lesson.day] = { score: s.score, total: attempted, date: L.todayStr() };
      if (skipped) S.quizDone[lesson.day].note =
        "没声音跳过 " + skipped + " 道听音题，已记补听";
    }
    touchActivity(); save();
    return flowShell(`<div class="vocab-card"><p class="vocab-kicker">测验完成</p>${attempted > 0
      ? `<div class="step-score">${s.score}<small>/${attempted}</small></div>
      <p class="step-pattern-zh">${s.score === attempted ? "全对，太棒了。" : "错的题已经记下来，稍后再练几次就记住了，不用担心。"}</p>`
      : `<p class="vocab-q">这套题都是听音题，没声音先都跳过了，不算错。</p>`}${skipped
      ? `<p class="step-pattern-zh">有 ${skipped} 道听音题没声音先跳过、不算错，明天复习时会补听。</p>` : ""}</div>`, true);
  }
  const q = set.questions.find(x => x.id === s.ids[s.idx]);
  const quizSegs = s.ids.map((_, i) =>
    `<span class="${i < s.idx ? "done" : i === s.idx ? "now" : ""}"></span>`).join("");
  let inner = `<div class="vocab-head"><span class="vocab-count">第 ${s.idx + 1}/${s.ids.length} 题</span>
      <span class="vocab-phase">${esc(q.category)}</span></div>
    <div class="vocab-segs">${quizSegs}</div>
    <p class="vocab-lede">凭记忆答，错了有讲解，不用怕错。</p>
    <div class="vocab-card step-q-card"><div class="step-question">${esc(q.prompt)}</div></div>`;
  if (q.audioText) inner += `<div class="vocab-actions">${playBtns(q.audioText)}</div>`;
  if (s.feedback) {
    inner += `<div class="feedback-sheet ${s.feedback.ok ? "good" : "bad"}" role="status">
      <div class="fb-title">${feedbackTitle({ ...s.feedback, answer: q.answer })}</div>
      ${s.feedback.ok ? "" : `<div class="fb-answer">${esc(q.answer)}</div>
      ${s.feedback.given ? `<p class="fb-given">你写的：${esc(s.feedback.given)}${givenMeaning(s.feedback.given) ? `（${esc(givenMeaning(s.feedback.given))}）` : ""}</p>` : ""}`}
      <p class="fb-note">${esc(q.explanation)}</p>
      <button class="vocab-next" data-act="quiz-next">${s.idx + 1 >= s.ids.length ? "看结果" : "下一题 →"}</button></div>`;
  } else if (q.options && q.options.length) {
    inner += `<div class="vocab-opts">${presentedOptions(s, s.idx, q.options).map(o => `<button class="opt" data-act="quiz-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
  } else {
    inner += `<input class="vocab-input" type="text" id="quiz-input" aria-label="写下答案" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="写下答案">
      ${s.emptyWarn ? `<div class="feedback bad vocab-feedback">先写下答案再提交，空着交不算错，但也学不到东西。</div>` : ""}
      <button class="vocab-next" data-act="quiz-submit">提交</button>`;
  }
  /* Audio questions (听音选词/听写) with dead TTS used to force a blind
     guess that was recorded as a wrong answer in stats + 错题本, despite
     the banner promising listening questions are deferred. Offer a skip
     that records a 补听 item instead (see quiz-skip-audio). */
  if (noSound && q.audioText && !s.feedback)
    inner += `<p class="vocab-note">现在没声音，这道听音题先跳过不算错，明天复习时会补听。</p>
      <button class="vocab-next" data-act="quiz-skip-audio">没声音，先跳过这道题</button>`;
  s.currentQ = q.id; save();
  flowShell(inner, false);
}
function quizAnswer(given) {
  const s0 = sub();
  if (s0.feedback) return;
  if (given !== null && !String(given).trim()) {
    s0.emptyWarn = true; save(); render(); return;
  }
  s0.emptyWarn = false;
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const set = QUIZ.sets.find(x => x.day === lesson.day);
  const s = sub(), q = set.questions.find(x => x.id === s.currentQ);
  const ok = L.gradeAnswer(q, given);
  S.stats.quizAttempts++; if (ok) { S.stats.quizCorrect++; s.score++; }
  const cat = S.stats.byCategory.find(c => c.category === q.category) ||
    (S.stats.byCategory.push({ category: q.category, attempts: 0, correct: 0 }),
     S.stats.byCategory[S.stats.byCategory.length - 1]);
  cat.attempts++; if (ok) cat.correct++;
  if (!ok) {
    /* Re-failing a question already in 错题本 must pull it back to tomorrow;
       before, the existing entry kept its far-off date (up to 30 days), so
       today's failure was not retested until long after it was forgotten. */
    const exist = S.wrong.find(w => sameWrongQuestion(w, q) && w.status === "active");
    if (exist) { exist.stage = 0; exist.nextDate = L.addDays(L.todayStr(), 1);
      exist.wrongCount = (exist.wrongCount || 0) + 1; exist.myAnswer = given; }
    else S.wrong.push({ id: "w" + Date.now(), prompt: q.prompt, audioText: q.audioText || "",
      options: q.options || [], answer: q.answer, accept: q.accept || [],
      myAnswer: given, category: q.category,
      explanation: q.explanation, stage: 0, nextDate: L.addDays(L.todayStr(), 1),
      wrongCount: 1, status: "active" });
  }
  touchActivity(); s.feedback = { ok, given: given == null ? "" : given }; save(); render();
}

/* ---------- step 8: game ---------- */
/* Words not actually learned yet: the carry queue (planVocab leftovers
   waiting for a later lesson) plus the tail of an interrupted vocab
   step. A lesson's vocab list is NOT its learned set — Day3 teaches
   ten..twenty carried over from Day2 while father..family queue
   onward — so game/bedtime must not use lesson.vocab wholesale:
   untaught carry words got tested (and marked weak) / played at
   bedtime, and the just-learned carry words were missing. */
function unlearnedVocabTerms() {
  const out = new Set(S.carryVocab || []);
  for (const r of [S.resume, S.resume && S.resume.returnResume]) {
    if (!r || !r.sub || !Array.isArray(r.sub.words)) continue;
    const step = r.step || (STEPS[r.stepIdx] && STEPS[r.stepIdx][0]);
    if (step !== "vocab") continue;
    for (const t of r.sub.words.slice(Math.max(0, r.sub.idx || 0))) out.add(t);
  }
  return out;
}
function gamePool() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const unlearned = unlearnedVocabTerms();
  const pool = new Map();
  for (const l of CONTENT.lessons) {
    if (l.day > lesson.day) continue;
    const done = lessonProgress(l.day).doneSteps;
    if (!done.includes("vocab") && done.length < STEPS.length) continue;
    for (const w of l.vocab) if (!unlearned.has(w.term)) pool.set(w.term, w);
  }
  /* Same ledger rule as due review: only vocab this user actually
     learned, or a behind learner's game tests tomorrow's ledger words
     and marks them weak. */
  for (const x of learnedLedgerItems()) if (x.kind === "vocab" && !unlearned.has(x.term))
    pool.set(x.term, { term: x.term, phonetic: x.phonetic, meaning: x.meaning });
  for (const t in S.weak) { const w = S.weak[t];
    /* A weak word with no meaning (old gallery label, imported backup)
       is never due in review, but here it entered the game and even
       overwrote a learned word's meaning: recall/spell rounds showed
       only 「」 and graded a blind guess. Skip it; any lesson entry
       already in the pool keeps its real meaning. */
    if (!unlearned.has(t) && String(w.meaning || "").trim())
      pool.set(t, { term: t,
        phonetic: w.phonetic || (pool.get(t) || {}).phonetic,
        meaning: w.meaning }); }
  /* Never an empty pool (imported state jumped straight to the game):
     fall back to this lesson's words, learned ones first. */
  if (!pool.size)
    for (const w of lesson.vocab) if (!unlearned.has(w.term)) pool.set(w.term, w);
  if (!pool.size) for (const w of lesson.vocab) pool.set(w.term, w);
  return [...pool.values()];
}
/* Game distractors must never also be a right answer: recall mode shows
   only the Chinese meaning, so a synonym with the identical meaning
   (similarly/likewise both 同样地, consequently/therefore both 因此 —
   47 such meaning groups in the 180 lessons) was graded wrong and
   marked weak; listen mode plays only the sound, so a homophone
   (right/write, neighbour/neighbor) was equally ambiguous. Exclude
   both, and treat cached options containing one as stale so a
   breakpoint saved before this fix cannot keep the unfair round. */
function gameAmbiguous(x, w) {
  return x.term !== w.term && (L.meaningOverlap(x.meaning, w.meaning) ||
    (x.phonetic && w.phonetic && x.phonetic === w.phonetic));
}
function gameOpts(pool, w) {
  return L.shuffle([w.term,
    ...L.shuffle(pool.filter(x => x.term !== w.term && !gameAmbiguous(x, w)))
      .slice(0, 3).map(x => x.term)]);
}
function gameOptsStale(opts, pool, w) {
  return optsStale(opts, w.term) || opts.some(t => {
    const x = pool.find(p => p.term === t);
    return !x || gameAmbiguous(x, w);
  });
}
function renderGame() {
  const s = sub();
  const target = 10; /* fixed normal amount, no pace choice */
  if (!s.mode) {
    return flowShell(`<p class="vocab-lede">选一种玩法，答对 ${target} 次就过关。答错的词会反复出现，直到记住，不用怕错。</p>
      ${noSound ? `<p class="vocab-note">现在没声音，建议选点字母拼词或 15 秒选词。</p>` : ""}
      <div class="vocab-group step-modes">
      <button class="vocab-row-btn" data-act="game-mode" data-mode="listen"><span><span class="step-mode-icon">${inlineIcon("headphones")}</span><span class="step-mode-text"><b>听声音选词</b><small>最轻松</small></span></span><b>›</b></button>
      <button class="vocab-row-btn" data-act="game-mode" data-mode="spell"><span><span class="step-mode-icon">${inlineIcon("type")}</span><span class="step-mode-text"><b>点字母拼词</b><small>练拼写</small></span></span><b>›</b></button>
      <button class="vocab-row-btn" data-act="game-mode" data-mode="recall"><span><span class="step-mode-icon">${inlineIcon("timer")}</span><span class="step-mode-text"><b>15秒选词</b><small>有点挑战</small></span></span><b>›</b></button></div>`, false);
  }
  /* Cap at the target: an imported/cloud breakpoint can carry done
     past it (sanitize only caps at 999) and the pass screen read
     "答对了 99 次" for a 10-correct game. */
  s.done = Math.min(target, Math.max(0, s.done || 0));
  if (s.done >= target) return flowShell(`<div class="vocab-card"><p class="vocab-kicker">游戏过关</p>
    <div class="step-score">${s.done}<small>/${target}</small></div>
    <p class="step-pattern-zh">答对了 ${s.done} 次，今天的词又记牢了一点。</p></div>`, true);
  const pool = gamePool();
  s.pos = Math.max(0, s.pos || 0);
  if (!s.queue) { s.queue = L.shuffle(pool.map(w => w.term)); s.pos = 0; save(); }
  /* Pruning terms a content update removed (or an old backup carried)
     must not just filter the queue: pos is positional, so a removed
     earlier term shifted the current word out from under pos and it
     was skipped unanswered, and a removed current term left its
     feedback sheet rendering with the NEXT word's answer/meaning.
     Recompute pos from surviving terms before it; if the current term
     itself is gone, drop its feedback/cached options and land on the
     next surviving term without skipping it. */
  const poolTerms = new Set(pool.map(w => w.term));
  const currentTerm = s.queue[s.pos];
  const survivingBefore = s.queue.slice(0, s.pos)
    .filter(t => poolTerms.has(t)).length;
  s.queue = s.queue.filter(t => poolTerms.has(t));
  if (s.queue.length) {
    s.pos = survivingBefore;
    if (s.queue[s.pos] !== currentTerm) {
      s.feedback = null; s.opts = null; s.optsFor = null;
      s.letters = null; s.lettersFor = null; s.picked = [];
      s.deadline = null; s.spellWarn = false; save();
    }
  }
  if (!s.queue.length || s.pos >= s.queue.length) {
    s.queue = L.shuffle(pool.map(w => w.term)); s.pos = 0;
    s.feedback = null; s.opts = null; s.optsFor = null;
    s.letters = null; s.lettersFor = null; s.picked = [];
    s.deadline = null; s.spellWarn = false; save();
  }
  const w = pool.find(x => x.term === s.queue[s.pos]);
  s.currentTerm = w.term; save();
  const gameSegs = Array.from({ length: target }, (_, i) =>
    `<span class="${i < s.done ? "done" : i === s.done ? "now" : ""}"></span>`).join("");
  let inner = `<div class="vocab-head"><span class="vocab-count">已答对 ${s.done}/${target} 次</span>
      <span class="vocab-phase">${{ listen: "听声音选词", spell: "点字母拼词", recall: "15 秒内选词" }[s.mode]}</span></div>
    <div class="vocab-segs">${gameSegs}</div>
`;
  if (s.feedback) {
    inner += `<div class="feedback-sheet ${s.feedback.ok ? "good" : "bad"}" role="status">
      <div class="fb-title">${feedbackTitle({ ...s.feedback, answer: w.term })}</div>
      <div class="fb-answer-row"><span class="fb-answer">${esc(w.term)}</span>
      <button class="fb-speak" data-act="speak" data-text="${esc(w.term)}" aria-label="听一听这个词">${speakerIcon()}</button></div>
      ${!s.feedback.ok && s.feedback.given ? `<p class="fb-given">你写的：${esc(s.feedback.given)}${givenMeaning(s.feedback.given) ? `（${esc(givenMeaning(s.feedback.given))}）` : ""}</p>` : ""}
      <p class="fb-note">${phoneticSmall(w.phonetic)} ${esc(w.meaning)}，跟着读一遍。${s.feedback.ok ? "" : "这个词稍后再练一次，不用担心。"}</p>
      <button class="vocab-next" data-act="game-next">下一个 →</button></div>`;
    return flowShell(inner, false);
  }
  if (s.mode === "listen") {
    if (gameOptsStale(s.opts, pool, w) || s.optsFor !== s.pos) {
      s.opts = gameOpts(pool, w);
      s.optsFor = s.pos; save();
    }
    inner += `<p class="vocab-q">点播放听一听，选出你听到的词</p>
      <div class="vocab-actions">${playBtns(w.term)}</div>
      <div class="vocab-opts">${s.opts.map(o =>
      `<button class="opt" data-act="game-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
    if (noSound) inner += `<p class="vocab-note">现在没声音，听声音选词没法玩、瞎猜还会被记成没记住。换成点字母拼词吧，已答对的次数保留。</p>
      <button class="vocab-next" data-act="game-switch" data-mode="spell">换成点字母拼词</button>`;
  } else if (s.mode === "recall") {
    if (gameOptsStale(s.opts, pool, w) || s.optsFor !== s.pos) {
      s.opts = gameOpts(pool, w);
      s.optsFor = s.pos; s.deadline = Date.now() + 15000; save();
    }
    /* A deadline long past means the phone suspended the timer (call,
       lock screen, app switch): restart the round instead of grading a
       timeout the player never saw. A just-expired deadline is a real
       timeout and the timer below fires immediately. A missing deadline
       (cached options survived an import/sync that dropped it) used to
       arm a 0ms timer and grade an instant timeout, and a deadline far
       in the future (fast-clock device) overflowed setTimeout the same
       way; both restart the round with a fresh 15 seconds. */
    const nowMs = Date.now();
    if (!s.deadline || s.deadline > nowMs + 15000 ||
        L.recallDeadlineState(s.deadline, nowMs) === "restart") {
      s.deadline = nowMs + 15000; save();
    }
    const left = Math.max(0, Math.ceil((s.deadline - nowMs) / 1000));
    inner += `<div class="vocab-card step-q-card"><p class="vocab-kicker">选出这个意思的英文</p>
      <div class="step-question">「${esc(w.meaning)}」</div></div>
      <p class="vocab-note" id="recall-clock">还剩约 ${left} 秒，超时没关系，这个词会再出现。</p>
      <div class="vocab-opts">${s.opts.map(o => `<button class="opt" data-act="game-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
    clearTimeout(gameTimer);
    const deadlineAtArm = s.deadline;
    gameTimer = setTimeout(() => {
      if (view.name !== "flow" || STEPS[view.stepIdx][0] !== "game" || sub().feedback) return;
      if (L.recallDeadlineState(deadlineAtArm, Date.now()) === "restart") {
        sub().deadline = Date.now() + 15000; save(); render();
      } else gameAnswer(null);
    }, Math.max(0, s.deadline - Date.now()));
    stopRecallTick();
    recallTick = setInterval(() => {
      const cur = S.resume && S.resume.sub;
      if (view.name !== "flow" || STEPS[view.stepIdx][0] !== "game" ||
          !cur || cur.feedback || cur.deadline !== deadlineAtArm) {
        stopRecallTick(); return;
      }
      updateRecallClock(deadlineAtArm);
    }, 250);
    if (recallTick && recallTick.unref) recallTick.unref();
  } else {
    const letters = w.term.replace(/[^a-z]/gi, "").split("");
    /* Stale tiles from an older breakpoint (content update / imported
       backup) may not spell this word, and a picked index with no tile
       crashed the render on every open. Rebuild unless the tiles are
       exactly this word's letters and every pick points at a real tile. */
    const lettersOk = Array.isArray(s.letters) && s.lettersFor === s.pos &&
      new Set(s.letters.map(x => x.i)).size === s.letters.length &&
      s.letters.map(x => x.c).sort().join("") === letters.slice().sort().join("") &&
      Array.isArray(s.picked) && new Set(s.picked).size === s.picked.length &&
      s.picked.every(i => s.letters.some(x => x.i === i));
    if (!lettersOk) {
      s.letters = L.shuffle(letters.map((c, i) => ({ c, i }))); s.picked = []; s.lettersFor = s.pos; save();
    }
    const built = s.picked.map(i => s.letters.find(x => x.i === i).c).join("");
    inner += `<div class="vocab-card step-q-card"><p class="vocab-kicker">点字母拼词 · 一共 ${letters.length} 个字母</p>
      <div class="step-question">「${esc(w.meaning)}」</div>
      <p class="step-pattern-zh">${phoneticSmall(w.phonetic)}</p></div>
      <div class="vocab-actions">${playBtns(w.term)}</div>
      <div class="vocab-card step-slots-card"><div class="slots step-slots">${esc(built) || "_".repeat(letters.length)}</div></div>
      <div class="letters step-letters">${s.letters.map(x =>
        `<button data-act="game-letter" data-i="${x.i}" class="${s.picked.includes(x.i) ? "used" : ""}" ${s.picked.includes(x.i) ? "disabled" : ""}>${esc(x.c)}</button>`).join("")}</div>
      ${s.spellWarn ? `<div class="feedback bad vocab-feedback">还没拼完呢，把 ${letters.length} 个字母都点上再提交。</div>` : ""}
      <button class="vocab-next" data-act="game-spell-submit">拼好了</button>
      <button class="vocab-ghost" data-act="game-undo">← 退一格</button>`;
  }
  flowShell(inner, false);
}
function gameAnswer(given) {
  const s = sub();
  if (s.feedback) return;
  clearTimeout(gameTimer); stopRecallTick();
  const pool = gamePool();
  const w = pool.find(x => x.term === s.currentTerm);
  /* Letter tiles strip non-letters (don't -> dont, well-known -> wellknown),
     so grading must compare letters only or such words could never be
     spelled right in the tile game and would be marked weak every time. */
  const lettersOnly = v => L.normalize(v).replace(/[^a-z]/g, "");
  const ok = given !== null && lettersOnly(given) === lettersOnly(w.term);
  S.stats.gameAttempts++; if (ok) { S.stats.gameCorrect++; s.done = (s.done || 0) + 1; }
  /* A correct game answer must not invent a "not learned yet" weak entry
     due tomorrow; only wrong answers create/revive one, stage reset. */
  let weak = S.weak[w.term];
  if (ok) { if (weak) { weak.streak = (weak.streak || 0) + 1; weak.correctCount++;
    if (weak.streak >= 3 && weak.status === "active") { weak.status = "conquered";
      const r = L.reschedule(weak.stage || 0, true); weak.stage = r.stage; weak.nextDate = r.nextDate; } } }
  else { weak = weak || (S.weak[w.term] = { term: w.term, phonetic: w.phonetic, meaning: w.meaning,
      status: "active", streak: 0, stage: 0, wrongCount: 0, correctCount: 0 });
    weak.streak = 0; weak.wrongCount++; weak.status = "active"; weak.stage = 0;
    weak.nextDate = L.addDays(L.todayStr(), 1); s.queue.push(w.term); }
  touchActivity(); s.feedback = { ok, given: given == null ? "" : given }; save(); render();
}

/* ---------- step 9: notes ---------- */
function renderNotes() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const s = sub();
  if (!s.draft || !Array.isArray(s.draft.hardWords)) {
    const saved = S.notes[lesson.day];
    s.draft = saved ? { hardWords: [...saved.hardWords], pattern: saved.pattern, cause: saved.cause }
      : { hardWords: ["", "", ""], pattern: "", cause: "" };
  }
  while (s.draft.hardWords.length < 3) s.draft.hardWords.push("");
  const d = s.draft;
  flowShell(`<p class="notes-lede">照着填就行，写得简单没关系。填的时候会自动保存，关掉也不会丢。</p>
    <section class="notes-card">
      <div class="notes-head"><span class="notes-num">1</span><h3>今天最难记的 3 个英文词</h3></div>
      ${[0, 1, 2].map(i => `<div class="notes-row"><span class="notes-idx">${i + 1}</span><input type="text" id="note-w${i}" value="${esc(d.hardWords[i])}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="比如 goodbye" enterkeyhint="next" aria-label="难记的词 ${i + 1}"></div>`).join("")}
    </section>
    <section class="notes-card">
      <div class="notes-head"><span class="notes-num">2</span><h3>今天学的一句英文（整句）</h3></div>
      <div class="notes-row"><input type="text" id="note-pattern" value="${esc(d.pattern)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="比如 My name is Tom" enterkeyhint="next" aria-label="今天学的一句英文"></div>
    </section>
    <section class="notes-card">
      <div class="notes-head"><span class="notes-num">3</span><h3>今天错的一道题，为什么错？</h3></div>
      <div class="notes-row notes-row-area"><textarea id="note-cause" rows="3" placeholder="比如：重音记错了，下次先听再读" aria-label="今天错的一道题，为什么错">${esc(d.cause)}</textarea></div>
    </section>
    ${s.error ? `<div class="feedback bad">${esc(s.error)}</div>` : ""}
    <button class="big-start primary sticky-cta notes-save" data-act="notes-save">保存笔记，完成今天</button>`, false);
  for (const id of ["note-w0", "note-w1", "note-w2", "note-pattern", "note-cause"]) {
    const el = document.getElementById(id);
    el.addEventListener("input", () => {
      d.hardWords = [0, 1, 2].map(i => document.getElementById("note-w" + i).value);
      d.pattern = document.getElementById("note-pattern").value;
      d.cause = document.getElementById("note-cause").value;
      save();
    });
  }
}

/* ---------- bedtime ---------- */
function bedtimeList() {
  const masked = new Set(dueMaskTerms());
  const unlearned = unlearnedVocabTerms();
  const items = [];
  /* Newest lesson first: playback always starts at index 0 and slow
     TTS covers only ~130 items in 20 minutes, while day 10 already
     queues 180 — oldest-first meant the words learned most recently
     (the ones tonight's listening is for) were never reached. */
  for (const lesson of CONTENT.lessons.slice().reverse()) {
    const done = lessonProgress(lesson.day).doneSteps;
    if (done.includes("vocab") || done.length >= STEPS.length)
      for (const w of lesson.vocab)
        /* Carry-queue words are not learned yet even though their
           lesson's vocab step is done (Day2 done, ten..twenty still
           queued), and the example can contain another due/unlearned
           term ("hello. Hello! Good morning." would speak the answer
           before its test), so the whole spoken text must be free of
           both, matched as whole words/phrases. */
        if (!unlearned.has(w.term) &&
            ![...masked, ...unlearned].some(t => L.containsTerm(w.term + ". " + w.example, t)))
          items.push({ text: w.term + ". " + w.example, label: w.term });
    if (done.includes("listening"))
      for (const ln of lesson.listening.lines)
        /* Listening lines get the same unlearned check as vocab: Day2's
           "Look at page ten." used to play at bedtime while ten..twenty
           were still queued untaught in the carry queue. */
        if (![...masked, ...unlearned].some(t => L.containsTerm(ln.en, t)))
          items.push({ text: ln.en, label: ln.en });
  }
  /* No ledger fallback: bedtime plays only words from steps actually
     learned — a fresh user must not hear unlearned hello/hi tonight. */
  return { items, maskedCount: dueItems().length };
}
let bedtimeState = { playing: false, idx: 0, minutes: 20, endsAt: 0, label: "", startedOn: "" };
function renderBedtime() {
  const { items, maskedCount } = bedtimeList();
  $app.innerHTML = soundBanner() + `
    ${backHeader("")}
    <div class="bedtime-v2">
    <h1 class="page-title">睡前听力</h1>
    <p class="page-lede">睡前听学过的、听得懂的，最管用。</p>
    ${items.length ? `<section class="bedtime-card">
      <div class="bedtime-now">${uiIcon("moon")}<span class="bedtime-now-text"><b id="bedtime-now">${esc(bedtimeState.playing ? (bedtimeState.label || "播放中…") : "今晚清单")}</b><small>${items.length} 条学过的词句 · 循环播放</small></span><span class="bedtime-state">${bedtimeState.playing ? "播放中" : "未开始"}</span></div>
      <div class="bedtime-clock-row"><span>${bedtimeState.playing ? "还剩" : "播放时长"}</span><div class="timer" id="bedtime-clock">${esc(bedtimeClockText())}</div></div>
      <div class="choice-row bedtime-seg" role="group" aria-label="选听多久">${[10, 20, 30].map(m =>
        `<button data-act="bedtime-min" data-min="${m}" class="${bedtimeState.minutes === m ? "on" : ""}">${m} 分钟</button>`).join("")}</div>
      <button class="big-start primary bedtime-play" data-act="bedtime-toggle">${bedtimeState.playing ? "停止" : "开始循环播放"}</button>
      ${maskedCount ? `<div class="bedtime-masked">${uiIcon("lock")}<span>还有 ${maskedCount} 项今天要先复习测试，测完就会自动加进今晚的清单。</span></div>` : ""}
    </section>
    <section class="group"><h2 class="group-title">今晚清单<span class="group-count">${items.length} 条</span></h2>
    <details class="fold bedtime-list"><summary><span class="fold-text">全部词句<small>按顺序循环播放</small></span><span class="fold-arrow">›</span></summary>
      <div class="bedtime-rows">${items.map((i, n) => `<div class="bedtime-row"><span class="bedtime-idx">${n + 1}</span><span>${esc(i.label)}</span></div>`).join("")}</div></details></section>
    <section class="group"><h2 class="group-title">听之前</h2>
      <div class="group-card bedtime-tips">
        <div class="bedtime-tip">${uiIcon("refresh")}<span>先在脑子里回想一下今天学的内容，再点播放</span></div>
        <div class="bedtime-tip">${uiIcon("volume")}<span>音量放低，到时间会自动停</span></div>
        <div class="bedtime-tip">${uiIcon("headphones")}<span>不要整夜戴耳机</span></div>
      </div></section>`
    : `<section class="bedtime-empty">
      <div class="bedtime-now">${uiIcon("moon")}<span class="bedtime-now-text"><b>今晚还没有能听的</b><small>学过的词句会出现在这里</small></span></div>
      <p>${maskedCount
        /* Learned words exist but every one is due today: telling the
           user to learn today's new words first is wrong — the review
           test is what unlocks tonight's list. */
        ? "你学过的词句今天都要先复习测试，先把今天的复习测完，这里就会有词句可以循环听。"
        : "先学完今天的新词，这里就会有你学过的词句可以循环听。"}</p>
      <button class="big-start primary" data-act="back">返回，继续学习</button>
    </section>
    <section class="group"><h2 class="group-title">听之前</h2>
      <div class="group-card bedtime-tips">
        <div class="bedtime-tip">${uiIcon("refresh")}<span>先在脑子里回想一下今天学的内容，再点播放</span></div>
        <div class="bedtime-tip">${uiIcon("volume")}<span>音量放低，到时间会自动停</span></div>
        <div class="bedtime-tip">${uiIcon("headphones")}<span>不要整夜戴耳机</span></div>
      </div></section>`}</div>`;
  bind();
  if (bedtimeState.playing) {
    clearBedtimeTick();
    bedtimeTick = setInterval(() => {
      if (view.name !== "bedtime" || !bedtimeState.playing) {
        clearBedtimeTick(); return;
      }
      updateBedtimeClock();
    }, 500);
    if (bedtimeTick && bedtimeTick.unref) bedtimeTick.unref();
  }
}
function bedtimeLoop(items) {
  if (!bedtimeState.playing) return;
  /* Playback can end (timer up / no sound) while the 负一屏 drawer it
     was started from is still open: render() alone rebuilds the page
     under the drawer, so the widget kept showing 停止播放 after it
     had stopped and tapping it restarted. Refresh the drawer too. */
  const ended = () => {
    bedtimeState.playing = false; bedtimeState.label = "";
    render(); if (drawerOpen) refreshDrawer();
  };
  /* Page left open past midnight: every learned item can become due
     and tonight's list empty out under the stale 开始循环播放 button;
     items[NaN].label crashed instead of showing the empty state. */
  if (!items || !items.length) { ended(); return; }
  if (Date.now() >= bedtimeState.endsAt) { ended(); return; }
  const item = items[bedtimeState.idx % items.length];
  bedtimeState.idx++;
  bedtimeState.label = item.label;
  updateBedtimeClock();
  speak(item.text, true, ok => {
    if (!bedtimeState.playing) return;
    if (!ok) { noSound = true; ended(); return; }
    bedtimeTimer = setTimeout(() => bedtimeLoop(items), 1200);
  });
}

/* ---------- records / resources / backup ---------- */
function renderRecords() {
  /* Own notes are a closed-book leak too: hardWords are by definition
     the words most likely due today, and the pattern/cause lines quote
     them — they were rendered raw while ledger/weak/wrong rows locked. */
  const due = new Set(dueMaskTerms());
  const today = L.todayStr();
  const learnedLedger = learnedLedgerItems();
  const ledgerRows = learnedLedger.map(x => {
    const sch = S.reviewSchedule[x.id];
    const next = sch ? sch.nextDate : x.dueDate;
    /* Cross-row due: the pronunciation row "/ə/ about · hello" named
       today's due word even though its own date is later; lock the
       whole row (term+meaning are the two sides of the card). */
    const locked = (next && next <= today && !(sch && sch.retired)) ||
      [...due].some(t => L.containsTerm(x.term, t));
    return `<div class="rec-row"><span class="rec-main"><b>${locked ? inlineIcon("lock") : esc(L.maskInline(x.term, [...due]))}</b><small>${locked ? "今天要先测，测完再看" :
      (S.hidePhonetic || !x.phonetic ? "" : `<span class="phonetic-small">${esc(x.phonetic)}</span> `) + esc(L.maskInline(x.meaning, [...due]))}</small></span><span class="rec-meta">${esc(next || "不用再测了")}</span></div>`;
  }).join("") || `<div class="rec-empty"><span><b>还没学过的内容</b><small>学完新词，这里就会出现。</small></span></div>`;
  const wrongRows = S.wrong.map(w => {
    const locked = w.status === "active" && w.nextDate && w.nextDate <= today;
    /* The prompt itself often quotes the answer ("姐妹…（sister）",
       "moth__（妈妈 mother）"), so a due row locks the prompt too, not
       just the answer column; non-due rows still mask other due terms
       that happen to appear in their text. */
    return `<div class="rec-row"><span class="rec-main"><b>${locked ? inlineIcon("lock") : esc(L.maskInline(w.prompt, [...due]))}</b><small>${locked ? inlineIcon("lock") + "今天要再测，测完再看答案" :
      "答案 " + esc(L.maskInline(w.answer, [...due])) + "；" + esc(L.maskInline(w.explanation || "", [...due]))}</small></span><span class="rec-meta">${esc(w.nextDate || "")}</span></div>`;
  }).join("") || `<div class="rec-empty"><span><b>还没有错题</b><small>做题错了会自动记到这里，到了时间再测一次。</small></span></div>`;
  const weakRows = Object.values(S.weak).map(w => {
    /* Same cross-row leak: weak hello due tomorrow showed the word and
       meaning while ledger hello was due today; masking only the word
       would still leave its meaning paired with the row. */
    const locked = (w.status !== "retired" && w.nextDate && w.nextDate <= today) ||
      [...due].some(t => L.containsTerm(w.term, t));
    return `<div class="rec-row"><span class="rec-main"><b>${locked ? inlineIcon("lock") : esc(L.maskInline(w.term, [...due]))}</b><small>${locked ? "今天要再测，测完再看" :
      (S.hidePhonetic || !w.phonetic ? "" : `<span class="phonetic-small">${esc(w.phonetic)}</span> `) + esc(L.maskInline(w.meaning, [...due])) + " · " + ({ active: "还没记住", conquered: "已经记住", retired: "记住了，不用再测" }[w.status] || w.status)}</small></span><span class="rec-meta">${esc(w.nextDate || "")}</span></div>`;
  }).join("") || `<div class="rec-empty"><span><b>没有待记的词</b><small>游戏和抽测里没记住的词会记到这里。</small></span></div>`;
  const cats = (S.stats.byCategory || []).map(c =>
    `<div class="rec-row rec-cat"><span class="rec-main"><b>${esc(L.maskInline(c.category, [...due]))}</b><span class="cat-bar"><i style="width:${c.attempts ? Math.round(c.correct / c.attempts * 100) : 0}%"></i></span></span><span class="rec-meta"><b>${c.attempts ? Math.round(c.correct / c.attempts * 100) + "%" : "—"}</b><small>${c.correct}/${c.attempts}</small></span></div>`).join("");
  const streak = streakDays();
  const cumMinutes = Math.round(CONTENT.lessons.reduce((sum, l) => {
    const doneN = ((S.lessonsProgress || {})[l.day] || {}).doneSteps?.length || 0;
    const fm = l.focusedMinutes && (l.focusedMinutes["60"] || l.focusedMinutes[60]);
    return sum + (fm ? fm * doneN / STEPS.length : 0);
  }, 0));
  const totalDays = S.activityDates.filter(d => d <= today).length;
  const accuracyPct = S.stats.quizAttempts ? Math.round(S.stats.quizCorrect / S.stats.quizAttempts * 100) : 0;
  const accuracy = S.stats.quizAttempts ? accuracyPct + "%" : "—";
  /* pass 95 teardown: group titles plain grey (no icon tiles),
     four separate fold cards become one inset grouped list with
     right-aligned values — iOS Settings language, same as mine
     pass 94. pass 84 teardown: records hero was three equal stat columns on a
     plain card (boss named 记录页; browser round called it the
     emptiest page). Fitness-summary skeleton now: one big streak
     number owns the left, accuracy ring right, real last-7-days
     activity strip underneath — state readable without reading. */
  const weekOn = [6,5,4,3,2,1,0].filter(back =>
    (S.activityDates || []).includes(L.addDays(today, -back))).length;
  const weekDots = [6,5,4,3,2,1,0].map(back => {
    const d = L.addDays(today, -back);
    const on = (S.activityDates || []).includes(d);
    const wd = "日一二三四五六"[new Date(d + "T12:00:00").getDay()];
    return `<span class="week-day${on ? " on" : ""}${back === 0 ? " today" : ""}"><span class="week-bar"><i></i></span><small>${back === 0 ? "今天" : "周" + wd}</small></span>`;
  }).join("");
  /* pass 103 teardown: records ran three 22px heads over two
     near-empty cards plus a summary band duplicating the scores
     row, and 更多记录 rows had no icon tiles unlike every other
     tab. iOS Fitness/Settings now: band reports streak/累计/本
     周 once, 错题本+还没记住的词 merge into one 待复习 grouped
     card with quiet subheads, 更多 rows carry the same solid-blue
     36px tiles as courses/mine. Masking/locking/actions untouched.
     pass 98 teardown: records summary owned four layers (streak,
     accuracy ring duplicating the scores row, week strip, lede repeating
     group titles) and empty states still carried icon tiles.
     iOS Fitness/Settings now: title alone, one white summary card
     (streak owns left, quiet right-aligned 累计/答对 values, week
     strip under hairline), 20px section headers, plain empty rows. */
  /* pass 107 teardown: records was the last tab on the pass 102
     band verbatim — streak and two side stats crammed in one row,
     22px heads competing with 记录 while home/courses/mine moved
     to quiet 13px heads (pass 104-106). iOS Fitness/Settings now:
     kicker row with a 待复习 pill, streak owns the band, week
     strip under it, 累计/本周 one inset translucent row, quiet
     heads below. Masking/locking/actions untouched. */
  /* pass 117 teardown: blue band took half the first screen
     (64px streak + week + inset stats stacked), 待复习 reported
     twice (pill + group below), 更多记录 head sat under the
     floating tab bar — same disease mine pass 116 cured. iOS
     Fitness/Settings now: white summary card, three plain
     metrics in one row, week strip under a hairline, quiet
     heads at 24px rhythm, 56px rows with plain grey values.
     Masking/locking/actions untouched. */
  const curLesson = currentLesson();
  const curDone = curLesson ? lessonProgress(curLesson.day).doneSteps.length : STEPS.length;
  const reviewCount = S.wrong.length + Object.keys(S.weak).length;
  $app.innerHTML = `<div class="four-v3 records-v3 records-v4 records-v5 records-v6 records-v7 records-v8 records-v9 records-v10 records-v11 records-v12 records-v13 records-v14 records-v15 records-v16 records-v17 pass156"><div class="tab-head"><h1 class="page-title">记录</h1></div>
    <h2 class="rec-quiet-head health-head">摘要</h2>
    <section class="rec-summary-v3 focus-panel health-summary">
      ${progressRing(curDone,STEPS.length,"这一课")}
      <div class="rec-metrics">
        <div class="rec-metric"><b>${cumMinutes}<small> 分钟</small></b><span>累计分钟</span></div>
        <div class="rec-metric"><b>${learnedVocabTerms().size}<small> 个</small></b><span>已记住词</span></div>
        <div class="rec-metric"><b>${streak}<small> 天</small></b><span>连续天</span></div>
      </div>
    </section>
    <h2 class="rec-quiet-head health-head">本周活动</h2>
    <section class="health-week-card">
      <div class="health-week-top"><b>${weekOn}<small> 天</small></b><span>最近七天学了</span></div>
      <div class="rec-week" aria-label="最近七天学习情况">${weekDots}</div>
    </section>
    <section class="group rec-group"><h2 class="rec-quiet-head">待复习</h2>
    <div class="group-card rec-list rec-review-card">
    ${S.wrong.length || Object.keys(S.weak).length ? `
    ${S.wrong.length ? `<div class="rec-subhead"><span>错题本</span><span class="rec-subcount">${S.wrong.length}</span></div>${wrongRows}` : ""}
    ${Object.keys(S.weak).length ? `<div class="rec-subhead"><span>还没记住的词</span><span class="rec-subcount">${Object.keys(S.weak).length}</span></div>${weakRows}` : ""}` :
    `<div class="rec-empty health-empty"><span class="health-empty-icon">${uiIcon("check")}</span><span><b>暂时没有要复习的</b><small>做错的题和没记住的词会自动记到这里，到了时间再测。</small></span></div>`}
    </div></section>
    <section class="group rec-group"><h2 class="rec-quiet-head">更多记录</h2>
    <div class="rec-more-card">
    <details class="fold rec-fold"><summary>${uiIcon("chart")}<span class="fold-text">我的成绩<small>做题和游戏答对多少</small></span><span class="menu-value">${accuracy}</span><span class="fold-arrow">›</span></summary>
    <p class="rec-note">做题答对 ${S.stats.quizCorrect}/${S.stats.quizAttempts} · 游戏答对 ${S.stats.gameCorrect}/${S.stats.gameAttempts}</p>
    ${cats ? `<div class="rec-list rec-cats">${cats}</div>` : "<p class='rec-note'>还没做过题，学完一课这里就有成绩了。</p>"}</details>
    <details class="fold rec-fold"><summary>${uiIcon("book")}<span class="fold-text">学过的内容<small>学过的词和句型</small></span><span class="menu-value">${learnedLedger.length} 条</span><span class="fold-arrow">›</span></summary>
    <p class="rec-note">带 ${inlineIcon("lock")} 的今天要先测，测完就能看。</p>
    <div class="rec-list">${ledgerRows}</div></details>
    <details class="fold rec-fold"><summary>${uiIcon("note")}<span class="fold-text">每日笔记<small>每天学了什么</small></span><span class="menu-value">${CONTENT.logs.length + Object.keys(S.notes).length} 天</span><span class="fold-arrow">›</span></summary>
    ${CONTENT.logs.map(l => `<details class="rec-note-item"><summary><span>第 ${l.dayNumber} 天 · ${esc(L.maskInline(l.title, [...due]))}</span><span class="fold-arrow">›</span></summary>
      <pre class="content">${esc(L.maskContent([l.phonemes, l.reviewSummary, l.newContent, l.learnerWriting, l.tomorrow].filter(Boolean).join("\n"), [...due]))}</pre></details>`).join("")}
    ${Object.keys(S.notes).map(d => `<details class="rec-note-item"><summary><span>我的笔记 · 第 ${esc(d)} 天</span><span class="fold-arrow">›</span></summary>
      <pre class="content">最难的3个词：${esc(L.maskInline(S.notes[d].hardWords.join("、"), [...due]))}\n句型：${esc(L.maskInline(S.notes[d].pattern, [...due]))}\n为什么错：${esc(L.maskInline(S.notes[d].cause, [...due]))}</pre></details>`).join("")}</details>
    <details class="fold rec-fold"><summary>${uiIcon("save")}<span class="fold-text">备份进度<small>换手机不丢进度</small></span><span class="menu-value">本机</span><span class="fold-arrow">›</span></summary>
    <p class="rec-note">进度只存在这台手机里。换手机之前，可以先把进度存成一个备份文件，再在新手机上恢复。</p>
    <div class="rec-actions"><button class="rec-action" data-act="export"><span>把进度存成备份文件</span><span class="menu-arrow">›</span></button>
    <label class="rec-action" for="import-input"><span>从备份文件恢复进度</span><span class="menu-arrow">›</span></label>
    <input type="file" id="import-input" class="visually-hidden-input" accept=".json,.txt,application/json,text/plain"></div>
    </details>
    </div></section></div>`;
  bind(); bindImportInput();
}
/* A valid-but-old backup used to replace current progress instantly with
   no confirmation: picking last week's file (or an empty one) as a guest
   irreversibly wiped newer learning. Only ask when there is real local
   progress that would actually change; a fresh phone restores friction-free. */
function importNeedsConfirm(current, restored) {
  /* Compare like with like: restored went through sanitizeState, which
     fills fields the in-session state may not carry yet (a listening
     wrong item has no accept until the next boot sanitizes it), so
     re-importing the backup just exported from this phone read as
     "different progress" and raised the replace warning. */
  const normalized = Sync.sanitizeState(current, freshState()) || current;
  const restoredNorm = Sync.sanitizeState(restored, freshState()) || restored;
  return Sync.hasProgress(current) && !Sync.sameState(normalized, restoredNorm);
}
function backupDateLabel(data) {
  const at = data && data.exportedAt;
  /* The date in the replace-confirm is how the user judges which copy
     is newer, so only a plausible export stamp may show: our export
     always writes an ISO string. A non-string coerced through Date
     (true -> 1970, an epoch number -> 2009) or a far-future stamp
     from a wrong-clock/crafted file read as a real backup date and
     could talk the user into replacing newer progress. Implausible
     stamps fall back to the dateless wording; a day of clock skew
     still shows. */
  if (typeof at !== "string") return "";
  const t = Date.parse(at);
  if (isNaN(t) || t > Date.now() + 24 * 3600 * 1000 ||
      t < Date.parse("2020-01-01T00:00:00Z")) return "";
  return formatSyncTime(at);
}
/* Applying a restored backup is a state replacement, like deletion:
   stateGen tells any sync already in flight that the progress it is
   uploading/downloading is no longer the current one, so its landing
   must not clear the import hold/conflict below (pushAll used to, and
   the next auto-sync then silently uploaded the backup over the cloud
   — the overwrite this prompt promises never happens; it also pushed
   the imported profile before the user chose). A sync queued before
   the import (explicit 上传/恢复/删除 tapped earlier) is superseded by
   the import, the latest choice, and must not run after it. */
function applyImportedBackup(restored) {
  /* Same trap as adoptExternalState, single-window reachable: bedtime
     started from the 负一屏 widget, then a backup restored from the
     same drawer — the loop kept speaking its pre-import list, which
     under the restored progress can be unlearned/due words. */
  stopBedtime(); stopSpeech(); stopRecording();
  S = restored;
  S.started = true;
  migratePhonemeQueue();
  stateGen++;
  clearTimeout(syncTimer);
  if (syncQueued) {
    const waiters = syncWaiters;
    syncQueued = false; syncQueuedMode = null; syncWaiters = [];
    queuedPullStamp = null; queuedSyncUserId = null;
    waiters.forEach(w => w.resolve(false));
  }
  save(); if (drawerOpen) closeDrawer(); render(); alert("进度恢复好了，接着学吧。");
}
/* Reading a picked backup is async (a file still downloading from
   iCloud/Files can take a while): a slow older pick landing after a
   newer import overwrote it, landing after 删除本机数据 silently
   resurrected the deleted progress (nothing left to confirm against),
   and landing after an account switch applied it under the new
   account. Only the latest pick, on the state and account it was
   picked under, may apply — same guard as the avatar decode. */
let importSeq = 0;
function bindImportInput() {
  /* Records page and 负一屏 each carry an import input (unique ids:
     sharing "import-input" made the drawer label activate the
     records-page input hiding under the overlay). Bind both. */
  for (const id of ["import-input", "import-input-more"]) {
  const fi = document.getElementById(id);
  if (!fi || fi.dataset.bound) continue;
  fi.dataset.bound = "1";
  fi.addEventListener("change", async () => {
    const file = fi.files && fi.files[0];
    fi.value = ""; /* allow picking the same file again after a failure */
    if (!file) return;
    const seq = ++importSeq;
    const stateAtPick = S;
    const userAtPick = account.currentUser();
    const userIdAtPick = userAtPick ? userAtPick.id : "";
    const stale = () => {
      if (seq !== importSeq || S !== stateAtPick) return true;
      const u = account.currentUser();
      return (u ? u.id : "") !== userIdAtPick;
    };
    /* A real backup is well under this (avatar is capped at 200k chars);
       reading a huge wrong file whole could freeze/OOM the tab. */
    if (file.size > 20 * 1024 * 1024) {
      alert("这个文件太大了，不像「起步说」的备份，你现在的进度没有动。请选择之前从这个软件里导出的备份文件（文件名以 shuo-yingyu-backup 开头）。");
      return;
    }
    try {
      /* Read bytes, not text: a backup re-saved by a Windows editor
         as "Unicode" is UTF-16, which file.text() (UTF-8) garbles
         into NULs and JSON.parse then rejects as "not a backup".
         decodeBackupText sniffs UTF-16/UTF-8 BOMs; parseBackup
         still validates the content before anything is restored. */
      let text;
      if (typeof file.arrayBuffer === "function") {
        text = Sync.decodeBackupText(await file.arrayBuffer());
      } else if (typeof FileReader !== "undefined") {
        const bytes = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = () => reject(r.error);
          r.readAsArrayBuffer(file);
        });
        text = Sync.decodeBackupText(bytes);
      } else {
        text = await file.text();
      }
      if (stale()) {
        /* A newer pick superseding this one needs no explanation; a
           state/account change does, or the pick just vanishes. */
        if (seq === importSeq)
          alert("刚才这台手机上的进度变了，这份备份没有恢复，你现在的进度没有动。想恢复的话，再选一次这个文件。");
        return;
      }
      /* A backup that passed through WeChat/QQ or a Windows editor can
         come back renamed .txt (hence the widened accept above — the
         picker used to grey it out) or with a UTF-8 BOM, which
         JSON.parse rejects: a perfectly good backup was reported as
         "不是备份". Content validation below still guards progress. */
      const data = JSON.parse(String(text).replace(/^\uFEFF/, ""));
      /* Wrong file must never wipe progress: parseBackup returns null for
         anything that is not recognizably our backup, S stays untouched. */
      const restored = Sync.parseBackup(data, freshState());
      if (!restored) throw new Error("not a shuo-yingyu backup");
      if (importNeedsConfirm(S, restored)) {
        const when = backupDateLabel(data);
        if (!confirm("这份备份" + (when ? "是 " + when + " 存的" : "里是另一份进度") +
            "。恢复后，这台手机上现在的进度会被它替换掉，找不回来。\n\n" +
            "不确定的话先点取消，再把现在的进度存成一份备份文件。确定要恢复吗？")) {
          alert("已取消恢复，你现在的进度没有动。");
          return;
        }
      }
      /* confirm() blocks this window, so another window can learn (or
         delete local data) while the dialog sits open: its storage
         event is still queued, S identity is unchanged, and applying
         now would silently overwrite that newer progress / resurrect
         the deleted copy. Re-read the stored copy this window last
         saw; any drift means re-pick against the current progress.
         An unreadable store (private mode) keeps the old behaviour. */
      let storedRaw = lastStateRaw, storedReadable = true;
      try { storedRaw = localStorage.getItem(LS_KEY); }
      catch (e) { storedReadable = false; }
      if (stale() || (storedReadable && storedRaw !== lastStateRaw)) {
        alert("刚才这台手机上的进度变了，这份备份没有恢复，你现在的进度没有动。想恢复的话，再选一次这个文件。");
        return;
      }
      applyImportedBackup(restored);
    } catch (e) {
      if (stale()) return; /* a superseded pick's error is not news */
      alert("这个文件不是「起步说」的备份，你现在的进度没有动。请选择之前从这个软件里导出的备份文件（文件名以 shuo-yingyu-backup 开头）。");
    }
  });
  }
}
function renderResource(id) {
  const r = CONTENT.resources.find(x => x.id === id);
  if (!r) { view = { name: "courses" }; navStack = []; writeHistory(false); renderCourses(); scrollPageTo(0); return; }
  const dueTerms = dueMaskTerms();
  const masked = L.maskContent(r.content, dueTerms);
  /* pass 91 teardown: one giant document card wall -> iOS grouped
     document: section heading outside its own white card (same
     language as legal pass 68), EN speak rows stay grouped inside. */
  const sections = [{ head: "", rows: [] }];
  for (const line of masked.split("\n")) {
    if (line.startsWith("## ")) { sections.push({ head: line.slice(3), rows: [] }); continue; }
    const cur = sections[sections.length - 1];
    if (line.startsWith("EN: ")) {
      const en = line.slice(4);
      cur.rows.push(`<div class="res-en"><b>${esc(en)}</b>
        <div class="res-speak"><button data-act="speak" data-text="${esc(en)}" data-slow="1">${inlineIcon("slow")}慢速</button>
        <button data-act="speak" data-text="${esc(en)}">${inlineIcon("volume")}正常速</button></div></div>`);
    } else if (line.startsWith("- ")) cur.rows.push(`<p class="res-li">${esc(line.slice(2))}</p>`);
    else if (line.trim()) cur.rows.push(`<p class="res-p">${esc(line)}</p>`);
  }
  const html = sections.filter(s => s.rows.length).map(s =>
    `<section class="res-sec">${s.head ? `<h2 class="res-sec-h">${esc(s.head)}</h2>` : ""}
      <article class="res-card">${s.rows.join("")}</article></section>`).join("");
  /* pass 128 teardown: resource detail was the last bare grey
     kicker/title/lede page (pass 91) while every tab/subpage is a
     white summary card (116-127). Now white header card (pale-blue
     book tile + blue stage kicker + 28 black title + grey note),
     section cards radius 24, speak pills 48px touch. Masking,
     actions and copy unchanged. */
  $app.innerHTML = soundBanner() + `<div class="res-v2">${backHeader("")}
    <section class="sub-head"><div class="sub-head-row"><span class="sub-tile">${uiIcon("book")}</span>
    <div class="res-head-text"><p class="res-kicker">${esc(L.maskInline(r.stage, dueTerms))}</p>
    <h1 class="page-title">${esc(L.maskInline(r.title, dueTerms))}</h1></div></div>
    <p class="sub-lede">${esc(L.maskInline(r.note, dueTerms))}</p></section>
    ${html}
    ${r.freeNote ? `<p class="res-source">${esc(L.maskInline(r.freeNote, dueTerms))}</p>` : ""}</div>`;
  bind();
}


/* ---------- account / profile / privacy / sync ---------- */
function profile() { S.profile = Sync.normalizeProfile(S.profile); return S.profile; }
/* "学过的内容" must count what THIS user actually finished — vocab from
   lessons whose 新词 step is done (minus carry words still queued),
   sound symbols past the learned offset, patterns from finished 句型
   steps. It used to pass CONTENT.ledger.length, so a brand-new user
   already showed 27 learned items and the number grew every time new
   course content shipped, learned or not (also in the public profile
   summary pushed to the cloud). */
function learnedVocabTerms() {
  const unlearned = unlearnedVocabTerms();
  const terms = new Set();
  for (const l of CONTENT.lessons) {
    const done = (S.lessonsProgress[l.day] || {}).doneSteps || [];
    if (done.includes("vocab"))
      for (const w of l.vocab) if (!unlearned.has(w.term)) terms.add(w.term);
  }
  return terms;
}
/* Records used to list the WHOLE ledger under 学过的内容（27 条） even for
   a brand-new user — the same fake count 1.2.31 removed from the profile,
   plus every unlearned term/meaning readable before it was taught. Only
   ledger items this user actually reached belong there: vocab from a
   finished 新词 step (minus carry), grammar from a finished 句型 step,
   symbols past the learned offset, or anything already review-tested
   (a schedule entry exists). Due items stay locked by the row renderer. */
function learnedLedgerItems() {
  if (!CONTENT) return [];
  const terms = learnedVocabTerms();
  const unlearned = unlearnedVocabTerms();
  const symbols = new Set(L.phonemeQueue(CONTENT.lessons)
    .slice(0, S.phonemeOffset || 0).map(p => p.symbol));
  return CONTENT.ledger.filter(x => {
    if (S.reviewSchedule[x.id]) return true;
    if (x.kind === "vocab") {
      if (terms.has(x.term)) return true;
      /* Ledger words from a finished 新词 step that are not in that
         lesson's vocab list still count as learned that day, unless
         they are still queued untaught in the carry queue. */
      const done = (S.lessonsProgress[x.learnedDay] || {}).doneSteps || [];
      return done.includes("vocab") && !unlearned.has(x.term);
    }
    if (x.kind === "grammar") {
      const done = (S.lessonsProgress[x.learnedDay] || {}).doneSteps || [];
      return done.includes("pattern");
    }
    if (x.kind === "pronunciation") {
      const m = String(x.term || "").match(/^\/[^/]+\//);
      return !!(m && symbols.has(m[0]));
    }
    return false;
  });
}
function learnedContentCount() {
  if (!CONTENT) return 0;
  const terms = learnedVocabTerms();
  let patterns = 0;
  for (const l of CONTENT.lessons) {
    const done = (S.lessonsProgress[l.day] || {}).doneSteps || [];
    if (done.includes("pattern")) patterns += (l.patterns || []).length;
  }
  const symbols = Math.min(S.phonemeOffset || 0,
    L.phonemeQueue(CONTENT.lessons).length);
  return terms.size + patterns + symbols;
}
function statsSummary() {
  return Sync.computeStats(S, learnedContentCount());
}
/* First grapheme, not first code point: a flag nickname ("🇨🇳小明")
   starts with a regional-indicator PAIR, and ZWJ/skin-tone/keycap/
   combining sequences likewise render as one glyph — taking only the
   first code point left half a flag (boxed letter) in the fallback
   avatar. Manual joiner handling keeps old Safari working too. */
function avatarInitial(name) {
  const chars = [...(name || "学")];
  if (!chars.length) return "学";
  const cp = c => c.codePointAt(0);
  const isRI = c => cp(c) >= 0x1F1E6 && cp(c) <= 0x1F1FF;
  const isJoiner = c => { const n = cp(c); return (n >= 0x1F3FB && n <= 0x1F3FF) ||
    (n >= 0xFE00 && n <= 0xFE0F) || (n >= 0xE0020 && n <= 0xE007F) ||
    (n >= 0x0300 && n <= 0x036F) || (n >= 0x1AB0 && n <= 0x1AFF) ||
    (n >= 0x1DC0 && n <= 0x1DFF) || (n >= 0x20D0 && n <= 0x20FF) ||
    (n >= 0xFE20 && n <= 0xFE2F); };
  let out = chars[0], i = 1;
  if (isRI(chars[0]) && chars[1] && isRI(chars[1])) { out += chars[1]; i = 2; }
  while (i < chars.length) {
    if (isJoiner(chars[i])) { out += chars[i]; i++; continue; }
    if (cp(chars[i]) === 0x200D && chars[i + 1]) {
      out += chars[i] + chars[i + 1]; i += 2; continue;
    }
    break;
  }
  return out;
}
function avatarHtml(size) {
  const pr = profile();
  /* Local learner profile: avatar/nickname live on this device. */
  if (pr.avatar) return `<img class="avatar" src="${esc(pr.avatar)}" alt="头像" style="width:${size}px;height:${size}px">`;
  const initial = avatarInitial(pr.nickname);
  return `<div class="avatar-fallback" style="width:${size}px;height:${size}px;font-size:${Math.round(size*0.42)}px">${esc(initial)}</div>`;
}
/* ---------- 我的 (mine tab): three rows only — avatar/nickname, account,
   privacy. Sound + version folded under 更多. --- */
function renderMine() {
  const pr = profile();
  /* 试声音 lives here: without the banner a broken TTS made the
     diagnostic button itself fail silently, nothing on screen changed. */
  $app.innerHTML = soundBanner() + `<div class="four-v3 mine-v3 mine-v4 mine-v5 mine-v6 mine-v7 mine-v8 mine-v9 mine-v10 mine-v11 mine-v12 mine-v13 mine-v14 mine-v15 mine-v16 mine-v17 pass156"><div class="tab-head"><h1 class="page-title">我的</h1></div>
    <button class="mine-band focus-panel" data-act="nav" data-view="profile" aria-label="打开本机资料">
      ${avatarHtml(56)}
      <span class="mine-band-text"><b>${esc(pr.nickname || "本机学习者")}</b>
      <span class="mine-account-pill">进度只存在这台手机里</span></span>
      <span class="mine-band-chev" aria-hidden="true">›</span>
    </button>
    ${authMsg ? `<div class="feedback">${esc(authMsg)}</div>` : ""}
    <div class="menu-list mine-more-entry">
      <button class="menu-item" data-act="open-more">${uiIcon("grid")}<span class="menu-text">更多功能<small>今日单词、复习、睡前听力都在负一屏</small></span><span class="menu-arrow">›</span></button>
    </div>
    <h2 class="mine-quiet-head">数据与隐私</h2>
    <div class="menu-list">
      <button class="menu-item" data-act="nav" data-view="privacy">${uiIcon("lock")}<span class="menu-text">数据与隐私<small>本机数据、备份和删除</small></span><span class="menu-value">仅本机</span><span class="menu-arrow">›</span></button>
    </div>
    <h2 class="mine-quiet-head">显示</h2>
    <div class="menu-list">
      <button class="menu-item night-row" data-act="night-toggle" role="switch" aria-checked="${nightOn()}" aria-label="夜晚护眼，现在${nightOn() ? "开" : "关"}，点一下切换">${uiIcon("moon")}<span class="menu-text">夜晚护眼<small>暖灰低亮度，来回切换</small></span><span class="ios-switch${nightOn() ? " on" : ""}" aria-hidden="true"><i></i></span></button>
    </div>
    <h2 class="mine-quiet-head">声音</h2>
    <div class="menu-list">
      <button class="menu-item" data-act="voice" aria-label="发音，现在是${S.voice === "en-GB" ? "英音" : "美音"}，点一下切换">${uiIcon("globe")}<span class="menu-text">发音<small>点一下切换英音美音</small></span><span class="menu-value">${S.voice === "en-GB" ? "英音" : "美音"} <span class="voice-chev" aria-hidden="true">↕</span></span></button>
      <button class="menu-item test-sound-row" data-act="test-sound"><span class="menu-text">试声音</span></button>
    </div>
    <h2 class="mine-quiet-head">关于</h2>
    <div class="menu-list legal-list">
      <button class="legal-link" data-act="nav" data-view="privacy-policy"><span>隐私政策</span><span class="menu-arrow">›</span></button>
      <button class="legal-link" data-act="nav" data-view="terms"><span>用户协议</span><span class="menu-arrow">›</span></button>
      <button class="legal-link" data-act="nav" data-view="about"><span>关于「起步说」</span><span class="menu-arrow">›</span></button>
    </div>
    <div class="mine-brand"><span class="mine-brand-mark">起</span>
      <span>起步说 · 版本 ${esc(SHELL_VERSION)}</span></div></div>
`;
  bind();
}

function renderPrivacy() {
  /* pass 126 teardown: privacy was pass-70 bare grey title + lede
     while tabs/subpages are white summary cards (116-125). Now
     white header card (pale-blue tile + 28 black title + grey lede),
     grouped cards radius 24, row labels never squeezed vertical.
     Actions, ids and copy unchanged. */
  $app.innerHTML = `<div class="privacy-v2">` + backHeader("") +
    `<section class="sub-head"><div class="sub-head-row"><span class="sub-tile">${uiIcon("lock")}</span><h1 class="page-title">数据与隐私</h1></div>
    <p class="sub-lede">学习记录只存在这台手机里，不上传。</p></section>` +
    (authMsg ? `<div class="feedback">${esc(authMsg)}</div>` : "") +
    privacyCard() + `</div>`;
  bind();
}
/* ---------- 隐私政策 / 用户协议 / 关于 (上架合规页, app 内中文) ---
   删除账号现状如实写: app 内只能删云端进度+主页 (deleteCloudState
   删 user_state/profiles 两行) 和本机数据, 没有自助删除登录账号
   本身的功能 (Supabase Auth 用户仍在), 不要假装有。联系邮箱为项目专用邮箱, 老板已批准公开。 --- */
const CONTACT_PLACEHOLDER = "3626746956@qq.com";
/* ---------- 更多功能 (副页面, swipe past 我的) ----------
   Aggregates existing entries (bedtime, wrong book via 记录, backup,
   night, voice, legal) plus three working tools: 今日复习清单,
   随机抽词自测 (learned words only, due words excluded so it can
   never leak today's closed-book answers; misses join 还没记住的词),
   and 学习时长 stats inline. Same pass156 skeleton as the four tabs. */
function cumStudyMinutes() {
  return Math.round(CONTENT.lessons.reduce((sum, l) => {
    const doneN = ((S.lessonsProgress || {})[l.day] || {}).doneSteps?.length || 0;
    const fm = l.focusedMinutes && (l.focusedMinutes["60"] || l.focusedMinutes[60]);
    return sum + (fm ? fm * doneN / STEPS.length : 0);
  }, 0));
}
function moreHintHtml() {
  try { if (localStorage.getItem("ielts7-more-hint-v1") === "1") return ""; }
  catch (e) { return ""; }
  return `<button class="more-hint-bubble" data-act="open-more">
    <span class="more-hint-arrow" aria-hidden="true">→</span>
    右滑或点左上角「更多」，有今日单词、复习和睡前听力</button>`;
}
function markMoreHintSeen() {
  try { localStorage.setItem("ielts7-more-hint-v1", "1"); } catch (e) {}
}
function widgetWordPick(next) {
  /* Flip card shows meaning + example: spotPool only excludes the
     due term itself, so hello's example "Hello! Good morning."
     leaked a due good morning (good night -> goodbye, student ->
     the I am pattern). Same guard the pattern widget already has. */
  const due = dueMaskTerms();
  const pool = spotPool().filter(w => !due.some(t =>
    L.containsTerm(w.example || "", t) ||
    L.containsTerm(w.meaning || "", t)));
  if (!pool.length) { widgetWord = null; return null; }
  if (!next && widgetWord && pool.some(w => w.term === widgetWord.term))
    return widgetWord;
  const dayN = Math.floor(Date.parse(L.todayStr()) / 86400000) || 0;
  /* 换一个 must actually change: random re-pick landed on the same
     word often enough to look like a dead button. */
  const others = next && widgetWord
    ? pool.filter(w => w.term !== widgetWord.term) : pool;
  widgetWord = next
    ? (others.length ? others : pool)[Math.floor(Math.random() * (others.length || pool.length))]
    : pool[Math.abs(dayN) % pool.length];
  widgetFlipped = false;
  return widgetWord;
}
function widgetPatternPick(next) {
  const due = dueMaskTerms();
  /* Check the Chinese side too: a due wrong answer can be Chinese
     (学生), and "I am a student. / 我是学生。" would pair it with
     the English before its retest. */
  const pool = learnedLedgerItems().filter(x => x.kind === "grammar" &&
    x.example && !due.some(t => L.containsTerm(x.example, t) ||
      L.containsTerm(x.exampleZh || "", t) ||
      L.containsTerm(x.meaning || "", t)));
  if (!pool.length) { widgetPattern = null; return null; }
  if (!next && widgetPattern && pool.some(p => p.id === widgetPattern.id))
    return widgetPattern;
  const others = next && widgetPattern
    ? pool.filter(p => p.id !== widgetPattern.id) : pool;
  widgetPattern = (others.length ? others : pool)[
    Math.floor(Math.random() * (others.length || pool.length))];
  return widgetPattern;
}
function moreDrawerHtml() {
  const due = dueItems();
  const wrongN = S.wrong.filter(w => w.status === "active").length;
  const mins = cumStudyMinutes();
  const timeText = mins >= 60 ? Math.floor(mins / 60) + " 小时 " + (mins % 60) + " 分" : mins + " 分钟";
  const w = widgetWordPick(false);
  const p = widgetPatternPick(false);
  const lesson = currentLesson();
  const done = lesson ? lessonProgress(lesson.day).doneSteps.length : STEPS.length;
  const bedN = bedtimeList().items.length;
  const wordCard = w ? `<section class="widget widget-word${widgetFlipped ? " flipped" : ""}">
      <div class="widget-head"><span>今日单词</span>
        <button class="widget-mini" data-act="widget-word-next" aria-label="换一个词">${bareIcon("shuffle",16)}</button></div>
      <button class="widget-flip" data-act="widget-flip" aria-label="翻卡看意思">
        <b>${esc(w.term)}</b>${w.phonetic ? `<small>${esc(w.phonetic)}</small>` : ""}
        ${widgetFlipped ? `<span class="widget-meaning">${esc(w.meaning)}</span>
          ${w.example ? `<span class="widget-example">${esc(w.example)}</span>` : ""}`
        : `<span class="widget-tap">点一下翻卡，想想什么意思</span>`}
      </button>
      <button class="widget-speak" data-act="widget-speak" data-text="${esc(w.term)}">${bareIcon("volume",18)}听发音</button>
    </section>`
    : `<section class="widget widget-word"><div class="widget-head"><span>今日单词</span></div>
      <p class="widget-empty">先学一课，这里每天给你一个学过的词翻卡自测。</p>
      <button class="widget-cta" data-act="nav" data-view="home">去学习</button></section>`;
  const patternCard = p ? `<section class="widget widget-pattern">
      <div class="widget-head"><span>随机句型</span>
        <button class="widget-mini" data-act="widget-pattern-next" aria-label="换一句">${bareIcon("shuffle",16)}</button></div>
      <p class="widget-sentence">${esc(p.example)}</p>
      <p class="widget-sub">${esc(p.exampleZh || p.meaning || "")}</p>
      <button class="widget-speak" data-act="widget-speak" data-text="${esc(p.example)}">${bareIcon("volume",18)}朗读跟读</button>
    </section>`
    : `<section class="widget widget-pattern"><div class="widget-head"><span>随机句型</span></div>
      <p class="widget-empty">学完句型步，这里随机抽一句已学的朗读跟读。</p></section>`;
  return `<div class="drawer-head"><div><h2>更多功能</h2>
      <p>负一屏 · 右滑或点右边空白收回</p></div>
      <button class="drawer-close" data-act="close-more" aria-label="收回负一屏">${bareIcon("x",20)}</button></div>
    ${soundBanner()}
    ${wordCard}
    <div class="widget-grid">
      <section class="widget widget-due"><div class="widget-head"><span>今日复习</span></div>
        <b class="widget-big">${due.length}</b><p class="widget-sub">${due.length ? "项到期，闭卷测" : "今天没有到期"}</p>
        ${due.length ? `<button class="widget-cta" data-act="start">一键开始</button>`
          : `<button class="widget-cta ghost" data-act="nav" data-view="reviewlist">看清单</button>`}
      </section>
      <section class="widget widget-streak"><div class="widget-head"><span>连续学习</span></div>
        <div class="widget-ring">${progressRing(done, STEPS.length, "今日步")}</div>
        <p class="widget-sub">连续 ${streakDays()} 天 · 累计 ${timeText}</p>
      </section>
      <section class="widget widget-bed"><div class="widget-head"><span>睡前听力</span></div>
        <b class="widget-big-sm">${bedN} 条</b><p class="widget-sub">${bedN ? "只听学过的词句" : "先学一课就有得听"}</p>
        ${bedtimeState.playing || bedN
          ? `<button class="widget-cta" data-act="widget-bedtime">${bedtimeState.playing ? "停止播放" : "一键播放"}</button>`
          : `<button class="widget-cta ghost" data-act="nav" data-view="home">去学习</button>`}
      </section>
      <button class="widget widget-wrong" data-act="nav" data-view="records">
        <span class="widget-head"><span>错题提醒</span></span>
        <b class="widget-big">${wrongN}</b>
        <span class="widget-sub">${wrongN ? "道错题等着再测 ›" : "暂无错题，很稳 ›"}</span>
      </button>
    </div>
    ${patternCard}
    <div class="drawer-groups">
    <h2 class="mine-quiet-head">练一练</h2>
    <div class="menu-list">
      <button class="menu-item" data-act="nav" data-view="reviewlist">${uiIcon("refresh")}<span class="menu-text">今日复习清单<small>今天到期要测的都在这</small></span><span class="menu-value">${due.length ? due.length + " 项到期" : "今天没有到期"}</span><span class="menu-arrow">›</span></button>
      <button class="menu-item" data-act="nav" data-view="spotcheck">${uiIcon("check")}<span class="menu-text">随机抽词自测<small>从学过的词里抽，凭记忆选意思</small></span><span class="menu-arrow">›</span></button>
      <button class="menu-item" data-act="nav" data-view="bedtime">${uiIcon("moon")}<span class="menu-text">睡前听力<small>只听学过的，定时停</small></span><span class="menu-arrow">›</span></button>
      <button class="menu-item" data-act="nav" data-view="records">${uiIcon("note")}<span class="menu-text">错题本<small>错题和还没记住的词</small></span><span class="menu-value">${wrongN ? wrongN + " 道错题" : "暂无错题"}</span><span class="menu-arrow">›</span></button>
    </div>
    <h2 class="mine-quiet-head">学习时长</h2>
    <div class="menu-list">
      <button class="menu-item" data-act="nav" data-view="records">${uiIcon("timer")}<span class="menu-text">累计专注学习<small>连续学习 ${streakDays()} 天 · 已学 ${learnedContentCount()} 项</small></span><span class="menu-value">${timeText}</span><span class="menu-arrow">›</span></button>
    </div>
    <h2 class="mine-quiet-head">数据</h2>
    <div class="menu-list">
      <button class="menu-item" data-act="export">${uiIcon("save")}<span class="menu-text">把进度存成备份文件<small>换手机或清缓存前先存一份</small></span><span class="menu-arrow">›</span></button>
      <label class="menu-item more-import" for="import-input-more">${uiIcon("doc")}<span class="menu-text">从备份文件恢复进度<small>选之前导出的备份文件</small></span><span class="menu-arrow">›</span></label>
      <input type="file" id="import-input-more" class="visually-hidden-input" accept=".json,.txt,application/json,text/plain">
    </div>
    <h2 class="mine-quiet-head">显示与声音</h2>
    <div class="menu-list">
      <button class="menu-item night-row" data-act="night-toggle" role="switch" aria-checked="${nightOn()}" aria-label="夜晚护眼，现在${nightOn() ? "开" : "关"}，点一下切换">${uiIcon("moon")}<span class="menu-text">夜晚护眼<small>暖灰低亮度，来回切换</small></span><span class="ios-switch${nightOn() ? " on" : ""}" aria-hidden="true"><i></i></span></button>
      <button class="menu-item" data-act="voice" aria-label="发音，现在是${S.voice === "en-GB" ? "英音" : "美音"}，点一下切换">${uiIcon("globe")}<span class="menu-text">发音<small>点一下切换英音美音</small></span><span class="menu-value">${S.voice === "en-GB" ? "英音" : "美音"} <span class="voice-chev" aria-hidden="true">↕</span></span></button>
      <button class="menu-item test-sound-row" data-act="test-sound">${uiIcon("volume")}<span class="menu-text">试声音</span></button>
    </div>
    <h2 class="mine-quiet-head">关于</h2>
    <div class="menu-list">
      <button class="menu-item" data-act="nav" data-view="privacy">${uiIcon("lock")}<span class="menu-text">数据与隐私<small>本机数据、备份和删除</small></span><span class="menu-value">仅本机</span><span class="menu-arrow">›</span></button>
      <button class="legal-link" data-act="nav" data-view="privacy-policy"><span>隐私政策</span><span class="menu-arrow">›</span></button>
      <button class="legal-link" data-act="nav" data-view="terms"><span>用户协议</span><span class="menu-arrow">›</span></button>
      <button class="legal-link" data-act="nav" data-view="about"><span>关于「起步说」</span><span class="menu-arrow">›</span></button>
    </div>
    </div>`;
}
function refreshDrawer() {
  const inner = document.getElementById("more-drawer-inner");
  if (!inner || !CONTENT) return;
  /* Rebuilding the drawer reset its scroll to the top: tapping
     夜晚护眼/发音/试声音 far down the panel threw the user back to
     今日单词. Keep the scroll position across refreshes. */
  const keepScroll = inner.scrollTop || 0;
  inner.innerHTML = moreDrawerHtml();
  inner.scrollTop = keepScroll;
  bind();
}
function setDrawer(p, animate) {
  drawerP = Math.max(0, Math.min(1, p));
  const d = document.getElementById("more-drawer");
  const o = document.getElementById("more-overlay");
  if (!d || !o) return;
  /* Closing must keep the drawer visible until the slide-out ends:
     visibility:hidden in the same frame as the transform killed the
     close animation, so the panel vanished instead of sliding away
     (tap-outside / ✕ / swipe-release all snapped shut). Delay the
     visibility flip by the slide duration; opening flips at once.
     Reduced-motion CSS forces transition:none, so there the flip is
     instant again, as it should be. */
  const closing = animate && drawerP <= 0.001;
  const tr = animate
    ? "transform .34s cubic-bezier(.32,.72,.24,1)" +
      (closing ? ", visibility 0s linear .34s" : ", visibility 0s")
    : "none";
  d.style.transition = tr;
  o.style.transition = animate ? "opacity .34s ease" : "none";
  d.style.transform = "translateX(" + ((drawerP - 1) * 100).toFixed(2) + "%)";
  o.style.opacity = String(drawerP);
  o.style.pointerEvents = drawerP > 0.02 ? "auto" : "none";
  d.style.visibility = drawerP > 0.001 ? "visible" : "hidden";
  d.setAttribute("aria-hidden", drawerP > 0.5 ? "false" : "true");
  if (document.body && document.body.classList)
    document.body.classList.toggle("drawer-open", drawerP > 0.5);
}
function openDrawer() {
  markMoreHintSeen();
  const hint = document.querySelector(".more-hint-bubble");
  if (hint) hint.remove();
  refreshDrawer();
  drawerOpen = true;
  setDrawer(1, true);
}
function closeDrawer() {
  drawerOpen = false;
  setDrawer(0, true);
}
function renderMore() { openDrawer(); }
function renderReviewList() {
  const due = dueItems();
  const kindName = { wrong: "错题再测", weak: "还没记住的词", ledger: "间隔复习" };
  /* Rows say 今天先测, so they must be the actual capped queue
     (wrong > weak > ledger, oldest first), not storage order: after a
     missed stretch the first 15 stored can be newer items the queue
     defers, and the list showed their dates as today's round. */
  const rows = L.buildReviewQueue(due).queue.map(it =>
    `<div class="rec-row"><span class="rec-main"><b>${inlineIcon("lock")}</b><small>${kindName[it.kind] || "复习"} · 今天先测，测完再看答案</small></span><span class="rec-meta">${esc(it.nextDate || "")}</span></div>`).join("");
  $app.innerHTML = `<div class="four-v3 mine-v3 pass156 more-page">${backHeader("今日复习清单")}
    ${due.length ? `<p class="more-lede">今天到期 ${due.length} 项${due.length > 15 ? "，这一轮先测 15 项，剩下的顺延，不会丢" : ""}。答案先锁着，闭卷测完再看。</p>
    <div class="menu-list more-due-list">${rows}</div>
    <button class="big-start primary more-cta" data-act="start">开始复习</button>`
    : `<p class="more-lede">今天没有到期要测的。学新课，或者去随机抽词自测巩固一下。</p>
    <button class="big-start primary more-cta" data-act="nav" data-view="spotcheck">随机抽词自测</button>`}
    </div>`;
  bind();
}
/* Spot-check session lives outside S: it is a quick self-test, not
   lesson progress. Misses are written into S.weak so they come back
   in tomorrow's review queue for real. */
let spot = null;
function spotPool() {
  const due = dueMaskTerms();
  const seen = new Set();
  /* Exact-term exclusion missed a due Chinese answer (学生): the
     spot-check could ask student with 学生 as the correct option,
     and the word widget would flip to it. Check term + meaning. */
  return learnedLedgerItems().filter(x => x.kind === "vocab" && x.term && x.meaning &&
    !due.some(t => L.containsTerm(x.term, t) ||
      L.containsTerm(x.meaning, t)) &&
    !seen.has(x.term) && seen.add(x.term));
}
function spotNext() {
  const pool = spotPool();
  if (pool.length < 4) { spot = { empty: true }; return; }
  if (!spot || spot.empty || spot.done) spot = { n: 0, right: 0, done: false };
  const w = pool[Math.floor(Math.random() * pool.length)];
  const seenM = new Set([w.meaning]);
  const others = L.shuffle(pool.filter(x => x.term !== w.term &&
    !L.meaningOverlap(x.meaning, w.meaning) &&
    !seenM.has(x.meaning) && seenM.add(x.meaning))).slice(0, 3);
  spot.cur = w; spot.opts = L.shuffle([w.meaning, ...others.map(x => x.meaning)]);
  spot.picked = null;
}
function renderSpotcheck() {
  /* Only start a round when there is none: resetting on spot.done
     wiped the finished score before the result page could render. */
  if (!spot) spotNext();
  let inner;
  if (spot.empty) {
    inner = `<p class="more-lede">学过的词还太少，抽不出题。先去学一课，学过的词多了这里就能自测了。</p>
      <button class="big-start primary more-cta" data-act="nav" data-view="home">去学习</button>`;
  } else if (spot.done) {
    inner = `<section class="vocab-card"><div class="vocab-kicker">自测结果</div>
      <div class="vocab-prompt">${spot.right} / ${spot.n} 对</div>
      <p class="vocab-hint">${spot.right === spot.n ? "全对，记得很牢。" : "没选对的已经记进「还没记住的词」，明天会再测。"}</p></section>
      <button class="big-start primary more-cta" data-act="spot-restart">再来一轮</button>`;
  } else {
    const w = spot.cur;
    inner = `<div class="vocab-head"><span class="vocab-count">第 ${spot.n + 1} / 10 题</span><span class="vocab-phase">对了 ${spot.right} 题</span></div>
      <section class="vocab-card"><div class="vocab-term">${esc(w.term)}</div>
      ${S.hidePhonetic || !w.phonetic ? "" : `<div class="vocab-phonetic">${esc(w.phonetic)}</div>`}
      <button class="vocab-speak" data-act="speak" data-text="${esc(w.term)}">听发音</button></section>
      <h3 class="vocab-q">什么意思？</h3>
      <div class="vocab-opts">${spot.opts.map(o => {
        const cls = spot.picked == null ? "" : o === w.meaning ? " right" : o === spot.picked ? " wrong" : "";
        return `<button class="opt${cls}" data-act="spot-opt" data-val="${esc(o)}" ${spot.picked != null ? "disabled" : ""}>${esc(o)}</button>`;
      }).join("")}</div>
      ${spot.picked != null ? `<p class="more-lede">${spot.picked === w.meaning ? "对了。" : "不对，是「" + esc(w.meaning) + "」，已经帮你记下来明天再测。"}</p>
      <button class="big-start primary more-cta" data-act="spot-next">${spot.n + 1 >= 10 ? "看结果" : "下一题"}</button>` : ""}`;
  }
  $app.innerHTML = soundBanner() +
    `<div class="four-v3 mine-v3 pass156 more-page">${backHeader("随机抽词自测")}${inner}</div>`;
  bind();
}
function renderLegal(kind) {
  const pages = {
    "privacy-policy": ["隐私政策", `
      <p>「起步说」是零基础学英语、冲雅思的学习应用。打开就能学，不用注册。</p>
      <h3>数据存在哪里</h3>
      <p>学习进度、答题记录、错题、笔记、复习安排，以及你填写的昵称、头像、简介，
      都只存在你这台设备里，不上传。本应用没有广告追踪，也不会把你的记录卖给或分享给第三方做营销。</p>
      <h3>导出你的数据</h3>
      <p>在「记录」页的「备份进度」里，点「把进度存成备份文件」即可把全部学习数据导出成一个文件，
      保存在你自己手里，换设备时也能用它恢复。备份文件请自己保管好。</p>
      <h3>删除你的数据</h3>
      <p>在「我的 → 数据与隐私」里点「删除本机数据」，即可清掉这台设备上的全部学习记录，删了就找不回来了，
      建议先导出一份备份。</p>
      <h3>儿童与年龄提示</h3>
      <p>本应用不是专门面向儿童设计的。未成年人在监护人同意和陪同下使用。</p>
      <h3>免责</h3>
      <p>本应用是学习辅助工具，<b>不保证任何考试分数或结果</b>（包括雅思成绩），学习效果因人而异。</p>
      <h3>联系我们</h3>
      <p>隐私相关问题，请联系：${CONTACT_PLACEHOLDER}</p>
      <p class="muted small">本政策如有更新，会在应用内更新本页；继续使用即视为知悉更新后的内容。</p>`],
    "terms": ["用户协议", `
      <p>使用「起步说」即表示你同意本协议。不同意的话，请停止使用。</p>
      <h3>服务内容</h3>
      <p>本应用提供零基础英语课程、间隔复习、错题本和睡前听力等学习功能，课程内容会通过更新逐步增加。
      功能和内容可能调整、增减，我们会尽量不影响你已有的学习进度。</p>
      <h3>使用规则</h3>
      <p>请勿用本应用从事违法活动，勿恶意刷取、攻击或干扰服务。昵称、简介、头像请勿包含违法或侵权内容。</p>
      <h3>你的数据</h3>
      <p>学习数据只存在你的设备里，导出和删除方式见「隐私政策」。简单说：你可以在「记录」页导出备份，
      在「我的 → 数据与隐私」删除本机数据。换设备前请先导出备份，否则进度不会自己跟过去。</p>
      <h3>儿童与年龄提示</h3>
      <p>未成年人在监护人同意和陪同下使用本应用。</p>
      <h3>免责</h3>
      <p>本应用是学习辅助工具，<b>不保证雅思或其他考试的分数和结果</b>；发音示范、语音反馈等由设备和算法生成，
      可能不完全准确，请以正式考试要求和权威教材为准。因网络、设备等原因造成的中断，我们会尽力恢复，
      但不承担由此产生的间接损失；建议你定期在「记录」页导出备份。</p>
      <h3>协议变更与联系</h3>
      <p>本协议如有更新，会在应用内更新本页。问题请联系：${CONTACT_PLACEHOLDER}</p>`],
    "about": ["关于「起步说」", `
      <p>「起步说」陪零基础学习者一天一课、一步步学英语，慢慢冲雅思 7.0：
      引导式九步学习、间隔复习、错题本、睡前听力，资料全在应用内，可离线学。打开就能学，不用注册。</p>
      <p>课程按 <b>A1 → A2 → B1 → B2 → C1</b> 规划、按顺序排队解锁；
      在「课程」页可以浏览全部级别、单元和课的目录，点课先看概览。漏学一天没关系，
      未完成的课只往后排，学过的不会删。</p>
      <p><b>版本</b>：${esc(SHELL_VERSION)}</p>
      <h3>你的数据</h3>
      <p>进度、错题、笔记和本机资料都只存在这台设备里，不上传。导出备份在「记录」页；
      删除本机数据在「我的 → 数据与隐私」。换手机前记得先导出备份。</p>
      <h3>联系我们</h3>
      <p>${CONTACT_PLACEHOLDER}</p>
      <h3>免责</h3>
      <p>本应用是学习辅助工具，<b>不保证雅思分数或任何考试结果</b>。未成年人在监护人同意和陪同下使用。</p>
      <div class="row"><button data-act="nav" data-view="privacy-policy">隐私政策</button>
      <button data-act="nav" data-view="terms">用户协议</button></div>`],
  };
  const [title, body] = pages[kind] || pages.about;
  const chunks = body.split(/<h3>(.*?)<\/h3>/s);
  const intro = chunks[0].trim();
  let sections = "";
  for (let i = 1; i + 1 < chunks.length; i += 2) {
    sections += `<section class="legal-sec"><h2>${chunks[i]}</h2>` +
      `<div class="legal-card">${chunks[i + 1].trim()}</div></section>`;
  }
  $app.innerHTML = `<div class="legal-v2">` + backHeader("") +
    `<section class="sub-head"><div class="sub-head-row"><span class="sub-tile">${uiIcon(kind === "about" ? "info" : "doc")}</span><h1 class="page-title">${esc(title)}</h1></div>` +
    `<div class="legal-lede">${intro}</div></section>` + sections + `</div>`;
  bind();
}
function renderAccount() {
  /* Login interface deleted (boss 2026-12-24): no form, no route. */
  view = { name: "mine" }; renderMine();
}
function privacyCard() {
  return `<h2 class="group-title">学习记录</h2>
    <section class="group-card privacy-group">
      <div class="privacy-row privacy-row-tall"><span>只存在这台手机里<small>进度、答题、错题、笔记和本机资料都不上传。没有广告追踪，也不会把记录分享给任何人。</small></span></div>
      <div class="privacy-row"><span>进度备份</span><small>在「记录」页导出和恢复，换手机前先存一份</small></div>
    </section>
    <h2 class="group-title">删除数据</h2>
    <section class="group-card privacy-group">
      <button class="privacy-action privacy-danger" data-act="delete-local" ${deleteBusy ? "disabled" : ""}>${deleteBusy === "delete-local" ? "正在删除…" : "删除本机数据"}</button>
    </section>
    <p class="privacy-foot">删除本机数据会删掉这台手机上的学习记录，删了就找不回来了，建议先在「记录」页存一份备份。</p>`;
}
function renderProfile() {
  const pr = profile(), st = statsSummary();
  $app.innerHTML = backHeader("") + `<div class="profile-v3">
    ${authMsg ? `<div class="feedback">${esc(authMsg)}</div>` : ""}
    <section class="profile-id">
      <div class="sub-head-row"><span class="sub-tile">${bareIcon("people",18)}</span><h1 class="page-title">本机资料</h1></div>
      <div class="profile-head"><label class="avatar-pick" for="avatar-input"
        aria-label="点头像换照片">${avatarHtml(84)}<span class="avatar-hint">点头像换照片</span></label><div class="profile-id-text">
        <b>${esc(pr.nickname || "本机学习者")}</b>
        <p>${esc(pr.bio || "还没有简介。")}</p>
        <p class="profile-id-meta">头像、昵称只存在这台手机里</p>
      </div></div>
      <div class="profile-stats">
        <div><b>${st.days}</b><span>累计学习天数</span></div>
        <div><b>${st.ledger}</b><span>学过的内容</span></div>
        <div><b>${st.conquered}</b><span>已经记住的难词</span></div>
      </div>
    </section>
    <h2 class="group-title">编辑本机资料</h2>
    <section class="profile-edit">
      <label class="field"><span>昵称</span><input type="text" id="profile-nickname" maxlength="30" enterkeyhint="next" value="${esc(pr.nickname)}" placeholder="给自己起个昵称"></label>
      <label class="field"><span>简介</span><input type="text" id="profile-bio" maxlength="120" enterkeyhint="done" value="${esc(pr.bio)}" placeholder="一句话介绍自己"></label>
      <label class="btn-like profile-row" for="avatar-input"><span>换一张头像照片</span><span class="menu-arrow">›</span></label>
      ${pr.avatar ? `<button class="profile-row profile-remove" data-act="avatar-remove"><span>移除头像</span></button>` : ""}
      <input type="file" id="avatar-input" class="visually-hidden-input" accept="image/*">
    </section>
    <button class="big-start primary profile-save" data-act="profile-save">保存本机资料</button>
    <div class="menu-list profile-privacy">
      <button class="menu-item" data-act="nav" data-view="privacy">${uiIcon("lock")}<span>数据与隐私</span><span class="menu-value">仅本机</span><span class="menu-arrow">›</span></button>
    </div></div>`;
  bind();
  const fi = document.getElementById("avatar-input");
  fi.addEventListener("change", () => {
    const f = fi.files && fi.files[0]; fi.value = "";
    if (f) processAvatar(f);
  });
}
/* Friends/cloud code below is retained dormant: no entry, never triggered. */
let friendsState = { loadedFor: "", loading: false, error: "", rows: [],
  profiles: {}, profileTried: {}, searchTerm: "", searchResults: null,
  searching: false, searchMsg: "", busyId: "", fetchedAt: 0 };
let friendCodeEnsuring = false, friendCodeTriedAt = 0;
function ensureFriendCode() {
  const me = account.currentUser();
  if (!me || profile().friendCode || friendCodeEnsuring) return;
  if (Date.now() - friendCodeTriedAt < 60000) return;
  friendCodeEnsuring = true; friendCodeTriedAt = Date.now();
  account.ensureFriendCode(profile(), statsSummary()).then(code => {
    if (code && account.currentUser() && account.currentUser().id === me.id) {
      profile().friendCode = code; save();
      if (["friends", "profile", "mine"].includes(view.name)) render();
    }
  }).catch(() => { /* offline / migration pending: retry later, no fake code */ })
    .finally(() => { friendCodeEnsuring = false; });
}
function friendOtherId(row, me) {
  return row.requester === me ? row.addressee : row.requester;
}
function friendRelation(userId) {
  const me = account.currentUser();
  if (!me) return null;
  return friendsState.rows.find(r =>
    friendOtherId(r, me.id) === userId) || null;
}
function pendingIncomingCount() {
  const me = account.currentUser();
  if (!me || friendsState.loadedFor !== me.id) return 0;
  return friendsState.rows.filter(r =>
    r.status === "pending" && r.addressee === me.id).length;
}
function acceptedFriendCount() {
  const me = account.currentUser();
  if (!me || friendsState.loadedFor !== me.id) return null;
  return friendsState.rows.filter(r => r.status === "accepted").length;
}
async function loadFriends(force) {
  const me = account.currentUser();
  if (!me) { friendsState.loadedFor = ""; friendsState.rows = []; return; }
  if (friendsState.loading) return;
  if (!force && friendsState.loadedFor === me.id &&
      Date.now() - friendsState.fetchedAt < 60000) return;
  /* A failed load must cool down too: the finally below re-renders
     mine/friends/profile, whose render calls loadFriends again, and
     with no timestamp recorded on error that looped forever
     (render -> load -> fail -> render), freezing the page and
     hammering the backend whenever the request failed fast. */
  if (!force && friendsState.retryFor === me.id &&
      Date.now() < (friendsState.retryAfter || 0)) return;
  friendsState.loading = true;
  try {
    const rows = await account.listFriendships();
    const ids = [...new Set(rows.map(r => friendOtherId(r, me.id)))];
    const profs = await account.profilesByIds(ids);
    if (!account.currentUser() || account.currentUser().id !== me.id) return;
    friendsState.rows = rows;
    for (const p of profs) friendsState.profiles[p.user_id] = p;
    friendsState.loadedFor = me.id;
    friendsState.fetchedAt = Date.now();
    friendsState.error = "";
    friendsState.retryFor = ""; friendsState.retryAfter = 0;
  } catch (e) {
    friendsState.error = "好友数据没加载出来：" + e.message;
    friendsState.retryFor = me.id;
    friendsState.retryAfter = Date.now() + 60000;
  } finally {
    friendsState.loading = false;
    if (["friends", "friend-profile", "mine", "profile"].includes(view.name))
      render();
  }
}
function renderFriends() { view = { name: "mine" }; renderMine(); }
function renderFriendProfile() { view = { name: "mine" }; renderMine(); }
async function friendAction(kind, b) {
  if (!account.currentUser()) { navigate({ name: "mine" }, { tab: true }); return; }
  if (friendsState.busyId) return;
  const id = b.dataset.id, uid = b.dataset.uid || id;
  friendsState.busyId = uid;
  if (b) b.disabled = true;
  try {
    if (kind === "add") {
      if (b.dataset.code) await account.sendFriendRequestByCode(b.dataset.code);
      else await account.sendFriendRequest(id);
      authMsg = "好友申请已发出，等对方同意。";
    } else if (kind === "accept") {
      await account.acceptFriendRequest(id);
      authMsg = "已同意，你们现在是好友了。";
    } else if (kind === "delete") {
      const what = b.dataset.kind;
      if (what === "remove" && !confirm("确定删除这个好友吗？删了以后对方就看不到你的主页摘要了。")) {
        friendsState.busyId = ""; render(); return;
      }
      await account.deleteFriendship(id);
      authMsg = what === "remove" ? "好友已删除。"
        : what === "withdraw" ? "申请已撤回。" : "已拒绝这条申请。";
    }
    await loadFriends(true);
  } catch (e) {
    authMsg = "没成功：" + e.message;
    await loadFriends(true);
  } finally {
    friendsState.busyId = "";
    render();
  }
}
/* Typed-but-unsaved nickname/bio must survive the re-render that changing
   or removing the avatar triggers; read them back before rendering. */
function captureProfileInputs() {
  const nick = document.getElementById("profile-nickname");
  const bio = document.getElementById("profile-bio");
  /* No slice here: normalizeProfile truncates by character on the next
     profile() call; slicing by code unit could split an emoji. */
  if (nick) profile().nickname = nick.value.trim();
  if (bio) profile().bio = bio.value.trim();
}
/* Crop center square + compress to 256px JPEG on-device; the small data URL
   is stored in the profiles table (no Storage bucket needed).
   Decoding is async: removing the avatar, picking another photo, or
   replacing state (import/delete/other-window adopt) or switching account
   before the decode lands must not let the stale photo resurrect a removed
   avatar, overwrite the newer pick, or land on the wrong profile. */
let avatarSeq = 0;
function processAvatar(file) {
  const seq = ++avatarSeq;
  const stateAtPick = S;
  const userAtPick = account.currentUser();
  const userIdAtPick = userAtPick ? userAtPick.id : "";
  const stale = () => {
    if (seq !== avatarSeq || S !== stateAtPick) return true;
    const u = account.currentUser();
    return (u ? u.id : "") !== userIdAtPick;
  };
  /* A real phone photo is a few MB; decoding a huge wrong file whole
     can freeze/OOM the tab (same guard as backup import). */
  if (file.size > 20 * 1024 * 1024) {
    captureProfileInputs();
    authMsg = "这张图片太大了，换一张小一点的试试。"; render();
    return;
  }
  const img = new Image();
  img.onload = () => {
    if (stale()) { URL.revokeObjectURL(img.src); return; }
    try {
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d");
      if (!ctx || !img.width || !img.height || !side)
        throw new Error("canvas unavailable");
      /* JPEG has no transparency: without a painted background a
         transparent PNG avatar composites onto black. */
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 256, 256);
      ctx.drawImage(img,
        (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
      captureProfileInputs();
      profile().avatar = canvas.toDataURL("image/jpeg", 0.82);
      URL.revokeObjectURL(img.src);
      save();
      /* Finished after the user left the profile page: keep the avatar,
         but do not yank them with a re-render of wherever they are now. */
      if (view.name === "profile") { authMsg = "头像已更新。"; render(); }
    } catch (e) {
      URL.revokeObjectURL(img.src);
      if (view.name === "profile") {
        captureProfileInputs();
        authMsg = "这张图片读不了，换一张试试。"; render();
      }
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(img.src);
    if (stale() || view.name !== "profile") return;
    captureProfileInputs();
    authMsg = "这张图片读不了，换一张试试。"; render();
  };
  img.src = URL.createObjectURL(file);
}
let syncTimer = null, syncing = false, syncQueued = false,
  syncQueuedMode = null, syncWaiters = [], stateGen = 0,
  queuedPullStamp = null, queuedSyncUserId = null;
function scheduleSync() {
  /* No-login local mode: cloud sync code retained, never triggered. */
  return;
}
async function pushAll() {
  const stampAtStart = S._meta && S._meta.updatedAt;
  const genAtStart = stateGen;
  const row = await account.pushState(S, stampAtStart);
  /* A backup imported while this upload was in flight replaced S and
     set syncHold + an "imported" conflict for the user to choose.
     This landing uploaded the pre-import copy; it must not clear that
     hold/conflict (the next auto-sync would silently upload the
     backup over the cloud) nor push the imported profile. */
  const replaced = stateGen !== genAtStart;
  /* Record the sync baseline as soon as the state upload lands. The
     profile row is a separate request; if it fails after the state
     succeeded and the baseline was not yet saved, the next sync would see
     cloud-moved + local-pending and invent a conflict over our own upload. */
  const meta = syncMeta();
  meta.lastSyncAt = new Date().toISOString();
  meta.lastSyncedCloudUpdatedAt = row ? row.updated_at : stampAtStart;
  /* Edits made while the upload was in flight are not in the snapshot just
     sent: keep them pending (and queue a follow-up) instead of marking
     everything synced and stranding them on this device. */
  if (!replaced) {
    delete meta.cloudDeleted; /* an explicit upload re-enables cloud sync */
    /* A landed upload also ends a local-deletion hold: the fresh local
       progress just became the cloud copy, so keeping localDeleted would
       block every later cloud-side change from downloading (other device
       learns + uploads -> decided download, refused as local-deleted). */
    delete meta.localDeleted;
    delete meta.syncHold; delete meta.foreignLocal;
  }
  meta.pending = replaced ||
    !!(S._meta && S._meta.updatedAt !== stampAtStart);
  if (meta.pending) syncQueued = true;
  meta.userId = account.currentUser() ? account.currentUser().id : meta.userId;
  setSyncMeta(meta);
  if (replaced) return; /* imported profile waits for the user's choice */
  try {
    await account.pushProfile(profile(), statsSummary());
  } catch (e) {
    /* Keep pending so the profile (including a visibility change back to
       private) retries on the next sync instead of silently staying stale
       in the cloud while the state sync reports success. */
    const m2 = syncMeta(); m2.pending = true; setSyncMeta(m2);
    syncQueued = true;
    throw e;
  }
  syncConflict = null;
}
async function pullAll() {
  const stampAtStart = S._meta && S._meta.updatedAt;
  const row = await account.pullState();
  /* No catch here: a profile row that does not exist yet resolves to
     null, so a rejection is a real failure (timeout/5xx). Swallowing it
     applied the cloud state, cleared pending and left the local profile
     (nickname/avatar, and public-vs-private) diverged from the cloud
     with nothing queued to retry it — the next upload could even push
     a stale "public" back over a private setting made on another
     device. Fail before applying anything; runSync keeps pending and
     the next sync retries both halves together. */
  const pr = await account.pullProfile();
  /* Applying the cloud copy over edits made while it was downloading
     would silently discard them; pause and let the next sync decide
     (upload or ask) with both versions intact. */
  if ((S._meta && S._meta.updatedAt) !== stampAtStart)
    throw new Error("同步期间本机有新改动，已暂停覆盖");
  /* "用云端进度" with an empty cloud used to report success while
     keeping the local copy — and clearing the hold, so the next
     auto-sync uploaded that local copy anyway. With a hold on, an
     empty cloud is not a choice the user can pick; say so and keep
     everything untouched. A profile-only cloud still restores the
     profile when no hold is on. */
  const meta0 = syncMeta();
  if (!(row && row.state)) {
    if (meta0.syncHold || meta0.foreignLocal)
      throw new Error("云端还没有进度，本机进度先原样保留。想把本机进度存到这个账号，点「用本机进度」；不想留，去隐私设置删本机数据。");
    if (!pr) throw new Error("云端还没有进度可恢复，本机进度没有动。");
  }
  if (row && row.state) {
    S = Sync.sanitizeState(row.state, freshState()) || S;
    migratePhonemeQueue();
    S.profile = Sync.normalizeProfile(S.profile);
    S._meta = { updatedAt: row.updated_at };
    save(false);
  }
  if (pr) {
    S.profile = Sync.normalizeProfile({ nickname: pr.nickname, bio: pr.bio,
      avatar: pr.avatar_data, visibility: pr.visibility,
      friendCode: pr.friend_code });
    save(false);
  }
  const meta = syncMeta();
  meta.lastSyncAt = new Date().toISOString();
  meta.lastSyncedCloudUpdatedAt = row ? row.updated_at : meta.lastSyncedCloudUpdatedAt;
  meta.pending = row && row.state ? false : meta.pending;
  if (row && row.state) {
    delete meta.localDeleted; delete meta.cloudDeleted;
    delete meta.syncHold; delete meta.foreignLocal;
  }
  meta.userId = account.currentUser() ? account.currentUser().id : meta.userId;
  setSyncMeta(meta);
  syncConflict = null;
}
/* Deletion runs through the sync queue (modes delete-cloud /
   delete-local), never concurrently with a sync: an in-flight upload
   landing after a cloud deletion re-created the deleted rows and
   pushAll cleared the cloudDeleted hold, silently undoing the
   deletion; landing after a local deletion it cleared localDeleted,
   so the next sync downloaded the cloud copy straight back. Queued
   behind the sync, the deletion is the last word; a later explicit
   上传/恢复 tap still replaces a queued deletion (latest choice wins). */
async function deleteCloudNow() {
  const genAtStart = stateGen;
  try { await account.deleteCloudState();
    /* Backup imported mid-deletion: its hold/conflict are the later
       choice and survive; cloudDeleted still blocks auto-upload. */
    const replaced = stateGen !== genAtStart;
    const meta = syncMeta(); delete meta.lastSyncedCloudUpdatedAt;
    /* Without this flag the next auto-sync saw an empty cloud +
       local progress and re-uploaded everything, undoing the
       deletion. Only explicit 上传本机进度 clears it. */
    meta.cloudDeleted = true; meta.pending = replaced;
    if (!replaced) { delete meta.syncHold; delete meta.foreignLocal; }
    meta.userId = account.currentUser() ? account.currentUser().id : meta.userId;
    setSyncMeta(meta); if (!replaced) syncConflict = null;
    authMsg = "云端数据已删除，不会自动重新上传。这台手机上的记录还在；想恢复云端同步，点账号页的「上传本机进度」。";
  } catch (e) {
    if (e && e.partial) {
      /* Half deleted: hold auto-sync off exactly like a full
         deletion, or it re-uploads the deleted half. */
      const meta = syncMeta(); delete meta.lastSyncedCloudUpdatedAt;
      meta.cloudDeleted = true;
      meta.pending = stateGen !== genAtStart;
      if (stateGen === genAtStart) {
        delete meta.syncHold; delete meta.foreignLocal; syncConflict = null;
      }
      meta.userId = account.currentUser() ? account.currentUser().id : meta.userId;
      setSyncMeta(meta);
      authMsg = "删除了一半：" + e.message + "。不会自动重新上传，联网后再点一次删除就能删干净。";
    } else authMsg = "删除没成功：" + e.message;
  }
  syncStatus = authMsg;
}
function deleteLocalNow() {
  /* The deletion may have queued behind a slow sync while the tab bar
     stayed usable: learning done after the tap (or a cloud copy the
     in-flight sync just downloaded) must not be wiped by a decision
     made before it existed — same pause pullAll gives edits made
     while downloading. Ask for a fresh tap instead. */
  if (deleteLocalStamp !== null &&
      ((S._meta && S._meta.updatedAt) || "") !== deleteLocalStamp) {
    deleteLocalStamp = null; deleteLocalAborted = true;
    authMsg = "删除已暂停：等待删除时这台手机上又有了新学习记录，为免把刚学的一起删掉，这次没有删。想删的话回「数据与隐私」再点一次。";
    syncStatus = authMsg;
    return false;
  }
  deleteLocalStamp = null; deleteLocalAborted = false;
  S = freshState();
  /* Stamp the deletion itself: freshState's null updatedAt read as
     older than every other window's progress, so adoptExternalState
     refused the emptied copy and that window's next save resurrected
     everything just deleted. A deletion is the newest local edit. */
  S._meta = { updatedAt: new Date().toISOString() };
  /* localDeleted stops the next auto-sync (boot/online) from
     downloading the cloud copy straight back onto this phone;
     only explicit 从云端恢复 clears it. Saved email/guide state
     are local data too and go with it. */
  const user = account.currentUser();
  if (user) setSyncMeta({ localDeleted: true, userId: user.id });
  else lsRemove(LS_SYNC);
  /* The stale login session is local data too: with the login UI
     deleted there is no logout entry, so 删除本机数据 is the only
     way to purge the old refresh token from this phone. */
  if (account.clearLocalSession) account.clearLocalSession();
  [LS_GUEST, "ielts7-auth-email", "ielts7-session-v1",
   "ielts7-update-dismissed"].forEach(lsRemove);
  syncConflict = null; syncStatus = "";
  save(false);
  authMsg = "本机记录已删除。";
  return true;
}
function syncNow(mode, pullStamp, expectedUserId) {
  if (!account.configured || !account.currentUser())
    return Promise.resolve(false);
  if (syncing) {
    /* An explicit 上传/恢复 tapped during an auto-sync must keep its
       mode and actually run afterwards: queueing it as a plain auto
       follow-up downgraded 从云端恢复 into a merge decision that could
       upload over the cloud, and the follow-up was dropped entirely
       when the auto-sync ended in a conflict — the user's explicit
       choice silently never happened. Explicit mode wins over a
       queued auto; the latest explicit tap wins. Callers awaiting
       syncNow wait for the queued run, not just the current one. */
    syncQueued = true;
    if (mode !== "auto" || !syncQueuedMode) syncQueuedMode = mode;
    /* A queued 从云端恢复 must remember the state it was tapped on:
       pullAll only guards edits made while downloading, so learning
       done while the restore waited behind a slow sync used to be
       silently overwritten when it landed (same pause as queued
       删除本机数据). The latest explicit tap re-stamps / clears it. */
    if (mode === "pull")
      queuedPullStamp = (S._meta && S._meta.updatedAt) || "";
    else if (mode !== "auto") queuedPullStamp = null;
    /* An explicit 上传/恢复/删除 tapped for one account must never land
       on another: the tab bar stays usable while it queues behind a slow
       sync, so the user can log out and into a different account
       meanwhile — the landing deletion then deleted the NEW account's
       cloud data (queued 上传 likewise pushed the old account's local
       progress into it). Remember whose tap it was; auto-sync is not
       bound (it merges whoever is signed in when it runs). */
    if (mode !== "auto") {
      const u = account.currentUser();
      queuedSyncUserId = u ? u.id : "";
    }
    return new Promise((resolve, reject) =>
      syncWaiters.push({ resolve, reject, mode }));
  }
  return runSync(mode, pullStamp, expectedUserId);
}
async function runSync(mode, pullStamp, expectedUserId) {
  lastRunSyncMode = mode;
  if (typeof navigator !== "undefined" && navigator.onLine === false &&
      mode !== "delete-local") {
    if (mode === "delete-cloud") {
      /* Offline cloud deletion cannot happen; say so instead of
         queueing a pending sync that would upload what the user
         just asked to delete. Local deletion needs no network. */
      authMsg = "删除没成功：现在离线，云端数据还没删。联网后再点一次删除。";
      syncStatus = authMsg; return false;
    }
    const meta = syncMeta(); meta.pending = true; setSyncMeta(meta);
    syncStatus = "离线中，改动已排队，联网后自动同步。"; return false;
  }
  if (mode !== "auto" && expectedUserId != null &&
      ((account.currentUser() && account.currentUser().id) || "") !==
        expectedUserId) {
    syncStatus = "已暂停：等待时登录账号变了，为免把刚才的操作用到新账号上，这次没有执行。想继续的话回账号页再点一次。";
    authMsg = syncStatus;
    return false;
  }
  if (mode === "pull" && pullStamp != null &&
      ((S._meta && S._meta.updatedAt) || "") !== pullStamp) {
    syncStatus = "恢复已暂停：等待恢复时这台手机上又有了新记录，为免把新记录覆盖掉，这次没有恢复。想恢复的话回账号页再点一次「从云端恢复」。";
    return false;
  }
  syncing = true;
  const genAtStart = stateGen;
  let completed = false;
  try {
    if (mode === "push") { await pushAll(); syncStatus = "本机进度已上传到你的账号。"; }
    else if (mode === "pull") { await pullAll(); syncStatus = "已从云端恢复进度。"; }
    else if (mode === "delete-cloud") { await deleteCloudNow(); }
    else if (mode === "delete-local") { deleteLocalNow(); }
    else {
      const row = await account.pullState();
      let meta = syncMeta();
      const uid = account.currentUser() && account.currentUser().id;
      if (meta.userId && uid && meta.userId !== uid) {
        if (Sync.hasProgress(S)) {
          /* Local progress belongs to the previous account: hold it
             (foreignLocal) instead of resetting the bookkeeping and
             auto-uploading it into this account. meta.userId stays the
             old account so logging back into it clears the hold. */
          meta.foreignLocal = true; meta.pending = true; setSyncMeta(meta);
        } else {
          /* No local progress to protect: the old account's deletion
             flags/baseline must not steer this account's merge. */
          meta = { pending: true }; setSyncMeta(meta);
        }
      } else if (meta.foreignLocal && uid && meta.userId === uid) {
        delete meta.foreignLocal; setSyncMeta(meta);
      }
      const decision = Sync.decideSync({
        localUpdatedAt: S._meta && S._meta.updatedAt,
        cloudUpdatedAt: row && row.updated_at,
        lastSyncedCloudUpdatedAt: meta.lastSyncedCloudUpdatedAt,
        localHasProgress: Sync.hasProgress(S),
        cloudHasState: !!(row && row.state && Sync.hasProgress(row.state)),
        localPending: !!meta.pending,
        cloudDeleted: !!meta.cloudDeleted,
        localDeleted: !!meta.localDeleted,
        foreignLocal: !!meta.foreignLocal,
        syncHold: !!meta.syncHold,
        /* Compare after sanitizing the cloud copy the same way a download
           would, so identical progress is not mistaken for a conflict. */
        sameState: !!(row && row.state &&
          Sync.sameState(S, Sync.sanitizeState(row.state, freshState()) || row.state))
      });
      if (decision.action === "upload") { await pushAll(); syncStatus = "已同步到云端。"; }
      else if (decision.action === "download") { await pullAll(); syncStatus = "已同步云端进度到本机。"; }
      else if (decision.action === "conflict") {
        syncConflict = decision;
        syncStatus = decision.reason === "account-switch"
          ? "这台手机上的进度是上一个账号留下的，已暂停自动同步，不会传到当前账号。请在账号页选择保留哪一份。"
          : decision.reason === "sync-hold"
          ? "本机和云端进度还没选保留哪一份，已暂停自动同步，不会悄悄覆盖。请在账号页选择。"
          : "本机和云端都有新进度，请在账号页选择保留哪一份。";
      } else {
        const m2 = syncMeta(); m2.pending = false;
        m2.lastSyncAt = new Date().toISOString();
        /* No baseline while a deletion hold is on: recording the cloud
           timestamp would let later fresh local progress silently upload
           over the cloud copy instead of asking the user to choose. */
        if (row && decision.reason === "in-sync") {
          m2.lastSyncedCloudUpdatedAt = row.updated_at;
          /* Identical copies: nothing to protect, the holds are moot —
             deletion holds included, or a stale one blocks the next
             genuine upload/download after sync already re-established. */
          delete m2.syncHold; delete m2.foreignLocal;
          delete m2.cloudDeleted; delete m2.localDeleted;
          syncConflict = null;
        }
        if (uid) m2.userId = uid;
        setSyncMeta(m2);
        syncStatus = decision.reason === "cloud-deleted"
          ? "云端数据已按你的要求删除，不会自动重新上传。想恢复云端同步，点「上传本机进度」。"
          : decision.reason === "local-deleted"
          ? "本机数据已删除，不会自动从云端拉回来。想恢复，点「从云端恢复」。"
          : "已是最新，无需同步。";
      }
    }
    completed = true;
    if (stateGen !== genAtStart && syncConflict &&
        syncConflict.reason === "imported")
      syncStatus = "刚导入了本机备份，云端还有一份进度，请在「我的」里选保留哪一份，不会悄悄覆盖。";
  } catch (e) {
    const meta = syncMeta(); meta.pending = true; setSyncMeta(meta);
    syncStatus = stateGen !== genAtStart && syncConflict &&
        syncConflict.reason === "imported"
      ? "刚导入了本机备份，云端还有一份进度，请在「我的」里选保留哪一份，不会悄悄覆盖。"
      : "同步没成功（" + e.message + "），改动保留在本机，联网后会自动重试。";
    if (mode !== "auto") throw e;
  } finally {
    syncing = false;
    /* A sync requested (or edits made) while this one ran used to be
       dropped on the floor; run one follow-up instead. A queued auto
       follow-up is skipped after a conflict (waiting on the user) or
       a failure (would spin offline), but a queued explicit 上传/恢复
       is the user's own choice — it runs even after a conflict (that
       is how the conflict gets resolved) or a failure (and reports
       its own result to whoever tapped it). */
    if (syncQueued) {
      const qMode = syncQueuedMode || "auto";
      const waiters = syncWaiters;
      const qPullStamp = qMode === "pull" ? queuedPullStamp : null;
      const qUserId = qMode !== "auto" ? queuedSyncUserId : null;
      syncQueued = false; syncQueuedMode = null; syncWaiters = [];
      queuedPullStamp = null; queuedSyncUserId = null;
      /* A waiter whose queued tap was replaced by a later explicit tap
         (用云端进度 then 删除云端数据) must not resolve with the
         replacing run's result: its handler claimed "已用云端进度覆盖
         本机" over the deletion message — the opposite of what ran.
         Superseded waiters resolve false (handlers then show the real
         syncStatus); auto waiters just wanted a sync to happen. */
      const ranFor = w => w.mode === "auto" || w.mode === qMode;
      if (qMode !== "auto") {
        syncNow(qMode, qPullStamp, qUserId).then(
          ok => waiters.forEach(w => w.resolve(ok && ranFor(w))),
          e => waiters.forEach(w =>
            ranFor(w) ? w.reject(e) : w.resolve(false)));
      } else {
        if (completed && !syncConflict) scheduleSync();
        waiters.forEach(w =>
          w.resolve(completed && !syncConflict && ranFor(w)));
      }
    }
  }
  return completed;
}


/* ---------- 图库 (boss 2026-12-21): photos live ONLY on this device
   (IndexedDB, compressed JPEG), never uploaded by default. Object
   recognition runs on-device with a free model (Transformers.js +
   DETR, ~40MB) downloaded lazily on first use with explicit consent;
   manual tap-to-label is the honest fallback when recognition misses.
   Labels can join the weak-word review queue (S.weak). ---------- */
const GALLERY_DICT_ROWS = [
["person","人","/ˈpɜːsn/","A person is standing by the door."],
["bicycle","自行车","/ˈbaɪsɪkl/","I ride a bicycle to work."],
["car","汽车","/kɑː/","The car is parked outside."],
["motorcycle","摩托车","/ˈməʊtəsaɪkl/","He rides a motorcycle."],
["airplane","飞机","/ˈeəpleɪn/","The airplane is taking off."],
["bus","公交车","/bʌs/","We take the bus home."],
["train","火车","/treɪn/","The train arrives at nine."],
["truck","卡车","/trʌk/","A truck is carrying boxes."],
["boat","船","/bəʊt/","The boat is on the river."],
["traffic light","红绿灯","/ˈtræfɪk laɪt/","Stop at the traffic light."],
["fire hydrant","消防栓","/ˈfaɪə ˈhaɪdrənt/","Do not park by the fire hydrant."],
["stop sign","停车标志","/stɒp saɪn/","There is a stop sign ahead."],
["parking meter","停车计时器","/ˈpɑːkɪŋ ˈmiːtə/","Put coins in the parking meter."],
["bench","长椅","/bentʃ/","Sit on the bench and rest."],
["bird","鸟","/bɜːd/","A bird is singing in the tree."],
["cat","猫","/kæt/","The cat is sleeping."],
["dog","狗","/dɒɡ/","The dog is running fast."],
["horse","马","/hɔːs/","The horse is very tall."],
["sheep","羊","/ʃiːp/","The sheep are eating grass."],
["cow","奶牛","/kaʊ/","The cow gives us milk."],
["elephant","大象","/ˈelɪfənt/","An elephant is huge."],
["bear","熊","/beə/","The bear lives in the forest."],
["zebra","斑马","/ˈzebrə/","A zebra has black and white stripes."],
["giraffe","长颈鹿","/dʒəˈrɑːf/","The giraffe has a long neck."],
["backpack","双肩包","/ˈbækpæk/","My books are in the backpack."],
["umbrella","雨伞","/ʌmˈbrelə/","Take an umbrella, it may rain."],
["handbag","手提包","/ˈhændbæɡ/","Her keys are in the handbag."],
["tie","领带","/taɪ/","He is wearing a blue tie."],
["suitcase","行李箱","/ˈsuːtkeɪs/","Pack your suitcase tonight."],
["frisbee","飞盘","/ˈfrɪzbi/","Throw the frisbee to me."],
["skis","滑雪板","/skiːz/","These skis are new."],
["snowboard","单板滑雪板","/ˈsnəʊbɔːd/","She rides a snowboard well."],
["sports ball","球","/spɔːts bɔːl/","Kick the sports ball."],
["kite","风筝","/kaɪt/","The kite is high in the sky."],
["baseball bat","棒球棒","/ˈbeɪsbɔːl bæt/","Hold the baseball bat with both hands."],
["baseball glove","棒球手套","/ˈbeɪsbɔːl ɡlʌv/","Catch it with the baseball glove."],
["skateboard","滑板","/ˈskeɪtbɔːd/","He fell off the skateboard."],
["surfboard","冲浪板","/ˈsɜːfbɔːd/","The surfboard is on the beach."],
["tennis racket","网球拍","/ˈtenɪs ˈrækɪt/","This tennis racket is light."],
["bottle","瓶子","/ˈbɒtl/","Drink some water from the bottle."],
["wine glass","酒杯","/waɪn ɡlɑːs/","The wine glass is empty."],
["cup","杯子","/kʌp/","A cup of tea, please."],
["fork","叉子","/fɔːk/","Eat with a fork."],
["knife","刀","/naɪf/","Be careful with the knife."],
["spoon","勺子","/spuːn/","Use a spoon for soup."],
["bowl","碗","/bəʊl/","A bowl of rice, please."],
["banana","香蕉","/bəˈnɑːnə/","The banana is yellow."],
["apple","苹果","/ˈæpl/","An apple a day is good."],
["sandwich","三明治","/ˈsænwɪdʒ/","I made a sandwich for lunch."],
["orange","橙子","/ˈɒrɪndʒ/","The orange is sweet."],
["broccoli","西兰花","/ˈbrɒkəli/","Broccoli is good for you."],
["carrot","胡萝卜","/ˈkærət/","Rabbits love carrots."],
["hot dog","热狗","/hɒt dɒɡ/","He ate a hot dog."],
["pizza","披萨","/ˈpiːtsə/","We ordered a big pizza."],
["donut","甜甜圈","/ˈdəʊnʌt/","The donut is sweet."],
["cake","蛋糕","/keɪk/","Happy birthday, have some cake."],
["chair","椅子","/tʃeə/","Please take a chair."],
["couch","沙发","/kaʊtʃ/","Sit on the couch."],
["potted plant","盆栽","/ˈpɒtɪd plɑːnt/","Water the potted plant."],
["bed","床","/bed/","Go to bed early."],
["dining table","餐桌","/ˈdaɪnɪŋ ˈteɪbl/","Dinner is on the dining table."],
["toilet","马桶","/ˈtɔɪlət/","The toilet is upstairs."],
["tv","电视","/ˌtiː ˈviː/","Turn off the tv."],
["laptop","笔记本电脑","/ˈlæptɒp/","My laptop is on the desk."],
["mouse","鼠标","/maʊs/","Click with the mouse."],
["remote","遥控器","/rɪˈməʊt/","Where is the remote?"],
["keyboard","键盘","/ˈkiːbɔːd/","Type on the keyboard."],
["cell phone","手机","/sel fəʊn/","My cell phone is ringing."],
["microwave","微波炉","/ˈmaɪkrəweɪv/","Heat it in the microwave."],
["oven","烤箱","/ˈʌvn/","The bread is in the oven."],
["toaster","烤面包机","/ˈtəʊstə/","Put the bread in the toaster."],
["sink","水槽","/sɪŋk/","Wash your hands in the sink."],
["refrigerator","冰箱","/rɪˈfrɪdʒəreɪtə/","Milk is in the refrigerator."],
["book","书","/bʊk/","This book is interesting."],
["clock","时钟","/klɒk/","Look at the clock."],
["vase","花瓶","/vɑːz/","Flowers are in the vase."],
["scissors","剪刀","/ˈsɪzəz/","Cut the paper with scissors."],
["teddy bear","泰迪熊","/ˈtedi beə/","The child hugs a teddy bear."],
["hair drier","吹风机","/heə ˈdraɪə/","Dry your hair with a hair drier."],
["toothbrush","牙刷","/ˈtuːθbrʌʃ/","Brush with a toothbrush."]];
const GALLERY_DICT = {};
for (const [term, zh, ipa, ex] of GALLERY_DICT_ROWS)
  GALLERY_DICT[term] = { term, zh, ipa, ex };
let galleryCache = null;        /* null = not loaded yet */
let galleryMsg = "", galleryBusy = false;
let detectAsk = false;          /* showing the ~40MB download consent */
let detectRun = null;           /* {photoId, phase, pct, cancelled} */
let detectorPromise = null, detectorReady = false;
let galleryForm = { en: "", zh: "", x: null, y: null, editIdx: -1 };
let galleryDeleteArm = "";
function galleryDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("no-idb")); return; }
    const req = indexedDB.open("qibushuo-gallery", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("photos", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function galleryTx(mode, fn) {
  const db = await galleryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", mode);
    const store = tx.objectStore("photos");
    let out;
    try { out = fn(store); } catch (e) { reject(e); return; }
    tx.oncomplete = () => { db.close(); resolve(out && out._value); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    if (out && out.addEventListener) {
      out.addEventListener("success", () => { out._value = out.result; });
    }
  });
}
async function galleryLoad() {
  try {
    const all = await galleryTx("readonly", s => s.getAll());
    galleryCache = (all || []).sort((a, b) => b.createdAt - a.createdAt);
  } catch (e) {
    galleryCache = [];
    galleryMsg = "这台设备存不了图库（浏览器存储不可用），照片没法保存在本机。";
  }
  if (view.name === "gallery" || view.name === "photo") render();
}
function galleryPhoto(id) {
  return (galleryCache || []).find(p => p.id === id) || null;
}
async function gallerySavePhoto(photo) {
  await galleryTx("readwrite", s => s.put(photo));
  const i = (galleryCache || []).findIndex(p => p.id === photo.id);
  if (i >= 0) galleryCache[i] = photo; else (galleryCache = galleryCache || []).unshift(photo);
}
function galleryFmtBytes(n) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}
function galleryDateLabel(ts) {
  const d = new Date(ts), now = new Date();
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return "今天";
  if (sameDay(d, yest)) return "昨天";
  return d.getFullYear() === now.getFullYear()
    ? (d.getMonth() + 1) + "月" + d.getDate() + "日"
    : d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日";
}
function galleryAddInputs() {
  return `<div class="gallery-actions">
    <label class="gallery-add primary" for="gallery-camera">${uiIcon("camera")}<span>拍照</span></label>
    <label class="gallery-add" for="gallery-pick">${uiIcon("image")}<span>从相册选</span></label>
    <input type="file" id="gallery-camera" class="visually-hidden-input" accept="image/*" capture="environment">
    <input type="file" id="gallery-pick" class="visually-hidden-input" accept="image/*" multiple>
  </div>`;
}
function bindGalleryInputs() {
  for (const id of ["gallery-camera", "gallery-pick"]) {
    const fi = document.getElementById(id);
    if (!fi || fi.dataset.bound) continue;
    fi.dataset.bound = "1";
    fi.addEventListener("change", () => {
      const files = Array.from(fi.files || []); fi.value = "";
      if (files.length) galleryImport(files);
    });
  }
}
async function galleryImport(files) {
  if (galleryBusy) return;
  galleryBusy = true; galleryMsg = "正在把照片存到本机…"; render();
  let added = 0, failed = 0, firstId = null;
  for (const file of files.filter((_, i) => i < 30)) {
    try {
      const photo = await galleryCompress(file);
      await gallerySavePhoto(photo);
      added++; if (!firstId) firstId = photo.id;
    } catch (e) { failed++; }
  }
  galleryBusy = false;
  galleryMsg = added
    ? `已存 ${added} 张到本机图库（没上传服务器）${failed ? `，${failed} 张读不了已跳过` : ""}。点开照片就能识别翻译。`
    : "这些照片读不了，换一张试试（支持常见图片格式）。";
  render();
}
function galleryCompress(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || "")) { reject(new Error("not-image")); return; }
    if (file.size > 30 * 1024 * 1024) { reject(new Error("too-big")); return; }
    const img = new Image();
    img.onload = () => {
      try {
        const draw = (maxSide, q) => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          return { url: c.toDataURL("image/jpeg", q), w, h };
        };
        const full = draw(1280, 0.82), thumb = draw(420, 0.72);
        URL.revokeObjectURL(img.src);
        resolve({ id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
          createdAt: Date.now(), dataUrl: full.url, thumbUrl: thumb.url,
          w: full.w, h: full.h,
          bytes: Math.round(full.url.length * 3 / 4 + thumb.url.length * 3 / 4),
          labels: [] });
      } catch (e) { URL.revokeObjectURL(img.src); reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(img.src); reject(new Error("decode")); };
    img.src = URL.createObjectURL(file);
  });
}
function renderGallery() {
  if (galleryCache === null) {
    $app.innerHTML = backHeader("图库") +
      `<div class="gallery-empty">${uiIcon("image", 44)}<p>正在打开图库…</p></div>`;
    bind(); galleryLoad(); return;
  }
  const totalBytes = galleryCache.reduce((n, p) => n + (p.bytes || 0), 0);
  let html = backHeader("图库") +
    `<p class="gallery-sub">拍下身边的东西，点开照片识别物品、学英文。照片只存在这台手机里，不上传服务器。</p>` +
    galleryAddInputs() +
    (galleryMsg ? `<div class="feedback">${esc(galleryMsg)}</div>` : "");
  if (!galleryCache.length) {
    html += `<div class="gallery-empty">${uiIcon("image", 44)}
      <h2>图库还是空的</h2>
      <p>拍一张桌子、房间或街景，存进来。<br>点开照片，软件会在本机识别里面的物品，<br>给出英文、音标、中文和例句。</p></div>`;
  } else {
    let lastDay = "";
    for (const p of galleryCache) {
      const day = galleryDateLabel(p.createdAt);
      if (day !== lastDay) {
        if (lastDay) html += `</div>`;
        html += `<h2 class="gallery-day">${esc(day)}</h2><div class="gallery-grid">`;
        lastDay = day;
      }
      html += `<button class="gallery-cell" data-act="gallery-open" data-id="${esc(p.id)}"
        aria-label="打开照片${p.labels && p.labels.length ? `，已标 ${p.labels.length} 个词` : ""}">
        <img src="${p.thumbUrl}" alt="" loading="lazy">
        ${p.labels && p.labels.length ? `<span class="gallery-cell-badge">${p.labels.length} 词</span>` : ""}
      </button>`;
    }
    html += `</div><p class="gallery-storage">共 ${galleryCache.length} 张 · 占用本机约 ${galleryFmtBytes(totalBytes)}。删掉照片会同时删掉它上面的标签。</p>`;
  }
  $app.innerHTML = html; bind(); bindGalleryInputs();
}
function galleryLabelInfo(label) {
  const dict = GALLERY_DICT[String(label.term || "").toLowerCase()];
  return { term: label.term, zh: label.zh || (dict && dict.zh) || "",
    ipa: label.ipa || (dict && dict.ipa) || "",
    ex: label.ex || (dict && dict.ex) || "" };
}
function renderPhoto() {
  if (galleryCache === null) {
    $app.innerHTML = backHeader("照片翻译") +
      `<div class="gallery-empty">${uiIcon("image", 44)}<p>正在打开照片…</p></div>`;
    bind(); galleryLoad(); return;
  }
  const photo = galleryPhoto(view.id);
  if (!photo) {
    $app.innerHTML = backHeader("照片翻译") +
      `<div class="gallery-empty">${uiIcon("image", 44)}<h2>这张照片不在了</h2>
       <p>可能已经被删掉。回图库看看别的照片。</p></div>`;
    bind(); return;
  }
  const labels = photo.labels || [];
  const running = detectRun && detectRun.photoId === photo.id;
  const boxes = labels.map((lb, i) => {
    if (lb.box) return `<span class="gallery-box" style="left:${lb.box.x}%;top:${lb.box.y}%;width:${lb.box.w}%;height:${lb.box.h}%">
      <span class="gallery-box-tag">${esc(lb.term)}</span></span>`;
    if (lb.x != null) return `<span class="gallery-pin" style="left:${lb.x}%;top:${lb.y}%">
      <span class="gallery-box-tag">${esc(lb.term)}</span></span>`;
    return "";
  }).join("");
  const sceneTerms = [...new Set(labels.map(l => l.term))];
  /* Plural-only dict nouns take no article: "a skis / a scissors"
     would teach wrong grammar in the sentence meant as the model. */
  const GALLERY_NO_ARTICLE = new Set(["skis", "scissors"]);
  const scene = sceneTerms.length
    ? "In this photo, I can see " + sceneTerms.map(t =>
        GALLERY_NO_ARTICLE.has(t) ? t
          : (/^[aeiou]/i.test(t) ? "an " : "a ") + t).join(", ") + "."
    : "";
  let html = backHeader("照片翻译") +
    (galleryMsg ? `<div class="feedback">${esc(galleryMsg)}</div>` : "") +
    `<div class="gallery-stage" id="gallery-stage">
       <img src="${photo.dataUrl}" alt="照片">
       ${boxes}
       ${galleryForm.x != null && galleryForm.editIdx < 0
         ? `<span class="gallery-pin pending" style="left:${galleryForm.x}%;top:${galleryForm.y}%"></span>` : ""}
     </div>
     <p class="gallery-hint">点照片任意位置，可以自己给那个东西加英文标签。</p>`;
  if (running) {
    html += `<div class="card gallery-detect">
      <h3>${detectRun.phase === "download" ? "正在下载识别模型…" : "正在本机识别…"}</h3>
      <div class="gallery-progress"><i style="width:${detectRun.pct || 0}%"></i></div>
      <p class="muted">${detectRun.phase === "download"
        ? `已下载约 ${detectRun.pct || 0}%。模型约 40MB，只下这一次，之后一般可离线识别。照片不会上传。`
        : "识别在本机进行，照片不会上传。稍等几秒。"}</p>
      <div class="row"><button data-act="gallery-detect-cancel">取消等待</button></div></div>`;
  } else if (detectAsk) {
    html += `<div class="card gallery-detect">
      <h3>第一次识别，要先下载模型</h3>
      <p>识别在本机免费进行，不上传照片。第一次需要下载约 <b>40MB</b> 的识别模型（建议用 Wi-Fi），下好后一般可离线用。识别不准的地方，你可以点照片自己改标签。</p>
      <div class="row"><button class="btn-teal" data-act="gallery-detect-go">下载并识别</button>
      <button data-act="gallery-detect-no">先不识别，我自己加词</button></div></div>`;
  } else {
    html += `<div class="row"><button class="big-start primary" data-act="gallery-detect">
      ${labels.some(l => l.source === "ai") ? "重新识别这张照片" : "识别照片里的物品"}</button></div>`;
  }
  if (scene) {
    html += `<div class="card gallery-scene"><p class="gallery-kicker">这张照片可以这样说</p>
      <p class="gallery-scene-en">${esc(scene)}</p>
      <div class="row"><button data-act="gallery-speak" data-text="${esc(scene)}">${inlineIcon("volume")}听一遍</button></div></div>`;
  }
  if (labels.length) {
    html += `<h2 class="gallery-day">照片里的词 · ${labels.length}</h2><div class="menu-list gallery-labels">` +
      labels.map((lb, i) => {
        const info = galleryLabelInfo(lb);
        const weakRec = S.weak[info.term];
        /* A retired word ("记住了，不用再测", never due again) is NOT
           in review: showing 已在复习中 disabled meant a word the user
           wants to relearn from this photo could never come back. */
        const inWeak = !!(weakRec && weakRec.meaning &&
          weakRec.status !== "retired");
        const retiredWeak = !!(weakRec && weakRec.status === "retired");
        return `<div class="gallery-label">
          <div class="gallery-label-main">
            <p class="gallery-label-en">${esc(info.term)}
              ${info.ipa ? `<span class="gallery-label-ipa">${esc(info.ipa)}</span>` : ""}
              <span class="gallery-label-zh">${esc(info.zh)}</span></p>
            ${info.ex ? `<p class="gallery-label-ex">${esc(info.ex)}</p>` : ""}
            <p class="gallery-label-meta">${lb.source === "ai"
              ? `本机识别${lb.score ? ` · 把握约 ${Math.round(lb.score * 100)}%` : ""}，不准可以改`
              : "你自己加的"}</p>
          </div>
          <div class="gallery-label-btns">
            <button class="gallery-icon-btn" data-act="gallery-speak" data-text="${esc(info.term)}" aria-label="读 ${esc(info.term)}">${bareIcon("volume", 20)}</button>
            ${info.ex ? `<button class="gallery-chip-btn" data-act="gallery-speak" data-text="${esc(info.ex)}">读例句</button>` : ""}
            <button class="gallery-chip-btn" data-act="gallery-add-weak" data-idx="${i}" ${inWeak ? "disabled" : ""}>${inWeak ? "已在复习中" : retiredWeak ? "重新加入复习" : "加入生词复习"}</button>
            <button class="gallery-chip-btn" data-act="gallery-label-edit" data-idx="${i}">改</button>
            <button class="gallery-chip-btn danger" data-act="gallery-label-del" data-idx="${i}">删标签</button>
          </div></div>`;
      }).join("") + `</div>`;
  } else if (!running && !detectAsk) {
    html += `<div class="gallery-empty small">${uiIcon("tag", 36)}
      <p>还没有标签。点上面「识别照片里的物品」，<br>或点照片自己加第一个词。</p></div>`;
  }
  html += `<div class="card gallery-form">
    <h3>${galleryForm.editIdx >= 0 ? "改这个标签" : "自己加一个词"}</h3>
    <p class="muted">${galleryForm.x != null
      ? "已在照片上选好位置，填英文就行；常见物品会自动补中文、音标和例句。"
      : "先点一下照片上的东西，或者直接填英文。常见物品会自动补中文、音标和例句。"}</p>
    <label class="field"><span>英文</span>
      <input type="text" id="gallery-en" maxlength="40" autocomplete="off"
        placeholder="例如 chair" value="${esc(galleryForm.en)}"></label>
    <label class="field"><span>中文（可不填，自动补）</span>
      <input type="text" id="gallery-zh" maxlength="30" autocomplete="off"
        placeholder="例如 椅子" value="${esc(galleryForm.zh)}"></label>
    <div class="row"><button class="btn-teal" data-act="gallery-label-save">${galleryForm.editIdx >= 0 ? "保存修改" : "加到照片上"}</button>
    ${galleryForm.editIdx >= 0 || galleryForm.x != null
      ? `<button data-act="gallery-label-cancel">取消</button>` : ""}</div>
  </div>
  <div class="row gallery-danger-row">
    <button class="gallery-delete" data-act="gallery-photo-del">
      ${galleryDeleteArm === photo.id ? "再点一次，确认删除这张照片" : "删除这张照片"}</button>
  </div>`;
  $app.innerHTML = html; bind();
  const stage = document.getElementById("gallery-stage");
  if (stage) stage.onclick = e => {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    galleryForm.x = Math.round((e.clientX - r.left) / r.width * 1000) / 10;
    galleryForm.y = Math.round((e.clientY - r.top) / r.height * 1000) / 10;
    if (galleryForm.editIdx < 0) {
      const en = document.getElementById("gallery-en");
      const zh = document.getElementById("gallery-zh");
      if (en) galleryForm.en = en.value;
      if (zh) galleryForm.zh = zh.value;
    }
    render();
    const en = document.getElementById("gallery-en");
    if (en && en.focus) en.focus({ preventScroll: false });
  };
}
async function galleryDetect(photo) {
  if (detectRun) return;
  const run = { photoId: photo.id, phase: detectorReady ? "detect" : "download",
    pct: detectorReady ? 100 : 0, cancelled: false };
  detectRun = run; galleryMsg = ""; render();
  try {
    if (!detectorPromise) {
      detectorPromise = (async () => {
        const mod = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2");
        if (mod.env) mod.env.allowLocalModels = false;
        const files = {};
        const detector = await mod.pipeline("object-detection", "Xenova/detr-resnet-50", {
          progress_callback: p => {
            if (!p || !p.file) return;
            if (p.status === "progress" && p.total) files[p.file] = [p.loaded, p.total];
            else if (p.status === "done" && files[p.file]) files[p.file][0] = files[p.file][1];
            const vals = Object.values(files);
            const loaded = vals.reduce((n, v) => n + v[0], 0);
            const total = vals.reduce((n, v) => n + v[1], 0);
            if (total && detectRun === run && !run.cancelled) {
              run.pct = Math.min(99, Math.round(loaded / total * 100));
              const bar = document.querySelector(".gallery-progress i");
              if (bar) bar.style.width = run.pct + "%";
            }
          } });
        detectorReady = true;
        return detector;
      })();
      detectorPromise.catch(() => { detectorPromise = null; });
    }
    const detector = await detectorPromise;
    if (run.cancelled) return;
    run.phase = "detect"; run.pct = 100;
    if (view.name === "photo" && view.id === photo.id) render();
    const output = await detector(photo.dataUrl, { threshold: 0.55, percentage: true });
    if (run.cancelled) return;
    const best = new Map();
    for (const o of output || []) {
      const term = String(o.label || "").toLowerCase();
      if (!term || !o.box) continue;
      const norm = v => { const n = Number(v) || 0; return n > 1 ? n : n * 100; };
      const x1 = norm(o.box.xmin), y1 = norm(o.box.ymin);
      const x2 = norm(o.box.xmax), y2 = norm(o.box.ymax);
      const label = { term, score: o.score, source: "ai",
        box: { x: Math.max(0, Math.min(98, x1)), y: Math.max(0, Math.min(98, y1)),
          w: Math.max(2, Math.min(100, x2 - x1)), h: Math.max(2, Math.min(100, y2 - y1)) } };
      if (!best.has(term) || best.get(term).score < o.score) best.set(term, label);
    }
    const aiLabels = [...best.values()].sort((a, b) => b.score - a.score).slice(0, 12);
    const manual = (photo.labels || []).filter(l => l.source !== "ai");
    photo.labels = aiLabels.concat(manual);
    await gallerySavePhoto(photo);
    galleryMsg = aiLabels.length
      ? `识别到 ${aiLabels.length} 个物品（本机识别，照片没上传）。不准的点「改」，漏掉的点照片自己加。`
      : "这张照片没识别出常见物品——不是你拍错了，这个免费模型只认识 80 类日常物品。点照片任意位置，自己加词照样能学。";
  } catch (e) {
    if (!run.cancelled)
      galleryMsg = "识别没成功（多半是网络没下完模型，或这台设备跑不动）。照片还在图库里，可以联网后再试，或点照片自己加词。";
  } finally {
    if (detectRun === run) detectRun = null;
    if (view.name === "photo" && view.id === photo.id) render();
  }
}

/* ---------- actions ---------- */
const ENTER_ACT = { "review-input": "review-submit", "spell-input": "vocab-spell",
  "pattern-input": null, "dict-input": "listen-dict", "quiz-input": "quiz-submit",
  "recall-input": "vocab-reveal", "auth-password": "auth-login",
  "auth-otp-code": "auth-otp-verify",
  "new-password": "auth-change-password", "profile-bio": "profile-save",
  "friend-search": "friend-search" };
/* Form fields where return means "next field", not submit: without these
   the phone keyboard's return only blurred the field, so a typed new
   password / nickname / note word looked like it did nothing. */
const ENTER_NEXT = { "auth-email": "auth-password",
  "profile-nickname": "profile-bio",
  "note-w0": "note-w1", "note-w1": "note-w2", "note-w2": "note-pattern",
  "note-pattern": "note-cause" };
function stopBedtime() {
  clearBedtimeTick();
  if (!bedtimeState.playing) return;
  bedtimeState.playing = false; bedtimeState.label = "";
  clearTimeout(bedtimeTimer);
  speakSeq++; /* the cancelled utterance must not report 没声音 afterwards */
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}
function bind() {
  document.querySelectorAll("[data-nav]").forEach(b => b.onclick = () => {
    authMsg = "";
    navigate({ name: b.dataset.nav }, { tab: true }); });
  document.querySelectorAll("[data-act]").forEach(b => b.onclick = e => act(b.dataset.act, b, e));
  /* The avatar/import picker triggers are <label for>, not [data-act]
     buttons, so the double-tap lock in act() never saw them: saving the
     profile (banner shifts the page) or removing the avatar (the photo
     label stretches full-width) put a picker label under the finger and
     the second half of the double-tap popped the photo/file picker
     unasked. Swallow a label click that is really that second half —
     same spot, within the lock window of the previous tap. A deliberate
     tap elsewhere (or later) still opens the picker. */
  document.querySelectorAll(
    'label[for="avatar-input"], label[for="import-input"], label[for="import-input-more"], label[for="gallery-camera"], label[for="gallery-pick"]')
    .forEach(lb => lb.onclick = e => {
      if (e && Date.now() - lastTap.at < 450 &&
          (e.detail === 0 || (lastTap.x != null &&
            Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 60)))
        e.preventDefault();
    });
  /* Phone keyboard "done/return" submits instead of doing nothing. */
  document.querySelectorAll("input").forEach(inp => {
    inp.onkeydown = e => {
      /* Enter that merely confirms an IME composition (拼音选词/上屏英文)
         must not submit the half-typed answer and grade it wrong. */
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== "Enter") return;
      e.preventDefault();
      let nextId = ENTER_NEXT[inp.id];
      if (inp.id === "auth-email" && authMode !== "password") {
        /* OTP mode: Enter sends the code, or moves to the code box
           once one is already on its way. */
        if (otpEmail) nextId = "auth-otp-code";
        else {
          const sendBtn = document.querySelector('[data-act="auth-otp-send"]');
          if (sendBtn) { sendBtn.click(); return; }
          nextId = null;
        }
      }
      if (nextId) {
        const next = document.getElementById(nextId);
        if (next && next.focus) next.focus();
        return;
      }
      let actName = ENTER_ACT[inp.id];
      if (inp.id === "pattern-input")
        actName = document.querySelector('[data-act="pattern-back"]') ? "pattern-back" : "pattern-sub";
      const btn = actName && document.querySelector(`[data-act="${actName}"]`);
      if (btn) btn.click(); else inp.blur();
    };
  });
  bindImportInput();
}
let lastTap = { at: 0, x: null, y: null };
/* Login/register success lands on 我的 — but only if the user is still
   waiting on the account page. On a weak signal login + sync takes
   seconds and the guest/back/tab buttons stay usable; a late success
   used to yank the user out of the lesson they had already started.
   If they moved on, stay put (authMsg / sync-conflict banner still
   show on 我的/账号 when they get there). */
function finishAuthNav() {
  if (view.name === "account") navigate({ name: "mine" }, { tab: true });
  else render();
}
function act(name, b, e) {
  const s = S.resume ? S.resume.sub : {};
  /* Advancing/grading taps re-render instantly, so the second half of a
     double-tap lands on whatever button now sits in the same spot: it used
     to skip a sub-step or blind-answer the next question. The old lock
     keyed on idx/phase/pos — exactly what the first tap changes — so the
     second tap never matched and was never blocked, and review/quiz/game
     options were not locked at all. Guard by place instead: an advancing
     tap within 450ms and 60px of the previous tap is the same double-tap.
     A deliberate tap elsewhere (next option row, feedback button) passes;
     keyboard activation (detail 0, no coordinates) locks on time alone. */
  /* Shadow-count buttons belong here too: they re-render in the same
     spot, so a double-tap counted 2-3 跟读遍 instantly (and the second
     speak() cancelled the first) — the requirement was met without
     ever shadowing. Same for bedtime-toggle (start+stop in one
     double-tap) and notes-save (second tap lands on the celebrate
     page's back button). Page-changing taps belong here too: ← 返回
     sits in the same top-left spot on every sub-page, so a double-tap
     in a two-level page (账号 -> 个人主页) went back two levels at
     once, and a menu double-tap could land on the next page's menu
     button and jump one page further than tapped. */
  /* The no-sound skip buttons re-render in the same spot for the next
     audio question, so a double-tap skipped two questions at once;
     toggle buttons (voice / phonetic / how-to-read / quiz review) flipped
     twice back to the old value; and a double-tap on 游客模式 / 开始学习
     landed on the next page's start / game-mode button. All belong here.
     Same for the last same-spot re-renders: game-undo popped two letters,
     record started then instantly stopped, profile-visibility's second
     half could land on the other button after the feedback banner shifted
     the row, and bedtime-min restarted the sleep timer. Same layout-shift
     trap on profile-save (its banner pushes the avatar row under the
     finger), avatar-remove (button vanishes, photo label stretches) and
     listen-replay (lands on a listen-play row); the picker <label> itself
     is guarded in bind(), since it never goes through act(). */
  const TAP_LOCKED = ["back", "nav", "start", "welcome-guest", "welcome-login",
    "resource", "rest-continue", "export",
    "read-opt", "read-next", "listen-opt", "listen-phase",
    "listen-dict", "listen-play", "listen-shadow", "listen-defer",
    "vocab-retest", "vocab-quiz", "vocab-spell", "vocab-reveal",
    "vocab-example-shadow", "vocab-shadow-slow", "vocab-shadow-normal",
    "phoneme-opt", "phoneme-shadow", "complete-step", "vocab-next",
    "phoneme-next", "vocab-word-done", "review-opt", "review-next",
    "review-submit", "review-giveup", "review-skip-audio",
    "quiz-opt", "quiz-next", "quiz-submit", "quiz-skip-audio", "quiz-review",
    "game-opt", "game-next", "game-mode", "game-switch", "game-spell-submit",
    "pattern-back", "pattern-sub", "notes-save", "bedtime-toggle",
    "voice", "phonetic-toggle", "vocab-how", "auth-toggle-password",
    "game-undo", "record", "profile-visibility", "bedtime-min",
    "avatar-remove", "profile-save", "listen-replay", "spot-opt", "spot-next", "gallery-open", "gallery-photo-del", "gallery-detect", "gallery-detect-go",
    "widget-bedtime", "open-more", "close-more"];
  if (e && TAP_LOCKED.includes(name)) {
    const sameSpot = e.detail === 0 || (lastTap.x != null &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 60);
    if (sameSpot && Date.now() - lastTap.at < 450) return;
  }
  if (e) lastTap = { at: Date.now(),
    x: e.detail === 0 ? null : e.clientX, y: e.detail === 0 ? null : e.clientY };
  /* Real partial progress counts as a study day (half a step still counts);
     merely opening a page does not. */
  if (["phoneme-next", "vocab-next", "vocab-word-done", "vocab-retest",
       "pattern-back", "pattern-sub", "listen-opt", "listen-phase",
       "read-next", "read-opt"].includes(name)) touchActivity();
  /* Advancing past the card that owns the record button must stop the
     mic: vocab phase 2 -> 3 (and on through the rest of the word) has
     no record UI at all, so a forgotten recording kept running with
     nowhere to stop it. Same for the next symbol/word. */
  if (["phoneme-next", "vocab-next", "vocab-word-done"].includes(name))
    stopRecording();
  const lesson = view.day ? CONTENT.lessons.find(l => l.day === view.day) : null;
  /* No-login local mode: stale login/sync/friends actions never fire.
     Their code is retained dormant below; there is no entry to them. */
  if (/^(auth-|sync-|friend-)/.test(name) || name === "delete-cloud") {
    navigate({ name: "mine" }, { tab: true }); return;
  }
  if (b && b.closest && b.closest("#more-drawer") &&
      ["nav", "start"].includes(name)) closeDrawer();
  switch (name) {
    case "open-more": openDrawer(); break;
    case "close-more": closeDrawer(); break;
    case "widget-flip": widgetFlipped = !widgetFlipped; refreshDrawer(); break;
    case "widget-word-next": widgetWordPick(true); refreshDrawer(); break;
    case "widget-pattern-next": widgetPatternPick(true); refreshDrawer(); break;
    case "widget-speak":
      /* speak() supersedes the bedtime utterance and its onDone
         never fires: the loop stalled with 停止播放 still showing.
         Stop bedtime cleanly first. */
      if (bedtimeState.playing) { stopBedtime(); refreshDrawer(); }
      speak(b.dataset.text || "", false); break;
    case "widget-bedtime": {
      const items = bedtimeList().items;
      if (bedtimeState.playing) stopBedtime();
      else if (items.length) { bedtimeState.playing = true; bedtimeState.idx = 0;
        bedtimeState.startedOn = L.todayStr();
        bedtimeState.endsAt = Date.now() + bedtimeState.minutes * 60000;
        bedtimeLoop(items); }
      refreshDrawer();
    } break;
    case "nav": {
      const target = b.dataset.view;
      if (isTab(target)) { authMsg = ""; navigate({ name: target }, { tab: true }); }
      else navigate({ name: target });
    } break;
    case "back": goBack(); break;
    case "welcome-login": navigate({ name: "home" }, { tab: true }); break;
    case "welcome-guest":
      try { localStorage.setItem(LS_GUEST, "1"); } catch (e) {}
      authMsg = ""; navigate({ name: "home" }, { tab: true }); break;
    case "auth-toggle-password": {
      const pw = document.getElementById("auth-password");
      if (pw) { pw.type = pw.type === "password" ? "text" : "password";
        b.textContent = pw.type === "password" ? "显示" : "隐藏"; if (pw.focus) pw.focus(); }
    } break;
    case "rerender": render(); break;
    case "start": S.started = true; save(); startFlow(); break;
    case "spot-opt": {
      if (!spot || spot.picked != null || !spot.cur) break;
      spot.picked = b.dataset.val; spot.n++;
      if (spot.picked === spot.cur.meaning) spot.right++;
      else {
        const w = spot.cur;
        S.weak[w.term] = Object.assign(S.weak[w.term] || {}, { term: w.term,
          phonetic: w.phonetic, meaning: w.meaning, status: "active", streak: 0,
          stage: 0, nextDate: L.addDays(L.todayStr(), 1),
          wrongCount: ((S.weak[w.term] || {}).wrongCount || 0) + 1,
          correctCount: (S.weak[w.term] || {}).correctCount || 0 });
        save();
      }
      render();
    } break;
    case "spot-next":
      if (spot && spot.n >= 10) { spot.done = true; render(); }
      else { spotNext(); render(); }
      break;
    case "spot-restart": spot = null; render(); break;
    case "start-fresh": S.started = true; save(); render(); break;
    case "auth-mode-password": authMode = "password"; authMsg = ""; render(); break;
    case "auth-mode-otp": authMode = "otp"; authMsg = ""; render(); break;
    case "auth-otp-change-email":
      otpEmail = ""; otpCooldownUntil = 0; authMsg = ""; render(); break;
    case "auth-otp-send": {
      if (authBusy) break;
      const email = L.normalizeEmail(document.getElementById("auth-email").value);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        authMsg = "没成功：邮箱格式不对，请检查（比如 you@example.com）";
        render(); break;
      }
      if (otpEmail === email && Date.now() < otpCooldownUntil) {
        authMsg = "验证码刚发过，等倒计时结束再重新发送，先看一下邮箱和垃圾邮件箱。";
        render(); break;
      }
      authBusy = true;
      if (b) { b.disabled = true; b.textContent = "正在发送…"; }
      (async () => {
        try {
          try { localStorage.setItem("ielts7-auth-email", email); } catch (e) {}
          await account.sendEmailOtp(email);
          otpEmail = email;
          otpCooldownUntil = Date.now() + 60000;
          authMsg = "验证码已发到 " + email + "，把邮箱里的 6 位数字输进来。没收到看一下垃圾邮件箱。";
        } catch (e) { authMsg = "没成功：" + e.message; }
        authBusy = false; render();
        const codeEl = document.querySelector &&
          document.querySelector("#auth-otp-code");
        if (codeEl && codeEl.focus) codeEl.focus();
      })(); } break;
    case "auth-otp-verify": {
      if (authBusy) break;
      const email = otpEmail ||
        L.normalizeEmail(document.getElementById("auth-email").value);
      const codeEl = document.getElementById("auth-otp-code");
      const code = String(codeEl ? codeEl.value : "")
        .normalize("NFKC").replace(/[^0-9]/g, "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        authMsg = "没成功：邮箱格式不对，请检查（比如 you@example.com）";
        render(); break;
      }
      if (code.length !== 6) {
        authMsg = "没成功：验证码是 6 位数字，检查一下再输。";
        render(); break;
      }
      authBusy = true;
      if (b) { b.disabled = true; b.textContent = "正在登录…"; }
      (async () => {
        try {
          await account.verifyEmailOtp(email, code);
          otpEmail = ""; otpCooldownUntil = 0;
          authMsg = "登录成功，正在同步进度…";
          await syncNow("auto");
          if (!syncConflict) authMsg = "登录成功。" + syncStatus;
          authBusy = false; finishAuthNav(); return;
        } catch (e) {
          /* Wrong/expired code: stay on the code step so a fresh
             code can be typed or resent (errMsg wording says which). */
          authMsg = "没成功：" + e.message;
        }
        authBusy = false; render();
      })(); } break;
    case "auth-register": case "auth-login": case "auth-forgot": {
      if (authBusy) break;
      const email = L.normalizeEmail(document.getElementById("auth-email").value);
      const password = L.normalizePassword(document.getElementById("auth-password").value);
      authBusy = true;
      document.querySelectorAll("[data-act^='auth-']").forEach(x => { x.disabled = true; });
      if (b) b.textContent = "正在处理…";
      (async () => {
        try {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            throw new Error("邮箱格式不对，请检查（比如 you@example.com）");
          try { localStorage.setItem("ielts7-auth-email", email); } catch (e) {}
          if (name === "auth-forgot") {
            await account.forgotPassword(email);
            /* Done with the password box: do not let input preservation
               refill it on the re-render below. */
            const pwEl = document.getElementById("auth-password");
            if (pwEl) pwEl.value = "";
            authMsg = "重置密码邮件已发到 " + email + "，点邮件里的链接设置新密码。没收到看一下垃圾邮件箱。";
          } else if (name === "auth-register") {
            if (password.length < 6) throw new Error("密码至少 6 位");
            const r = await account.register(email, password);
            if (r.needsConfirm) {
              const pwEl = document.getElementById("auth-password");
              if (pwEl) pwEl.value = "";
              authMsg = "注册成功！请去邮箱 " + email + " 点确认链接，然后回来登录。";
            }
            else { authMsg = "注册并登录成功，正在同步进度…"; await syncNow("auto");
              if (!syncConflict) authMsg = "注册并登录成功。" + syncStatus;
              authBusy = false; finishAuthNav(); return; }
          } else {
            if (!password) throw new Error("先填密码（还没账号就点注册）");
            await account.login(email, password);
            authMsg = "登录成功，正在同步进度…";
            await syncNow("auto");
            if (!syncConflict) authMsg = "登录成功。" + syncStatus;
            authBusy = false; finishAuthNav(); return;
          }
        } catch (e) { authMsg = "没成功：" + e.message; }
        authBusy = false; render();
      })(); } break;
    /* Logout / change-password share the login single-flight guard:
       on a slow network they gave no feedback and accepted double
       taps, so two password changes could land in either order (the
       final password not the one last typed) and the second logout
       reported a false 服务器没确认. */
    case "auth-logout": case "auth-logout-all": {
      if (authBusy) break;
      authBusy = true;
      if (b) { b.disabled = true; b.textContent = "正在退出…"; }
      (async () => {
        try {
          const r = await account.logout(name === "auth-logout-all" ? "global" : "local");
          syncConflict = null;
          authMsg = r && r.superseded
            ? "另一个窗口刚登录了新账号，已保留那个登录，没有把它退掉。"
            : r && r.serverConfirmed
            ? (name === "auth-logout-all" ? "已退出所有设备登录。" : "已退出登录，本机进度保留。")
            : (name === "auth-logout-all"
              ? "这台手机已退出登录；服务器没确认，其他设备可能还没退出。想退出所有设备，重新登录后再点一次「退出所有设备登录」。"
              : "已退出登录，本机进度保留（服务器没确认，不影响这台手机）。");
        } catch (e) { syncConflict = null; authMsg = "已退出登录，本机进度保留。"; }
        authBusy = false; render();
      })(); } break;
    case "auth-change-password": {
      if (authBusy) break;
      const pwEl0 = document.getElementById("new-password");
      const pw = L.normalizePassword(pwEl0 ? pwEl0.value : "");
      if (pw.length < 6) { authMsg = "改密码没成功：新密码至少 6 位"; render(); break; }
      authBusy = true;
      if (b) { b.disabled = true; b.textContent = "正在修改…"; }
      if (pwEl0) pwEl0.disabled = true;
      (async () => {
        try {
          await account.changePassword(pw);
          const pwEl = document.getElementById("new-password");
          /* Clear only the submitted value: a newer edit typed after
             navigating away and back must not be wiped by this success. */
          if (pwEl && L.normalizePassword(pwEl.value) === pw) pwEl.value = "";
          authMsg = "密码已修改。";
        } catch (e) { authMsg = "改密码没成功：" + e.message; }
        authBusy = false; render();
      })(); } break;
    case "sync-now": case "sync-pull": case "sync-push":
      (async () => {
        try { await syncNow(name === "sync-now" ? "auto" : name.slice(5)); authMsg = syncStatus; }
        catch (e) { authMsg = syncStatus; }
        render();
      })(); break;
    case "sync-use-cloud":
      /* Through syncNow, not pullAll directly: a direct call ran
         concurrently with an in-flight auto-sync, whose merge decision
         could then upload over the copy just restored. syncNow queues
         behind it and reports whether the restore actually landed
         (offline returns false instead of a false success message). */
      (async () => { try { const ok = await syncNow("pull");
          authMsg = ok ? "已用云端进度覆盖本机。" : syncStatus; }
        catch (e) { authMsg = "恢复没成功：" + e.message; } render(); })(); break;
    case "sync-use-local":
      (async () => { try { const ok = await syncNow("push");
          authMsg = ok ? "已用本机进度覆盖云端。" : syncStatus; }
        catch (e) { authMsg = "上传没成功：" + e.message; } render(); })(); break;
    case "delete-cloud": case "delete-local": {
      if (name === "delete-cloud") { navigate({ name: "mine" }, { tab: true }); break; }
      /* Single-flight + through the sync queue (see deleteCloudNow):
         a double tap used to fire two deletions, and a deletion
         racing an in-flight upload could be silently undone by it. */
      if (deleteBusy) break;
      if (!confirm(name === "delete-cloud"
        ? "确定删除账号里云端存的全部进度和主页吗？这台手机上的记录不受影响。删了就找不回来了。"
        : "确定删除这台手机上的全部学习记录吗？删了就找不回来了，建议先存一份备份。"))
        break;
      deleteBusy = name;
      if (name === "delete-local") {
        deleteLocalStamp = (S._meta && S._meta.updatedAt) || "";
        deleteLocalAborted = false;
      }
      if (b) { b.disabled = true; b.textContent = "正在删除…"; }
      (async () => {
        try {
          if (name === "delete-local") { lastRunSyncMode = name; deleteLocalNow(); }
          /* Queued deletion replaced by a later explicit tap, or the
             user logged out while it waited: never claim it deleted.
             A local deletion still goes ahead once logged out. */
          if (name === "delete-local" && lastRunSyncMode !== name) { lastRunSyncMode = name; deleteLocalNow(); }
        } catch (e) { authMsg = "删除没成功：" + e.message; }
        deleteBusy = "";
        if (name === "delete-local" && lastRunSyncMode === name &&
            !deleteLocalAborted && view.name === "privacy")
          navigate({ name: shouldWelcome() ? "welcome" : "mine" }, { tab: true });
        else render();
      })(); } break;
    case "profile-save": {
      profile().nickname = document.getElementById("profile-nickname").value.trim();
      profile().bio = document.getElementById("profile-bio").value.trim();
      profile(); /* normalize (character truncation) before persisting */
      save(); authMsg = "本机资料已保存。";
      render(); } break;
    case "profile-visibility":
      navigate({ name: "mine" }, { tab: true }); break;
    case "avatar-remove":
      avatarSeq++; /* a decode still in flight must not resurrect it */
      captureProfileInputs();
      profile().avatar = ""; save(); authMsg = "头像已移除。"; render(); break;
    case "friend-copy-code": {
      const code = b.dataset.code || "";
      const done = () => { authMsg = "起步说号已复制：" + code + "，发给朋友就能加你。"; render(); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done).catch(() => {
          authMsg = "复制没成功，你的起步说号是 " + code + "，长按记下来发给朋友。"; render();
        });
      } else {
        const ta = document.createElement("textarea");
        ta.value = code; document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); done(); }
        catch (e) { authMsg = "复制没成功，你的起步说号是 " + code + "。"; render(); }
        ta.remove();
      } } break;
    case "friend-search": {
      if (!account.currentUser()) { navigate({ name: "mine" }, { tab: true }); break; }
      const input = document.getElementById("friend-search");
      const term = input ? input.value.trim() : "";
      friendsState.searchTerm = term;
      if (!term) { friendsState.searchMsg = "先输入朋友的起步说号或昵称再搜。"; friendsState.searchResults = null; render(); break; }
      if (friendsState.searching) break;
      friendsState.searching = true; friendsState.searchMsg = ""; render();
      (async () => {
        try {
          const code = account.normalizeFriendCode(term);
          if (code) {
            const hit = await account.lookupFriendCode(code);
            if (hit) {
              hit._code = code;
              hit._minimal = hit.visibility !== "public";
              friendsState.profiles[hit.user_id] = hit;
              friendsState.searchResults = [hit];
              friendsState.searchMsg = "";
            } else {
              friendsState.searchResults = [];
              friendsState.searchMsg = "没找到这个起步说号，检查一下有没有输错（编号是固定的，输错一位就找不到）。";
            }
          } else {
            const rows = await account.searchProfiles(term);
            for (const r of rows) friendsState.profiles[r.user_id] = r;
            friendsState.searchResults = rows;
            friendsState.searchMsg = rows.length ? "" :
              "没搜到「" + term + "」。昵称可能打错了，或者对方主页是私密的（私密主页按昵称搜不到，可以让对方把起步说号发给你）。";
          }
          await loadFriends(true);
        } catch (e) {
          friendsState.searchResults = null;
          friendsState.searchMsg = "搜索没成功：" + e.message;
        }
        friendsState.searching = false; render();
      })(); } break;
    case "friend-open":
      navigate({ name: "friend-profile", id: b.dataset.id }); break;
    case "friend-add": friendAction("add", b); break;
    case "friend-accept": friendAction("accept", b); break;
    case "friend-delete": friendAction("delete", b); break;
    case "friend-reload":
      friendsState.error = ""; loadFriends(true); render(); break;
    case "night-toggle": lsSet(LS_NIGHT, nightOn() ? "0" : "1"); applyNight(); render(); if (drawerOpen) refreshDrawer(); break;
    case "voice": S.voice = S.voice === "en-GB" ? "en-US" : "en-GB"; save(); render(); if (drawerOpen) refreshDrawer(); break;
    case "test-sound":
      if (bedtimeState.playing) { stopBedtime(); if (drawerOpen) refreshDrawer(); }
      speak("Hello. Good morning.", false, ok => { if (ok) { noSound = false; render(); } }); break;
    case "speak":
      if (bedtimeState.playing && view.name !== "bedtime") stopBedtime();
      speak(b.dataset.text, b.dataset.slow === "1", ok => { if (ok && noSound) { noSound = false; render(); } }); break;
    case "record": toggleRecord(b); break;
    case "complete-step": completeStep(); break;
    case "rest-continue": render(); break;
    case "review-opt": reviewAnswer(b.dataset.val); break;
    case "review-submit": reviewAnswer(document.getElementById("review-input").value); break;
    case "review-giveup": reviewAnswer(null); break;
    case "review-next": s.idx++; s.feedback = null; save(); render(); break;
    case "phoneme-opt": {
      /* Already passed this symbol: a later tap on a wrong option used
         to show 差一点点 next to ✅ 对上了. The pass is locked. */
      if (s.percept && s.percept[s.idx]) break;
      const batch = L.phonemeBatch(CONTENT.lessons, s.batchOffset);
      const p = batch.items[s.idx];
      if (!p) break;
      s.percept = s.percept || {};
      if (b.dataset.val === p.symbol) { s.percept[s.idx] = true; s.perceptWrong = false; }
      else s.perceptWrong = true;
      save(); render(); } break;
    case "phoneme-shadow": {
      const batch = L.phonemeBatch(CONTENT.lessons, s.batchOffset);
      const p = batch.items[s.idx];
      s.shadow = Math.min(2, (s.shadow || 0) + 1);
      if (p) speak(p.example, true);
      save(); render(); } break;
    case "phoneme-next": s.idx++; s.shadow = 0; s.opts = null; s.optsFor = null;
      s.perceptWrong = false; save(); render(); break;
    case "vocab-how": s.showHow = !s.showHow; save(); render(); break;
    case "phonetic-toggle": S.hidePhonetic = !S.hidePhonetic; save(); render(); break;
    case "vocab-next": s.phase++; s.revealed = false; save(); render(); break;
    case "vocab-shadow-slow": speak(s.words[s.idx], true);
      s.shadowSlow = Math.min(3, (s.shadowSlow || 0) + 1); save(); render(); break;
    case "vocab-shadow-normal": speak(s.words[s.idx], false);
      s.shadowNormal = Math.min(1, (s.shadowNormal || 0) + 1); save(); render(); break;
    case "vocab-reveal": { const gi = document.getElementById("recall-input");
      s.guess = gi ? gi.value.trim() : ""; s.revealed = true; save(); render(); } break;
    case "vocab-quiz": {
      const w = vocabEntry(s.words[s.idx], (s.wordDays || [])[s.idx]);
      if (b.dataset.val === w.meaning) { s.phase = 5; s.quizOpts = null; }
      else s.quizWrong = true;
      save(); render(); } break;
    case "vocab-spell": {
      const w = vocabEntry(s.words[s.idx], (s.wordDays || [])[s.idx]);
      if (!document.getElementById("spell-input").value.trim()) {
        s.spellEmpty = true; save(); render(); break;
      }
      s.spellEmpty = false;
      /* Same canon grading as quiz/review: hardworking, e-mail and
         American spellings (program for programme) are correct
         spellings, not mistakes (normalize-only marked them wrong). */
      if (L.sameAnswer(document.getElementById("spell-input").value, w.term)) {
        s.phase = 6; s.spellWrong = false; s.exShadow = 0;
      } else s.spellWrong = true;
      save(); render(); } break;
    case "vocab-example-shadow": s.exShadow = Math.min(2, (s.exShadow || 0) + 1);
      speak((vocabEntry(s.words[s.idx], (s.wordDays || [])[s.idx]) || {}).example || s.words[s.idx], true); save(); render(); break;
    case "vocab-word-done": s.idx++; s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0;
      s.quizOpts = null; s.exShadow = 0; s.showHow = false; save(); render(); break;
    case "vocab-retest": {
      const words = s.words.map((t, i) => vocabEntry(t, (s.wordDays || [])[i]));
      const w = words[s.retest.order[s.retest.pos]];
      if (b.dataset.val !== w.meaning) s.retest.wrong.push(s.retest.order[s.retest.pos]);
      s.retest.pos++; s.retest.opts = null; save(); render(); } break;
    case "pattern-back": {
      const p = lesson.patterns[s.idx], v = document.getElementById("pattern-input").value;
      if (!v.trim()) { s.emptyWarn = true; save(); render(); break; }
      s.emptyWarn = false;
      if (p.backTranslation.answers.some(a => L.sameAnswer(a, v)) ||
          (s.tries >= 2 && L.skeletonSentenceOk(v, p.skeleton))) {
        s.backAnswer = v; s.stage = 1; s.tries = 0;
      } else {
        s.tries++;
        /* Second miss reveals the answer and copying it passes, but
           nothing was recorded — of 527 patterns only 3 grammar
           ledger entries are ever scheduled, so a pattern the
           learner could not produce was never retested. Record it
           like listening/dictation, due tomorrow; only the
           revealing miss (tries === 2) records, so post-reveal
           misses cannot inflate wrongCount. */
        if (s.tries === 2) {
          const prompt = "句型回译（第 " + lesson.day +
            " 天）：把这句翻成英文：「" + p.backTranslation.zh + "」";
          const answer = p.backTranslation.answers[0];
          const exist = S.wrong.find(w =>
            sameWrongQuestion(w, { prompt, answer, audioText: "" }) &&
            w.status === "active");
          if (exist) { exist.stage = 0; exist.nextDate = L.addDays(L.todayStr(), 1);
            exist.wrongCount = (exist.wrongCount || 0) + 1; exist.myAnswer = v; }
          else S.wrong.push({ id: "w" + Date.now(), prompt, options: [],
            answer, accept: p.backTranslation.answers.slice(1),
            audioText: "", myAnswer: v, category: "句型",
            explanation: "句型：" + p.pattern + "（" + p.zh + "）",
            stage: 0, nextDate: L.addDays(L.todayStr(), 1),
            wrongCount: 1, status: "active" });
        }
      }
      save(); render(); } break;
    case "pattern-sub": {
      const p = lesson.patterns[s.idx], v = document.getElementById("pattern-input").value;
      if (L.skeletonSentenceOk(v, p.skeleton) && !L.sameAnswer(v, s.backAnswer || "")) {
        s.idx++; s.stage = 0; s.subWrong = false;
      } else s.subWrong = true;
      save(); render(); } break;
    case "listen-play": s.played[b.dataset.i] = true;
      speak(lesson.listening.lines[+b.dataset.i].en, true); save(); render(); break;
    case "listen-phase": s.phase++; save(); render(); break;
    case "listen-replay": s.phase = 0; s.played = {}; save(); render(); break;
    case "listen-opt": {
      const q = lesson.listening.questions[s.qIdx];
      if ((s.qWrong || 0) >= 2 && b.dataset.val !== q.answer) { render(); break; }
      if (b.dataset.val === q.answer) { s.qIdx++; s.qWrong = 0; }
      else {
        s.qWrong = (s.qWrong === true ? 1 : (s.qWrong || 0)) + 1;
        /* Second miss records the question like reading does: before,
           listening failures left no trace — hint plus elimination
           over 3 options always reached the answer, so a passage the
           learner could not understand was never retested. The whole
           passage rides along as review audio, so tomorrow's retest
           is listen-again-then-choose, not recall from nothing. */
        if (s.qWrong >= 2) {
          const audioText = lesson.listening.lines.map(ln => ln.en).join(" ");
          const exist = S.wrong.find(w =>
            sameWrongQuestion(w, { prompt: q.prompt, answer: q.answer, audioText }) &&
            w.status === "active");
          if (exist) { exist.stage = 0; exist.nextDate = L.addDays(L.todayStr(), 1);
            exist.wrongCount = (exist.wrongCount || 0) + 1; exist.myAnswer = b.dataset.val; }
          else S.wrong.push({ id: "w" + Date.now(), prompt: q.prompt, options: q.options,
            answer: q.answer, audioText, myAnswer: b.dataset.val, category: "听力",
            explanation: q.hint, stage: 0,
            nextDate: L.addDays(L.todayStr(), 1), wrongCount: 1, status: "active" });
        }
      }
      save(); render(); } break;
    case "listen-shadow": s.shadowed[b.dataset.i] = true;
      speak(lesson.listening.lines[+b.dataset.i].en, true); save(); render(); break;
    case "listen-defer": {
      /* Record a real 补听 item (due tomorrow, audio hidden until answered)
         instead of completing listening into oblivion. Deterministic id so
         repeated no-sound skips revive one item, never stack duplicates. */
      const id = "listen-defer-" + lesson.day;
      const prompt = "补听听写（第 " + lesson.day + " 天听力）：点播放，写出听到的整句";
      const exist = S.wrong.find(w => w.id === id);
      if (exist) { exist.status = "active"; exist.stage = 0;
        exist.nextDate = L.addDays(L.todayStr(), 1); }
      else S.wrong.push({ id, prompt, options: [], answer: lesson.listening.dictation,
        audioText: lesson.listening.dictation, myAnswer: "", category: "听力补听",
        explanation: "没声音时跳过的听力，有声音了补听一遍。", stage: 0,
        nextDate: L.addDays(L.todayStr(), 1), wrongCount: 0, status: "active" });
      completeStep(); } break;
    case "listen-dict": {
      const v = document.getElementById("dict-input").value;
      if (!v.trim()) {
        s.dictEmpty = true; save(); render();
      } else if (L.sameAnswer(v, lesson.listening.dictation))
        completeStep();
      else {
        s.dictEmpty = false;
        s.dictWrong = (s.dictWrong === true ? 1 : (s.dictWrong || 0)) + 1;
        /* Second miss records + reveals, like listening questions:
           dictWrong was a boolean with unlimited retries, and 97/180
           dictation sentences never appear in the shadow-reading
           lines, so one unheard word trapped the learner on this
           last phase forever and left no trace. dictRecorded keeps
           post-reveal misses from inflating wrongCount. */
        if (s.dictWrong >= 2 && !s.dictRecorded) {
          s.dictRecorded = true;
          const prompt = "听写一句（第 " + lesson.day + " 天听力）：点播放，写出听到的整句";
          const exist = S.wrong.find(w =>
            sameWrongQuestion(w, { prompt, answer: lesson.listening.dictation,
              audioText: lesson.listening.dictation }) && w.status === "active");
          if (exist) { exist.stage = 0; exist.nextDate = L.addDays(L.todayStr(), 1);
            exist.wrongCount = (exist.wrongCount || 0) + 1; exist.myAnswer = v; }
          else S.wrong.push({ id: "w" + Date.now(), prompt, options: [],
            answer: lesson.listening.dictation,
            audioText: lesson.listening.dictation, myAnswer: v,
            category: "听力听写",
            explanation: "听写没写对的句子，明天先重听再写。",
            stage: 0, nextDate: L.addDays(L.todayStr(), 1),
            wrongCount: 1, status: "active" });
        }
        save(); render();
      } } break;
    case "read-next": s.seg++; s.readAt = null; save(); render();
      if (s.seg < lesson.reading.segments.length)
        setTimeout(() => { if (view.name === "flow") render(); }, 9000);
      break;
    case "read-opt": {
      const q = lesson.reading.questions[s.qIdx];
      if ((s.qWrong || 0) >= 2 && b.dataset.val !== q.answer) { render(); break; }
      if (b.dataset.val === q.answer) { s.qIdx++; s.qWrong = 0; }
      else {
        s.qWrong = (s.qWrong || 0) + 1;
        if (s.qWrong >= 2) {
          const exist = S.wrong.find(w => sameWrongQuestion(w, q) && w.status === "active");
          if (exist) { exist.stage = 0; exist.nextDate = L.addDays(L.todayStr(), 1);
            exist.wrongCount = (exist.wrongCount || 0) + 1; exist.myAnswer = b.dataset.val; }
          else S.wrong.push({ id: "w" + Date.now(), prompt: q.prompt, options: q.options, answer: q.answer,
            myAnswer: b.dataset.val, category: "阅读", explanation: q.hint, stage: 0,
            nextDate: L.addDays(L.todayStr(), 1), wrongCount: 1, status: "active" });
        }
      }
      save(); render(); } break;
    case "quiz-opt": quizAnswer(b.dataset.val); break;
    case "quiz-submit": quizAnswer(document.getElementById("quiz-input").value); break;
    case "quiz-next": s.idx++; s.feedback = null; save(); render(); break;
    case "quiz-skip-audio": {
      /* Defer, don't grade: deterministic 补听 id so repeated no-sound
         skips revive one item; skipped count keeps it out of the score. */
      const set = QUIZ.sets.find(x => x.day === lesson.day);
      const q = set && set.questions.find(x => x.id === s.currentQ);
      if (!q || s.feedback || s.skipGuard === q.id) break;
      s.skipGuard = q.id;
      const id = "quiz-audio-" + lesson.day + "-" + q.id;
      const exist = S.wrong.find(w => w.id === id);
      if (exist) { exist.status = "active"; exist.stage = 0;
        exist.nextDate = L.addDays(L.todayStr(), 1); }
      else S.wrong.push({ id, prompt: q.prompt, options: q.options || [],
        answer: q.answer, accept: q.accept || [], audioText: q.audioText || "",
        myAnswer: "", category: q.category, explanation: q.explanation,
        stage: 0, nextDate: L.addDays(L.todayStr(), 1), wrongCount: 0,
        status: "active" });
      s.skipped = (s.skipped || 0) + 1; s.idx++; s.feedback = null;
      save(); render(); } break;
    case "review-skip-audio": {
      /* Leave the item due: no applyReviewResult, no second round. */
      const cur = s.current;
      if (!cur || s.feedback || s.skipGuard === cur.kind + ":" + cur.id) break;
      s.skipGuard = cur.kind + ":" + cur.id;
      s.idx++; s.feedback = null; s.emptyWarn = false; save(); render(); } break;
    case "quiz-review": s.reviewing = !s.reviewing; save(); render(); break;
    case "game-mode": s.mode = b.dataset.mode; s.done = 0; s.queue = null; s.pos = 0;
      s.feedback = null; s.opts = null; save(); render(); break;
    /* No-sound escape from listen mode: switch玩法 without wiping the
       already-earned correct count (game-mode resets done to 0). */
    case "game-switch": s.mode = b.dataset.mode;
      s.feedback = null; s.opts = null; s.optsFor = null;
      s.letters = null; s.lettersFor = null; s.deadline = null;
      save(); render(); break;
    case "game-opt": gameAnswer(b.dataset.val); break;
    case "game-letter": { const i = +b.dataset.i;
      if (!s.picked.includes(i)) s.picked.push(i); save(); render(); } break;
    case "game-undo": s.picked.pop(); save(); render(); break;
    case "game-spell-submit": {
      const built = s.picked.map(i => s.letters.find(x => x.i === i).c).join("");
      const need = s.currentTerm.replace(/[^a-z]/gi, "").length;
      if (built.length < need) { s.spellWarn = true; save(); render(); }
      else { s.spellWarn = false; gameAnswer(built); } } break;
    case "game-next": s.pos++; s.feedback = null; s.opts = null; s.letters = null; save(); render(); break;
    case "notes-save": {
      const note = { hardWords: [0, 1, 2].map(i => document.getElementById("note-w" + i).value.trim()),
        pattern: document.getElementById("note-pattern").value.trim(),
        cause: document.getElementById("note-cause").value.trim() };
      const err = L.validateNote(note);
      if (err) { s.draft = note; s.error = err; save(); render(); }
      else { S.notes[lesson.day] = note; save(); completeStep(); } } break;
    case "bedtime-min": bedtimeState.minutes = +b.dataset.min;
      if (bedtimeState.playing) bedtimeState.endsAt = Date.now() + bedtimeState.minutes * 60000;
      render(); break;
    case "bedtime-toggle": {
      const { items } = bedtimeList();
      if (bedtimeState.playing) stopBedtime();
      else if (items.length) { bedtimeState.playing = true; bedtimeState.idx = 0;
        bedtimeState.startedOn = L.todayStr();
        bedtimeState.endsAt = Date.now() + bedtimeState.minutes * 60000; bedtimeLoop(items); }
      render(); } break;
    case "resource": navigate({ name: "resource", id: +b.dataset.id }); break;
    case "lesson": navigate({ name: "lesson", day: +b.dataset.day }); break;
    case "gallery-open":
      galleryMsg = ""; galleryDeleteArm = "";
      galleryForm = { en: "", zh: "", x: null, y: null, editIdx: -1 };
      navigate({ name: "photo", id: b.dataset.id }); break;
    case "gallery-detect": {
      const photo = galleryPhoto(view.id); if (!photo) break;
      if (detectorReady) galleryDetect(photo);
      else { detectAsk = true; render(); }
    } break;
    case "gallery-detect-go": {
      const photo = galleryPhoto(view.id); detectAsk = false;
      if (photo) galleryDetect(photo);
    } break;
    case "gallery-detect-no": detectAsk = false; render(); break;
    case "gallery-detect-cancel":
      if (detectRun) detectRun.cancelled = true;
      detectRun = null;
      galleryMsg = "已取消等待。模型可能还在后台下载，下次识别会接着用；也可以先点照片自己加词。";
      render(); break;
    case "gallery-speak": speak(b.dataset.text || "", false); break;
    case "gallery-add-weak": {
      const photo = galleryPhoto(view.id); if (!photo) break;
      const lb = (photo.labels || [])[+b.dataset.idx]; if (!lb) break;
      const info = galleryLabelInfo(lb);
      /* Manual label outside the 80-class dict with zh left blank
         (the form calls zh optional/auto-filled): joining review
         would create meaning:"" and tomorrow's prompt 「写出英文：「」」
         is impossible to answer. Ask for the meaning first. */
      if (!info.zh) {
        galleryMsg = `「${info.term}」还没有中文意思，先点「改」补上中文，再加入生词复习——不然复习时只会看到一个空题目。`;
        render(); break;
      }
      if (!S.weak[info.term]) {
        S.weak[info.term] = { term: info.term, phonetic: info.ipa, meaning: info.zh,
          status: "active", streak: 0, stage: 0, wrongCount: 0, correctCount: 0,
          nextDate: L.addDays(L.todayStr(), 1) };
        save();
        galleryMsg = `「${info.term}」已加入生词复习，明天会在复习里出现。`;
      } else if (S.weak[info.term].status === "retired") {
        /* Explicitly re-adding a retired word revives it: back to
           active from stage 0, due tomorrow, counts kept. */
        const w = S.weak[info.term];
        w.status = "active"; w.stage = 0; w.streak = 0;
        w.meaning = info.zh;
        if (info.ipa) w.phonetic = info.ipa;
        w.nextDate = L.addDays(L.todayStr(), 1);
        save();
        galleryMsg = `「${info.term}」重新加入生词复习，明天会在复习里出现。`;
      } else if (!S.weak[info.term].meaning) {
        /* Heal a blank-meaning entry created before this guard. */
        S.weak[info.term].meaning = info.zh;
        if (!S.weak[info.term].phonetic) S.weak[info.term].phonetic = info.ipa;
        if (!S.weak[info.term].nextDate)
          S.weak[info.term].nextDate = L.addDays(L.todayStr(), 1);
        save();
        galleryMsg = `「${info.term}」的中文意思补好了，已在生词复习里。`;
      }
      render();
    } break;
    case "gallery-label-edit": {
      const photo = galleryPhoto(view.id); if (!photo) break;
      const lb = (photo.labels || [])[+b.dataset.idx]; if (!lb) break;
      const info = galleryLabelInfo(lb);
      galleryForm = { en: info.term, zh: info.zh, x: lb.x != null ? lb.x : null,
        y: lb.y != null ? lb.y : null, editIdx: +b.dataset.idx };
      render();
      const en = document.getElementById("gallery-en");
      if (en && en.focus) en.focus();
    } break;
    case "gallery-label-cancel":
      galleryForm = { en: "", zh: "", x: null, y: null, editIdx: -1 }; render(); break;
    case "gallery-label-del": {
      const photo = galleryPhoto(view.id); if (!photo) break;
      photo.labels = (photo.labels || []).filter((_, i) => i !== +b.dataset.idx);
      galleryForm = { en: "", zh: "", x: null, y: null, editIdx: -1 };
      gallerySavePhoto(photo).then(() => render()).catch(() => render());
    } break;
    case "gallery-label-save": {
      const photo = galleryPhoto(view.id); if (!photo) break;
      const enEl = document.getElementById("gallery-en");
      const zhEl = document.getElementById("gallery-zh");
      const term = (enEl ? enEl.value : "").trim().toLowerCase();
      const zh = (zhEl ? zhEl.value : "").trim();
      if (!term) { galleryMsg = "先填英文单词，再加到照片上。"; render(); break; }
      const dict = GALLERY_DICT[term];
      const label = { term, zh: zh || (dict && dict.zh) || "",
        ipa: dict ? dict.ipa : "", ex: dict ? dict.ex : "", source: "manual" };
      if (galleryForm.x != null) { label.x = galleryForm.x; label.y = galleryForm.y; }
      photo.labels = photo.labels || [];
      if (galleryForm.editIdx >= 0 && photo.labels[galleryForm.editIdx]) {
        const old = photo.labels[galleryForm.editIdx];
        if (label.x == null && old.box) label.box = old.box;
        if (label.x == null && old.x != null) { label.x = old.x; label.y = old.y; }
        photo.labels[galleryForm.editIdx] = label;
      } else photo.labels.push(label);
      galleryForm = { en: "", zh: "", x: null, y: null, editIdx: -1 };
      /* Clear the live inputs too: PRESERVE_INPUTS would otherwise
         restore the just-saved word and invite a duplicate add. */
      if (enEl) enEl.value = ""; if (zhEl) zhEl.value = "";
      galleryMsg = label.zh
        ? `已加上「${term}」（${label.zh}）。点喇叭听发音，也可以加入生词复习。`
        : `已加上「${term}」。这个词不在自动词库里，点「改」补上中文后，才能加入生词复习。`;
      gallerySavePhoto(photo).then(() => render()).catch(() => render());
    } break;
    case "gallery-photo-del": {
      const photo = galleryPhoto(view.id); if (!photo) break;
      if (galleryDeleteArm !== photo.id) { galleryDeleteArm = photo.id; render(); break; }
      galleryDeleteArm = "";
      galleryTx("readwrite", st => st.delete(photo.id)).then(() => {
        galleryCache = (galleryCache || []).filter(p => p.id !== photo.id);
        galleryMsg = "照片已从本机图库删除。";
        goBack();
      }).catch(() => { galleryMsg = "删除没成功，再试一次。"; render(); });
    } break;
    case "export": {
      const name = "shuo-yingyu-backup-" + L.todayStr() + ".json";
      const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), state: S }, null, 1)],
        { type: "application/json" });
      const file = typeof File !== "undefined" ? new File([blob], name, { type: "application/json" }) : null;
      const downloadBackup = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      };
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: "起步说进度备份" })
          .catch(e => { if (!e || e.name !== "AbortError") downloadBackup(); });
      } else downloadBackup();
    } break;
  }
}
const PRESERVE_INPUTS = ["auth-email", "auth-password", "auth-otp-code", "review-input", "pattern-input",
  "quiz-input", "dict-input", "spell-input", "recall-input",
  "profile-nickname", "profile-bio", "note-w0", "note-w1", "note-w2",
  "note-pattern", "note-cause", "new-password", "gallery-en", "gallery-zh",
  "friend-search"];
/* Which page/question the on-screen inputs belong to. Preserving by id
   alone carried a correct pattern sentence into the substitution box
   (the one sentence that must differ from it) and into the next
   pattern; preserving only into an empty field also meant edits to
   prefilled profile/email fields — including clearing them — were
   overwritten by the old saved value on a background re-render.
   Retry counters (tries/qWrong/…) are deliberately excluded so a
   wrong answer keeps the typed text for fixing. */
let lastInputContext = null;
/* Shanghai date the current DOM was rendered for. The PWA is usually
   resumed, not reloaded: left open on 记录/资料 overnight, yesterday's
   render stayed up in the morning, so a word that became due today
   still showed term+meaning before its test (closed-book leak), and
   greeting/streak/due counts were yesterday's. */
let renderedOnDate = null;
function inputContextKey() {
  const s = S.resume && S.resume.sub ? S.resume.sub : {};
  return [view.name, view.id, view.day, view.stepIdx, s.idx, s.stage,
    s.phase, s.qIdx, s.seg, s.pos, s.currentQ, s.batchOffset, s.mode,
    s.secondRound ? 1 : "", s.queueDate, s.currentTerm,
    s.current && s.current.id,
    s.words && s.words[s.idx],
    s.retest && s.retest.pos].join("|");
}
function render() {
  clearTimeout(gameTimer); stopRecallTick(); stopReadingTick(); clearBedtimeTick();
  if (!CONTENT) return;
  /* Deleted views restored from stale history: normalize BEFORE the
     tab bar is computed below, or home lands with no bottom bar. */
  if (["welcome", "gallery", "photo"].includes(view.name))
    view = { name: "home" };
  else if (["account", "friends", "friend-profile"].includes(view.name))
    view = { name: "mine" };
  /* A breakpoint/view for a lesson that does not exist (imported/cloud/
     other-window resume.day 9999 — sanitize has no content to bound it
     against, or a junk history stepIdx) crashed every step renderer on
     the missing lesson. Fall back home; clear only the bogus-day
     breakpoint itself, a valid one survives a junk view. */
  const bogusFlowDay = view.name === "flow" &&
    (!STEPS[view.stepIdx] ||
     !CONTENT.lessons.some(l => l.day === view.day));
  if (bogusFlowDay) {
    if (S.resume && S.resume.day === view.day &&
        !CONTENT.lessons.some(l => l.day === S.resume.day)) {
      S.resume = null; save();
    }
    view = { name: "home" };
  }
  /* Any render after Shanghai midnight (a tap, speech finishing, a
     countdown) used to just stamp the new date here, erasing the stale
     marker before the minute tick / foreground refresh could run — the
     cross-day review insertion and yesterday-bedtime stop then never
     happened. Route the first render of a new day through the refresh. */
  if (renderedOnDate && renderedOnDate !== L.todayStr()) {
    refreshIfNewDay(); return;
  }
  renderedOnDate = L.todayStr();
  /* A background re-render (sync finish, no-sound banner, update check)
     must not wipe what the user is typing — but only within the same
     page/question context, where the typed value (even empty) wins
     over whatever the renderer prefilled. The context is compared
     after rendering because step renderers themselves initialise or
     prune the breakpoint fields it is built from. */
  const typed = {};
  for (const id of PRESERVE_INPUTS) {
    const el = document.getElementById(id);
    if (el) typed[id] = el.value;
  }
  /* Value alone is not enough: rebuilding the DOM destroys the focused
     input, so a background re-render (sync finishing, no-sound banner)
     closed the iOS keyboard mid-typing and lost the caret. Remember
     focus + selection too; restored below only in the same context,
     so a submit/page change never steals focus back. Selection access
     throws on some input types (email in Chrome) — guarded. */
  const active = document.activeElement;
  const focusId = active && PRESERVE_INPUTS.includes(active.id)
    ? active.id : null;
  let selStart = null, selEnd = null;
  if (focusId) {
    try { selStart = active.selectionStart; selEnd = active.selectionEnd; }
    catch (e) { /* focus restore still applies */ }
  }
  if (document.body && document.body.classList) {
    document.body.classList.toggle("flow-focus", view.name === "flow");
    document.body.classList.toggle("welcome-focus", view.name === "welcome");
  }
  const tabbar = document.getElementById("tabbar");
  if (tabbar) {
    const tab = activeTab();
    tabbar.hidden = !tab;
    document.querySelectorAll("[data-nav]").forEach(b => {
      const on = b.dataset.nav === tab;
      if (b.classList) b.classList.toggle("on", on);
      b.setAttribute && b.setAttribute("aria-current", on ? "page" : "false");
    });
  }
  if (view.name === "welcome") renderWelcome();
  else if (view.name === "home") renderHome();
  else if (view.name === "courses") renderCourses();
  else if (view.name === "bedtime") renderBedtime();
  else if (view.name === "gallery" || view.name === "photo") {
    /* Deleted gallery (boss 2026-12-21): a stale history snapshot can
       still restore this view. Normalize to home like welcome/account
       do — rendering home content under the gallery name left the tab
       bar hidden (or lit on the wrong tab). */
    view = { name: "home" }; renderHome();
  }
  else if (view.name === "records") renderRecords();
  else if (view.name === "mine") renderMine();
  else if (view.name === "more") { view = { name: "home" }; renderHome(); openDrawer(); }
  else if (view.name === "spotcheck") renderSpotcheck();
  else if (view.name === "reviewlist") renderReviewList();
  else if (view.name === "account") renderAccount();
  else if (view.name === "profile") renderProfile();
  else if (view.name === "friends") renderFriends();
  else if (view.name === "friend-profile") renderFriendProfile(view.id);
  else if (view.name === "privacy") renderPrivacy();
  else if (view.name === "resource") renderResource(view.id);
  else if (view.name === "lesson") renderLessonOverview(view.day);
  else if (["privacy-policy", "terms", "about"].includes(view.name))
    renderLegal(view.name);
  else if (view.name === "flow") {
    const key = STEPS[view.stepIdx][0];
    ({ review: renderReview, phoneme: renderPhoneme, vocab: renderVocab, pattern: renderPattern,
       listening: renderListening, reading: renderReading, quiz: renderQuiz, game: renderGame,
       notes: renderNotes })[key]();
  }
  else {
    /* Unknown view name (stale snapshot from another shell version):
       land home instead of a blank page with no tab bar. */
    view = { name: "home" }; renderHome();
  }
  if (storageFailed) {
    const banner = `<div class="feedback bad" role="alert">${inlineIcon("alert")}本机存储写不进去了` +
      `（空间满或隐私模式），关掉页面进度就会丢。先别关：去「记录」把进度存成备份文件。</div>`;
    /* insertAdjacentHTML keeps the just-bound handlers; innerHTML +=
       would reparse the page and strip every onclick. */
    if ($app.insertAdjacentHTML) $app.insertAdjacentHTML("afterbegin", banner);
    else $app.innerHTML = banner + $app.innerHTML;
  }
  const context = inputContextKey();
  if (context === lastInputContext) {
    for (const id in typed) {
      const el = document.getElementById(id);
      if (el) el.value = typed[id];
    }
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el && el.focus) {
        try { el.focus({ preventScroll: true }); }
        catch (e) { try { el.focus(); } catch (e2) {} }
        if (selStart != null && el.setSelectionRange) {
          try { el.setSelectionRange(selStart, selEnd); } catch (e) {}
        }
      }
    }
  }
  lastInputContext = context;
  /* An open 负一屏 must not keep stale widgets: bedtime ending or
     failing, an import, a night/voice toggle and background renders
     all land here — refresh it (scroll position is preserved). */
  if (drawerOpen) refreshDrawer();
}
/* One re-render when the Shanghai date has rolled over since the DOM
   was built (foreground resume next morning, or sitting open past
   midnight): due masking, greeting, streak and review queues all
   recompute for today. Same-day calls are no-ops, so returning from
   the share sheet / file picker never rebuilds the page. Yesterday's
   bedtime list stops instead of playing words that became due today. */
/* Left open mid-lesson overnight, the refresh used to re-render the
   interrupted step directly: today's due review (which startFlow
   inserts first) was bypassed for the whole remaining lesson, and the
   step's own content could leak due answers before their test. Insert
   the due review first, preserving the breakpoint exactly like
   startFlow does; completeStep returns to it afterwards. */
function insertCrossDayReview() {
  if (view.name !== "flow" || !(view.stepIdx > 0)) return;
  if (S.resume && S.resume.insertReview) return;
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const cur = currentLesson();
  if (!lesson || !cur || cur.day !== lesson.day) return;
  if (!dueItems().length || S.lastReviewDate === L.todayStr()) return;
  const prev = S.resume && S.resume.day === lesson.day &&
    S.resume.stepIdx === view.stepIdx ? S.resume : null;
  S.resume = { day: lesson.day, stepIdx: 0, sub: {}, insertReview: true,
    returnStepIdx: view.stepIdx, returnResume: prev };
  view = { ...view, stepIdx: 0, insertReview: true };
  save();
}
function refreshIfNewDay() {
  if (!CONTENT || !renderedOnDate || renderedOnDate === L.todayStr())
    return false;
  /* Only yesterday's list stops: bedtime started after midnight (its
     list was computed for today) must not be killed by the refresh
     its own first render triggers. */
  if (bedtimeState.playing && bedtimeState.startedOn !== L.todayStr())
    stopBedtime();
  insertCrossDayReview();
  renderedOnDate = L.todayStr(); /* render() would delegate back here */
  render();
  return true;
}

/* ---------- cloud update ---------- */
// Native shell (Capacitor APK/IPA): bundled content is only the offline
// fallback. When CONTENT_BASE_URL is configured, lessons/quiz/version are
// fetched network-first from the cloud host so new lessons ship without
// reinstalling the app; a new APK/IPA is needed only for native changes.
function isNativeShell() {
  return !!window.Capacitor ||
    location.protocol === "capacitor:" || location.protocol === "file:";
}
function contentUrl(name) {
  const base = (window.IELTS_CONFIG || {}).CONTENT_BASE_URL || "";
  return isNativeShell() && base
    ? base.replace(/\/?$/, "/") + "content/" + name
    : "content/" + name;
}
/* A hung fetch never rejects on weak signal. Remote (native-shell)
   content gets a cap so the bundled lessons actually take over instead
   of 正在打开课本… forever; same-origin web fetches stay uncapped
   because the SW already falls back to cache after 4s and a slow first
   download with no cache should be allowed to finish. */
async function fetchTimeout(url, opts, ms) {
  let controller = null;
  try { controller = new AbortController(); } catch (e) {}
  if (controller) opts = { ...opts, signal: controller.signal };
  let timer = null;
  try {
    return await Promise.race([fetch(url, opts), new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (controller) { try { controller.abort(); } catch (e) {} }
        reject(new Error("timeout"));
      }, ms);
    })]);
  } finally { clearTimeout(timer); }
}
async function fetchContent(name) {
  const url = contentUrl(name);
  try {
    const r = url === "content/" + name
      ? await fetch(url, { cache: "no-store" })
      : await fetchTimeout(url, { cache: "no-store" }, 6000);
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch (e) {
    if (url === "content/" + name) throw e;
    const r = await fetch("content/" + name); // bundled offline fallback
    return r.json();
  }
}
/* The update banner must NEVER be a dead end: bind working handlers first,
   whatever checkUpdate later decides. Old cached CSS once kept the banner
   visible forever while no onclick was bound (already-latest case). */
function bindUpdateFallback() {
  const banner = document.getElementById("update-banner");
  const btn = document.getElementById("update-btn");
  const dismiss = document.getElementById("update-dismiss");
  if (!banner || !btn) return;
  btn.disabled = false;
  btn.onclick = () => {
    if (updateReloading) return;
    btn.disabled = true; btn.textContent = "更新中…";
    banner.hidden = true;
    const v = (VERSION && VERSION.contentVersion) || Date.now();
    location.replace(location.pathname + "?v=" + encodeURIComponent(v));
  };
  if (dismiss) dismiss.onclick = () => { banner.hidden = true; };
}
/* Set while the update button drives its own reload, so the generic
   controllerchange handler does not race it with a second reload. */
let updateReloading = false;
/* Sequence of the latest checkUpdate: overlapping checks (boot,
   foreground resume, SW installed) can resolve out of order, and a
   check already in flight when the user taps 点此更新/✕ must not
   re-enable the button mid-update or re-show a dismissed banner. */
let checkUpdateSeq = 0;
async function checkUpdate() {
  /* A click already driving the update reload owns the banner:
     re-binding here (foreground resume / SW installed) re-enabled
     the button mid-update and swapped in the fallback handler. */
  if (updateReloading) return;
  /* Native shell: the bundled code can only change with a new APK/IPA,
     so the web update path can never deliver the newer appVersion it
     sees in the cloud version.json. Without this guard an installed
     APK behind the web shell auto-reloaded once per launch and kept
     a permanent banner whose button only reloaded the same bundled
     code. Content still updates network-first at boot; shell updates
     arrive with the next install package. */
  if (isNativeShell()) {
    const banner = document.getElementById("update-banner");
    if (banner) banner.hidden = true;
    bindUpdateFallback();
    return;
  }
  const seq = ++checkUpdateSeq;
  /* While the banner is visible it already has working handlers;
     swapping in the fallback during a recheck made ✕ hide-only
     (not remembered) and 点此更新 a plain reload until the fetch
     landed. Only (re)bind the fallback while hidden. */
  const bannerEl = document.getElementById("update-banner");
  if (!bannerEl || bannerEl.hidden) bindUpdateFallback();
  try {
    const res = await fetchTimeout(contentUrl("version.json"), { cache: "no-store" }, 8000);
    if (seq !== checkUpdateSeq || updateReloading) return;
    if (!res.ok) return;
    const remote = await res.json();
    if (seq !== checkUpdateSeq || updateReloading) return;
    /* Compare against the embedded SHELL_VERSION (code actually
       running). VERSION is just version.json fetched at boot, so the
       old comparison was server-vs-server: banner never showed while
       a stale cached shell kept running under a new version number.
       Content-only bumps need no shell reload (content is
       network-first), so only appVersion gates the update. */
    const dismissed = lsGet("ielts7-update-dismissed");
    if (!(remote.appVersion &&
          L.compareVersion(remote.appVersion, SHELL_VERSION) > 0)) {
      lsSet(LS_VER, JSON.stringify(remote));
      document.getElementById("update-banner").hidden = true;
      bindUpdateFallback(); /* even if somehow shown, click hides + reloads */
    } else if (dismissed === remote.contentVersion) {
      document.getElementById("update-banner").hidden = true;
      bindUpdateFallback();
    } else {
      document.getElementById("update-text").textContent =
        `有新版本，点右边按钮更新（不会丢进度）：${remote.notes || ""}`;
      document.getElementById("update-banner").hidden = false;
      const btn = document.getElementById("update-btn");
      btn.disabled = false; btn.textContent = "点此更新";
      const performUpdate = async () => {
        if (updateReloading) return;
        btn.disabled = true; btn.textContent = "更新中…";
        updateReloading = true;
        try {
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
              /* reg.update() can hang on a hung network; the cache-busting
                 reload below is the real update path, so cap the wait. */
              await Promise.race([reg.update().catch(() => {}),
                new Promise(r => setTimeout(r, 8000))]);
              /* A just-found worker is still installing (precaching),
                 not waiting yet: give it a bounded chance to finish so
                 SKIP_WAITING and the new precache are actually ready. */
              const installing = reg.installing;
              if (installing && installing.state !== "installed" &&
                  installing.state !== "redundant") {
                await Promise.race([
                  new Promise(r => installing.addEventListener("statechange", () => {
                    if (installing.state === "installed" ||
                        installing.state === "redundant") r();
                  })),
                  new Promise(r => setTimeout(r, 8000))]);
              }
              if (reg.waiting) {
                const changed = new Promise(r =>
                  navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }));
                reg.waiting.postMessage({ type: "SKIP_WAITING" });
                await Promise.race([changed,
                  new Promise(r => setTimeout(r, 1500))]);
              }
            }
            /* Drop only our own stale caches, keeping the new version's
               precache: deleting every cache (the old code) also wiped
               the offline lessons, so a network drop during the update
               reload left nothing to open, and it deleted other apps'
               caches on the same origin too. Versioned asset URLs make
               the kept cache safe. But only drop the current shell
               once the new precache really holds one: if the new
               worker is still installing (or its precache failed),
               the keep cache is missing/empty and deleting now risks
               the same nothing-to-open reload. Keeping the old cache
               is safe, and the new worker's activate cleans stale
               caches when it takes over. */
            if (window.caches) {
              const keep = "shuo-yingyu-v" + remote.appVersion;
              const names = await caches.keys();
              let keepReady = false;
              if (names.includes(keep)) {
                const keepCache = await caches.open(keep);
                keepReady = !!(await keepCache.match("index.html"));
              }
              if (keepReady)
                for (const k of names)
                  if (k.startsWith("shuo-yingyu-") && k !== keep)
                    await caches.delete(k);
            }
          }
        } catch (e) { /* still reload below */ }
        lsSet(LS_VER, JSON.stringify(remote));
        /* Cache-busting reload so iOS cannot serve the old shell again. */
        location.replace(location.pathname + "?v=" +
          encodeURIComponent(remote.contentVersion));
      };
      btn.onclick = performUpdate;
      document.getElementById("update-dismiss").onclick = () => {
        lsSet("ielts7-update-dismissed", remote.contentVersion);
        document.getElementById("update-banner").hidden = true;
      };
      /* Auto-update once per session per version: a stale shell should
         heal itself on open, not wait for a banner tap (the banner
         path was broken for ages and users ran old code under a new
         version number). The session guard prevents a reload loop if
         a deploy is briefly inconsistent; then the banner stays as
         the manual path. Progress is in localStorage, untouched. */
      try {
        const guard = "ielts7-auto-update-" + remote.appVersion;
        if (!sessionStorage.getItem(guard)) {
          sessionStorage.setItem(guard, "1");
          performUpdate();
        }
      } catch (e) { /* private mode: banner remains */ }
    }
  } catch (e) { /* offline: keep cached content */ }
}

/* ---------- boot ---------- */
async function boot() {
  /* No-login local mode: ignore any old email-link hash, never sync.
     auth-query-strip: confirmation/recovery links can also land with
     the credential in the query (?code= / ?token_hash= / error_*);
     stripping only the hash left it in the address bar and in every
     history entry writeHistory writes. Drop auth params, keep ?v=. */
  try {
    const params = new URLSearchParams(location.search || "");
    let dirty = !!location.hash;
    for (const k of ["code", "token_hash", "access_token", "refresh_token",
                     "error", "error_code", "error_description"]) {
      if (params.has(k)) { params.delete(k); dirty = true; }
    }
    if (dirty) {
      const qs = params.toString();
      history.replaceState(null, "",
        location.pathname + (qs ? "?" + qs : ""));
    }
  } catch (e) {
    if (location.hash) {
      try { history.replaceState(null, "", location.pathname + location.search); }
      catch (e2) { location.hash = ""; }
    }
  }
  try {
    const [lessons, quiz, version] = await Promise.all([
      fetchContent("lessons.json"),
      fetchContent("quiz.json"),
      fetchContent("version.json")]);
    CONTENT = lessons; QUIZ = quiz; VERSION = version;
    migratePhonemeQueue();
    if (view.name === "home" && shouldWelcome()) view = { name: "welcome" };
    try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch (e) {}
    writeHistory(false);
    /* Version lives in account page small print, not on the home footer. */
    /* Marker always tracks the version that actually loaded. */
    lsSet(LS_VER, JSON.stringify(version));
    render(); checkUpdate();
    /* Another window/tab of the app saved newer progress: adopt it
       instead of later overwriting it with this window's stale copy. */
    window.addEventListener("storage", e => {
      if (e && e.key === LS_KEY) adoptExternalState(e.newValue, e.oldValue);
      /* Login/logout in another window: reflect it here instead of
         showing (and syncing as) the stale account until next tap. */
      else if (e && e.key === "ielts7-session-v1") render();
      /* night-multitab: 夜晚护眼 lives outside S, so adopting state
         never carried it — toggling night in another window left this
         one in the old theme while its switch (read fresh from
         storage on render) showed the new state. Follow the key. */
      else if (e && e.key === LS_NIGHT) { applyNight(); render(); }
    });
    /* Phone/browser back gesture walks the same stack as ← 返回. */
    window.addEventListener("popstate", e => {
      if (suppressPop) { suppressPop = false; return; }
      /* Back gesture with the 负一屏 open closes the drawer only;
         re-push the current entry so the page underneath stays. */
      if (drawerOpen) { closeDrawer(); writeHistory(true); return; }
      stopRecording();
      const st = e && e.state;
      if (st && st.ielts && st.view) {
        view = st.view; navStack = st.stack || []; historyDepth = st.depth || 0;
        /* Browser forward can resurrect the flow snapshot from when the
           step was entered; if the breakpoint has moved on, re-entering it
           would re-grade answers and overwrite notes. Land on the real
           current step instead (or home when the lesson is finished). */
        if (view.name === "flow") {
          const r = S.resume;
          if (r && (r.day !== view.day || r.stepIdx !== view.stepIdx))
            view = { name: "flow", day: r.day, stepIdx: r.stepIdx };
          else if (!r) view = { name: "home" };
        }
        if (view.name === "welcome" && !shouldWelcome()) view = { name: "home" };
        /* The phone back gesture is a page leave like navigate/goBack:
           plain narration (a listening line, a word) must not keep
           reading over the page it lands on — only stopBedtime ran
           here, and it cancels speech only while bedtime is playing.
           Landing back on the bedtime page while bedtime is playing
           keeps it playing (cancelling would wedge the loop silent). */
        if (view.name !== "bedtime" || !bedtimeState.playing) stopSpeech();
        if (view.name !== "bedtime") stopBedtime();
        render();
        restoreScroll(view);
      } else {
        stopSpeech(); stopBedtime();
        view = { name: shouldWelcome() ? "welcome" : "home" };
        navStack = []; historyDepth = 0; render(); restoreScroll(view);
      }
    });
    document.addEventListener("visibilitychange", () => {
      /* Backgrounded/locked: the mic must not keep recording either. */
      if (document.hidden) { clearTimeout(gameTimer); stopRecallTick(); stopReadingTick(); clearBedtimeTick(); stopRecording(); return; }
      /* Frozen in the background while another window studied: storage
         events may have been missed, so re-read before any tap can
         save this window's stale copy over the newer progress. */
      adoptExternalState(lsGet(LS_KEY));
      checkUpdate();
      refreshIfNewDay();
      /* Same missed-event gap for 夜晚护眼: a toggle in another
         window while this one was frozen must land on resume. */
      if (document.documentElement &&
          (document.documentElement.dataset.night === "1") !== nightOn()) {
        applyNight(); render();
      }
      /* Coming back from a call / app switch mid-recall-round: the 15s
         clock was not really running for the player, so restart it
         instead of letting the suspended timer grade a timeout. */
      if (view.name === "flow" && STEPS[view.stepIdx][0] === "game" &&
          S.resume && S.resume.sub && S.resume.sub.mode === "recall" &&
          !S.resume.sub.feedback && S.resume.sub.deadline) {
        S.resume.sub.deadline = Date.now() + 15000; save(); render();
      }
      /* Hiding stopped the reading/bedtime countdown ticks and nothing
         re-armed them on return, so both lines stayed frozen at the
         pre-switch seconds until some other tap re-rendered (the
         bedtime remaining time included). Re-render just those two
         screens: readAt/endsAt are preserved, so no wait restarts,
         and other screens keep any half-typed input untouched. */
      else if (view.name === "bedtime" ||
          (view.name === "flow" && STEPS[view.stepIdx][0] === "reading"))
        render();
    });
    /* Sitting open past Shanghai midnight never fires visibilitychange;
       a cheap minute tick catches the date rollover (no-op same-day). */
    const dayTimer = setInterval(refreshIfNewDay, 60000);
    if (dayTimer && dayTimer.unref) dayTimer.unref();
  } catch (e) {
    $app.innerHTML = `<div class="card"><h2>课本没打开</h2>
      <p>第一次打开需要联网把课程下载下来，之后没网也能学。检查一下网络，再点下面重试。你的进度不会丢。</p>
      <button class="big-start primary" onclick="location.reload()">再试一次</button></div>`;
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (nw) nw.addEventListener("statechange", () => {
          if (nw.state === "installed" && navigator.serviceWorker.controller) checkUpdate();
        });
      });
    }).catch(() => { /* file:// or unsupported: app still works online */ });
    /* Reload only when an updated SW replaces an old one; the first
       install's clients.claim() must not reload the page under the user. */
    const hadController = !!navigator.serviceWorker.controller;
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      /* The update button reloads itself (cache-busting URL); don't race it. */
      if (updateReloading) return;
      if (hadController && !refreshing) { refreshing = true; location.reload(); }
    });
  }
}
/* Scroll-driven liquid glass (boss 2026-12-21 12:14: scrolling had no
   dynamic effect). Root cause: no scroll listener existed, the ambient
   field was a fixed static gradient and every glass value was hard
   coded. Fix: passive scroll + rAF writes --scroll-p/-y/-vel/-abs and
   --sheen on :root (transform/opacity/gradient only, iPhone-cheap);
   CSS turns those into top-bar dissolve, tab-bar liquid stretch and
   flowing highlight, ambient parallax, sweeping card sheen. Cards
   liquid-rise via IntersectionObserver. Reduced-motion: fully off.
   Any failure here must never break learning, hence the guard. */
(function initScrollGlass() {
  try {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const root = document.documentElement;
    if (!root || !root.style || !root.style.setProperty) return;
    if (window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
    let lastY = window.scrollY || 0, vel = 0, targetVel = 0, raf = 0, lastT = 0;
    function apply() {
      const y = Math.max(0, window.scrollY || 0);
      root.style.setProperty("--scroll-p", clamp(y / 140, 0, 1).toFixed(3));
      root.style.setProperty("--scroll-y", Math.min(y, 1200).toFixed(1) + "px");
      root.style.setProperty("--scroll-vel", vel.toFixed(3));
      root.style.setProperty("--scroll-abs", Math.abs(vel).toFixed(3));
      root.style.setProperty("--sheen", (0.5 + 0.5 * Math.sin(y / 140)).toFixed(3));
    }
    function frame(t) {
      raf = 0;
      const dt = lastT ? Math.min(50, t - lastT) : 16;
      lastT = t;
      vel += (targetVel - vel) * 0.5;
      targetVel *= Math.pow(0.92, dt / 16.7);
      if (Math.abs(targetVel) < 0.01) targetVel = 0;
      if (Math.abs(vel) < 0.01 && !targetVel) vel = 0;
      apply();
      if (vel || targetVel) raf = requestAnimationFrame(frame);
      else lastT = 0;
    }
    function kick() {
      if (!raf && typeof requestAnimationFrame === "function")
        raf = requestAnimationFrame(frame);
    }
    window.addEventListener("scroll", () => {
      const y = window.scrollY || 0;
      targetVel = clamp((y - lastY) / 18, -1, 1);
      lastY = y;
      kick();
    }, { passive: true });
    window.addEventListener("resize", kick, { passive: true });
    apply();
    /* Cards liquid-rise into view; re-scan after each render. */
    const SEL = "main .card:not(.flow-card), main .catalog-lesson," +
      " main .home-hero, main .home-tile, main .menu-list, main .group-card";
    let io = null;
    if (typeof IntersectionObserver === "function") {
      io = new IntersectionObserver(entries => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("in");
          io.unobserve(e.target);
          setTimeout(() => {
            e.target.classList.add("settled");
            if (e.target.style) e.target.style.transitionDelay = "";
          }, 800);
        }
      }, { rootMargin: "0px 0px -6% 0px", threshold: 0.08 });
    }
    function scan() {
      if (!document.querySelectorAll) return;
      let n = 0;
      for (const el of document.querySelectorAll(SEL)) {
        if (!el.classList || el.classList.contains("reveal")) continue;
        el.classList.add("reveal");
        /* Stagger only what is already on screen; rows scrolled to
           later must not wait on a delay. */
        if (el.style && el.getBoundingClientRect &&
            el.getBoundingClientRect().top < (window.innerHeight || 800))
          el.style.transitionDelay = Math.min(n++ * 45, 225) + "ms";
        if (io) io.observe(el);
        else { el.classList.add("in"); el.classList.add("settled"); }
      }
    }
    scan();
    if (typeof MutationObserver === "function" && document.getElementById) {
      const app = document.getElementById("app");
      if (app) new MutationObserver(scan).observe(app,
        { childList: true, subtree: true });
    }
  } catch (e) { /* glass dynamics must never break learning */ }
})();

/* Tab lens + drag gesture (pass 18 lens, pass 23 drag — boss
   13:33: "bottom bar can't slide-switch, only click; I asked for
   software, not a webpage"). The lens is now a physical object:
   press and drag along the bar and it follows the finger on a
   spring (lag + velocity stretch/squash, icons tint primary and
   magnify as it passes over them), release projects momentum and
   snaps to the nearest tab, switching page. Plain click still
   works: lens starts moving on pointerdown (respond on press),
   click navigates as before. One spring drives every lens move
   (click slide, drag, snap, keyboard) so motion is always
   interruptible from the current on-screen value with velocity
   carried through — no CSS transition fighting the gesture.
   touch-action:none (CSS) keeps the drag from scrolling the
   page. Reduced-motion: lens tracks the finger directly, no
   stretch/overshoot. Any failure must never break learning. */
(function initTabLens() {
  try {
    if (typeof document === "undefined" || !document.getElementById) return;
    const bar = document.getElementById("tabbar");
    if (!bar || !bar.querySelector || !bar.querySelectorAll) return;
    const lens = bar.querySelector(".tab-lens");
    if (!lens || !lens.style || !lens.style.setProperty) return;
    const btns = () => Array.from(bar.querySelectorAll("[data-nav]"));
    const reduced = typeof window !== "undefined" && window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let x = null, v = 0, target = null, raf = 0, lastT = 0;
    let pressed = false, dragging = false, pointerId = null;
    let startX = 0, suppressClick = false, nearIdx = -1;
    let lastMoveT = 0, lastMoveX = null;
    const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
    let cachedCenters = null;
    function centers() {
      /* Cached: reading offsetLeft/Width every animation frame
         after writing styles forces reflow each frame and can
         saturate the main thread under backdrop blur. Layout
         only changes on resize / tab-bar show, both re-measure. */
      if (cachedCenters) return cachedCenters;
      const cs = btns().filter(b => b.offsetWidth)
        .map(b => ({ btn: b, left: b.offsetLeft, w: b.offsetWidth,
                     c: b.offsetLeft + b.offsetWidth / 2 }));
      if (cs.length) cachedCenters = cs;
      return cs;
    }
    function paint() {
      if (x === null) return;
      const lag = target === null ? 0 : target - x;
      const stretch = reduced ? 0 :
        Math.min(0.26, Math.abs(lag) / 260 + Math.abs(v) / 2400);
      const growX = pressed ? 1.05 : 1, growY = pressed ? 1.12 : 1;
      const px = x.toFixed(1) + "px";
      const psx = (growX + stretch).toFixed(3);
      const psy = Math.max(0.8, growY - stretch * 0.55).toFixed(3);
      if (paint._x !== px) { paint._x = px;
        lens.style.setProperty("--lens-x", px); }
      if (paint._sx !== psx) { paint._sx = psx;
        lens.style.setProperty("--lens-sx", psx); }
      if (paint._sy !== psy) { paint._sy = psy;
        lens.style.setProperty("--lens-sy", psy); }
      /* Specular highlight flows with motion direction/speed. */
      const glow = (50 + clamp(v / 28, -38, 38)).toFixed(1) + "%";
      if (paint._glow !== glow) { paint._glow = glow;
        lens.style.setProperty("--lens-glow", glow); }
      /* Icons tint + magnify by lens proximity, sequentially as
         the lens passes — state readable without reading labels. */
      const cs = centers();
      if (!cs.length) return;
      const lc = x + cs[0].w / 2;
      let best = 0, bestD = 1e9;
      cs.forEach((it, i) => {
        let t = clamp(1 - Math.abs(lc - it.c) / (it.w * 0.95), 0, 1);
        t = t * t * (3 - 2 * t);
        const ts = t.toFixed(3);
        if (it.btn._tint !== ts) { it.btn._tint = ts;
          it.btn.style.setProperty("--tab-tint", ts); }
        const d = Math.abs(lc - it.c);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (dragging && best !== nearIdx) {
        nearIdx = best;
        if (typeof navigator !== "undefined" && navigator.vibrate)
          try { navigator.vibrate(4); } catch (e) {}
      }
    }
    function frame(t) {
      raf = 0;
      if (x === null || target === null) return;
      const dt = clamp((t - lastT) / 1000, 0.001, 0.034);
      lastT = t;
      if (reduced || dragging) { x = target;
        if (reduced) v = 0; else v *= Math.exp(-dt * 9); }
      else {
        /* Dragging: stiffer, slight under-damp for liquid lag.
           Settling after release/click: softer with bounce, the
           gesture's velocity hands straight into the spring. */
        const omega = dragging ? 24 : 19;
        const zeta = dragging ? 1.0 : 0.72;
        const steps = 3, h = dt / steps;
        for (let i = 0; i < steps; i++) {
          v += (omega * omega * (target - x) - 2 * zeta * omega * v) * h;
          x += v * h;
        }
      }
      paint();
      if (Math.abs(target - x) > 0.4 || Math.abs(v) > 6) {
        raf = requestAnimationFrame(frame);
      } else if (!pressed) {
        x = target; v = 0; paint();
        if (bar.classList && bar.classList.contains("tinting"))
          bar.classList.remove("tinting");
        btns().forEach(b => { b._tint = null;
          b.style.removeProperty("--tab-tint"); });
      }
      /* Pressed and settled: stop the loop (pointermove kicks it
         again). Continuing while pressed meant one lost
         pointerup left rAF painting forever and froze the page
         after release/click in live verification. */
    }
    function kick() {
      if (bar.classList) bar.classList.add("tinting");
      if (!raf && typeof requestAnimationFrame === "function") {
        lastT = performance.now();
        raf = requestAnimationFrame(frame);
      }
    }
    function goTo(btn, instant) {
      if (!btn || !btn.offsetWidth) return;
      lens.style.width = (btn.offsetWidth - 16) + "px";
      target = btn.offsetLeft;
      if (instant || x === null) { x = target; v = 0; paint(); return; }
      /* Already settled on this tab: do not kick. The settle path
         removes .tinting, which the MutationObserver sees and calls
         sync() again — kicking here looped rAF forever and froze
         the page after every tab switch (caught in live drag
         verification, pass 23). */
      if (Math.abs(target - x) < 0.5 && Math.abs(v) < 6 && !pressed) {
        x = target; v = 0; paint(); return;
      }
      kick();
    }
    function sync(instant) {
      if (dragging || pressed) return;
      goTo(bar.querySelector("button.on") ||
        bar.querySelector("[data-nav]"), instant);
    }
    /* Page-swipe drives the lens by fractional tab index so the
       glass slides in sync with the finger across pages. */
    if (typeof window !== "undefined") {
      window.__lensFrac = f => {
        const cs = centers(); if (!cs.length) return;
        const i0 = clamp(Math.floor(f), 0, cs.length - 1);
        const i1 = clamp(i0 + 1, 0, cs.length - 1);
        const t = clamp(f - i0, 0, 1);
        lens.style.width = (cs[0].w - 16) + "px";
        x = target = cs[i0].left + (cs[i1].left - cs[i0].left) * t;
        v = 0;
        if (bar.classList) bar.classList.add("tinting");
        paint();
      };
      window.__lensSync = () => sync(false);
    }
    sync(true);
    if (typeof requestAnimationFrame === "function")
      requestAnimationFrame(() => {
        if (bar.classList) bar.classList.add("lens-ready");
        sync(true);
      });
    else if (bar.classList) bar.classList.add("lens-ready");
    if (bar.addEventListener) {
      bar.addEventListener("pointerdown", e => {
        const btn = e.target && e.target.closest &&
          e.target.closest("[data-nav]");
        if (!btn || pointerId !== null) return;
        pointerId = e.pointerId;
        /* Interruptible: grabbing mid-animation keeps current x/v,
           the spring hands over with no jump. */
        pressed = true; dragging = false; startX = e.clientX;
        lastMoveT = performance.now(); lastMoveX = x;
        nearIdx = btns().indexOf(bar.querySelector("button.on"));
        cachedCenters = null; centers();
        try { btn.setPointerCapture(e.pointerId); } catch (err) {}
        if (bar.classList) bar.classList.add("pressed");
        goTo(btn, false); /* respond on press, not release */
      });
      bar.addEventListener("pointermove", e => {
        if (!pressed || e.pointerId !== pointerId) return;
        if (e.getCoalescedEvents) {
          const evs = e.getCoalescedEvents();
          if (evs && evs.length) e = evs[evs.length - 1];
        }
        if (!dragging && Math.abs(e.clientX - startX) < 3) return;
        const cs = centers();
        if (!cs.length) return;
        if (!dragging) {
          dragging = true;
          if (bar.classList) bar.classList.add("dragging");
        }
        const rect = bar.getBoundingClientRect();
        const rel = e.clientX - rect.left;
        const c = clamp(rel, cs[0].c, cs[cs.length - 1].c);
        lens.style.width = (cs[0].w - 16) + "px";
        target = c - cs[0].w / 2; /* lens centre glued to finger */
        /* 1:1 follow: paint in the move handler itself, no rAF
           wait, no spring lag while the finger is down. Velocity
           is tracked (smoothed) for stretch + release momentum. */
        const now = performance.now();
        const dtm = Math.max(1, now - lastMoveT) / 1000;
        if (lastMoveX !== null && !reduced) {
          const instV = (target - lastMoveX) / dtm;
          v = v * 0.55 + instV * 0.45;
        }
        lastMoveT = now; lastMoveX = target;
        x = target;
        if (bar.classList) bar.classList.add("tinting");
        paint();
        kick(); /* keeps tint/glow decaying if finger pauses */
      });
      const release = (e, cancelled) => {
        if (!pressed || e.pointerId !== pointerId) return;
        pressed = false; pointerId = null;
        if (bar.classList) bar.classList.remove("pressed");
        if (!dragging) { kick(); return; } /* plain tap: click navs */
        dragging = false;
        if (bar.classList) bar.classList.remove("dragging");
        suppressClick = true; /* the drag must not also click */
        setTimeout(() => { suppressClick = false; }, 350);
        const cs = centers();
        if (!cs.length) return;
        if (cancelled) { sync(false); return; }
        /* Momentum projection, clamped (pass 112): v*0.16 capped
           90px overshot in live fast-drag — finger lifted on
           记录, lens snapped to 我的. Projection now maxes at
           45% of a tab width so it can tip a near-midpoint
           release but never skip past the tab under the finger,
           and stale velocity (finger paused >90ms) is dropped. */
        if (performance.now() - lastMoveT > 90) v = 0;
        const lc = x + cs[0].w / 2 +
          clamp(v * 0.07, -cs[0].w * 0.45, cs[0].w * 0.45);
        let best = cs[0], bestD = 1e9;
        for (const it of cs) {
          const d = Math.abs(lc - it.c);
          if (d < bestD) { bestD = d; best = it; }
        }
        goTo(best.btn, false);
        if (typeof navigator !== "undefined" && navigator.vibrate)
          try { navigator.vibrate(8); } catch (err) {}
        if (!best.btn.classList.contains("on")) {
          authMsg = "";
          navigate({ name: best.btn.dataset.nav }, { tab: true });
        }
      };
      bar.addEventListener("pointerup", e => release(e, false));
      bar.addEventListener("pointercancel", e => release(e, true));
      bar.addEventListener("lostpointercapture",
        e => release(e, true));
      bar.addEventListener("click", e => {
        if (suppressClick) {
          e.preventDefault();
          e.stopPropagation();
          suppressClick = false;
        }
      }, true);
    }
    if (typeof MutationObserver === "function")
      new MutationObserver(muts => {
        if (muts.some(m => m.target !== bar)) sync(false);
      }).observe(bar,
        { attributes: true, attributeFilter: ["class"], subtree: true });
    if (typeof window !== "undefined" && window.addEventListener)
      window.addEventListener("resize", () => {
        cachedCenters = null; sync(true);
      }, { passive: true });
  } catch (e) { /* lens must never break learning */ }
})();

/* Page swipe (boss 2026-12-24): left/right swipe across the main
   pages 学习→课程→记录→我的, page follows the finger, lens slides
   in sync, release snaps by distance or flick velocity. Right-swipe
   on 学习 pulls the 负一屏 drawer instead of rubber-banding.
   Only on SWIPE_PAGES root pages — flow/sub-pages keep their own
   gestures and ← 返回. Vertical scroll wins: touch-action:pan-y
   (CSS) plus an angle check that aborts to scrolling; the tab bar
   keeps its own drag (separate element, never reaches here). */
(function initPageSwipe() {
  try {
    if (typeof document === "undefined" || !document.getElementById) return;
    const app = document.getElementById("app");
    if (!app || !app.addEventListener) return;
    const reduced = typeof window !== "undefined" && window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let pid = null, sx = 0, sy = 0, dx = 0, active = false, dead = false,
      drawerDrag = false;
    let lastT = 0, lastX = 0, vel = 0, suppressClick = false;
    function clearTransform(animate) {
      if (!app.style) return;
      app.style.transition = animate && !reduced ? "transform .28s cubic-bezier(.32,.72,.24,1)" : "";
      app.style.transform = "";
      if (animate) setTimeout(() => { if (app.style) app.style.transition = ""; }, 300);
    }
    app.addEventListener("pointerdown", e => {
      if (pid !== null || !SWIPE_PAGES.includes(view.name)) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const t = e.target;
      if (t && t.closest && t.closest("input,textarea,select,label,[contenteditable]")) return;
      /* Never steal a horizontal scroller's gesture. */
      let el = t;
      while (el && el !== app) {
        if (el.scrollWidth > el.clientWidth + 4 && el.clientWidth > 0) {
          const ox = typeof getComputedStyle === "function" ?
            getComputedStyle(el).overflowX : "";
          if (ox === "auto" || ox === "scroll") return;
        }
        el = el.parentElement;
      }
      pid = e.pointerId; sx = lastX = e.clientX; sy = e.clientY;
      dx = 0; active = false; dead = false; drawerDrag = false;
      vel = 0; lastT = performance.now();
    });
    app.addEventListener("pointermove", e => {
      if (e.pointerId !== pid || dead) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (!active) {
        if (Math.abs(my) > 12 && Math.abs(my) >= Math.abs(mx)) { dead = true; return; }
        if (Math.abs(mx) < 12 || Math.abs(mx) < Math.abs(my) * 1.4) return;
        active = true;
        drawerDrag = view.name === "home" && mx > 0 && !drawerOpen;
        if (drawerDrag) refreshDrawer();
        if (app.style) app.style.transition = "";
        try { app.setPointerCapture(pid); } catch (err) {}
      }
      const idx = SWIPE_PAGES.indexOf(view.name);
      const edge = (idx === 0 && mx > 0) ||
        (idx === SWIPE_PAGES.length - 1 && mx < 0);
      dx = drawerDrag ? mx : edge ? mx * 0.35 : mx;
      if (drawerDrag) {
        const dw = Math.min(window.innerWidth * 0.84, 430) || 320;
        setDrawer(Math.max(0, mx) / dw, false);
      }
      const now = performance.now();
      const dt = Math.max(1, now - lastT) / 1000;
      vel = vel * 0.6 + ((e.clientX - lastX) / dt) * 0.4;
      lastT = now; lastX = e.clientX;
      if (app.style && !reduced && !drawerDrag)
        app.style.transform = "translateX(" + dx.toFixed(1) + "px)";
      if (typeof window !== "undefined" && window.__lensFrac) {
        const W = (window.innerWidth || 390);
        window.__lensFrac(Math.min(3, Math.max(0, idx - mx / W)));
      }
      if (e.cancelable) e.preventDefault();
    });
    const release = (e, cancelled) => {
      if (e.pointerId !== pid) return;
      const wasActive = active;
      pid = null; active = false;
      if (!wasActive) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 350);
      const idx = SWIPE_PAGES.indexOf(view.name);
      if (performance.now() - lastT > 90) vel = 0;
      if (drawerDrag) {
        drawerDrag = false;
        const dw = Math.min(window.innerWidth * 0.84, 430) || 320;
        if (!cancelled && (dx > dw * 0.32 || (dx > 40 && vel > 520))) openDrawer();
        else closeDrawer();
        dx = 0; return;
      }
      let next = idx;
      if (!cancelled) {
        if (dx < -64 || (dx < -40 && vel < -520)) next = idx + 1;
        else if (dx > 64 || (dx > 40 && vel > 520)) next = idx - 1;
      }
      next = Math.min(SWIPE_PAGES.length - 1, Math.max(0, next));
      clearTransform(next === idx);
      if (next !== idx) {
        const dir = next > idx ? "swipe-in-left" : "swipe-in-right";
        navigate({ name: SWIPE_PAGES[next] }, { tab: true });
        if (!reduced && app.classList) {
          app.classList.remove("swipe-in-left", "swipe-in-right");
          void app.offsetWidth;
          app.classList.add(dir);
          setTimeout(() => app.classList && app.classList.remove(dir), 340);
        }
      } else if (typeof window !== "undefined" && window.__lensSync) {
        window.__lensSync();
      }
      dx = 0;
    };
    app.addEventListener("pointerup", e => release(e, false));
    app.addEventListener("pointercancel", e => release(e, true));
    app.addEventListener("click", e => {
      if (suppressClick) { e.preventDefault(); e.stopPropagation(); suppressClick = false; }
    }, true);
  } catch (e) { /* swipe must never break learning */ }
})();

/* 负一屏 drawer gestures: tap the dimmed right side or swipe left
   on the drawer/overlay to close; vertical scroll inside stays. */
(function initDrawer() {
  try {
    if (typeof document === "undefined" || !document.getElementById) return;
    const d = document.getElementById("more-drawer");
    const o = document.getElementById("more-overlay");
    if (!d || !o) return;
    setDrawer(0, false);
    let pid = null, sx = 0, sy = 0, dx = 0, active = false, dead = false,
      lastT = 0, lastX = 0, vel = 0, fromOverlay = false, suppressClick = false;
    const down = (e, overlay) => {
      if (pid !== null || !drawerOpen) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pid = e.pointerId; sx = lastX = e.clientX; sy = e.clientY;
      dx = 0; active = false; dead = false; vel = 0;
      fromOverlay = overlay; lastT = performance.now();
    };
    const move = e => {
      if (e.pointerId !== pid || dead) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (!active) {
        if (Math.abs(my) > 12 && Math.abs(my) >= Math.abs(mx)) { dead = true; return; }
        if (Math.abs(mx) < 12 || Math.abs(mx) < Math.abs(my) * 1.4) return;
        active = true;
      }
      dx = Math.min(0, mx);
      const now = performance.now();
      vel = vel * 0.6 + ((e.clientX - lastX) / Math.max(1, now - lastT) * 1000) * 0.4;
      lastT = now; lastX = e.clientX;
      const dw = d.clientWidth || 320;
      setDrawer(1 + dx / dw, false);
      if (e.cancelable) e.preventDefault();
    };
    const up = (e, cancelled) => {
      if (e.pointerId !== pid) return;
      const wasActive = active, wasOverlay = fromOverlay;
      pid = null; active = false;
      if (!wasActive) { if (wasOverlay && !cancelled) closeDrawer(); return; }
      /* The drag started on a button: without this the release
         click fired it — swipe-to-close also navigated/flipped. */
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 350);
      const dw = d.clientWidth || 320;
      if (!cancelled && (dx < -dw * 0.28 || (dx < -40 && vel < -520))) closeDrawer();
      else { drawerOpen = true; setDrawer(1, true); }
      dx = 0;
    };
    d.addEventListener("pointerdown", e => down(e, false));
    o.addEventListener("pointerdown", e => down(e, true));
    d.addEventListener("click", e => {
      if (suppressClick) { e.preventDefault(); e.stopPropagation(); suppressClick = false; }
    }, true);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", e => up(e, false));
    document.addEventListener("pointercancel", e => up(e, true));
  } catch (e) { /* drawer must never break learning */ }
})();
boot();
