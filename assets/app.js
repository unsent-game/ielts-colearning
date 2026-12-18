"use strict";
const L = window.IeltsLogic;
const Sync = window.IeltsSync;
const account = window.IeltsAccount.createAccount(window.IELTS_CONFIG || {});
const $app = document.getElementById("app");
const LS_KEY = "ielts7-state-v1";
const LS_VER = "ielts7-version-v1";
let CONTENT = null, QUIZ = null, VERSION = null;
let syncConflict = null, syncStatus = "", authMsg = "";
let view = { name: "home" };
let noSound = false, bedtimeTimer = null, gameTimer = null, recorder = null, recChunks = [], recUrl = null;

function freshState() {
  return { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0, gameCorrect: 0, byCategory: [] },
    quizDone: {}, notes: {}, activityDates: [], carryVocab: [], resume: null, seeded: false, started: false,
    profile: Sync.defaultProfile(), _meta: { updatedAt: null } };
}
let S = loadState();
function loadState() {
  try { const raw = localStorage.getItem(LS_KEY); if (raw) return Object.assign(freshState(), JSON.parse(raw)); }
  catch (e) { /* corrupted storage -> fresh */ }
  return freshState();
}
const LS_SYNC = "ielts7-sync-v1";
function syncMeta() {
  try { return JSON.parse(localStorage.getItem(LS_SYNC) || "{}"); } catch (e) { return {}; }
}
function setSyncMeta(m) { localStorage.setItem(LS_SYNC, JSON.stringify(m)); }
/* save() stamps the local change time used by sync merge; save(false) is for
   applying cloud state / bookkeeping that must not look like a local edit. */
function save(stamp) {
  if (stamp !== false) {
    S._meta = S._meta || {};
    S._meta.updatedAt = new Date().toISOString();
  }
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); }
  catch (e) { syncStatus = "⚠️ 本机存储写不进去了（空间满或隐私模式），进度可能存不住，先导出备份。"; }
  if (stamp !== false) scheduleSync();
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
function speak(text, slow, onDone) {
  if (!("speechSynthesis" in window)) { noSound = true; if (onDone) onDone(false); render(); return; }
  try {
    const wasSpeaking = speechSynthesis.speaking || speechSynthesis.pending;
    speechSynthesis.cancel();
    speechSynthesis.resume(); /* iOS leaves the queue paused after calls */
    const u = new SpeechSynthesisUtterance(text);
    u.lang = S.voice; u.rate = slow ? 0.6 : 0.92;
    const v = pickVoice();
    if (v) u.voice = v;
    let done = false, started = false;
    const finish = ok => { if (!done) { done = true;
      noSound = !ok; /* a successful play clears the no-sound banner */
      if (onDone) onDone(ok); } };
    u.onstart = () => { started = true; };
    u.onend = () => finish(true);
    u.onerror = e => finish(e && e.error === "interrupted" ? started : false);
    setTimeout(() => { if (!done && !started && !speechSynthesis.speaking) finish(false); }, 4000);
    /* iOS drops an utterance spoken in the same tick as cancel(). */
    if (wasSpeaking) setTimeout(() => speechSynthesis.speak(u), 60);
    else speechSynthesis.speak(u);
  } catch (e) { noSound = true; if (onDone) onDone(false); }
}
function playBtns(text) {
  return `<div class="row"><button data-act="speak" data-text="${esc(text)}" data-slow="1">🐢 慢速听</button>
  <button data-act="speak" data-text="${esc(text)}">▶ 正常速听</button></div>`;
}
function soundBanner() {
  return noSound ? `<div class="feedback bad">🔇 这台设备暂时没出声（浏览器语音不可用或被静音）。
    先看文字和音标自己读，听力题会顺延补听，不会露答案。检查音量后点任意播放按钮重试。</div>` : "";
}
async function toggleRecord(btn) {
  if (recorder && recorder.state === "recording") { recorder.stop(); btn.textContent = "🎙 录我的发音"; return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recChunks = []; recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => recChunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      recUrl = URL.createObjectURL(new Blob(recChunks, { type: recorder.mimeType }));
      const a = document.getElementById("rec-play"); if (a) { a.src = recUrl; a.hidden = false; }
    };
    recorder.start(); btn.textContent = "⏹ 停止录音";
  } catch (e) { alert("麦克风没授权，可以跳过录音对比，照常跟读。"); }
}

/* ---------- lesson / queue ---------- */
const STEPS = [
  ["review", "第1步 复习到期项"], ["phoneme", "第2步 音标"], ["vocab", "第3步 新词"],
  ["pattern", "第4步 句型造句"], ["listening", "第5步 听力四段"], ["reading", "第6步 分级阅读"],
  ["quiz", "第7步 答题"], ["game", "第8步 记词游戏"], ["notes", "第9步 记笔记"]];
function lessonProgress(day) {
  if (!S.lessonsProgress[day]) S.lessonsProgress[day] = { doneSteps: [] };
  return S.lessonsProgress[day];
}
function currentLesson() {
  return CONTENT.lessons.find(l => lessonProgress(l.day).doneSteps.length < STEPS.length) || null;
}
function nextStepIdx(lesson) {
  const done = lessonProgress(lesson.day).doneSteps;
  const i = STEPS.findIndex(([k]) => !done.includes(k));
  return i < 0 ? STEPS.length : i;
}
function dueItems() {
  const today = L.todayStr(), items = [];
  for (const w of S.wrong) if (w.status === "active" && w.nextDate && w.nextDate <= today)
    items.push({ kind: "wrong", id: w.id, nextDate: w.nextDate, data: w });
  for (const t in S.weak) { const w = S.weak[t];
    if (w.nextDate && w.nextDate <= today) items.push({ kind: "weak", id: "weak:" + t, nextDate: w.nextDate, data: w }); }
  for (const item of CONTENT.ledger) {
    const sch = S.reviewSchedule[item.id];
    const next = sch ? sch.nextDate : item.dueDate;
    if (next && next <= today && !(sch && sch.retired))
      items.push({ kind: "ledger", id: "ledger:" + item.id, nextDate: next, data: item });
  }
  return items;
}
function dueTerms() {
  const terms = [];
  for (const it of dueItems()) {
    if (it.kind === "ledger" && it.data.kind === "vocab") terms.push(it.data.term);
    if (it.kind === "weak") terms.push(it.data.term);
  }
  return terms;
}
function estimate(lesson) {
  const f = (lesson.focusedMinutes && lesson.focusedMinutes[S.tier]) || 75;
  return L.estimateRange(f);
}

/* ---------- home ---------- */
function renderHome() {
  const lesson = currentLesson();
  const due = dueItems();
  const { queue, deferred } = L.buildReviewQueue(due, S.tier);
  const doneDays = CONTENT.lessons.filter(l =>
    lessonProgress(l.day).doneSteps.length >= STEPS.length).length;
  let html = soundBanner() + `<section class="hero">
    <div class="hero-brand">说英语</div>
    <div class="hero-sub">每天开口说一点，冲雅思 7.0</div>
    <div class="hero-stats">
      <span class="chip">🔥 累计 ${S.activityDates.length} 天</span>
      <span class="chip">✅ 完成 ${doneDays}/${CONTENT.lessons.length} 课</span>
      <span class="chip">🔁 到期复习 ${due.length} 项</span>
    </div></section>`;
  if (!S.started) {
    html += `<div class="card"><h2>接着之前的进度学？</h2>
      <p class="muted">个人进度不在软件安装包里（隐私）。登录你的账号可从云端恢复；
      也可以从本机文件导入之前导出的进度/备份。都没有就从零开始。</p>
      <div class="row"><button class="primary" data-act="nav" data-view="account">登录账号恢复进度</button>
      <button data-act="import-file">从文件导入进度</button>
      <button data-act="start-fresh">从零开始</button>
      <input type="file" id="import-input" accept=".json,application/json" hidden></div></div>`;
  }
  html += accountStatusCard();
  if (!lesson) {
    html += `<div class="card"><h1>已学课程全部完成 🎉</h1>
      <p>新课会通过云端更新推送（内容更新不用重装）。到期复习 ${due.length} 项，点下面先复习。</p>
      <button class="big-start primary" data-act="start">开始复习</button></div>`;
  } else {
    const idx = nextStepIdx(lesson), est = estimate(lesson);
    const queued = CONTENT.lessons.filter(l => l.day > lesson.day &&
      lessonProgress(l.day).doneSteps.length < STEPS.length);
    html += `<div class="card">
      <div class="muted">${esc(lesson.date)} · ${S.tier} 量档（学习量档，不是分钟数）</div>
      <h1>${esc(lesson.title)}</h1><p>${esc(lesson.goal)}</p>
      <div class="progress"><i style="width:${idx / STEPS.length * 100}%"></i></div>
      <p class="muted">已完成 ${idx}/9 步 · 专注约 ${est.focused} 分钟，算上走神休息预留 ${est.low}–${est.high} 分钟，可拆 2–3 段做，断点自动续上。</p>
      <p>今天到期复习 ${due.length} 项${deferred.length ? `（本场先测 ${queue.length} 项，${deferred.length} 项顺延到下一课，不删）` : ""}</p>
      ${queued.length ? `<p class="muted">后面排队：${queued.map(l => "Day " + l.day).join("、")}（学完本课再进，漏学只顺延不跳课）</p>` : ""}
      <button class="big-start primary" data-act="start">${idx ? "继续学习" : "开始学习"} · ${STEPS[idx][1]}</button>
      <div class="tier-row">${["30", "60", "120"].map(t =>
        `<button data-act="tier" data-tier="${t}" class="${S.tier === t ? "on" : ""}">${t} 量档</button>`).join("")}</div>
      <div class="row"><button data-act="voice">${S.voice === "en-GB" ? "🇬🇧 英音（点切换美音）" : "🇺🇸 美音（点切换英音）"}</button>
      <button data-act="test-sound">🔊 测试声音</button></div>
      <p class="muted small">累计学习 ${S.activityDates.length} 天 · 答题 ${S.stats.quizAttempts} 题对 ${S.stats.quizCorrect} ·
      游戏 ${S.stats.gameAttempts} 次对 ${S.stats.gameCorrect} · 薄弱词 ${Object.keys(S.weak).length} 个 ·
      错题 ${S.wrong.filter(w => w.status === "active").length} 道</p></div>`;
  }
  html += `<div class="card"><h3>睡前听力</h3><p class="muted">只听学过、听得懂的，定时关，音量放低。</p>
    <button data-act="nav" data-view="bedtime">打开睡前听力</button></div>`;
  $app.innerHTML = html; bind();
}

/* ---------- flow shell ---------- */
function startFlow() {
  const lesson = currentLesson();
  if (!lesson) { view = { name: "flow", day: CONTENT.lessons[CONTENT.lessons.length - 1].day, stepIdx: 0, reviewOnly: true }; }
  else view = { name: "flow", day: lesson.day, stepIdx: nextStepIdx(lesson) };
  const prog = lesson ? lessonProgress(lesson.day) : {};
  if (lesson && view.stepIdx > 0 && dueItems().length && S.lastReviewDate !== L.todayStr()) {
    view = { name: "flow", day: lesson.day, stepIdx: 0, insertReview: true };
    S.resume = { day: view.day, stepIdx: 0, sub: {}, insertReview: true };
  } else if (!S.resume || S.resume.day !== view.day || S.resume.stepIdx !== view.stepIdx) {
    const sub0 = {};
    if (prog.resume && STEPS[view.stepIdx][0] === prog.resume.step)
      sub0.idx = prog.resume.vocabIndex || 0;
    S.resume = { day: view.day, stepIdx: view.stepIdx, sub: sub0 };
  }
  save(); render();
}
function sub() { if (!S.resume) S.resume = { day: view.day, stepIdx: view.stepIdx, sub: {} }; return S.resume.sub; }
function completeStep() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const key = STEPS[view.stepIdx][0];
  const done = lessonProgress(lesson.day).doneSteps;
  if (!done.includes(key)) done.push(key);
  if (key === "review") S.lastReviewDate = L.todayStr();
  touchActivity();
  const next = nextStepIdx(lesson);
  if (next >= STEPS.length) {
    S.resume = null; save();
    $app.innerHTML = `<div class="card"><h1>Day ${lesson.day} 完成 🎉</h1>
      <p>九步全部走完。${currentLesson() ? "下一课已在排队，休息一下再继续，或明天接着学——漏学只顺延，知识不删。" : "新课等云端更新推送。"}</p>
      <button class="big-start primary" data-act="nav" data-view="home">回首页</button></div>`;
    bind(); return;
  }
  view.stepIdx = next;
  S.resume = { day: view.day, stepIdx: next, sub: {} };
  save(); render();
}
function flowShell(inner, canComplete, completeLabel) {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const [key, title] = STEPS[view.stepIdx];
  $app.innerHTML = soundBanner() + `<div class="card">
    <div class="step-head"><span class="muted">Day ${lesson.day} · ${view.stepIdx + 1}/9</span>
    <button class="ghost" data-act="nav" data-view="home">先停一下（断点已存）</button></div>
    <div class="progress"><i style="width:${view.stepIdx / STEPS.length * 100}%"></i></div>
    <div class="step-dots">${STEPS.map((st, i) =>
      `<span class="dot${i < view.stepIdx ? " done" : i === view.stepIdx ? " now" : ""}" title="${st[1]}"></span>`).join("")}</div>
    <h2>${title}</h2>${inner}
    ${canComplete ? `<button class="big-start primary" data-act="complete-step">${completeLabel || "完成这一步，下一步"}</button>` : ""}
    </div>`;
  bind();
}

/* ---------- step 1: review ---------- */
function reviewPrompt(it) {
  const d = it.data;
  if (it.kind === "wrong") return { prompt: d.prompt, audio: d.audioText, options: d.options, answer: d.answer };
  if (it.kind === "weak") return { prompt: `闭卷写英文：「${d.meaning}」`, answer: d.term };
  if (d.kind === "vocab") return { prompt: `闭卷写英文：「${d.meaning}」`, answer: d.term };
  if (d.kind === "grammar") return { prompt: `闭卷造句型：「${d.meaning}」`, answer: d.term, skeleton: true };
  return { prompt: `音标 ${d.term} 是哪个例词的音？写出例词`, answer: d.example.split("·")[0].trim() };
}
function applyReviewResult(it, correct) {
  const today = L.todayStr();
  if (it.kind === "ledger") {
    const sch = S.reviewSchedule[it.data.id] || { stage: 0 };
    const r = L.reschedule(sch.stage || 0, correct, today);
    S.reviewSchedule[it.data.id] = { stage: r.stage, nextDate: r.nextDate, retired: r.retired };
  } else if (it.kind === "weak") {
    const w = S.weak[it.data.term];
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
function renderReview() {
  const s = sub();
  if (!s.queue) {
    const { queue, deferred } = L.buildReviewQueue(dueItems(), S.tier);
    s.queue = queue.map(it => ({ kind: it.kind, id: it.id }));
    s.deferred = deferred.length; s.idx = 0; s.again = []; s.feedback = null; save();
  }
  const total = s.queue.length;
  if (s.idx >= total) {
    if (s.again && s.again.length) { s.queue = s.again; s.again = []; s.idx = 0; s.secondRound = true; save(); }
    else return flowShell(`<p>${total ? "到期复习测完了。" : "今天没有到期复习，直接进下一步。"}</p>
      ${s.deferred ? `<p class="muted">还有 ${s.deferred} 项顺延到下一课（封顶分批，不删、不一次砸完）。</p>` : ""}`, true);
  }
  const ref = s.queue[s.idx];
  const it = dueItems().find(x => x.kind === ref.kind && String(x.id) === String(ref.id)) ||
    { kind: ref.kind, id: ref.id, data: ref.data || {} };
  if (!it.data || !Object.keys(it.data).length) { s.idx++; save(); return renderReview(); }
  const q = reviewPrompt(it);
  let inner = `<p class="muted">第 ${s.idx + 1}/${total} 项${s.secondRound ? "（答错的再测一遍）" : ""} · 闭卷，先想再答</p>
    <h3>${esc(q.prompt)}</h3>`;
  if (q.audio) inner += playBtns(q.audio);
  if (s.feedback) {
    inner += `<div class="feedback ${s.feedback.ok ? "good" : "bad"}">${s.feedback.ok ? "✅ 对了" : "❌ 不对"}：
      正确答案 <b>${esc(q.answer)}</b>${s.feedback.ok ? "，下次复习已按间隔排好。" : "，明天再测，这项会排到本轮末尾再来一遍。"}</div>
      <button class="big-start primary" data-act="review-next">下一项</button>`;
  } else if (q.options && q.options.length) {
    inner += q.options.map(o => `<button class="opt" data-act="review-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("");
  } else {
    inner += `<input type="text" id="review-input" autocomplete="off" placeholder="写下你的答案">
      <div class="kbd-row">${"əˈɪʊæɒɔʌɜːθðʃʒŋ".split("").map(c =>
        `<button data-act="kbd" data-c="${c}">${c}</button>`).join("")}</div>
      <div class="row"><button class="primary" data-act="review-submit">提交</button>
      <button data-act="review-giveup">想不起来，直接看（算错）</button></div>`;
  }
  s.current = { kind: it.kind, id: it.id, answer: q.answer, skeleton: !!q.skeleton };
  save();
  flowShell(inner, false);
}
function reviewAnswer(given) {
  const s = sub(), cur = s.current;
  const it = { kind: cur.kind, id: cur.id,
    data: cur.kind === "ledger" ? CONTENT.ledger.find(x => "ledger:" + x.id === cur.id)
        : cur.kind === "weak" ? S.weak[cur.id.slice(5)] : S.wrong.find(x => x.id === cur.id) };
  let ok;
  if (given === null) ok = false;
  else if (cur.skeleton) ok = L.skeletonOk(given, L.normalize(cur.answer).replace(/\.\.\./g, "").split(" ").filter(Boolean).slice(0, 3));
  else ok = L.gradeAnswer({ answer: cur.answer, accept: [] }, given) ||
            L.normalize(given) === L.normalize(cur.answer).split("·")[0].trim();
  applyReviewResult(it, ok);
  if (!ok && !s.secondRound) s.again.push({ kind: cur.kind, id: cur.id });
  s.feedback = { ok }; save(); render();
}

/* ---------- step 2: phonemes ---------- */
function renderPhoneme() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const s = sub(); s.idx = s.idx || 0; s.shadow = s.shadow || 0; s.percept = s.percept || {};
  if (s.idx >= lesson.phonemes.length)
    return flowShell(`<p>${lesson.phonemes.length} 个音素听辨+跟读全部完成。</p>`, true);
  const p = lesson.phonemes[s.idx];
  const others = L.shuffle(lesson.phonemes.filter(x => x.symbol !== p.symbol)).slice(0, 2);
  if (!s.opts || s.optsFor !== s.idx) { s.opts = L.shuffle([p.symbol, ...others.map(x => x.symbol)]); s.optsFor = s.idx; save(); }
  const perceptOk = s.percept[s.idx];
  const inner = `<p class="muted">第 ${s.idx + 1}/${lesson.phonemes.length} 个音素 · 先听辨，再看口型跟读</p>
    <div class="term">${esc(p.symbol)}</div>
    <p>例词 <b>${esc(p.example)}</b>（${esc(p.meaning)}）</p>
    <p>👄 舌位/口型：${esc(p.guide)}</p>
    ${p.confusable ? `<p class="muted">易混：${esc(p.confusable)}</p>` : ""}
    ${playBtns(p.example)}
    <h3>听辨：刚才听到的例词是哪个音？</h3>
    ${s.opts.map(o => `<button class="opt ${perceptOk && o === p.symbol ? "right" : ""}" data-act="phoneme-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}
    ${s.perceptWrong ? `<div class="feedback bad">不对，再听一遍例词，盯住口型区别。</div>` : ""}
    <h3>跟读打卡（出声读）</h3>
    <div class="row"><button data-act="phoneme-shadow" ${perceptOk ? "" : "disabled"}>我读了 1 遍（${s.shadow}/3）</button>
    <button data-act="record">🎙 录我的发音</button></div>
    <audio id="rec-play" controls hidden style="width:100%"></audio>
    ${s.shadow >= 3 && perceptOk ? `<button class="big-start primary" data-act="phoneme-next">下一个音素</button>` : ""}`;
  flowShell(inner, false);
}

/* ---------- step 3: vocab micro-cycle ---------- */
function lessonVocab(lesson) {
  const backlog = dueItems().length;
  const count = L.vocabCountFor(lesson, S.tier, backlog);
  const allVocab = CONTENT.lessons.flatMap(l => l.vocab);
  const carryWords = (S.carryVocab || [])
    .map(t => allVocab.find(w => w.term === t))
    .filter(w => w && !lesson.vocab.slice(0, count).some(x => x.term === w.term));
  const words = carryWords.concat(lesson.vocab.slice(0, Math.max(0, count - carryWords.length)));
  return { words, carry: carryWords.map(w => w.term), count, backlog };
}
function renderVocab() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const s = sub();
  if (!s.words) {
    const { words, backlog } = lessonVocab(lesson);
    s.words = words.map(w => w.term); s.idx = s.idx || 0; s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0;
    s.missed = []; s.retest = null; s.backlog = backlog; save();
    const rest = lesson.vocab.filter(w => !words.some(x => x.term === w.term)).map(w => w.term);
    if (rest.length) { S.carryVocab = rest; save(); }
  }
  const words = s.words.map(t => CONTENT.lessons.flatMap(l => l.vocab).find(w => w.term === t)).filter(Boolean);
  if (s.retest) return renderVocabRetest(words);
  if (s.idx >= words.length) {
    s.retest = { order: L.shuffle(words.map((_, i) => i)), pos: 0, wrong: [] }; save();
    return renderVocab();
  }
  const w = words[s.idx], phase = s.phase;
  let inner = `<p class="muted">新词 ${s.idx + 1}/${words.length} · 第 ${phase + 1}/7 步${s.backlog >= 10 ? ` · 积压 ${s.backlog} 项，新词已自动缩减` : ""}</p>`;
  if (phase === 0) inner += `<div class="term">${esc(w.term)}</div><div class="phonetic">${esc(w.phonetic)}</div>
    <p>先听，不看中文。</p>${playBtns(w.term)}
    <button class="big-start primary" data-act="vocab-next">听好了，下一步</button>`;
  else if (phase === 1) inner += `<div class="term">${esc(w.term)}</div><div class="phonetic">${esc(w.phonetic)}</div>
    <p class="syll">音节拆分：${esc(w.syllables)}</p>${playBtns(w.term)}
    <button class="big-start primary" data-act="vocab-next">拆清楚了，下一步</button>`;
  else if (phase === 2) inner += `<div class="term">${esc(w.term)}</div>
    <p>影子跟读：慢速跟 3 遍，正常速跟 1 遍，出声读。</p>
    <div class="row"><button data-act="vocab-shadow-slow">🐢 慢速跟读（${s.shadowSlow}/3）</button>
    <button data-act="vocab-shadow-normal">▶ 正常速跟读（${s.shadowNormal}/1）</button></div>
    <div class="row"><button data-act="record">🎙 录我的发音</button></div>
    <audio id="rec-play" controls hidden style="width:100%"></audio>
    ${s.shadowSlow >= 3 && s.shadowNormal >= 1 ? `<button class="big-start primary" data-act="vocab-next">跟读完成，下一步</button>` : ""}`;
  else if (phase === 3) inner += `<div class="term">${esc(w.term)}</div>
    ${s.revealed ? `<p>意思：<b>${esc(w.meaning)}</b></p>
      <button class="big-start primary" data-act="vocab-next">记住了，下一步</button>`
    : `<p>先回忆：这个词是什么意思？写下来再看答案。</p>
      <input type="text" id="recall-input" placeholder="我猜是…">
      <div class="row"><button class="primary" data-act="vocab-reveal">看答案对一下</button>
      <button data-act="vocab-reveal">想不起来，直接看</button></div>`}`;
  else if (phase === 4) {
    if (!s.quizOpts || s.quizFor !== s.idx) {
      const others = L.shuffle(words.filter(x => x.term !== w.term)).slice(0, 3);
      s.quizOpts = L.shuffle([w.meaning, ...others.map(x => x.meaning)]); s.quizFor = s.idx; s.quizWrong = false; save();
    }
    inner += `<div class="term">${esc(w.term)}</div><h3>${esc(w.term)} 是什么意思？</h3>
      ${s.quizOpts.map(o => `<button class="opt" data-act="vocab-quiz" data-val="${esc(o)}">${esc(o)}</button>`).join("")}
      ${s.quizWrong ? `<div class="feedback bad">不对，再想想刚才的意思，选对才过。</div>` : ""}`;
  }
  else if (phase === 5) inner += `<p>拼写：「${esc(w.meaning)}」 ${esc(w.phonetic)}，首字母 ${esc(w.term[0])}…</p>
    <input type="text" id="spell-input" autocomplete="off" placeholder="拼出这个词">
    ${s.spellWrong ? `<div class="feedback bad">拼错了，再试一次。提示音节：${esc(w.syllables)}</div>` : ""}
    <div class="row"><button class="primary" data-act="vocab-spell">提交拼写</button></div>`;
  else inner += `<div class="term" style="font-size:24px">${esc(w.example)}</div>
    <p class="muted">${esc(w.exampleZh)}</p><p>例句跟读 2 遍。</p>${playBtns(w.example)}
    <div class="row"><button data-act="vocab-example-shadow">我跟读了 1 遍（${s.exShadow || 0}/2）</button></div>
    ${(s.exShadow || 0) >= 2 ? `<button class="big-start primary" data-act="vocab-word-done">这个词学完，下一个</button>` : ""}`;
  flowShell(inner, false);
}
function renderVocabRetest(words) {
  const s = sub(), r = s.retest;
  if (r.pos >= r.order.length) {
    if (r.wrong.length) {
      const missed = r.wrong.map(i => words[i].term);
      for (const t of missed) {
        const w = words.find(x => x.term === t);
        S.weak[t] = Object.assign(S.weak[t] || {}, { term: t, phonetic: w.phonetic, meaning: w.meaning,
          status: "active", streak: 0, stage: 0, nextDate: L.addDays(L.todayStr(), 1),
          wrongCount: ((S.weak[t] || {}).wrongCount || 0) + 1, correctCount: (S.weak[t] || {}).correctCount || 0 });
      }
      s.words = missed; s.idx = 0; s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0; s.retest = null;
      s.relearn = true; save();
      return flowShell(`<p>整批抽测错了 ${missed.length} 个：${missed.map(esc).join("、")}。
        已记入薄弱词，现在当场重学一遍。</p>
        <button class="big-start primary" data-act="rerender">开始重学</button>`, false);
    }
    return flowShell(`<p>整批闭卷抽测全对，新词过关。</p>`, true);
  }
  const w = words[r.order[r.pos]];
  if (!r.opts || r.optsFor !== r.pos) {
    const others = L.shuffle(words.filter(x => x.term !== w.term)).slice(0, 3);
    r.opts = L.shuffle([w.meaning, ...others.map(x => x.meaning)]); r.optsFor = r.pos; save();
  }
  flowShell(`<p class="muted">整批抽测 ${r.pos + 1}/${r.order.length}（打乱顺序）</p>
    <div class="term">${esc(w.term)}</div><h3>什么意思？</h3>
    ${r.opts.map(o => `<button class="opt" data-act="vocab-retest" data-val="${esc(o)}">${esc(o)}</button>`).join("")}`, false);
}

/* ---------- step 4: patterns ---------- */
function renderPattern() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const s = sub(); s.idx = s.idx || 0; s.stage = s.stage || 0; s.tries = s.tries || 0;
  if (s.idx >= lesson.patterns.length) return flowShell(`<p>句型回译+替换全部完成。</p>`, true);
  const p = lesson.patterns[s.idx];
  let inner = `<p class="muted">句型 ${s.idx + 1}/${lesson.patterns.length}</p>
    <h3>${esc(p.pattern)}</h3><p>${esc(p.zh)}</p>${playBtns(p.pattern.replace(/\.\.\./g, ""))}`;
  if (s.stage === 0) {
    inner += `<h3>回译：${esc(p.backTranslation.zh)}</h3>
      <input type="text" id="pattern-input" autocomplete="off" placeholder="用英语写出来">
      ${s.tries === 1 ? `<div class="feedback bad">差一点。提示：骨架是 ${esc(p.skeleton.join(" "))} …，再试一次。</div>` : ""}
      ${s.tries >= 2 ? `<div class="feedback">答案：<b>${esc(p.backTranslation.answers[0])}</b>。照着打一遍加深记忆。</div>` : ""}
      <div class="row"><button class="primary" data-act="pattern-back">提交</button></div>`;
  } else {
    inner += `<h3>替换造句</h3><p>${esc(p.substitutionHint)}</p>
      <input type="text" id="pattern-input" autocomplete="off" placeholder="造一句新的（不能和回译那句一样）">
      ${s.subWrong ? `<div class="feedback bad">要包含骨架 ${esc(p.skeleton.join(" "))}，且和刚才那句不同。</div>` : ""}
      <div class="row"><button class="primary" data-act="pattern-sub">提交造句</button></div>`;
  }
  flowShell(inner, false);
}

/* ---------- step 5: listening ---------- */
function renderListening() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const li = lesson.listening, s = sub();
  s.phase = s.phase || 0; s.played = s.played || {}; s.qIdx = s.qIdx || 0; s.shadowed = s.shadowed || {};
  let inner = `<p class="muted">${esc(li.title)} · 四段：盲听 → 理解题 → 看稿跟读 → 听写</p>`;
  if (s.phase === 0) {
    inner += `<h3>第一遍：只听，不看文稿</h3>` + li.lines.map((ln, i) =>
      `<div class="row"><button data-act="listen-play" data-i="${i}">▶ 听第 ${i + 1} 句 ${s.played[i] ? "✓" : ""}</button></div>`).join("");
    if (li.lines.every((_, i) => s.played[i]))
      inner += `<button class="big-start primary" data-act="listen-phase">听完了，做理解题</button>`;
  } else if (s.phase === 1) {
    if (s.qIdx >= li.questions.length) { s.phase = 2; save(); return renderListening(); }
    const q = li.questions[s.qIdx];
    inner += `<h3>理解题 ${s.qIdx + 1}/${li.questions.length}：${esc(q.prompt)}</h3>
      ${q.options.map(o => `<button class="opt" data-act="listen-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}
      ${s.qWrong ? `<div class="feedback bad">不对。提示：${esc(q.hint)} 可以回去重听。</div>
        <div class="row"><button data-act="listen-replay">重听全部</button></div>` : ""}`;
  } else if (s.phase === 2) {
    inner += `<h3>看稿跟读</h3>` + li.lines.map((ln, i) =>
      `<div class="seg"><b>${esc(ln.en)}</b><br><span class="muted">${esc(ln.zh)}</span>
       <div class="row"><button data-act="speak" data-text="${esc(ln.en)}" data-slow="1">🐢 慢速</button>
       <button data-act="listen-shadow" data-i="${i}">我跟读了 ${s.shadowed[i] ? "✓" : ""}</button></div></div>`).join("");
    if (li.lines.every((_, i) => s.shadowed[i]))
      inner += `<button class="big-start primary" data-act="listen-phase">跟读完成，听写</button>`;
  } else {
    inner += `<h3>听写一句</h3>${playBtns(li.dictation)}
      <input type="text" id="dict-input" autocomplete="off" placeholder="听到的整句写下来">
      ${s.dictWrong ? `<div class="feedback bad">不对，再听一遍逐词写。</div>` : ""}
      ${noSound ? `<p class="muted">无声模式：这句顺延补听，先跳过不算错。</p>
        <button class="big-start" data-act="complete-step">顺延补听，完成这一步</button>` : ""}
      <div class="row"><button class="primary" data-act="listen-dict">提交听写</button></div>`;
  }
  flowShell(inner, false);
}

/* ---------- step 6: reading ---------- */
function renderReading() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const rd = lesson.reading, s = sub();
  s.seg = s.seg || 0; s.qIdx = s.qIdx || 0; s.readAt = s.readAt || null;
  let inner = `<p class="muted">${esc(rd.title)} · 先读完再做题，不查词典猜意思</p>`;
  if (s.seg < rd.segments.length) {
    const seg = rd.segments[s.seg];
    const needSec = Math.max(8, Math.round(seg.en.split(/\s+/).length / 2.5));
    if (!s.readAt) { s.readAt = Date.now(); save(); }
    const left = Math.max(0, needSec - Math.floor((Date.now() - s.readAt) / 1000));
    inner += rd.segments.slice(0, s.seg + 1).map((g, i) =>
      `<div class="seg ${i === s.seg ? "on" : ""}"><b>${esc(g.en)}</b>
       ${i < s.seg ? `<br><span class="muted">${esc(g.zh)}</span>` : ""}</div>`).join("");
    inner += playBtns(seg.en);
    inner += left > 0
      ? `<p class="muted">读完这一段再继续（还需约 ${left} 秒，<button class="ghost" data-act="rerender">刷新计时</button>）</p>`
      : `<button class="big-start primary" data-act="read-next">${s.seg + 1 >= rd.segments.length ? "读完了，做理解题" : "下一段"}</button>`;
  } else {
    if (s.qIdx >= rd.questions.length) return flowShell(`<p>阅读理解完成。</p>`, true);
    const q = rd.questions[s.qIdx];
    inner += `<h3>理解题 ${s.qIdx + 1}/${rd.questions.length}：${esc(q.prompt)}</h3>
      ${q.options.map(o => `<button class="opt" data-act="read-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("")}
      ${s.qWrong === 1 ? `<div class="feedback bad">不对。提示：${esc(q.hint)} 回去看那一段再选。</div>` : ""}
      ${s.qWrong >= 2 ? `<div class="feedback">答案是 <b>${esc(q.answer)}</b>，已排进复习。点正确答案继续。</div>` : ""}`;
  }
  flowShell(inner, false);
}

/* ---------- step 7: quiz ---------- */
function quizSelection(set) {
  const count = Math.min(L.quizCountForTier(S.tier), set.questions.length);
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
function renderQuiz() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const set = QUIZ.sets.find(x => x.day === lesson.day);
  const s = sub();
  if (!set) return flowShell(`<p>本课题库等云端更新推送，先完成这一步。</p>`, true);
  const done = S.quizDone[lesson.day];
  if (done && !s.retaking) {
    return flowShell(`<p>本套已答完：<b>${done.score}/${done.total}</b>（${esc(done.date)}）${done.note ? " · " + esc(done.note) : ""}。
      已答题跨天锁定不用重答，错题在错题本里按间隔重测。</p>
      <div class="row"><button data-act="quiz-review">看题目与讲解</button></div>
      ${s.reviewing ? set.questions.map(q => `<div class="seg"><b>${esc(q.prompt)}</b><br>
        答案：${esc(q.answer)}<br><span class="muted">${esc(q.explanation)}</span></div>`).join("") : ""}`, true);
  }
  if (!s.ids) { s.ids = quizSelection(set).map(q => q.id); s.idx = 0; s.score = 0; s.feedback = null; save(); }
  if (s.idx >= s.ids.length) {
    S.quizDone[lesson.day] = { score: s.score, total: s.ids.length, date: L.todayStr() };
    touchActivity(); save();
    return flowShell(`<p>答完：<b>${s.score}/${s.ids.length}</b>。错题已进错题本，1/3/7/14/30 天重测。</p>`, true);
  }
  const q = set.questions.find(x => x.id === s.ids[s.idx]);
  let inner = `<p class="muted">第 ${s.idx + 1}/${s.ids.length} 题 · ${esc(q.category)} · 闭卷</p><h3>${esc(q.prompt)}</h3>`;
  if (q.audioText) inner += playBtns(q.audioText);
  if (s.feedback) {
    inner += `<div class="feedback ${s.feedback.ok ? "good" : "bad"}">${s.feedback.ok ? "✅ 对了" : "❌ 不对，答案是 <b>" + esc(q.answer) + "</b>"}
      <br>${esc(q.explanation)}</div>
      <button class="big-start primary" data-act="quiz-next">下一题</button>`;
  } else if (q.options && q.options.length) {
    inner += q.options.map(o => `<button class="opt" data-act="quiz-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("");
  } else {
    inner += `<input type="text" id="quiz-input" autocomplete="off" placeholder="写下答案">
      <div class="kbd-row">${"əˈɪʊæɒɔʌɜːθðʃʒŋ".split("").map(c =>
        `<button data-act="kbd" data-c="${c}" data-target="quiz-input">${c}</button>`).join("")}</div>
      <div class="row"><button class="primary" data-act="quiz-submit">提交</button></div>`;
  }
  s.currentQ = q.id; save();
  flowShell(inner, false);
}
function quizAnswer(given) {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const set = QUIZ.sets.find(x => x.day === lesson.day);
  const s = sub(), q = set.questions.find(x => x.id === s.currentQ);
  const ok = L.gradeAnswer(q, given);
  S.stats.quizAttempts++; if (ok) { S.stats.quizCorrect++; s.score++; }
  const cat = S.stats.byCategory.find(c => c.category === q.category) ||
    (S.stats.byCategory.push({ category: q.category, attempts: 0, correct: 0 }),
     S.stats.byCategory[S.stats.byCategory.length - 1]);
  cat.attempts++; if (ok) cat.correct++;
  if (!ok && !S.wrong.some(w => w.prompt === q.prompt && w.status === "active")) {
    S.wrong.push({ id: "w" + Date.now(), prompt: q.prompt, audioText: q.audioText || "",
      options: q.options || [], answer: q.answer, myAnswer: given, category: q.category,
      explanation: q.explanation, stage: 0, nextDate: L.addDays(L.todayStr(), 1),
      wrongCount: 1, status: "active" });
  }
  touchActivity(); s.feedback = { ok }; save(); render();
}

/* ---------- step 8: game ---------- */
function gamePool() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const pool = new Map();
  for (const w of lesson.vocab) pool.set(w.term, w);
  for (const x of CONTENT.ledger) if (x.kind === "vocab")
    pool.set(x.term, { term: x.term, phonetic: x.phonetic, meaning: x.meaning });
  for (const t in S.weak) { const w = S.weak[t];
    pool.set(t, { term: t, phonetic: w.phonetic, meaning: w.meaning }); }
  return [...pool.values()];
}
function renderGame() {
  const s = sub();
  const target = { "30": 6, "60": 10, "120": 15 }[S.tier] || 10;
  if (!s.mode) {
    return flowShell(`<p>选一种玩法，答对 ${target} 次过关。答错的词本局反复出现，并记入薄弱词。</p>
      <div class="row"><button data-act="game-mode" data-mode="listen">🎧 听音选词</button>
      <button data-act="game-mode" data-mode="spell">🔤 拼写拼装</button>
      <button data-act="game-mode" data-mode="recall">⏱ 限时回忆</button></div>`, false);
  }
  s.done = s.done || 0;
  if (s.done >= target) return flowShell(`<p>本局完成，答对 ${s.done} 次。</p>`, true);
  const pool = gamePool();
  if (!s.queue) { s.queue = L.shuffle(pool.map(w => w.term)); s.pos = 0; save(); }
  if (s.pos >= s.queue.length) { s.queue = L.shuffle(pool.map(w => w.term)); s.pos = 0; save(); }
  const w = pool.find(x => x.term === s.queue[s.pos]);
  s.currentTerm = w.term; save();
  let inner = `<p class="muted">已答对 ${s.done}/${target} · ${{ listen: "听音选词", spell: "拼写拼装", recall: "限时回忆（15 秒）" }[s.mode]}</p>`;
  if (s.feedback) {
    inner += `<div class="feedback ${s.feedback.ok ? "good" : "bad"}">${s.feedback.ok ? "✅" : "❌"} <b>${esc(w.term)}</b>
      ${esc(w.phonetic || "")} ${esc(w.meaning)}</div>
      <button class="big-start primary" data-act="game-next">下一个</button>`;
    return flowShell(inner, false);
  }
  if (s.mode === "listen") {
    if (!s.opts || s.optsFor !== s.pos) {
      s.opts = L.shuffle([w.term, ...L.shuffle(pool.filter(x => x.term !== w.term)).slice(0, 3).map(x => x.term)]);
      s.optsFor = s.pos; save();
    }
    inner += playBtns(w.term) + s.opts.map(o =>
      `<button class="opt" data-act="game-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("");
  } else if (s.mode === "recall") {
    if (!s.opts || s.optsFor !== s.pos) {
      s.opts = L.shuffle([w.term, ...L.shuffle(pool.filter(x => x.term !== w.term)).slice(0, 3).map(x => x.term)]);
      s.optsFor = s.pos; s.deadline = Date.now() + 15000; save();
    }
    const left = Math.max(0, Math.ceil((s.deadline - Date.now()) / 1000));
    inner += `<div class="term" style="font-size:26px">「${esc(w.meaning)}」</div>
      <p class="muted">还剩 ${left} 秒 <button class="ghost" data-act="rerender">刷新</button></p>` +
      s.opts.map(o => `<button class="opt" data-act="game-opt" data-val="${esc(o)}">${esc(o)}</button>`).join("");
    clearTimeout(gameTimer);
    gameTimer = setTimeout(() => { if (view.name === "flow" && STEPS[view.stepIdx][0] === "game" && !sub().feedback) gameAnswer(null); }, Math.max(0, s.deadline - Date.now()));
  } else {
    const letters = w.term.replace(/[^a-z]/gi, "").split("");
    if (!s.letters || s.lettersFor !== s.pos) {
      s.letters = L.shuffle(letters.map((c, i) => ({ c, i }))); s.picked = []; s.lettersFor = s.pos; save();
    }
    const built = s.picked.map(i => s.letters.find(x => x.i === i).c).join("");
    inner += `<p>拼出：「${esc(w.meaning)}」 ${esc(w.phonetic || "")}</p>${playBtns(w.term)}
      <div class="slots">${esc(built) || "____"}</div>
      <div class="letters">${s.letters.map(x =>
        `<button data-act="game-letter" data-i="${x.i}" class="${s.picked.includes(x.i) ? "used" : ""}">${esc(x.c)}</button>`).join("")}</div>
      <div class="row"><button data-act="game-undo">退一格</button>
      <button class="primary" data-act="game-spell-submit">提交</button></div>`;
  }
  flowShell(inner, false);
}
function gameAnswer(given) {
  clearTimeout(gameTimer);
  const s = sub(), pool = gamePool();
  const w = pool.find(x => x.term === s.currentTerm);
  const ok = given !== null &&
    L.normalize(given).replace(/ /g, "") === L.normalize(w.term).replace(/ /g, "");
  S.stats.gameAttempts++; if (ok) { S.stats.gameCorrect++; s.done = (s.done || 0) + 1; }
  const weak = S.weak[w.term] || (S.weak[w.term] = { term: w.term, phonetic: w.phonetic, meaning: w.meaning,
    status: "active", streak: 0, stage: 0, wrongCount: 0, correctCount: 0, nextDate: L.addDays(L.todayStr(), 1) });
  if (ok) { weak.streak = (weak.streak || 0) + 1; weak.correctCount++;
    if (weak.streak >= 3 && weak.status === "active") { weak.status = "conquered";
      const r = L.reschedule(weak.stage || 0, true); weak.stage = r.stage; weak.nextDate = r.nextDate; } }
  else { weak.streak = 0; weak.wrongCount++; weak.status = "active";
    weak.nextDate = L.addDays(L.todayStr(), 1); s.queue.push(w.term); }
  touchActivity(); s.feedback = { ok }; save(); render();
}

/* ---------- step 9: notes ---------- */
function renderNotes() {
  const lesson = CONTENT.lessons.find(l => l.day === view.day);
  const s = sub(); s.draft = s.draft || { hardWords: ["", "", ""], pattern: "", cause: "" };
  const d = s.draft;
  flowShell(`<p>照模板填，不用想记什么。</p>
    <h3>今天最难的 3 个词</h3>
    ${[0, 1, 2].map(i => `<input type="text" id="note-w${i}" value="${esc(d.hardWords[i])}" placeholder="英文词 ${i + 1}" style="margin:4px 0">`).join("")}
    <h3>1 个句型（完整英文句）</h3>
    <input type="text" id="note-pattern" value="${esc(d.pattern)}" placeholder="如 My name is ...">
    <h3>1 个错题原因</h3>
    <textarea id="note-cause" rows="3" placeholder="为什么错，下次怎么避免">${esc(d.cause)}</textarea>
    ${s.error ? `<div class="feedback bad">${esc(s.error)}</div>` : ""}
    <div class="row"><button class="primary" data-act="notes-save">保存笔记，完成今天</button></div>`, false);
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
  const masked = new Set(dueTerms().map(t => t.toLowerCase()));
  const items = [];
  for (const lesson of CONTENT.lessons) {
    const done = lessonProgress(lesson.day).doneSteps;
    if (done.includes("vocab") || done.length >= STEPS.length)
      for (const w of lesson.vocab) if (!masked.has(w.term.toLowerCase()))
        items.push({ text: w.term + ". " + w.example, label: w.term });
    if (done.includes("listening"))
      for (const ln of lesson.listening.lines) items.push({ text: ln.en, label: ln.en });
  }
  if (!items.length)
    for (const x of CONTENT.ledger) if (x.kind === "vocab" && !masked.has(x.term.toLowerCase()))
      items.push({ text: x.term + ". " + (x.example || ""), label: x.term });
  return { items, maskedCount: masked.size };
}
let bedtimeState = { playing: false, idx: 0, minutes: 20, endsAt: 0 };
function renderBedtime() {
  const { items, maskedCount } = bedtimeList();
  $app.innerHTML = soundBanner() + `<div class="card">
    <div class="step-head"><h2>睡前听力</h2><button class="ghost" data-act="nav" data-view="home">回首页</button></div>
    <p>只听学过、听得懂的。睡前先闭卷回想今天内容 10 分钟，再放熟悉音频，音量放低，不整夜戴耳机。</p>
    ${maskedCount ? `<p class="muted">🔒 ${maskedCount} 个到期未测词不进今晚清单，测完自动加入。</p>` : ""}
    ${items.length ? `<p>今晚清单 ${items.length} 条词句循环。</p>
      <div class="tier-row">${[10, 20, 30].map(m =>
        `<button data-act="bedtime-min" data-min="${m}" class="${bedtimeState.minutes === m ? "on" : ""}">${m} 分钟</button>`).join("")}</div>
      <div class="timer" id="bedtime-clock">${bedtimeState.playing ? "播放中…" : bedtimeState.minutes + ":00"}</div>
      <div class="row"><button class="primary" data-act="bedtime-toggle">${bedtimeState.playing ? "停止" : "开始循环播放"}</button></div>
      <details><summary>今晚清单（${items.length} 条）</summary>
      ${items.map(i => `<div class="seg">${esc(i.label)}</div>`).join("")}</details>`
    : `<p>今晚清单还是空的——先学完今天的新词/句型，清单里才有词句。</p>
       <button class="big-start primary" data-act="nav" data-view="home">回首页继续学习</button>`}
    </div>`;
  bind();
}
function bedtimeLoop(items) {
  if (!bedtimeState.playing) return;
  if (Date.now() >= bedtimeState.endsAt) { bedtimeState.playing = false; render(); return; }
  const item = items[bedtimeState.idx % items.length];
  bedtimeState.idx++;
  const clock = document.getElementById("bedtime-clock");
  if (clock) clock.textContent = "▶ " + item.label;
  speak(item.text, true, () => { bedtimeTimer = setTimeout(() => bedtimeLoop(items), 1200); });
}

/* ---------- records / resources / backup ---------- */
function renderRecords() {
  const due = new Set(dueTerms().map(t => t.toLowerCase()));
  const today = L.todayStr();
  const ledgerRows = CONTENT.ledger.map(x => {
    const sch = S.reviewSchedule[x.id];
    const next = sch ? sch.nextDate : x.dueDate;
    const locked = next && next <= today && !(sch && sch.retired);
    return `<tr><td>${locked ? "🔒" : esc(x.term)}</td><td>${locked ? "今天到期抽测，测完再看" :
      esc(x.phonetic || "") + " " + esc(x.meaning)}</td><td>${esc(next || "已退役")}</td></tr>`;
  }).join("");
  const wrongRows = S.wrong.map(w => {
    const locked = w.status === "active" && w.nextDate <= today;
    return `<tr><td>${esc(w.prompt)}</td><td>${locked ? "🔒 到期重测，测完再看答案" :
      "答案 " + esc(w.answer) + "；" + esc(w.explanation || "")}</td><td>${esc(w.nextDate || "")}</td></tr>`;
  }).join("") || `<tr><td colspan="3" class="muted">暂无错题</td></tr>`;
  const weakRows = Object.values(S.weak).map(w => {
    const locked = w.nextDate && w.nextDate <= today;
    return `<tr><td>${locked ? "🔒" : esc(w.term)}</td><td>${locked ? "到期重测，测完再看" :
      esc(w.phonetic || "") + " " + esc(w.meaning) + " · " + esc(w.status)}</td><td>${esc(w.nextDate || "")}</td></tr>`;
  }).join("") || `<tr><td colspan="3" class="muted">暂无薄弱词</td></tr>`;
  const cats = (S.stats.byCategory || []).map(c =>
    `<tr><td>${esc(c.category)}</td><td>${c.correct}/${c.attempts}</td>
     <td>${c.attempts ? Math.round(c.correct / c.attempts * 100) + "%" : "-"}</td></tr>`).join("");
  $app.innerHTML = `<div class="card">
    <div class="step-head"><h2>资料与记录</h2><button class="ghost" data-act="nav" data-view="home">回首页</button></div>
    <p class="muted">资料全部在应用内读、听、练，没有外部链接。到期未测的答案先锁定，测完自动解锁。</p>
    <h3>课文资料（${CONTENT.resources.length} 份）</h3>
    ${CONTENT.resources.map(r => `<button class="opt" data-act="resource" data-id="${r.id}">
      ${esc(r.title)}<br><span class="muted small">${esc(r.stage)} · ${esc(r.note)}</span></button>`).join("")}
    <h3>学习统计</h3>
    <p>累计学习 ${S.activityDates.length} 天 · 答题 ${S.stats.quizAttempts} 题对 ${S.stats.quizCorrect} ·
    游戏 ${S.stats.gameAttempts} 次对 ${S.stats.gameCorrect}</p>
    ${cats ? `<table><tr><th>类别</th><th>对/总</th><th>正确率</th></tr>${cats}</table>` : ""}
    <h3>已学台账（${CONTENT.ledger.length} 条）</h3>
    <table><tr><th>条目</th><th>音标/意思</th><th>下次抽测</th></tr>${ledgerRows}</table>
    <h3>错题本</h3><table><tr><th>题目</th><th>答案/讲解</th><th>重测日</th></tr>${wrongRows}</table>
    <h3>薄弱词</h3><table><tr><th>词</th><th>音标/意思/状态</th><th>重测日</th></tr>${weakRows}</table>
    <h3>每日笔记</h3>
    ${CONTENT.logs.map(l => `<details><summary>Day ${l.dayNumber} · ${esc(l.title)}</summary>
      <pre class="content">${esc(L.maskContent([l.phonemes, l.reviewSummary, l.newContent, l.learnerWriting, l.tomorrow].filter(Boolean).join("\n"), [...due]))}</pre></details>`).join("")}
    ${Object.keys(S.notes).map(d => `<details><summary>我的笔记 Day ${d}</summary>
      <pre class="content">最难3词：${esc(S.notes[d].hardWords.join("、"))}\n句型：${esc(S.notes[d].pattern)}\n错因：${esc(S.notes[d].cause)}</pre></details>`).join("")}
    <h3>备份</h3>
    <p class="muted">${account.currentUser()
      ? "已登录 " + esc(account.currentUser().email) + "，学习数据会同步到你的个人账号（只有你自己能读）。"
      : account.configured ? "未登录：数据只存在本机。登录账号后可云端同步，换设备不丢。"
      : "云端账号未开通，当前为本机模式：数据只存在这台设备浏览器里。"}换手机/清缓存前也可先导出备份。</p>
    <div class="row"><button data-act="export">导出备份 JSON</button>
    <button data-act="import-file">导入备份 JSON</button>
    <input type="file" id="import-input" accept=".json,application/json" hidden></div>
    <div class="row"><button data-act="nav" data-view="account">账号与隐私设置</button>
    <button data-act="reset">清空本机数据</button></div>
    </div>`;
  bind(); bindImportInput();
}
function bindImportInput() {
  const fi = document.getElementById("import-input");
  if (!fi || fi.dataset.bound) return;
  fi.dataset.bound = "1";
  fi.addEventListener("change", async () => {
    const file = fi.files && fi.files[0];
    fi.value = ""; /* allow picking the same file again after a failure */
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      S = Object.assign(freshState(), data.state || data);
      S.profile = Sync.normalizeProfile(S.profile);
      S.started = true; save(); render();
      alert("进度已导入。");
    } catch (e) { alert("这个文件读不了，确认是本应用导出的备份/进度 JSON。"); }
  });
}
function renderResource(id) {
  const r = CONTENT.resources.find(x => x.id === id);
  const masked = L.maskContent(r.content, dueTerms());
  const html = masked.split("\n").map(line => {
    if (line.startsWith("## ")) return `<h3>${esc(line.slice(3))}</h3>`;
    if (line.startsWith("EN: ")) {
      const en = line.slice(4);
      return `<div class="seg"><b>${esc(en)}</b>
        <div class="row"><button data-act="speak" data-text="${esc(en)}" data-slow="1">🐢 慢速</button>
        <button data-act="speak" data-text="${esc(en)}">▶ 正常速</button></div></div>`;
    }
    if (line.startsWith("- ")) return `<p>· ${esc(line.slice(2))}</p>`;
    return line.trim() ? `<p>${esc(line)}</p>` : "";
  }).join("");
  $app.innerHTML = `<div class="card">
    <div class="step-head"><span class="muted">${esc(r.stage)}</span>
    <button class="ghost" data-act="nav" data-view="records">回资料列表</button></div>
    <h2>${esc(r.title)}</h2><p class="muted">${esc(r.note)}<br>${esc(r.freeNote || "")}</p>${html}</div>`;
  bind();
}


/* ---------- account / profile / privacy / sync ---------- */
function profile() { S.profile = Sync.normalizeProfile(S.profile); return S.profile; }
function statsSummary() {
  return Sync.computeStats(S, CONTENT ? CONTENT.ledger.length : 0);
}
function avatarHtml(size) {
  const pr = profile();
  if (pr.avatar) return `<img class="avatar" src="${pr.avatar}" alt="头像" style="width:${size}px;height:${size}px">`;
  const initial = (pr.nickname || "学").slice(0, 1);
  return `<div class="avatar-fallback" style="width:${size}px;height:${size}px;font-size:${Math.round(size*0.42)}px">${esc(initial)}</div>`;
}
function accountStatusCard() {
  const user = account.currentUser();
  const meta = syncMeta();
  let line;
  if (!account.configured) line = "☁️ 云端账号未开通，当前为本机模式（数据只存在本机）。";
  else if (!user) line = "☁️ 未登录：数据只存在本机。登录个人账号后云端同步，换设备不丢。";
  else line = `☁️ 已登录 ${esc(user.email)}${meta.lastSyncAt ? " · 上次同步 " + esc(meta.lastSyncAt.replace("T", " ").slice(0, 16)) : ""}${meta.pending ? " · 有改动待同步" : ""}`;
  return `<div class="card"><div class="profile-head">${avatarHtml(56)}
    <div><b>${esc(profile().nickname || "我的主页")}</b>
    <div class="muted">${line}</div>
    ${syncStatus ? `<div class="muted">${esc(syncStatus)}</div>` : ""}
    ${syncConflict ? `<div class="feedback bad">⚠️ 本机和云端都有新进度，已暂停自动同步，不会悄悄覆盖任何一边。
      <div class="row"><button data-act="sync-use-cloud">用云端进度（覆盖本机）</button>
      <button data-act="sync-use-local">用本机进度（覆盖云端）</button></div></div>` : ""}
    </div></div>
    <div class="row"><button data-act="nav" data-view="account">${user ? "账号与隐私" : "登录 / 注册账号"}</button>
    <button data-act="nav" data-view="profile">个人主页</button></div></div>`;
}
function renderAccount() {
  const user = account.currentUser();
  const meta = syncMeta();
  let html = `<div class="card">
    <div class="step-head"><h2>账号与隐私</h2><button class="ghost" data-act="nav" data-view="home">回首页</button></div>`;
  if (!account.configured) {
    html += `<div class="feedback">☁️ 云端账号未开通，当前为本机模式：学习数据只存在这台设备，
      不会上传，也不会出现在公开网站上。开通步骤见软件 README「个人账号与隐私」。</div>`;
  } else if (!user) {
    html += `<p class="muted">用邮箱+密码注册个人账号。进度、错题、薄弱词、笔记只存在你的账号里，
      数据库用行级权限（RLS）锁住，只有你自己能读；不登录也能学，数据只存在本机。</p>
      <label class="field"><span>邮箱</span><input type="email" id="auth-email" autocomplete="email" placeholder="you@example.com"></label>
      <label class="field"><span>密码（至少 6 位）</span><input type="password" id="auth-password" autocomplete="current-password"></label>
      <div class="row"><button class="primary" data-act="auth-login">登录</button>
      <button data-act="auth-register">注册新账号</button>
      <button data-act="auth-forgot">忘记密码</button></div>`;
  } else {
    html += `<div class="profile-head">${avatarHtml(64)}<div>
      <b>${esc(profile().nickname || "未设置昵称")}</b>
      <div class="muted">账号邮箱（仅自己可见）：${esc(user.email)}</div>
      <div class="muted">${meta.lastSyncAt ? "上次同步 " + esc(meta.lastSyncAt.replace("T", " ").slice(0, 16)) : "还没同步过"}${meta.pending ? " · 有改动待同步（联网后自动同步）" : ""}</div>
      </div></div>
      ${syncConflict ? `<div class="feedback bad">⚠️ 本机和云端都有新进度，请选一份保留，另一份会被覆盖：
        <div class="row"><button data-act="sync-use-cloud">用云端进度</button>
        <button data-act="sync-use-local">用本机进度</button></div></div>` : ""}
      <div class="row"><button class="primary" data-act="sync-now">立即同步</button>
      <button data-act="sync-pull">从云端恢复</button>
      <button data-act="sync-push">上传本机进度</button></div>
      <div class="row"><button data-act="nav" data-view="profile">个人主页</button>
      <button data-act="auth-logout">退出登录</button></div>`;
  }
  if (authMsg) html += `<div class="feedback">${esc(authMsg)}</div>`;
  if (syncStatus) html += `<p class="muted">${esc(syncStatus)}</p>`;
  html += `</div>` + privacyCard(user);
  $app.innerHTML = html; bind();
}
function privacyCard(user) {
  const pr = profile();
  return `<div class="card"><h3>隐私设置</h3>
    <p><b>谁能看到我的学习数据？</b>只有你自己的账号。进度、答题、错题、薄弱词、笔记存在
    你的账号行里，数据库行级权限（RLS）保证其他账号读不到；公开网站上只有课程内容，
    没有你的任何个人数据。本应用没有公开主页默认开启、没有分享、没有统计/追踪代码。</p>
    <p><b>个人主页可见性：${pr.visibility === "public" ? "公开" : "私密（仅自己可见，默认）"}</b><br>
    <span class="muted">公开时别人也只能看到昵称、头像、简介和统计摘要（累计天数/台账数/攻克词数），
    永远看不到邮箱、错题、笔记和答题记录。</span></p>
    <div class="row"><button data-act="profile-visibility" data-v="private" class="${pr.visibility === "private" ? "primary" : ""}">私密（仅自己）</button>
    <button data-act="profile-visibility" data-v="public" class="${pr.visibility === "public" ? "primary" : ""}">公开主页摘要</button></div>
    <h3>我的数据</h3>
    <div class="row"><button data-act="export">导出我的数据 JSON</button>
    <button data-act="import-file">导入数据 JSON</button>
    <input type="file" id="import-input" accept=".json,application/json" hidden></div>
    ${user ? `<div class="row"><button data-act="delete-cloud">删除云端数据</button>
    <button data-act="delete-local">删除本机数据</button></div>
    <label class="field"><span>修改密码（新密码至少 6 位）</span>
    <input type="password" id="new-password" autocomplete="new-password"></label>
    <div class="row"><button data-act="auth-change-password">修改密码</button>
    <button data-act="auth-logout-all">退出所有设备登录</button></div>`
    : `<div class="row"><button data-act="delete-local">删除本机数据</button></div>`}
    </div>`;
}
function renderProfile() {
  const pr = profile(), st = statsSummary(), user = account.currentUser();
  $app.innerHTML = `<div class="card">
    <div class="step-head"><h2>个人主页</h2><button class="ghost" data-act="nav" data-view="home">回首页</button></div>
    <div class="profile-head">${avatarHtml(96)}<div>
      <h1>${esc(pr.nickname || "未设置昵称")}</h1>
      <p>${esc(pr.bio || "还没有简介。")}</p>
      <p class="muted">${pr.visibility === "public" ? "🌐 主页摘要公开" : "🔒 私密，仅自己可见"}
      ${user ? " · 账号 " + esc(user.email) + "（仅自己可见）" : " · 本机模式，未登录"}</p>
    </div></div>
    <div class="stat-grid">
      <div class="stat"><b>${st.days}</b>累计学习天数</div>
      <div class="stat"><b>${st.ledger}</b>已学台账条数</div>
      <div class="stat"><b>${st.conquered}</b>攻克薄弱词</div>
    </div>
    <h3>编辑主页</h3>
    <label class="field"><span>昵称</span><input type="text" id="profile-nickname" maxlength="30" value="${esc(pr.nickname)}" placeholder="给自己起个昵称"></label>
    <label class="field"><span>简介</span><input type="text" id="profile-bio" maxlength="120" value="${esc(pr.bio)}" placeholder="一句话介绍自己"></label>
    <div class="row"><button data-act="avatar-pick">更换头像（自动裁剪压缩）</button>
    ${pr.avatar ? `<button data-act="avatar-remove">移除头像</button>` : ""}
    <input type="file" id="avatar-input" accept="image/*" hidden></div>
    <div class="row"><button class="primary" data-act="profile-save">保存主页</button>
    <button data-act="nav" data-view="account">隐私设置</button></div>
    ${authMsg ? `<div class="feedback">${esc(authMsg)}</div>` : ""}
    </div>`;
  bind();
  const fi = document.getElementById("avatar-input");
  fi.addEventListener("change", () => { if (fi.files[0]) processAvatar(fi.files[0]); });
}
/* Crop center square + compress to 256px JPEG on-device; the small data URL
   is stored in the profiles table (no Storage bucket needed). */
function processAvatar(file) {
  const img = new Image();
  img.onload = () => {
    const side = Math.min(img.width, img.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    canvas.getContext("2d").drawImage(img,
      (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
    profile().avatar = canvas.toDataURL("image/jpeg", 0.82);
    URL.revokeObjectURL(img.src);
    save(); authMsg = "头像已更新。"; render();
  };
  img.onerror = () => { authMsg = "这张图片读不了，换一张试试。"; render(); };
  img.src = URL.createObjectURL(file);
}
let syncTimer = null, syncing = false;
function scheduleSync() {
  if (!account.configured || !account.currentUser()) return;
  const meta = syncMeta(); meta.pending = true; setSyncMeta(meta);
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncNow("auto").catch(() => {}); }, 3000);
}
async function pushAll() {
  const row = await account.pushState(S, S._meta && S._meta.updatedAt);
  await account.pushProfile(profile(), statsSummary());
  const meta = syncMeta();
  meta.lastSyncAt = new Date().toISOString();
  meta.lastSyncedCloudUpdatedAt = row ? row.updated_at : (S._meta || {}).updatedAt;
  meta.pending = false; setSyncMeta(meta);
  syncConflict = null;
}
async function pullAll() {
  const row = await account.pullState();
  if (row && row.state) {
    S = Object.assign(freshState(), row.state);
    S.profile = Sync.normalizeProfile(S.profile);
    S._meta = { updatedAt: row.updated_at };
    save(false);
  }
  const pr = await account.pullProfile().catch(() => null);
  if (pr) {
    S.profile = Sync.normalizeProfile({ nickname: pr.nickname, bio: pr.bio,
      avatar: pr.avatar_data, visibility: pr.visibility });
    save(false);
  }
  const meta = syncMeta();
  meta.lastSyncAt = new Date().toISOString();
  meta.lastSyncedCloudUpdatedAt = row ? row.updated_at : meta.lastSyncedCloudUpdatedAt;
  meta.pending = false; setSyncMeta(meta);
  syncConflict = null;
}
async function syncNow(mode) {
  if (!account.configured || !account.currentUser() || syncing) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const meta = syncMeta(); meta.pending = true; setSyncMeta(meta);
    syncStatus = "离线中，改动已排队，联网后自动同步。"; return;
  }
  syncing = true;
  try {
    if (mode === "push") { await pushAll(); syncStatus = "本机进度已上传到你的账号。"; }
    else if (mode === "pull") { await pullAll(); syncStatus = "已从云端恢复进度。"; }
    else {
      const row = await account.pullState();
      const meta = syncMeta();
      const decision = Sync.decideSync({
        localUpdatedAt: S._meta && S._meta.updatedAt,
        cloudUpdatedAt: row && row.updated_at,
        lastSyncedCloudUpdatedAt: meta.lastSyncedCloudUpdatedAt,
        localHasProgress: Sync.hasProgress(S),
        cloudHasState: !!(row && row.state && Sync.hasProgress(row.state))
      });
      if (decision.action === "upload") { await pushAll(); syncStatus = "已同步到云端。"; }
      else if (decision.action === "download") { await pullAll(); syncStatus = "已同步云端进度到本机。"; }
      else if (decision.action === "conflict") {
        syncConflict = decision;
        syncStatus = "本机和云端都有新进度，请在账号页选择保留哪一份。";
      } else {
        const m2 = syncMeta(); m2.pending = false;
        m2.lastSyncAt = new Date().toISOString(); setSyncMeta(m2);
        syncStatus = "已是最新，无需同步。";
      }
    }
  } catch (e) {
    const meta = syncMeta(); meta.pending = true; setSyncMeta(meta);
    syncStatus = "同步没成功（" + e.message + "），改动保留在本机，联网后会自动重试。";
    if (mode !== "auto") throw e;
  } finally { syncing = false; }
}

/* ---------- actions ---------- */
function bind() {
  document.querySelectorAll("[data-nav]").forEach(b => b.onclick = () => { view = { name: b.dataset.nav }; render(); });
  document.querySelectorAll("[data-act]").forEach(b => b.onclick = () => act(b.dataset.act, b));
  bindImportInput();
}
function act(name, b) {
  const s = S.resume ? S.resume.sub : {};
  const lesson = view.day ? CONTENT.lessons.find(l => l.day === view.day) : null;
  switch (name) {
    case "nav": view = { name: b.dataset.view }; render(); break;
    case "rerender": render(); break;
    case "start": S.started = true; save(); startFlow(); break;
    case "start-fresh": S.started = true; save(); render(); break;
    case "auth-register": case "auth-login": case "auth-forgot": {
      const email = document.getElementById("auth-email").value.trim();
      const password = document.getElementById("auth-password").value;
      (async () => {
        try {
          if (!email) throw new Error("先填邮箱");
          if (name === "auth-forgot") {
            await account.forgotPassword(email);
            authMsg = "重置密码邮件已发到 " + email + "，点邮件里的链接设置新密码。";
          } else if (name === "auth-register") {
            if (password.length < 6) throw new Error("密码至少 6 位");
            const r = await account.register(email, password);
            if (r.needsConfirm) authMsg = "注册成功！请去邮箱 " + email + " 点确认链接，然后回来登录。";
            else { authMsg = "注册并登录成功，正在同步进度…"; await syncNow("auto"); }
          } else {
            await account.login(email, password);
            authMsg = "登录成功，正在同步进度…";
            await syncNow("auto");
            if (!syncConflict) authMsg = "登录成功。" + syncStatus;
          }
        } catch (e) { authMsg = "没成功：" + e.message; }
        render();
      })(); } break;
    case "auth-logout": case "auth-logout-all":
      (async () => {
        try { await account.logout(name === "auth-logout-all" ? "global" : "local");
          authMsg = name === "auth-logout-all" ? "已退出所有设备登录。" : "已退出登录，本机进度保留。";
        } catch (e) { authMsg = "退出时出错：" + e.message; }
        render();
      })(); break;
    case "auth-change-password": {
      const pw = document.getElementById("new-password").value;
      (async () => {
        try {
          if (pw.length < 6) throw new Error("新密码至少 6 位");
          await account.changePassword(pw); authMsg = "密码已修改。";
        } catch (e) { authMsg = "改密码没成功：" + e.message; }
        render();
      })(); } break;
    case "sync-now": case "sync-pull": case "sync-push":
      (async () => {
        try { await syncNow(name === "sync-now" ? "auto" : name.slice(5)); authMsg = syncStatus; }
        catch (e) { authMsg = syncStatus; }
        render();
      })(); break;
    case "sync-use-cloud":
      (async () => { try { await pullAll(); authMsg = "已用云端进度覆盖本机。"; }
        catch (e) { authMsg = "恢复没成功：" + e.message; } render(); })(); break;
    case "sync-use-local":
      (async () => { try { await pushAll(); authMsg = "已用本机进度覆盖云端。"; }
        catch (e) { authMsg = "上传没成功：" + e.message; } render(); })(); break;
    case "delete-cloud":
      if (confirm("删除云端账号里的全部学习数据和主页？本机数据不受影响，此操作不可恢复。"))
        (async () => {
          try { await account.deleteCloudState();
            const meta = syncMeta(); delete meta.lastSyncedCloudUpdatedAt;
            meta.pending = false; setSyncMeta(meta);
            authMsg = "云端数据已删除。";
          } catch (e) { authMsg = "删除没成功：" + e.message; }
          render();
        })(); break;
    case "delete-local":
      if (confirm("删除这台设备上的全部学习数据？云端账号里的数据不受影响。建议先导出备份。")) {
        S = freshState(); localStorage.removeItem(LS_SYNC);
        save(false); view = { name: "home" }; render();
      } break;
    case "profile-save":
      profile().nickname = document.getElementById("profile-nickname").value.trim();
      profile().bio = document.getElementById("profile-bio").value.trim();
      save(); authMsg = "主页已保存" + (account.currentUser() ? "，正在同步…" : "（本机模式）。");
      render(); break;
    case "profile-visibility":
      profile().visibility = b.dataset.v; save();
      authMsg = b.dataset.v === "public"
        ? "主页摘要已设为公开（仅昵称/头像/简介/统计，邮箱错题笔记永不公开）。"
        : "主页已设为私密，仅自己可见。";
      render(); break;
    case "avatar-pick": document.getElementById("avatar-input").click(); break;
    case "avatar-remove": profile().avatar = ""; save(); authMsg = "头像已移除。"; render(); break;
    case "tier": S.tier = b.dataset.tier; save(); render(); break;
    case "voice": S.voice = S.voice === "en-GB" ? "en-US" : "en-GB"; save(); render(); break;
    case "test-sound": speak("Hello. Good morning.", false, ok => { if (ok) { noSound = false; render(); } }); break;
    case "speak": speak(b.dataset.text, b.dataset.slow === "1", ok => { if (ok && noSound) { noSound = false; render(); } }); break;
    case "record": toggleRecord(b); break;
    case "complete-step": completeStep(); break;
    case "kbd": { const inp = document.getElementById(b.dataset.target || "review-input");
      if (inp) { inp.value += b.dataset.c; inp.focus(); } } break;
    case "review-opt": reviewAnswer(b.dataset.val); break;
    case "review-submit": reviewAnswer(document.getElementById("review-input").value); break;
    case "review-giveup": reviewAnswer(null); break;
    case "review-next": s.idx++; s.feedback = null; save(); render(); break;
    case "phoneme-opt": {
      const p = lesson.phonemes[s.idx];
      if (b.dataset.val === p.symbol) { s.percept[s.idx] = true; s.perceptWrong = false; }
      else s.perceptWrong = true;
      save(); render(); } break;
    case "phoneme-shadow": s.shadow = (s.shadow || 0) + 1;
      speak(lesson.phonemes[s.idx].example, true); save(); render(); break;
    case "phoneme-next": s.idx++; s.shadow = 0; s.opts = null; s.perceptWrong = false; save(); render(); break;
    case "vocab-next": s.phase++; s.revealed = false; save(); render(); break;
    case "vocab-shadow-slow": speak(CONTENT.lessons.flatMap(l => l.vocab).find(w => w.term === s.words[s.idx]).term, true);
      s.shadowSlow++; save(); render(); break;
    case "vocab-shadow-normal": speak(CONTENT.lessons.flatMap(l => l.vocab).find(w => w.term === s.words[s.idx]).term, false);
      s.shadowNormal++; save(); render(); break;
    case "vocab-reveal": s.revealed = true; save(); render(); break;
    case "vocab-quiz": {
      const w = CONTENT.lessons.flatMap(l => l.vocab).find(x => x.term === s.words[s.idx]);
      if (b.dataset.val === w.meaning) { s.phase = 5; s.quizOpts = null; }
      else s.quizWrong = true;
      save(); render(); } break;
    case "vocab-spell": {
      const w = CONTENT.lessons.flatMap(l => l.vocab).find(x => x.term === s.words[s.idx]);
      if (L.normalize(document.getElementById("spell-input").value) === L.normalize(w.term)) {
        s.phase = 6; s.spellWrong = false; s.exShadow = 0;
      } else s.spellWrong = true;
      save(); render(); } break;
    case "vocab-example-shadow": s.exShadow = (s.exShadow || 0) + 1;
      speak(CONTENT.lessons.flatMap(l => l.vocab).find(w => w.term === s.words[s.idx]).example, true); save(); render(); break;
    case "vocab-word-done": s.idx++; s.phase = 0; s.shadowSlow = 0; s.shadowNormal = 0;
      s.quizOpts = null; s.exShadow = 0; save(); render(); break;
    case "vocab-retest": {
      const words = s.words.map(t => CONTENT.lessons.flatMap(l => l.vocab).find(w => w.term === t));
      const w = words[s.retest.order[s.retest.pos]];
      if (b.dataset.val !== w.meaning) s.retest.wrong.push(s.retest.order[s.retest.pos]);
      s.retest.pos++; s.retest.opts = null; save(); render(); } break;
    case "pattern-back": {
      const p = lesson.patterns[s.idx], v = document.getElementById("pattern-input").value;
      if (p.backTranslation.answers.some(a => L.normalize(a) === L.normalize(v)) || s.tries >= 2) {
        s.backAnswer = v; s.stage = 1; s.tries = 0;
      } else s.tries++;
      save(); render(); } break;
    case "pattern-sub": {
      const p = lesson.patterns[s.idx], v = document.getElementById("pattern-input").value;
      if (L.skeletonOk(v, p.skeleton) && L.normalize(v) !== L.normalize(s.backAnswer || "")) {
        s.idx++; s.stage = 0; s.subWrong = false;
      } else s.subWrong = true;
      save(); render(); } break;
    case "listen-play": s.played[b.dataset.i] = true;
      speak(lesson.listening.lines[+b.dataset.i].en, true); save(); render(); break;
    case "listen-phase": s.phase++; save(); render(); break;
    case "listen-replay": s.phase = 0; save(); render(); break;
    case "listen-opt": {
      const q = lesson.listening.questions[s.qIdx];
      if (b.dataset.val === q.answer) { s.qIdx++; s.qWrong = false; } else s.qWrong = true;
      save(); render(); } break;
    case "listen-shadow": s.shadowed[b.dataset.i] = true;
      speak(lesson.listening.lines[+b.dataset.i].en, true); save(); render(); break;
    case "listen-dict":
      if (L.normalize(document.getElementById("dict-input").value) === L.normalize(lesson.listening.dictation))
        completeStep();
      else { s.dictWrong = true; save(); render(); } break;
    case "read-next": s.seg++; s.readAt = null; save(); render();
      if (s.seg < lesson.reading.segments.length)
        setTimeout(() => { if (view.name === "flow") render(); }, 9000);
      break;
    case "read-opt": {
      const q = lesson.reading.questions[s.qIdx];
      if (b.dataset.val === q.answer) { s.qIdx++; s.qWrong = 0; }
      else {
        s.qWrong = (s.qWrong || 0) + 1;
        if (s.qWrong >= 2 && !S.wrong.some(w => w.prompt === q.prompt && w.status === "active"))
          S.wrong.push({ id: "w" + Date.now(), prompt: q.prompt, options: q.options, answer: q.answer,
            myAnswer: b.dataset.val, category: "阅读", explanation: q.hint, stage: 0,
            nextDate: L.addDays(L.todayStr(), 1), wrongCount: 1, status: "active" });
      }
      save(); render(); } break;
    case "quiz-opt": quizAnswer(b.dataset.val); break;
    case "quiz-submit": quizAnswer(document.getElementById("quiz-input").value); break;
    case "quiz-next": s.idx++; s.feedback = null; save(); render(); break;
    case "quiz-review": s.reviewing = !s.reviewing; save(); render(); break;
    case "game-mode": s.mode = b.dataset.mode; s.done = 0; s.queue = null; s.pos = 0;
      s.feedback = null; s.opts = null; save(); render(); break;
    case "game-opt": gameAnswer(b.dataset.val); break;
    case "game-letter": { const i = +b.dataset.i;
      if (!s.picked.includes(i)) s.picked.push(i); save(); render(); } break;
    case "game-undo": s.picked.pop(); save(); render(); break;
    case "game-spell-submit": {
      const built = s.picked.map(i => s.letters.find(x => x.i === i).c).join("");
      gameAnswer(built); } break;
    case "game-next": s.pos++; s.feedback = null; s.opts = null; s.letters = null; save(); render(); break;
    case "notes-save": {
      const note = { hardWords: [0, 1, 2].map(i => document.getElementById("note-w" + i).value.trim()),
        pattern: document.getElementById("note-pattern").value.trim(),
        cause: document.getElementById("note-cause").value.trim() };
      const err = L.validateNote(note);
      if (err) { s.draft = note; s.error = err; save(); render(); }
      else { S.notes[lesson.day] = note; save(); completeStep(); } } break;
    case "bedtime-min": bedtimeState.minutes = +b.dataset.min; render(); break;
    case "bedtime-toggle": {
      const { items } = bedtimeList();
      if (bedtimeState.playing) { bedtimeState.playing = false; clearTimeout(bedtimeTimer); speechSynthesis.cancel(); }
      else { bedtimeState.playing = true; bedtimeState.idx = 0;
        bedtimeState.endsAt = Date.now() + bedtimeState.minutes * 60000; bedtimeLoop(items); }
      render(); } break;
    case "resource": view = { name: "resource", id: +b.dataset.id }; render(); break;
    case "export": {
      const name = "shuo-yingyu-backup-" + L.todayStr() + ".json";
      const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), state: S }, null, 1)],
        { type: "application/json" });
      const file = typeof File !== "undefined" ? new File([blob], name, { type: "application/json" }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: "说英语进度备份" }).catch(() => {});
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
    } break;
    case "import-file": document.getElementById("import-input").click(); break;
    case "reset": if (confirm("清空这台设备上的全部学习进度重来？云端账号数据不受影响。建议先导出备份。")) {
      S = freshState(); localStorage.removeItem(LS_SYNC);
      save(false); view = { name: "home" }; render(); } break;
  }
}
function render() {
  clearTimeout(gameTimer);
  if (!CONTENT) return;
  if (view.name === "home") renderHome();
  else if (view.name === "bedtime") renderBedtime();
  else if (view.name === "records") renderRecords();
  else if (view.name === "account") renderAccount();
  else if (view.name === "profile") renderProfile();
  else if (view.name === "resource") renderResource(view.id);
  else if (view.name === "flow") {
    const key = STEPS[view.stepIdx][0];
    ({ review: renderReview, phoneme: renderPhoneme, vocab: renderVocab, pattern: renderPattern,
       listening: renderListening, reading: renderReading, quiz: renderQuiz, game: renderGame,
       notes: renderNotes })[key]();
  }
}

/* ---------- cloud update ---------- */
// Native shell (Capacitor APK/IPA): bundled content is only the offline
// fallback. When CONTENT_BASE_URL is configured, lessons/quiz/version are
// fetched network-first from the cloud host so new lessons ship without
// reinstalling the app; a new APK/IPA is needed only for native changes.
function contentUrl(name) {
  const base = (window.IELTS_CONFIG || {}).CONTENT_BASE_URL || "";
  const native = !!window.Capacitor ||
    location.protocol === "capacitor:" || location.protocol === "file:";
  return native && base ? base.replace(/\/?$/, "/") + "content/" + name
                        : "content/" + name;
}
async function fetchContent(name) {
  const url = contentUrl(name);
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch (e) {
    if (url === "content/" + name) throw e;
    const r = await fetch("content/" + name); // bundled offline fallback
    return r.json();
  }
}
async function checkUpdate() {
  try {
    const res = await fetch(contentUrl("version.json"), { cache: "no-store" });
    if (!res.ok) return;
    const remote = await res.json();
    /* Compare against the version actually loaded (VERSION), not only the
       stored marker: the marker used to stay at the first-seen version, so
       the banner kept showing "有新版本" even after updating. */
    const local = VERSION || JSON.parse(localStorage.getItem(LS_VER) || "null");
    const dismissed = localStorage.getItem("ielts7-update-dismissed");
    if (!L.isNewer(remote, local)) {
      localStorage.setItem(LS_VER, JSON.stringify(remote));
      document.getElementById("update-banner").hidden = true;
    } else if (dismissed !== remote.contentVersion) {
      document.getElementById("update-text").textContent =
        `有新版本（内容 ${remote.contentVersion}）：${remote.notes || ""}`;
      document.getElementById("update-banner").hidden = false;
      const btn = document.getElementById("update-btn");
      btn.disabled = false; btn.textContent = "点此更新";
      btn.onclick = async () => {
        if (btn.disabled) return;
        btn.disabled = true; btn.textContent = "更新中…";
        try {
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
              await reg.update().catch(() => {});
              if (reg.waiting) {
                const changed = new Promise(r =>
                  navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }));
                reg.waiting.postMessage({ type: "SKIP_WAITING" });
                await Promise.race([changed,
                  new Promise(r => setTimeout(r, 1500))]);
              }
            }
            if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
          }
        } catch (e) { /* still reload below */ }
        localStorage.setItem(LS_VER, JSON.stringify(remote));
        /* Cache-busting reload so iOS cannot serve the old shell again. */
        location.replace(location.pathname + "?v=" +
          encodeURIComponent(remote.contentVersion));
      };
      document.getElementById("update-dismiss").onclick = () => {
        localStorage.setItem("ielts7-update-dismissed", remote.contentVersion);
        document.getElementById("update-banner").hidden = true;
      };
    }
  } catch (e) { /* offline: keep cached content */ }
}

/* ---------- boot ---------- */
async function boot() {
  /* Returning from a confirmation / password-reset email link. */
  if (location.hash && /access_token=|error_description=/.test(location.hash)) {
    try {
      const cb = await account.handleAuthCallback(location.hash);
      if (cb) {
        authMsg = cb.type === "recovery"
          ? "已通过邮件链接登录，请在下面设置新密码。"
          : "邮箱确认成功，已登录，正在同步进度…";
        view = { name: "account" };
      }
    } catch (e) { authMsg = e.message; view = { name: "account" }; }
    try { history.replaceState(null, "", location.pathname + location.search); }
    catch (e) { location.hash = ""; }
  }
  try {
    const [lessons, quiz, version] = await Promise.all([
      fetchContent("lessons.json"),
      fetchContent("quiz.json"),
      fetchContent("version.json")]);
    CONTENT = lessons; QUIZ = quiz; VERSION = version;
    document.getElementById("version-line").textContent =
      `应用 ${version.appVersion} · 内容 ${version.contentVersion}（${version.updatedAt}）· ` +
      (account.currentUser() ? "已登录，进度同步到个人账号"
        : account.configured ? "未登录，数据只存本机" : "云端账号未开通，本机模式");
    /* Marker always tracks the version that actually loaded. */
    localStorage.setItem(LS_VER, JSON.stringify(version));
    render(); checkUpdate();
    if (account.currentUser()) syncNow("auto").then(() => render()).catch(() => {});
    window.addEventListener("online", () => { syncNow("auto").then(() => render()).catch(() => {}); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); });
  } catch (e) {
    $app.innerHTML = `<div class="card"><h2>课本没加载出来</h2>
      <p>第一次打开需要联网下载课程内容，之后可离线学。检查网络后刷新。</p>
      <button class="big-start primary" onclick="location.reload()">刷新重试</button></div>`;
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then(reg => {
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
      if (hadController && !refreshing) { refreshing = true; location.reload(); }
    });
  }
}
boot();
