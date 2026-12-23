/* Minimal DOM stub boot test: welcome/login-first -> guest -> four tabs ->
   sub-page back chain -> nine learning steps, without a browser. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert";
const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");

class El {
  constructor(id = "") { this.id = id; this.children = []; this.dataset = {}; this.style = {};
    this._html = ""; this.hidden = false; this.textContent = ""; this.value = "";
    this.classes = new Set();
    this.classList = { toggle: (c, on) => on ? this.classes.add(c) : this.classes.delete(c),
      add: c => this.classes.add(c), remove: c => this.classes.delete(c),
      contains: c => this.classes.has(c) }; }
  set innerHTML(v) { this._html = v; }
  get innerHTML() { return this._html; }
  addEventListener() {} click() { if (this.onclick) this.onclick(); }
  querySelectorAll() { return []; } setAttribute() {} focus() {}
}
const els = {};
const listeners = {};
const historyLog = [];
const documentStub = {
  getElementById: id => (els[id] = els[id] || new El(id)),
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener: (name, fn) => { listeners["doc:" + name] = fn; },
  createElement: () => new El(),
  hidden: false,
  body: new El("body"),
};
const store = new Map();
const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, Date, JSON, Math, Promise,
  document: documentStub,
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k) },
  navigator: { onLine: true },
  location: { reload() {}, hash: "", pathname: "/", search: "" },
  history: {
    pushState: st => historyLog.push(["push", st && st.view && st.view.name]),
    replaceState: st => historyLog.push(["replace", st && st.view && st.view.name]),
    back: () => { historyLog.push(["back"]);
      if (listeners.popstate) listeners.popstate({ state: null }); },
  },
  addEventListener: (name, fn) => { listeners[name] = fn; },
  scrollY: 0,
  scrollTo(x, y) { this.scrollY = y; },
  confirm: () => true, alert: () => {},
  fetch: async url => {
    const file = path.join(root, String(url).split("?")[0]);
    if (!fs.existsSync(file)) return { ok: false, json: async () => ({}) };
    const text = fs.readFileSync(file, "utf8");
    return { ok: true, json: async () => JSON.parse(text), text: async () => text };
  },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of ["assets/logic.js", "assets/sync.js", "assets/config.js",
                 "assets/account.js", "assets/app.js"])
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), sandbox);
await new Promise(r => setTimeout(r, 300));
const run = s => vm.runInContext(s, sandbox);
const html = () => els["app"].innerHTML;
const viewName = () => run("view.name");

// 1. Login first: fresh logged-out user lands on welcome, no tab bar.
assert.equal(viewName(), "welcome", "fresh user sees welcome first");
assert.ok(html().includes("起步说") && html().includes("登录 / 注册"), "welcome primary login");
assert.ok(html().includes("先看看，游客模式"), "welcome guest secondary");
assert.equal(els["tabbar"].hidden, true, "tab bar hidden on welcome");
assert.ok(!html().includes("开始学习"), "no learning piled on welcome");

// Welcome -> account (pushed) -> back -> welcome.
run("act('welcome-login', { dataset: {} })");
assert.equal(viewName(), "account", "welcome login opens account page");
assert.ok(html().includes("← 返回") && html().includes("邮箱验证码登录") &&
          html().includes("发送验证码") && html().includes("用密码登录") &&
          !html().includes('id="auth-password"'),
  "account primary is email code, password secondary");
assert.equal(run("navStack.length"), 1, "account pushed on stack");
run("goBack()");
assert.equal(viewName(), "welcome", "back returns to welcome, not home");

// Guest choice remembered -> home (学习) with ONLY greeting/title/start.
run("act('welcome-guest', { dataset: {} })");
assert.equal(viewName(), "home", "guest enters home");
assert.equal(store.get("ielts7-guest-v1"), "1", "guest choice remembered");
assert.equal(run("shouldWelcome()"), false, "guest not walled again");
assert.ok(html().includes("开始学习") || html().includes("继续学习"), "home start button");
assert.ok(html().includes("home-title") && html().includes("big-ring"), "today title only");
assert.ok(html().includes("大概一到两个小时，累了关掉下次接着学") && html().includes("hero-metrics") && html().includes("新词") && html().includes("今晚和明天"), "pass 136 home summary + section");
assert.ok(html().includes("home-hero") && html().includes("睡前听一听") && html().includes("明日预览"), "glass hero + bedtime + tomorrow preview");
assert.ok(html().includes("home-segs") && !html().includes("今天的九步"), "pass 86 home: segs in hero, no step list");
for (const banned of ["登录 / 注册账号", "从文件导入", "第一次用",
                      "少学一点", "多学一点", "正常学", "分钟", "连续学了", "0/9步"])
  assert.ok(!html().includes(banned), "home decluttered: no " + banned);
assert.equal(els["tabbar"].hidden, false, "tab bar visible in app");

// Existing/imported progress never sees welcome.
assert.equal(run("(() => { const keep = S.started; S.started = true;" +
  " const r = shouldWelcome(); S.started = keep; return r; })()"), false,
  "existing progress skips welcome");

// 2. Back chain: 学习 -> 课程 -> 资料详情 -> 返回 -> 返回(学习).
run("window.scrollY = 500");
run("navigate({ name: 'courses' }, { tab: true })");
assert.equal(viewName(), "courses");
assert.equal(run("window.scrollY"), 0, "tab switch opens at top");
assert.ok(html().includes("全部课程") && html().includes("catalog-progress") && !html().includes("今天的九步"), "courses catalog owns page (pass 85)");
assert.ok(html().includes("19 份") && html().includes("资料全在应用内") &&
          html().includes("睡前听一听") && html().includes("courses-more"),
  "courses owns folded resources + bedtime entry (pass 100 grouped card)");
assert.ok(html().includes('<details class="fold courses-more-fold">') &&
          !html().includes('<details class="fold courses-more-fold" open>'),
  "resources folded shut by default");
assert.ok(!/约 \d+ 分钟/.test(html()), "no estimated minutes on courses");
assert.equal(run("navStack.length"), 0, "tab switch does not stack");
const rid = run("CONTENT.resources[0].id");
run("window.scrollY = 640");
run(`act('resource', { dataset: { id: '${rid}' } })`);
assert.equal(viewName(), "resource", "resource detail pushed");
assert.equal(run("window.scrollY"), 0, "detail opens at top, back button visible");
assert.ok(html().includes("← 返回") && html().includes('class="res-card"'), "detail back + document card");
run("window.scrollY = 120");
run("goBack()");
assert.equal(viewName(), "courses", "back: detail -> courses");
assert.equal(run("window.scrollY"), 640, "back restores courses scroll position");
run("goBack()");
assert.equal(viewName(), "home", "back: courses -> home （学习）");
assert.equal(run("window.scrollY"), 500, "back restores home scroll position");
assert.ok(historyLog.some(([k]) => k === "push"), "subpage pushed browser history");
assert.ok(historyLog.some(([k]) => k === "replace"), "tabs replace browser history");

// Bedtime is a courses sub-page with back.
run("navigate({ name: 'courses' }, { tab: true }); navigate({ name: 'bedtime' })");
assert.ok(html().includes("← 返回") && html().includes("睡前听力"), "bedtime back header");
assert.equal(run("bedtimeList().items.length"), 0, "fresh user bedtime has no unlearned words");
run("goBack()"); assert.equal(viewName(), "courses", "bedtime back to courses");

// 3. 记录 tab: stats/wrong/weak/ledger/notes/import-export, no resources.
run("navigate({ name: 'records' }, { tab: true })");
for (const t of ["记录", "我的成绩", "待复习", "暂时没有要复习的", "学过的内容",
                 "每日笔记", "把进度存成备份文件", "从备份文件恢复进度"])
  assert.ok(html().includes(t), "records has " + t);
assert.ok(!html().includes("资料（19"), "records no longer piles resources");
assert.ok(html().indexOf("待复习") < html().indexOf("我的成绩"),
  "records: review first, rest folded");
assert.ok((html().match(/<details class="fold rec-fold">/g) || []).length >= 4,
  "records extras folded");

// records-learned-ledger 1.2.38: a fresh user has learned nothing, so
// records must say 0 条 with no ledger rows (not 学过的内容（27 条）
// listing untaught words); finishing Day1 vocab+pattern and 3 symbols
// (hello still carry-queued) shows exactly those 11+3+3 ledger items.
assert.ok(html().includes("学过的内容<small>学过的词和句型</small></span><span class=\"menu-value\">0 条</span>"), "fresh records learned = 0");
assert.ok(html().includes("还没学过的内容"), "fresh records empty state");
assert.ok(!html().includes("<td>hello</td>"), "untaught ledger word not listed");
{
  const n = run("(() => { S.lessonsProgress[1] = { doneSteps: ['vocab', 'pattern'] };" +
    " S.carryVocab = ['hello']; S.phonemeOffset = 3;" +
    " const items = learnedLedgerItems(); render(); return items.length; })()");
  assert.equal(n, 17, "learned ledger = 11 vocab + 3 grammar + 3 symbols");
  assert.ok(html().includes("学过的内容<small>学过的词和句型</small></span><span class=\"menu-value\">17 条</span>"), "records header matches rows");
  assert.ok(!html().includes("<td>hello</td>"), "carry-queued word still not listed");
  run("S.lessonsProgress = {}; S.carryVocab = []; S.phonemeOffset = null; render()");
  assert.ok(html().includes("学过的内容<small>学过的词和句型</small></span><span class=\"menu-value\">0 条</span>"), "learned ledger resets with progress");
}

// 4. 我的 tab + account/profile/privacy sub-pages, each with back.
run("navigate({ name: 'mine' }, { tab: true })");
for (const t of ["我的", "打开我的主页", "登录 / 注册账号", "隐私设置", "版本 " + JSON.parse(fs.readFileSync(path.join(root, "content/version.json"), "utf8")).appVersion])
  assert.ok(html().includes(t), "mine has " + t);
for (const sub of ["profile", "account", "privacy"]) {
  run(`navigate({ name: '${sub}' })`);
  assert.equal(viewName(), sub);
  assert.ok(html().includes("← 返回"), sub + " back header");
  run("goBack()");
  assert.equal(viewName(), "mine", sub + " back to mine");
}
run("navigate({ name: 'privacy' })");
assert.ok(html().includes("还没登录，没有主页") &&
          !html().includes('data-act="profile-visibility"') &&
          html().includes("删除本机数据"),
  "guest privacy: no visibility switch, local delete stays");
run("goBack()");
// Guest profile gate (1.3.441): no avatar picker / nickname / bio edit.
run("S.profile.nickname = '游客昵称'; S.profile.avatar = 'data:image/jpeg;base64,AAAA';" +
    "navigate({ name: 'profile' })");
assert.ok(html().includes("还没登录") && html().includes("去登录 / 注册") &&
          !html().includes("avatar-input") && !html().includes("profile-nickname") &&
          !html().includes("游客昵称") && !html().includes("点头像换照片"),
  "guest profile guides to login, no edit entrances");
run("act('profile-save', { dataset: {} })");
assert.equal(viewName(), "account", "guest profile-save action redirects to login");
run("goBack()");
run("S.profile.nickname = ''; S.profile.avatar = '';");

// learned-stats 1.2.31: fresh profile shows 0 learned, not the whole
// ledger; finishing vocab+pattern steps and 3 symbols counts exactly
// those (minus a carry word still queued).
run("account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "navigate({ name: 'profile' })");
assert.ok(html().includes("<b>0</b><span>学过的内容</span>"), "fresh profile learned = 0");
{
  const expected = run("(() => { const l = CONTENT.lessons[0];" +
    " S.lessonsProgress[l.day] = { doneSteps: ['vocab', 'pattern'] };" +
    " S.carryVocab = [l.vocab[0].term]; S.phonemeOffset = 3;" +
    " return new Set(l.vocab.map(w => w.term)).size - 1 + l.patterns.length + 3; })()");
  run("render()");
  assert.ok(html().includes("<b>" + expected + "</b><span>学过的内容</span>"),
    "learned count = finished vocab (minus carry) + patterns + symbols");
  run("S.lessonsProgress = {}; S.carryVocab = []; S.phonemeOffset = null; render()");
  assert.ok(html().includes("<b>0</b><span>学过的内容</span>"), "learned count resets with progress");
}
run("goBack(); account.currentUser = () => null;");

// Auth validation: bad email / empty password never reach the network.
run("navigate({ name: 'account' })");
els["auth-email"].value = "not-an-email"; els["auth-password"].value = "123456";
run("act('auth-login', { dataset: {}, textContent: '' })");
await new Promise(r => setTimeout(r, 30));
assert.ok(run("authMsg").includes("邮箱格式不对"), "invalid email rejected locally");
els["auth-email"].value = "a@b.com"; els["auth-password"].value = "";
run("act('auth-login', { dataset: {}, textContent: '' })");
await new Promise(r => setTimeout(r, 30));
assert.ok(run("authMsg").includes("先填密码"), "empty password rejected locally");
run("goBack()");

// Email-code login (1.3.441): send -> 60s resend cooldown -> wrong
// code stays with a clear message -> right code logs in + syncs.
run("navigate({ name: 'account' }); authMode = 'otp'; otpEmail = '';" +
    "otpCooldownUntil = 0; authBusy = false; authMsg = '';" +
    "__otpSent = []; __otpVerified = [];" +
    "window.__origSendOtp = account.sendEmailOtp;" +
    "window.__origVerifyOtp = account.verifyEmailOtp;" +
    "account.sendEmailOtp = async email => { __otpSent.push(email); };" +
    "account.verifyEmailOtp = async (email, code) => {" +
    "  __otpVerified.push([email, code]);" +
    "  if (code !== '123456') throw new Error('验证码不对，请检查邮箱里最新一封的 6 位数字再输。');" +
    "  return { user: { id: 'u1', email } }; }; render();");
assert.ok(html().includes("发送验证码") && !html().includes('id="auth-otp-code"'),
  "otp step 1: email only");
els["auth-email"].value = "a@b.com";
run("act('auth-otp-send', { dataset: {}, textContent: '' })");
await new Promise(r => setTimeout(r, 30));
assert.equal(run("__otpSent.length"), 1, "otp sent once");
assert.ok(html().includes('id="auth-otp-code"') &&
          html().includes("重新发送（") && html().includes("秒）"),
  "otp step 2: code box + resend countdown");
run("act('auth-otp-send', { dataset: {}, textContent: '' })");
await new Promise(r => setTimeout(r, 30));
assert.equal(run("__otpSent.length"), 1, "cooldown blocks immediate resend");
els["auth-otp-code"].value = "000000";
run("act('auth-otp-verify', { dataset: {}, textContent: '' })");
await new Promise(r => setTimeout(r, 30));
assert.ok(run("authMsg").includes("验证码不对"), "wrong code message");
assert.equal(viewName(), "account", "wrong code stays on account page");
els["auth-otp-code"].value = "１２３４５６";
run("act('auth-otp-verify', { dataset: {}, textContent: '' })");
await new Promise(r => setTimeout(r, 50));
assert.equal(run("JSON.stringify(__otpVerified[1])"), '["a@b.com","123456"]',
  "full-width code normalized");
assert.equal(viewName(), "mine", "otp login lands on mine");
run("account.sendEmailOtp = window.__origSendOtp;" +
    "account.verifyEmailOtp = window.__origVerifyOtp;" +
    "authMsg = ''; syncStatus = '';");

// 5. Nine steps render with back; flow hides tab bar; back exits to entry tab.
run("navigate({ name: 'courses' }, { tab: true })");
run("act('start', { dataset: {} })");
assert.equal(viewName(), "flow", "start enters flow");
assert.equal(els["tabbar"].hidden, true, "tab bar hidden in flow (focus)");
assert.ok(html().includes("← 返回"), "flow step back button");
run("goBack()");
assert.equal(viewName(), "courses", "flow back returns to entry tab, not home");
for (let i = 0; i < 9; i++) {
  run(`view = { name: 'flow', day: 1, stepIdx: ${i} };` +
      `S.resume = { day: 1, stepIdx: ${i}, sub: {} }; render();`);
  assert.ok(html().includes("← 返回"), "step " + (i + 1) + " back");
  assert.ok(!html().includes("undefined"), "step " + (i + 1) + " clean render");
}

// Empty answers are not graded wrong; double answers grade once.
// (Learned Day1 first: a fresh user now has no due ledger review.)
run("S.lessonsProgress = { 1: { doneSteps: ['vocab', 'pattern'] } };" +
    "S.phonemeOffset = 3; S.carryVocab = []; S.reviewSchedule = {};");
run("view = { name: 'flow', day: 1, stepIdx: 0 }; S.resume = { day: 1, stepIdx: 0, sub: {} }; render();");
run("reviewAnswer('')");
assert.equal(run("S.resume.sub.feedback"), null, "empty review not graded");
assert.ok(html().includes("先写点什么"), "empty review hint shown");
run("view = { name: 'flow', day: 1, stepIdx: 6 }; S.resume = { day: 1, stepIdx: 6, sub: {} };" +
    "S.quizDone = {}; render();");
const attemptsBefore = run("S.stats.quizAttempts");
run("quizAnswer('')");
assert.equal(run("S.stats.quizAttempts"), attemptsBefore, "empty quiz not counted");

// Game queue reshuffle clears stale options.
run("view = { name: 'flow', day: 1, stepIdx: 7 };" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'listen', done: 0," +
    "queue: gamePool().map(w => w.term), pos: 0, opts: ['STALE'], optsFor: 0 } };" +
    "S.resume.sub.pos = S.resume.sub.queue.length; render();");
assert.ok(!run("JSON.stringify(S.resume.sub.opts)").includes("STALE"),
  "reshuffled game options are fresh");
assert.ok(run("S.resume.sub.opts.includes(S.resume.sub.currentTerm)"),
  "game options contain the answer");

// Inserted cross-day review preserves the interrupted breakpoint.
run("S.lessonsProgress = { 1: { doneSteps: ['review', 'phoneme'] } };" +
    "S.lastReviewDate = '2000-01-01';" +
    "S.resume = { day: 1, stepIdx: 2, sub: { idx: 3, phase: 4 } };" +
    "view = { name: 'home' }; startFlow();");
assert.equal(run("view.stepIdx"), 0, "due review inserted first");
assert.equal(run("S.resume.returnResume.sub.idx"), 3, "vocab breakpoint preserved");
run("completeStep()");
assert.equal(run("view.stepIdx"), 2, "after review, back to vocab step");
assert.equal(run("S.resume.sub.phase"), 4, "vocab phase restored");

// 1.2.2/1.2.3 helpers still behave.
const qh = run("reviewQuestionHtml('不看答案，写出英文：「早上好（中午之前）」')");
assert.ok(qh.includes("q-label") && qh.includes("早上好"), "prompt split");
assert.equal(run("feedbackTitle({ok:false,given:'good morning',answer:'good evening'})"), "这两个容易混");
assert.equal(run("feedbackTitle({ok:false,given:'student',answer:'good evening'})"), "正确答案是");
assert.equal(run("givenMeaning('zzzzqq')"), "", "unknown gloss never invented");

// Sound symbols (1.2.21): one big card, correspondence, shadow, then quiz.
run("S.phonemeOffset = 0; S.hidePhonetic = false;" +
    "view = { name: 'flow', day: 1, stepIdx: 1 };" +
    "S.resume = { day: 1, stepIdx: 1, sub: {} }; render();");
assert.ok(html().includes("symbol-big") && html().includes("/iː/"),
  "first card is one big symbol");
assert.ok(html().includes("这个符号") && html().includes("sheep") &&
          html().includes("ee") && html().includes("发的声音"),
  "card says symbol = sound = letters in the word");
assert.ok(html().includes("今天学 3 个符号"), "only 3 symbols today");
assert.ok(!html().includes("小测一下"), "quiz waits until after shadowing");
run("act('phoneme-shadow', { dataset: {} }); act('phoneme-shadow', { dataset: {} });");
assert.ok(html().includes("小测一下"), "listen-choose-symbol quiz after shadow");
assert.equal(run("S.resume.sub.opts.length"), 3, "three symbol options");
run("act('phoneme-opt', { dataset: { val: '/iː/' } });");
assert.ok(html().includes("对上了"), "correct correspondence praised");
run("act('phoneme-next', { dataset: {} });");
assert.ok(html().includes("/ɪ/") && html().includes("ship"),
  "next card is the next symbol, one at a time");
// Boss migration: Day1 review+phoneme done, breakpoint mid-vocab.
run("S.phonemeOffset = null;" +
    "S.lessonsProgress = { 1: { doneSteps: ['review', 'phoneme'] } };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { idx: 3, phase: 4 } };" +
    "migratePhonemeQueue();");
assert.equal(run("S.phonemeOffset"), 12, "boss offset inferred, no repeat");
assert.equal(run("S.resume.stepIdx"), 2, "vocab breakpoint untouched");
assert.equal(run("S.resume.sub.idx"), 3, "vocab word position untouched");
assert.equal(run("L.phonemeBatch(CONTENT.lessons, S.phonemeOffset).items[0].symbol"),
  "/eɪ/", "next symbols are Day2's, Day1's 12 not repeated");
// Hello wrong item: re-asked as listen + shadow + choose meaning.
const helloQ = run("reviewPrompt({ kind: 'wrong', data: {" +
  "prompt: '听音选音标：点播放，hello 的正确音标是？', audioText: 'hello'," +
  "options: ['/həˈləʊ/', '/ˈheloʊ/'], answer: '/həˈləʊ/' } })");
assert.equal(helloQ.answer, "你好", "hello retest grades the meaning");
assert.ok(helloQ.options.includes("再见") &&
          !helloQ.options.some(o => o.startsWith("/")),
  "hello retest options are meanings, not IPA");
assert.ok(helloQ.prompt.includes("跟着读一遍"), "hello retest says shadow first");
const pronQ = run("reviewPrompt({ kind: 'ledger', id: 'ledger:16'," +
  "data: CONTENT.ledger.find(x => x.kind === 'pronunciation') })");
assert.equal(pronQ.answer, "sheep（羊）",
  "pronunciation review is symbol-to-word correspondence");
// Vocab expand + hideable small symbols.
run("view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello'], idx: 0," +
    "phase: 0, showHow: true } }; render();");
assert.ok(html().includes("这个词怎么读") || html().includes("收起"),
  "vocab expand present");
assert.ok(html().includes("go") && html().includes("发的声音"),
  "hello expand shows its one key sound correspondence");
run("S.hidePhonetic = true; render();");
assert.ok(!html().includes("/həˈləʊ/"), "small symbols hide on request");
run("S.hidePhonetic = false; render();");

// Learned-words only (1.2.24): Day3 teaches ten..twenty carried from
// Day2 while father..family queue onward. Game/bedtime used to take
// lesson.vocab wholesale: untaught family words were tested/heard and
// just-learned ten..twenty were missing.
run("S.lessonsProgress = { 1: { doneSteps: ['vocab','listening'] }," +
    " 2: { doneSteps: ['vocab','listening'] }," +
    " 3: { doneSteps: ['vocab','listening'] } };" +
    "S.carryVocab = ['father','mother','parents','brother','sister','son'," +
    " 'daughter','husband','wife','friend','family'];" +
    "S.weak = { father: { term: 'father', phonetic: '', meaning: '父亲'," +
    " status: 'active', nextDate: '2999-01-01' } };" +
    "S.wrong = []; S.reviewSchedule = {};" +
    "view = { name: 'flow', day: 3, stepIdx: 7 };" +
    "S.resume = { day: 3, stepIdx: 7, sub: {} };");
const poolTerms = run("gamePool().map(w => w.term)");
for (const t of ["ten", "twenty", "zero", "student"])
  assert.ok(poolTerms.includes(t), "game pool has learned " + t);
for (const t of ["father", "mother", "family"])
  assert.ok(!poolTerms.includes(t), "game pool excludes untaught carry " + t);
const bedLabels = run("bedtimeList().items.map(i => i.label)");
assert.ok(bedLabels.includes("ten"), "bedtime has just-learned ten");
for (const t of ["father", "mother", "family"])
  assert.ok(!bedLabels.includes(t), "bedtime excludes untaught carry " + t);
// Mid-vocab-step: words not reached yet stay out of bedtime.
run("S.carryVocab = []; S.weak = {};" +
    "S.resume = { day: 3, stepIdx: 2, sub: { words: ['ten','eleven'], idx: 1 } };");
const bedLabels2 = run("bedtimeList().items.map(i => i.label)");
assert.ok(bedLabels2.includes("ten"), "bedtime keeps finished word ten");
assert.ok(!bedLabels2.includes("eleven"),
  "bedtime excludes not-yet-reached eleven");

// Double-tap guard (1.2.27): second tap in the same spot <450ms must not
// skip a vocab phase; a deliberate tap elsewhere still advances.
run("view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello'], idx: 0, phase: 0 } };" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('vocab-next', { dataset: {} }, { detail: 1, clientX: 200, clientY: 700 })");
assert.equal(run("S.resume.sub.phase"), 1, "first tap advances one phase");
run("act('vocab-next', { dataset: {} }, { detail: 1, clientX: 205, clientY: 705 })");
assert.equal(run("S.resume.sub.phase"), 1, "same-spot double-tap does not skip a phase");
run("act('vocab-next', { dataset: {} }, { detail: 1, clientX: 200, clientY: 300 })");
assert.equal(run("S.resume.sub.phase"), 2, "deliberate tap elsewhere advances");

// Nav double-tap (1.2.52): page-changing taps were not locked, so a
// double-tap on ← 返回 in a two-level sub-page (账号 -> 个人主页) went
// back two levels at once, and a double-tap on a menu item could land
// on the next page's menu button and jump one page further.
run("view = { name: 'profile' };" +
    "navStack = [{ name: 'mine' }, { name: 'account' }]; historyDepth = 2;" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('back', { dataset: {} }, { detail: 1, clientX: 50, clientY: 50 })");
assert.equal(viewName(), "account", "first back tap returns one level");
run("act('back', { dataset: {} }, { detail: 1, clientX: 52, clientY: 52 })");
assert.equal(viewName(), "account",
  "same-spot double-tap on back does not go back two levels");
run("act('back', { dataset: {} }, { detail: 1, clientX: 50, clientY: 300 })");
assert.equal(viewName(), "mine", "deliberate back tap elsewhere still works");
run("view = { name: 'mine' }; navStack = []; historyDepth = 0;" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('nav', { dataset: { view: 'account' } }," +
    " { detail: 1, clientX: 200, clientY: 400 })");
assert.equal(viewName(), "account", "menu tap opens account page");
run("act('nav', { dataset: { view: 'profile' } }," +
    " { detail: 1, clientX: 202, clientY: 402 })");
assert.equal(viewName(), "account",
  "second half of menu double-tap does not jump another page");


// Stale breakpoint options (1.2.29): cached options from an older content
// version / imported backup may not contain the correct answer, leaving
// the step impossible to finish; stale spell tiles crashed the render.
run("S.phonemeOffset = 0; view = { name: 'flow', day: 1, stepIdx: 1 };" +
    "S.resume = { day: 1, stepIdx: 1, sub: { idx: 0, shadow: 2," +
    " opts: ['/x/', '/y/'], optsFor: 0 } }; render();");
assert.ok(run("S.resume.sub.opts.includes('/iː/')"),
  "phoneme options rebuilt with the correct symbol");
run("view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello', 'hi'], idx: 0," +
    " phase: 4, quizOpts: ['再见', '谢谢'], quizFor: 0 } }; render();");
assert.ok(run("S.resume.sub.quizOpts.includes('你好')"),
  "vocab meaning options rebuilt with the correct meaning");
run("S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello', 'hi'], idx: 2," +
    " retest: { order: [0, 1], pos: 0, wrong: [], opts: ['再见'], optsFor: 0 } } };" +
    "render();");
assert.ok(run("S.resume.sub.retest.opts.includes('你好')"),
  "retest options rebuilt with the correct meaning");
run("S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    "S.weak = {}; view = { name: 'flow', day: 1, stepIdx: 7 };" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'listen', queue: ['hello']," +
    " pos: 0, done: 0, opts: ['goodbye', 'please'], optsFor: 0 } }; render();");
assert.ok(run("S.resume.sub.opts.includes('hello')"),
  "game options rebuilt with the correct term");
run("S.resume = { day: 1, stepIdx: 7, sub: { mode: 'spell', queue: ['hello']," +
    " pos: 0, done: 0, letters: [{ c: 'a', i: 0 }], lettersFor: 0, picked: [5] } };" +
    "render();");
assert.equal(run("S.resume.sub.letters.map(x => x.c).sort().join('')"), "ehllo",
  "stale spell tiles rebuilt for the current word");
assert.deepEqual(run("S.resume.sub.picked"), [],
  "picked index with no tile cleared instead of crashing");

// Resource-title masking (1.2.32): due example words in resource
// titles/notes must not show before today's test, list or detail.
run("S.reviewSchedule = {}; S.wrong = []; S.weak = {}; S.resume = null;" +
    " S.phonemeOffset = 3; navigate({ name: 'courses' }, { tab: true })");
assert.ok(!html().includes("sheep"), "courses list masks due sheep in title");
assert.ok(html().includes("\uD83D\uDD12"), "courses list shows lock for due title word");
run("navigate({ name: 'resource', id: 4 })");
assert.ok(!html().includes("sheep"), "resource detail masks due sheep in title");

// Records-notes masking (1.2.33): own daily notes quoted due hard
// words raw in 记录 while every other row locked them.
run("S.reviewSchedule = {}; S.wrong = [];" +
    "S.weak = { sheep: { term: 'sheep', phonetic: '', meaning: '绵羊'," +
    " status: 'active', nextDate: L.todayStr() } };" +
    "S.notes = { 1: { hardWords: ['sheep', 'zebra', 'apple']," +
    " pattern: 'I see a sheep', cause: 'sheep 拉长记错了' } };" +
    "navigate({ name: 'records' }, { tab: true })");
assert.ok(!html().includes("sheep"), "records masks due sheep in own notes");
assert.ok(html().includes("zebra"), "records keeps non-due note words readable");

// Wrong-prompt masking (1.2.34): a due wrong item's prompt quotes its
// answer ("姐妹…（sister）"); records and quiz review must lock it whole.
run("S.reviewSchedule = {}; S.weak = {}; S.notes = {};" +
    "S.wrong = [{ id: 'w-test', prompt: '“姐妹”用英语怎么说？（sister）'," +
    " answer: 'sister', explanation: 'sister 是姐妹', options: []," +
    " status: 'active', stage: 0, nextDate: L.todayStr(), wrongCount: 1 }];" +
    "navigate({ name: 'records' }, { tab: true })");
assert.ok(!html().includes("sister"), "records locks due wrong prompt+answer");
assert.ok(html().includes("今天要再测"), "records due wrong row explains lock");
run("S.quizDone = { 3: { score: 1, total: 1, date: L.todayStr() } };" +
    "view = { name: 'flow', day: 3, stepIdx: 6 };" +
    "S.resume = { day: 3, stepIdx: 6, sub: { reviewing: true } }; render();");
assert.ok(!html().includes("sister"), "quiz review locks due question whole");
assert.ok(html().includes("这道题今天要先测"), "quiz review lock explained");
run("S.wrong[0].nextDate = L.addDays(L.todayStr(), 1); render();");
assert.ok(html().includes("sister"), "quiz review readable again after due date passes");

// Bedtime listening lines + unlearned words (1.2.36): vocab items were
// filtered against the carry queue but listening lines only against due
// terms, so Day2's "Look at page ten." played at bedtime while
// ten..twenty were still queued untaught.
run("S.lessonsProgress = { 1: { doneSteps: ['vocab','listening'] }," +
    " 2: { doneSteps: ['vocab','listening'] } };" +
    "S.carryVocab = ['ten','eleven','twelve','thirteen','fourteen'," +
    " 'fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];" +
    "S.wrong = []; S.weak = {}; S.resume = null;" +
    "S.reviewSchedule = Object.fromEntries(CONTENT.ledger.map(x =>" +
    " [x.id, { stage: 5, nextDate: null, retired: true }]));");
const bedTexts = run("bedtimeList().items.map(i => i.text)");
assert.ok(!bedTexts.some(t => t.includes("page ten")),
  "bedtime listening excludes line with untaught carry word ten");
assert.ok(bedTexts.some(t => t.includes("close your books")),
  "bedtime listening keeps line with only learned words");
assert.ok(!run("bedtimeList().items.map(i => i.label)").includes("ten"),
  "bedtime vocab still excludes untaught ten");

// Recording mic orphan (1.2.37): vocab phase 2 owns the record button;
// advancing to phase 3+ (no record UI) must stop the mic, same for the
// next symbol card.
run("view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello'], idx: 0, phase: 2," +
    " shadowSlow: 3, shadowNormal: 1 } }; render();");
run("recorder = { state: 'recording', stopped: false," +
    " stop() { this.state = 'inactive'; this.stopped = true; } };");
run("act('vocab-next', { dataset: {} })");
assert.equal(run("S.resume.sub.phase"), 3, "vocab advances past shadow phase");
assert.equal(run("recorder.stopped"), true,
  "mic stopped when leaving the record card");
run("S.phonemeOffset = 0; view = { name: 'flow', day: 1, stepIdx: 1 };" +
    "S.resume = { day: 1, stepIdx: 1, sub: { idx: 0, shadow: 2, percept: { 0: true } } };" +
    "render();");
run("recorder = { state: 'recording', stopped: false," +
    " stop() { this.state = 'inactive'; this.stopped = true; } };");
run("act('phoneme-next', { dataset: {} })");
assert.equal(run("recorder.stopped"), true,
  "mic stopped when moving to the next symbol");
run("recorder = null;");


// Import-confirm (1.2.39): restoring over real different progress asks
// first; fresh/identical does not; backup date shows in Beijing time.
assert.equal(run("importNeedsConfirm({ started: true, activityDates: ['2026-12-18'] }," +
  " { started: false, activityDates: [] })"), true,
  "old/empty backup over real progress needs confirm");
assert.equal(run("importNeedsConfirm({ started: false, activityDates: [] }," +
  " { started: true, activityDates: ['2026-12-18'] })"), false,
  "fresh phone restores without friction");
assert.equal(run("(() => { const s = { started: true, activityDates: ['2026-12-18'] };" +
  " return importNeedsConfirm(s, JSON.parse(JSON.stringify(s))); })()"), false,
  "identical backup needs no confirm");
assert.equal(run("backupDateLabel({ exportedAt: '2026-12-18T16:30:00.000Z' })"),
  "2026-12-19 00:30", "backup date label in Asia/Shanghai");
assert.equal(run("backupDateLabel({ exportedAt: 'junk' })"), "",
  "invalid backup date label empty");


// Stale vocab breakpoint (1.2.40): render filtered words removed by a
// content update / old backup, but the tap actions still indexed the
// unfiltered list — shadow/quiz/spell taps crashed on the missing word
// or graded a different word than the one on screen.
run("view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['gone-word','hello']," +
    " idx: 0, phase: 2, shadowSlow: 0, shadowNormal: 0 } }; render();");
assert.ok(html().includes("hello"), "stale vocab render shows surviving word");
assert.deepEqual(run("S.resume.sub.words"), ["hello"],
  "stale vocab word pruned from breakpoint");
run("act('vocab-shadow-slow', { dataset: {} })");
assert.equal(run("S.resume.sub.shadowSlow"), 1,
  "shadow tap on surviving word does not crash");
// Current word itself removed: next surviving word starts at phase 0.
run("S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello','gone-word','hi']," +
    " idx: 1, phase: 4, quizOpts: ['x','y'] } }; render();");
assert.equal(run("S.resume.sub.idx"), 1, "idx lands on next surviving word");
assert.equal(run("S.resume.sub.phase"), 0, "next word restarts at first micro-step");
assert.ok(html().includes("hi"), "next surviving word rendered");
// Retest order indices pointed into the old list: rebuild over survivors.
run("S.resume = { day: 1, stepIdx: 2, sub: { words: ['gone-word','hello','hi']," +
    " idx: 3, phase: 0, retest: { order: [0,1,2], pos: 0, wrong: [] } } }; render();");
assert.deepEqual(run("S.resume.sub.words"), ["hello","hi"],
  "retest words pruned to survivors");
assert.ok(run("S.resume.sub.retest.order.length") === 2,
  "retest rebuilt over surviving words only");


// Future timestamps (1.2.41): fast-clock breakpoint must not strand
// reading for a day or grade recall as an instant timeout.
run("view = { name: 'flow', day: 1, stepIdx: 5 };" +
    "S.resume = { day: 1, stepIdx: 5, sub: { seg: 0, qIdx: 0," +
    " readAt: Date.now() + 86400000 } }; render();");
assert.ok(run("S.resume.sub.readAt <= Date.now()"),
  "future readAt reset to now");
assert.ok(!/约 \d{3,} 秒/.test(html()),
  "reading wait is seconds, not a day");
run("S.resume.sub.readAt = Date.now() - 60000; render();");
assert.ok(html().includes("下一段"), "reading next button after wait");
run("S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    "view = { name: 'flow', day: 1, stepIdx: 7 };" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'recall'," +
    " queue: ['hello'], pos: 0, done: 0," +
    " opts: ['hello','hi','goodbye'], optsFor: 0, deadline: null } }; render();");
assert.ok(run("S.resume.sub.deadline > Date.now() +" +
  " 14000 && S.resume.sub.deadline <= Date.now() + 15000"),
  "missing recall deadline gets a fresh 15 seconds");
assert.ok(html().includes("还剩约 15 秒"), "recall shows full time left");
run("S.resume.sub.deadline = Date.now() + 86400000 * 365; render();");
assert.ok(run("S.resume.sub.deadline <= Date.now() + 15000"),
  "far-future recall deadline reset instead of timer overflow");
run("clearTimeout(gameTimer);");

// Due ledger learned-only (1.2.42): fresh/behind learner not tested on
// ledger entries never taught; after that day's vocab step it comes due.
run("S.lessonsProgress = {}; S.carryVocab = []; S.phonemeOffset = 0;" +
    "S.reviewSchedule = {}; S.wrong = []; S.weak = {}; S.resume = null;");
assert.equal(run("dueItems().filter(i => i.kind === 'ledger').length"), 0,
  "fresh user has no due ledger items");
run("CONTENT.ledger.push({ id: 9999, kind: 'vocab', term: 'zebra'," +
    " meaning: '斑马', phonetic: '', learnedDay: 99, dueDate: '2020-01-01' });" +
    "S.lessonsProgress = { 1: { doneSteps: ['vocab'] } };" +
    "view = { name: 'flow', day: 1, stepIdx: 7 };");
assert.ok(!run("dueItems().some(i => i.data.term === 'zebra')"),
  "future ledger word not due before taught");
assert.ok(!run("gamePool().map(w => w.term)").includes("zebra"),
  "future ledger word not in game pool");
run("S.lessonsProgress[99] = { doneSteps: ['vocab'] };");
assert.ok(run("dueItems().some(i => i.data.term === 'zebra')"),
  "ledger word due after its vocab step");
assert.ok(run("gamePool().map(w => w.term)").includes("zebra"),
  "learned ledger word joins game pool");
run("CONTENT.ledger.pop(); delete S.lessonsProgress[99];");

// Future activity dates (1.2.43): records total counts only days lived.
run("S.activityDates = [IeltsLogic.todayStr(), '2999-01-01']; S.stats = " +
    "{ quizAttempts: 0, quizCorrect: 0, gameAttempts: 0, gameCorrect: 0, byCategory: [] };" +
    "navigate({ name: 'records' }, { tab: true })");
assert.ok(html().includes("累计分钟") && html().includes("<b>1<small> 天</small></b><span>连续天</span>") && html().includes("rec-week"), "records excludes future activity day (pass 84 summary)");
run("S.quizDone = { 1: { score: 5, total: 10, date: '' } };" +
    "S.resume = { day: 1, stepIdx: 6, sub: {} };" +
    "view = { name: 'flow', day: 1, stepIdx: 6 }; render()");
assert.ok(html().includes("已经答完了") && !html().includes("（）"),
  "blank quiz date shows no empty parentheses");


// Stale quiz ids (1.2.44): questions removed mid-quiz must not skip
// unanswered ones, show feedback with the next answer, or score > total.
run("S.quizDone = {}; view = { name: 'flow', day: 1, stepIdx: 6 };" +
    "S.resume = { day: 1, stepIdx: 6, sub: { ids: [999, 1, 2, 3], idx: 2," +
    " score: 1, skipped: 0, feedback: null } }; render();");
assert.deepEqual(run("S.resume.sub.ids"), [1, 2, 3], "removed quiz id pruned");
assert.equal(run("S.resume.sub.currentQ"), 2,
  "next unanswered question not skipped after removal");
assert.ok(html().includes("第 2/3 题"), "quiz position recounts survivors");
run("S.resume = { day: 1, stepIdx: 6, sub: { ids: [1, 999, 2], idx: 1," +
    " score: 2, skipped: 0, feedback: { ok: true, given: 'x' } } }; render();");
assert.equal(run("S.resume.sub.feedback"), null,
  "feedback for removed question dropped");
assert.equal(run("S.resume.sub.currentQ"), 2,
  "moves to next question after removed-current feedback");
run("S.resume = { day: 1, stepIdx: 6, sub: { ids: [999, 1], idx: 2," +
    " score: 5, skipped: 0, feedback: null } }; render();");
assert.ok(html().includes('step-score">1<small>/1</small>') && !html().includes('step-score">5<'),
  "quiz score clamped to surviving total");
assert.deepEqual(run("[S.quizDone[1].score, S.quizDone[1].total]"), [1, 1],
  "stored quiz result never above total");

// Stale step content (1.2.45): pattern/listening/reading breakpoints are
// positional; a content update removing/reordering items mid-step used
// to skip unanswered questions, credit unheard lines, and reveal the new
// item's answer via carried tries/qWrong. A content fingerprint now
// restarts just that step's micro-progress; matching content keeps it.
run("view = { name: 'flow', day: 1, stepIdx: 3 };" +
    "S.resume = { day: 1, stepIdx: 3, sub: { idx: 1, stage: 0, tries: 2," +
    " contentKey: 'stale' } }; render();");
assert.equal(run("S.resume.sub.idx"), 0, "stale pattern restarts at first pattern");
assert.equal(run("S.resume.sub.tries"), 0, "stale pattern tries cleared");
assert.ok(!html().includes("答案是："), "stale pattern does not reveal new answer");
assert.ok(html().includes("句型 1/"), "stale pattern shows first pattern");
run("S.resume.sub.idx = 1; S.resume.sub.tries = 1; render();");
assert.equal(run("S.resume.sub.idx"), 1,
  "matching content key keeps pattern progress");
run("view = { name: 'flow', day: 1, stepIdx: 4 };" +
    "S.resume = { day: 1, stepIdx: 4, sub: { phase: 1, qIdx: 2," +
    " played: { 0: true, 1: true }, contentKey: 'stale' } }; render();");
assert.equal(run("S.resume.sub.phase"), 0, "stale listening restarts at listen-only");
assert.equal(run("S.resume.sub.qIdx"), 0, "stale listening questions restart");
assert.deepEqual(run("S.resume.sub.played"), {},
  "stale listening played ticks cleared");
assert.ok(html().includes("只听不看字"), "stale listening back to first phase");
run("S.resume.sub.phase = 5; render();");
assert.equal(run("S.resume.sub.phase"), 3, "listening phase clamped to real phase");
assert.ok(html().includes("听写一句") && !html().includes("undefined"),
  "clamped listening phase renders dictation, not undefined");
run("view = { name: 'flow', day: 1, stepIdx: 5 };" +
    "S.resume = { day: 1, stepIdx: 5, sub: { seg: 99, qIdx: 1, qWrong: 2," +
    " contentKey: 'stale' } }; render();");
assert.equal(run("S.resume.sub.seg"), 0, "stale reading restarts at first segment");
assert.equal(run("S.resume.sub.qWrong"), 0, "stale reading qWrong cleared");
assert.ok(!html().includes("答案是 <b>"),
  "stale reading does not reveal new question answer");


// Stale game queue (1.2.46): terms removed mid-game must not skip the
// current word or show its feedback with the next word's answer.
run("S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    "view = { name: 'flow', day: 1, stepIdx: 7 };" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'listen', done: 1," +
    " queue: ['gone-word', 'hello', 'hi'], pos: 1," +
    " opts: ['hello', 'hi', 'goodbye'], optsFor: 1 } }; render();");
assert.deepEqual(run("S.resume.sub.queue"), ["hello", "hi"],
  "removed game term pruned");
assert.equal(run("S.resume.sub.pos"), 0, "game pos follows surviving current word");
assert.equal(run("S.resume.sub.currentTerm"), "hello",
  "current game word not skipped after earlier removal");
run("S.resume = { day: 1, stepIdx: 7, sub: { mode: 'listen', done: 1," +
    " queue: ['hello', 'gone-word', 'hi'], pos: 1," +
    " feedback: { ok: true, given: 'gone-word' }," +
    " opts: ['hi', 'hello', 'goodbye'], optsFor: 1 } }; render();");
assert.equal(run("S.resume.sub.feedback"), null,
  "feedback for removed game word dropped");
assert.equal(run("S.resume.sub.currentTerm"), "hi",
  "lands on next surviving game word without skipping it");
assert.ok(!html().includes("feedback-sheet"),
  "no feedback sheet with next word's answer");
run("S.resume = { day: 1, stepIdx: 7, sub: { mode: 'listen', done: 1," +
    " queue: ['gone-word'], pos: 0," +
    " feedback: { ok: false, given: 'x' } } }; render();");
assert.equal(run("S.resume.sub.feedback"), null,
  "all-removed game queue reshuffles without stale feedback");
assert.ok(run("S.resume.sub.queue.length") > 0 &&
  run("gamePool().map(w => w.term)").includes(run("S.resume.sub.currentTerm")),
  "reshuffled game word is in the pool");

// Stale review queue (1.2.47): queue snapshots whose source item was
// removed (ledger entry deleted by a content update, weak/wrong entry
// gone) used to render from the snapshot and then crash on answering
// (applyReviewResult dereferenced the missing source). Removed items
// are pruned, idx follows the surviving current item, and feedback for
// a removed current item is dropped.
run("S.weak = { hello: { term: 'hello', meaning: '你好', status: 'active'," +
    " nextDate: '2020-01-01', stage: 0, streak: 0 } }; S.wrong = [];" +
    "view = { name: 'flow', day: 1, stepIdx: 0 };" +
    "S.resume = { day: 1, stepIdx: 0, sub: { idx: 1, again: [], feedback: null," +
    " queueDate: IeltsLogic.todayStr(), queue: [" +
    " { kind: 'ledger', id: 'ledger:9999', data: { id: 9999, kind: 'vocab'," +
    "   term: 'zebra', meaning: '斑马' } }," +
    " { kind: 'weak', id: 'weak:hello', data: { term: 'hello', meaning: '你好' } } ] } };" +
    "render();");
assert.deepEqual(run("S.resume.sub.queue.map(x => x.id)"), ["weak:hello"],
  "removed ledger item pruned from review queue");
assert.equal(run("S.resume.sub.idx"), 0,
  "review idx follows surviving current item");
assert.equal(run("S.resume.sub.current.id"), "weak:hello",
  "current review item not skipped after earlier removal");
run("reviewAnswer('hello');");
assert.ok(run("S.resume.sub.feedback.ok"), "surviving review item answers fine");
run("S.resume = { day: 1, stepIdx: 0, sub: { idx: 0, again: []," +
    " feedback: { ok: true, answer: 'zebra', prompt: 'x', given: 'zebra' }," +
    " queueDate: IeltsLogic.todayStr(), queue: [" +
    " { kind: 'ledger', id: 'ledger:9999', data: { id: 9999, kind: 'vocab'," +
    "   term: 'zebra', meaning: '斑马' } }," +
    " { kind: 'weak', id: 'weak:hello', data: { term: 'hello', meaning: '你好' } } ] } };" +
    "render();");
assert.equal(run("S.resume.sub.feedback"), null,
  "feedback for removed review item dropped");
assert.equal(run("S.resume.sub.current.id"), "weak:hello",
  "lands on next surviving review item without skipping it");

// Stale phoneme batch (1.2.48): the phoneme breakpoint is positional
// (idx/shadow/percept by position) but had no content fingerprint, so a
// content update changing this batch's symbols carried the old batch's
// shadow count and percept passes onto symbols never heard, pre-passing
// the little test. Fingerprint the batch like pattern/listening/reading.
run("S.phonemeOffset = 0; view = { name: 'flow', day: 1, stepIdx: 1 };" +
    "S.resume = { day: 1, stepIdx: 1, sub: { batchOffset: 0, idx: 2," +
    " shadow: 2, percept: { 0: true, 1: true, 2: true }," +
    " perceptWrong: true, contentKey: 'stale' } }; render();");
assert.equal(run("S.resume.sub.idx"), 0, "stale phoneme batch restarts at first symbol");
assert.equal(run("S.resume.sub.shadow"), 0, "stale phoneme shadow count cleared");
assert.deepEqual(run("S.resume.sub.percept"), {},
  "stale phoneme percept passes cleared");
assert.ok(!html().includes("对上了"), "stale phoneme does not pre-pass new symbol");
run("S.resume.sub.idx = 1; S.resume.sub.shadow = 1;" +
    " S.resume.sub.percept = { 0: true }; render();");
assert.equal(run("S.resume.sub.idx"), 1,
  "matching content key keeps phoneme progress");
assert.equal(run("S.resume.sub.shadow"), 1,
  "matching content key keeps phoneme shadow count");

// Input-preserve context (1.2.49): a correct pattern sentence must not
// be carried into the substitution box (which must differ from it),
// a wrong retry keeps the typed sentence, and edits to prefilled
// profile fields survive a background re-render that rebuilds them
// with the old saved values (simulated via the innerHTML hook).
{
  /* The stub reuses input elements across innerHTML rebuilds; simulate
     a real browser, where the rebuilt pattern box starts empty and
     profile fields are prefilled with the old saved values. */
  const appEl = els["app"];
  Object.defineProperty(appEl, "innerHTML", { configurable: true,
    get() { return this._html; },
    set(v) { this._html = v;
      if (v.includes('id="pattern-input"')) els["pattern-input"].value = "";
      if (v.includes('id="profile-nickname"')) {
        els["profile-nickname"].value = "old name";
        els["profile-bio"].value = "old bio";
      } } });
}
run("view = { name: 'flow', day: 1, stepIdx: 3 };" +
    "S.resume = { day: 1, stepIdx: 3, sub: { idx: 0, stage: 0, tries: 0 } }; render();");
els["pattern-input"].value = "I am Tom wrong";
run("act('pattern-back', { dataset: {} })");
assert.equal(run("S.resume.sub.stage"), 0, "wrong pattern stays on back-translation");
assert.equal(els["pattern-input"].value, "I am Tom wrong",
  "wrong pattern retry keeps typed sentence");
els["pattern-input"].value =
  run("CONTENT.lessons[0].patterns[0].backTranslation.answers[0]");
const backAnswer = els["pattern-input"].value;
run("act('pattern-back', { dataset: {} })");
assert.equal(run("S.resume.sub.stage"), 1, "correct pattern moves to substitution");
assert.equal(els["pattern-input"].value, "",
  "substitution box starts empty, not with the forbidden same sentence");
assert.notEqual(els["pattern-input"].value, backAnswer,
  "back-translation answer not carried over");
run("account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "S.profile.nickname = 'old name'; S.profile.bio = 'old bio';" +
    "navigate({ name: 'profile' })");
els["profile-nickname"].value = "new name";
els["profile-bio"].value = "";
try { run("render()"); } finally { delete els["app"].innerHTML; }
assert.equal(els["profile-nickname"].value, "new name",
  "edited nickname survives background re-render");
assert.equal(els["profile-bio"].value, "",
  "cleared bio stays cleared on background re-render");
run("account.currentUser = () => null; S.profile.nickname = ''; S.profile.bio = '';");

// Reading slow-reader (1.2.50): the next-segment wait used to restart
// whenever a re-render found readAt older than needSec+30s, so reading
// a segment carefully for a minute (or a short interruption) made the
// already-earned 下一段 button vanish and the wait start over. Only a
// genuinely long leave (overnight) restarts the wait.
run("view = { name: 'flow', day: 1, stepIdx: 5 };" +
    "S.resume = { day: 1, stepIdx: 5, sub: { seg: 0, qIdx: 0," +
    " readAt: Date.now() - 120000 } }; render();");
assert.ok(html().includes('data-act="read-next"'),
  "slow reader keeps next-segment button after two minutes");
assert.ok(run("Date.now() - S.resume.sub.readAt >= 120000"),
  "slow reader readAt not reset by re-render");
run("S.resume.sub.readAt = Date.now() - 86400000; render();");
assert.ok(!html().includes('data-act="read-next"'),
  "overnight leave restarts reading wait");
assert.ok(run("Date.now() - S.resume.sub.readAt < 60000"),
  "overnight readAt reset to now");

// Records cross-row masking (1.2.53): a word due in one row (ledger
// hello due today) still showed in another row whose own date is later
// (weak hello due tomorrow, pronunciation row naming hello), leaking
// the answer on the records page before today's test.
run("S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    "S.phonemeOffset = 12; S.wrong = []; S.notes = {};" +
    "S.reviewSchedule = { 1: { stage: 0, nextDate: '2020-01-01', retired: false }," +
    " 27: { stage: 1, nextDate: '2999-01-01', retired: false } };" +
    "S.weak = { hello: { term: 'hello', meaning: '你好', phonetic: ''," +
    " status: 'active', nextDate: '2999-01-01', stage: 1, streak: 0 } };" +
    "navigate({ name: 'records' }, { tab: true })");
assert.ok(!html().includes("hello"),
  "records masks due hello in weak/pronunciation rows too");
assert.ok(html().includes("今天要再测，测完再看"),
  "weak row locked whole, meaning not left paired with the row");

// Cross-day foreground (1.2.57): the PWA left open on 记录 overnight
// kept yesterday's render in the morning — a word that became due
// today still showed its term+meaning (closed-book leak), greeting /
// streak / due counts were yesterday's, and bedtime kept yesterday's
// list. Returning to the foreground (or sitting open past midnight)
// on a new Shanghai date must re-render once; same-day returns must not.
run("S.wrong = []; S.notes = {}; S.reviewSchedule = {};" +
    "S.weak = { zebra: { term: 'zebra', meaning: '斑马', phonetic: ''," +
    " status: 'active', nextDate: L.addDays(L.todayStr(), 1), stage: 0, streak: 0 } };" +
    "navigate({ name: 'records' }, { tab: true })");
assert.ok(html().includes("zebra") && html().includes("斑马"),
  "not-yet-due weak word readable yesterday");
// Overnight passes: zebra is due today, but no render has happened yet.
run("S.weak.zebra.nextDate = L.todayStr();" +
    "renderedOnDate = L.addDays(L.todayStr(), -1);" +
    "bedtimeState.playing = true;");
assert.ok(html().includes("zebra"), "stale render still shows the now-due word");
assert.equal(run("refreshIfNewDay()"), true, "new day foreground re-renders");
assert.ok(!html().includes("zebra") && !html().includes("斑马"),
  "now-due word masked after cross-day refresh");
assert.equal(run("bedtimeState.playing"), false,
  "yesterday's bedtime list stopped on the new day");
assert.equal(run("refreshIfNewDay()"), false,
  "same-day foreground does not re-render again");

// Cross-day resume mid-lesson (1.3.34): left open mid-vocab overnight,
// the morning foreground refresh only re-rendered the vocab step —
// today's due review (which startFlow inserts first) was bypassed for
// the whole remaining lesson, and step content could leak due answers.
// The refresh must insert the due review, preserving the breakpoint.
run("S.lessonsProgress = { 1: { doneSteps: ['review', 'phoneme'] } };" +
    "S.lastReviewDate = L.addDays(L.todayStr(), -1); S.carryVocab = [];" +
    "S.weak = { zebra: { term: 'zebra', meaning: '斑马', phonetic: ''," +
    " status: 'active', nextDate: L.todayStr(), stage: 0, streak: 0 } };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { idx: 3, phase: 4 } };" +
    "view = { name: 'flow', day: 1, stepIdx: 2 }; render();" +
    "renderedOnDate = L.addDays(L.todayStr(), -1);");
assert.equal(run("refreshIfNewDay()"), true, "new day refresh runs");
assert.equal(run("view.stepIdx"), 0,
  "cross-day resume inserts due review before continuing the lesson");
assert.equal(run("S.resume.returnResume.sub.idx"), 3,
  "interrupted vocab breakpoint preserved across inserted review");
run("completeStep()");
assert.equal(run("view.stepIdx"), 2, "after review, back to vocab step");
assert.equal(run("S.resume.sub.phase"), 4, "vocab phase restored");

// Avatar pick on iOS (1.2.61): tapping 换一张头像照片 did nothing on
// the boss's iPhone because it programmatic-clicked a hidden file
// input. The rendered profile must use labels bound to a
// visually-hidden (not hidden/display:none) input, avatar tappable.
run("account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "navigate({ name: 'profile' })");
assert.ok(html().includes('<label class="btn-like profile-row" for="avatar-input"><span>换一张头像照片</span>'),
  "avatar pick label bound to input");
assert.ok(html().includes('<label class="avatar-pick" for="avatar-input"') &&
          html().includes("点头像换照片"),
  "big avatar tappable with hint");
assert.ok(html().includes('<input type="file" id="avatar-input" class="visually-hidden-input" accept="image/*">') &&
          !html().includes('id="avatar-input" accept="image/*" hidden'),
  "avatar input not hidden attribute");
assert.ok(!html().includes('data-act="avatar-pick"'),
  "no programmatic-click avatar button left");
run("account.currentUser = () => null;");

// Import pick on iOS (1.2.62): backup restore programmatic-clicked a
// hidden file input, same as the avatar bug — iPhone could not pick a
// backup file. Records page must render a label bound to a
// visually-hidden (not hidden/display:none) input.
run("navigate({ name: 'records' }, { tab: true })");
assert.ok(html().includes('<label class="rec-action" for="import-input"><span>从备份文件恢复进度</span>'),
  "import pick label bound to input");
assert.ok(html().includes('<input type="file" id="import-input" class="visually-hidden-input" accept=".json,.txt,application/json,text/plain">') &&
          !html().includes('id="import-input" accept=".json,.txt,application/json,text/plain" hidden'),
  "import input not hidden attribute");
assert.ok(!html().includes('data-act="import-file"'),
  "no programmatic-click import button left");

// Explicit sync during auto-sync (1.2.63): tapping 从云端恢复 while an
// auto-sync was in flight queued it as a plain auto follow-up, which was
// then dropped entirely when the auto-sync ended in a both-changed
// conflict — the user's explicit choice never ran and the conflict
// banner stayed. The queued explicit pull must run after, resolve the
// conflict by downloading, and never upload over the cloud.
run("__pullCalls = 0; __pushCalls = 0;" +
    "account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "account.pullState = async () => { __pullCalls++;" +
    "  return { updated_at: '2026-12-19T01:00:00.000Z', state: {" +
    "    started: true, activityDates: [L.addDays(L.todayStr(), -1)]," +
    "    profile: { nickname: '云端昵称', bio: '', avatar: ''," +
    "      visibility: 'private' } } }; };" +
    "account.pullProfile = async () => null;" +
    "account.pushState = async () => { __pushCalls++;" +
    "  return { updated_at: '2026-12-19T02:00:00.000Z' }; };" +
    "account.pushProfile = async () => null;" +
    "S = freshState(); S.started = true;" +
    "S.activityDates = [L.todayStr()];" +
    "S._meta = { updatedAt: '2026-12-19T00:30:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true," +
    "  lastSyncedCloudUpdatedAt: '2026-12-18T00:00:00.000Z' });" +
    "syncConflict = null;");
await run("Promise.all([syncNow('auto'), syncNow('pull')])");
assert.equal(run("__pullCalls"), 2,
  "queued explicit pull runs after auto-sync conflict");
assert.equal(run("__pushCalls"), 0,
  "explicit pull never uploads over the cloud");
assert.equal(run("syncConflict"), null,
  "explicit pull resolves the conflict");
assert.equal(run("S.profile.nickname"), "云端昵称",
  "cloud copy applied by queued explicit pull");

// Auth single-flight (1.2.64): change-password and logout had no busy
// guard (unlike login/register/forgot), so on a slow network a double
// tap / repeated Enter fired concurrent requests — two password
// changes could land in either order, and the second logout reported
// a false "server did not confirm". Second tap must be ignored.
run("__pwCalls = 0; __logoutCalls = 0;" +
    "account.changePassword = async () => { __pwCalls++;" +
    "  await new Promise(r => setTimeout(r, 20)); };" +
    "account.logout = async () => { __logoutCalls++;" +
    "  await new Promise(r => setTimeout(r, 20));" +
    "  return { serverConfirmed: true }; };" +
    "navigate({ name: 'privacy' })");
run("document.getElementById('new-password').value = 'secret2'");
run("act('auth-change-password', { dataset: {} });" +
    "act('auth-change-password', { dataset: {} })");
await new Promise(r => setTimeout(r, 60));
assert.equal(run("__pwCalls"), 1,
  "double-tap change-password sends one request");
assert.ok(run("authMsg").includes("密码已修改"),
  "change-password success reported once");
run("act('auth-logout', { dataset: {} });" +
    "act('auth-logout', { dataset: {} })");
await new Promise(r => setTimeout(r, 60));
assert.equal(run("__logoutCalls"), 1,
  "double-tap logout sends one request");
assert.ok(run("authMsg").includes("已退出登录"),
  "logout success reported, no false unconfirmed warning");

// Delete vs in-flight sync (1.2.65): deleting cloud/local data ran
// concurrently with an auto-sync upload. The upload could land after
// the cloud deletion and re-create the deleted rows (pushAll also
// cleared the cloudDeleted hold), or clear localDeleted so the next
// sync downloaded the cloud copy straight back. Deletion must queue
// behind the in-flight sync and run exactly once.
run("__events = []; __deleteCalls = 0;" +
    "account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "account.pullState = async () => null;" +
    "account.pullProfile = async () => null;" +
    "account.pushState = async () => { await new Promise(r => setTimeout(r, 30));" +
    "  __events.push('push'); return { updated_at: '2026-12-19T03:00:00.000Z' }; };" +
    "account.pushProfile = async () => { __events.push('pushProfile'); };" +
    "account.deleteCloudState = async () => { __deleteCalls++;" +
    "  __events.push('deleteCloud'); };" +
    "S = freshState(); S.started = true; S.activityDates = [L.todayStr()];" +
    "S._meta = { updatedAt: '2026-12-19T02:30:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true }); syncConflict = null;" +
    "navigate({ name: 'privacy' })");
run("syncNow('auto'); act('delete-cloud', { dataset: {} });" +
    "act('delete-cloud', { dataset: {} })");
await new Promise(r => setTimeout(r, 150));
assert.equal(run("__deleteCalls"), 1,
  "double-tap delete-cloud deletes once");
assert.equal(run("__events[__events.length - 1]"), "deleteCloud",
  "cloud deletion runs after the in-flight upload, not before it");
assert.equal(run("!!syncMeta().cloudDeleted"), true,
  "cloudDeleted hold survives the earlier upload");
assert.ok(run("authMsg").includes("云端数据已删除"),
  "cloud deletion success reported");
run("__events = [];" +
    "S = freshState(); S.started = true; S.activityDates = [L.todayStr()];" +
    "S._meta = { updatedAt: '2026-12-19T02:40:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true }); syncConflict = null;" +
    "navigate({ name: 'privacy' })");
run("syncNow('auto'); act('delete-local', { dataset: {} })");
await new Promise(r => setTimeout(r, 150));
assert.equal(run("S.started"), false, "local data deleted");
assert.equal(run("!!syncMeta().localDeleted"), true,
  "localDeleted hold survives the earlier upload");

// Import vs in-flight sync (1.2.66): restoring a backup while logged in
// sets syncHold + an "imported" conflict so the user chooses which copy
// wins. But an upload already in flight landed afterwards and pushAll
// unconditionally cleared syncHold/syncConflict (and pushed the imported
// profile), so the next auto-sync silently uploaded the backup over the
// cloud — the exact overwrite the hold promises never happens. A queued
// explicit pull tapped before the import must also not run after it and
// overwrite the restored progress.
run("__pullCalls = 0; __profilePushes = [];" +
    "account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "account.pullState = async () => { __pullCalls++;" +
    "  await new Promise(r => setTimeout(r, 5)); return null; };" +
    "account.pullProfile = async () => null;" +
    "account.pushState = async () => { await new Promise(r => setTimeout(r, 60));" +
    "  return { updated_at: '2026-12-19T04:00:00.000Z' }; };" +
    "account.pushProfile = async p => { __profilePushes.push(p.nickname); };" +
    "S = freshState(); S.started = true; S.activityDates = [L.todayStr()];" +
    "S.profile.nickname = '本机昵称';" +
    "S._meta = { updatedAt: '2026-12-19T03:30:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true }); syncConflict = null;" +
    "navigate({ name: 'records' }, { tab: true })");
run("syncNow('auto'); syncNow('pull')");
await new Promise(r => setTimeout(r, 25)); /* upload now in flight */
run("__restored = freshState(); __restored.started = true;" +
    "__restored.activityDates = [L.addDays(L.todayStr(), -2)];" +
    "__restored.profile.nickname = '导入昵称';" +
    "applyImportedBackup(__restored)");
await new Promise(r => setTimeout(r, 200));
assert.equal(run("S.profile.nickname"), "导入昵称",
  "imported progress not overwritten by queued pull");
assert.equal(run("__pullCalls"), 1,
  "queued explicit pull from before the import never runs");
assert.equal(run("!!syncMeta().syncHold"), true,
  "import syncHold survives the in-flight upload landing");
assert.equal(run("syncConflict && syncConflict.reason"), "imported",
  "import conflict prompt survives the in-flight upload");
assert.ok(!run("__profilePushes").includes("导入昵称"),
  "imported profile not pushed to cloud before user chooses");

// Multi-tab (1.2.67): two windows/tabs of the app share localStorage.
// Studying in one window while the other sat idle left the idle window
// holding stale in-memory state; any tap there saved the stale copy
// over the new progress (and scheduled a cloud upload of it). A window
// must adopt a newer state written by another window on top of the
// exact copy it last saw, and must ignore a stale window's overwrite
// (written on top of an older base) instead of adopting it.
run("account.currentUser = () => null;" +
    "S = freshState(); S.started = true; S.activityDates = [L.todayStr()];" +
    "S.profile.nickname = '旧窗口';" +
    "S._meta = { updatedAt: '2026-12-19T05:00:00.000Z' }; save(false);" +
    "navigate({ name: 'home' }, { tab: true })");
assert.equal(typeof listeners.storage, "function",
  "storage listener registered for other windows");
run("__baseRaw = localStorage.getItem(LS_KEY);" +
    "__other = JSON.parse(__baseRaw);" +
    "__other.profile.nickname = '新窗口学完';" +
    "__other._meta = { updatedAt: '2026-12-19T05:30:00.000Z' };" +
    "__otherRaw = JSON.stringify(__other);" +
    "localStorage.setItem(LS_KEY, __otherRaw)");
listeners.storage({ key: "ielts7-state-v1",
  oldValue: run("__baseRaw"), newValue: run("__otherRaw") });
assert.equal(run("S.profile.nickname"), "新窗口学完",
  "idle window adopts newer progress from the other window");
run("S.voice = 'en-US'; save(false)");
assert.ok(store.get("ielts7-state-v1").includes("新窗口学完"),
  "saving after adoption does not resurrect the stale copy");
run("__stale = JSON.parse(__baseRaw);" +
    "__stale.profile.nickname = '旧窗口覆盖';" +
    "__stale._meta = { updatedAt: '2026-12-19T06:00:00.000Z' };" +
    "__staleRaw = JSON.stringify(__stale);" +
    "localStorage.setItem(LS_KEY, __staleRaw)");
listeners.storage({ key: "ielts7-state-v1",
  oldValue: run("__baseRaw"), newValue: run("__staleRaw") });
assert.equal(run("S.profile.nickname"), "新窗口学完",
  "stale window overwrite (older base) is not adopted");

// Skip/toggle double-tap (1.2.68): the no-sound skip buttons re-render in
// the same spot for the next audio question, so a double-tap skipped TWO
// questions; toggle buttons (voice) flipped twice back to the old value.
run("S = freshState(); S.started = true; S.quizDone = {}; S.wrong = [];" +
    "view = { name: 'flow', day: 1, stepIdx: 6 };" +
    "S.resume = { day: 1, stepIdx: 6, sub: { ids: [9, 10], idx: 0, score: 0," +
    " skipped: 0, feedback: null, currentQ: 9 } };" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('quiz-skip-audio', { dataset: {} }," +
    " { detail: 1, clientX: 200, clientY: 700 })");
assert.equal(run("S.resume.sub.idx"), 1, "first skip tap skips one question");
run("S.resume.sub.currentQ = 10;" +
    "act('quiz-skip-audio', { dataset: {} }," +
    " { detail: 1, clientX: 202, clientY: 702 })");
assert.equal(run("S.resume.sub.idx"), 1,
  "same-spot double-tap does not skip a second question");
run("act('quiz-skip-audio', { dataset: {} }," +
    " { detail: 1, clientX: 200, clientY: 300 })");
assert.equal(run("S.resume.sub.idx"), 2,
  "deliberate skip tap elsewhere still skips");
run("S.voice = 'en-GB'; view = { name: 'mine' }; navStack = [];" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('voice', { dataset: {} }, { detail: 1, clientX: 200, clientY: 500 })");
assert.equal(run("S.voice"), "en-US", "first voice tap switches accent");
run("act('voice', { dataset: {} }, { detail: 1, clientX: 201, clientY: 501 })");
assert.equal(run("S.voice"), "en-US",
  "same-spot double-tap does not flip the accent back");

// Avatar decode race (1.2.70): picking a photo decodes async; removing the
// avatar (or picking another, or replacing state via import/delete) before
// the decode lands must not let the stale photo resurrect/overwrite.
run("account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "S = freshState(); S.started = true;" +
    "S.profile.avatar = 'data:image/jpeg;base64,T0xE';" +
    "__imgs = [];" +
    "globalThis.Image = class { constructor() { this.width = 100;" +
    "  this.height = 50; __imgs.push(this); } };" +
    "globalThis.URL = { createObjectURL: f => f.name," +
    "  revokeObjectURL: () => {} };" +
    "document.createElement = () => { const c = { width: 0, height: 0," +
    "  _src: '', getContext: () => ({ fillRect() {}," +
    "    drawImage(img) { c._src = img.src; } })," +
    "  toDataURL: () => 'data:image/jpeg;base64,' + c._src }; return c; };" +
    "view = { name: 'profile' }; navStack = [];" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("processAvatar({ size: 100, name: 'QQ==' })");
run("act('avatar-remove', { dataset: {} }, { detail: 1, clientX: 10, clientY: 10 })");
assert.equal(run("S.profile.avatar"), "", "avatar removed");
run("__imgs[0].onload()");
assert.equal(run("S.profile.avatar"), "",
  "stale decode does not resurrect a removed avatar");
run("processAvatar({ size: 100, name: 'Qg==' });" +
    "processAvatar({ size: 100, name: 'Qw==' });" +
    "__imgs[2].onload(); __imgs[1].onload();");
assert.equal(run("S.profile.avatar"), "data:image/jpeg;base64,Qw==",
  "newer pick wins over slower older decode");
run("processAvatar({ size: 100, name: 'RA==' }); S = freshState();" +
    "__imgs[3].onload();");
assert.equal(run("S.profile.avatar"), "",
  "decode landing after state replacement is dropped");
run("account.currentUser = () => null;");

// Recording async-start (1.2.72): the mic stream is acquired before the
// MediaRecorder exists. If creating/starting it throws, the stream tracks
// must be stopped (mic left open otherwise) and recorder cleared; a
// permission denial landing after leaving the page must not alert on the
// new page; and if a re-render replaced the button while permission was
// pending, the VISIBLE button must show 停止录音 once recording starts.
run("__alerts = []; alert = m => __alerts.push(m);" +
    "__track = { stopped: false, stop() { this.stopped = true; } };" +
    "navigator.mediaDevices = { getUserMedia: async () =>" +
    "  ({ getTracks: () => [__track] }) };" +
    "globalThis.MediaRecorder = class { constructor() { throw new Error('no codec'); } };" +
    "recorder = null; recStarting = false;");
await run("toggleRecord({ textContent: '' })");
assert.equal(run("__track.stopped"), true,
  "mic tracks stopped when MediaRecorder creation fails");
assert.equal(run("recorder"), null, "recorder cleared after start failure");
assert.equal(run("__alerts.length"), 1, "start failure still explained once");
run("__track.stopped = false; __alerts = [];" +
    "globalThis.MediaRecorder = class { constructor() { this.state = 'inactive'; }" +
    "  start() { throw new Error('start failed'); } };");
await run("toggleRecord({ textContent: '' })");
assert.equal(run("__track.stopped"), true,
  "mic tracks stopped when recorder.start() fails");
assert.equal(run("recorder"), null, "recorder cleared when start() fails");
run("__alerts = [];" +
    "navigator.mediaDevices = { getUserMedia: async () => { throw new Error('denied'); } };");
const staleRecord = run("toggleRecord({ textContent: '' })");
run("stopRecording()"); /* user left the page while permission pending */
await staleRecord;
assert.equal(run("__alerts.length"), 0,
  "permission denial after leaving the page does not alert");
run("__track.stopped = false;" +
    "navigator.mediaDevices = { getUserMedia: async () =>" +
    "  ({ getTracks: () => [__track] }) };" +
    "globalThis.MediaRecorder = class { constructor() { this.state = 'inactive'; }" +
    "  start() { this.state = 'recording'; } stop() { this.state = 'inactive'; } };" +
    "__recBtn = { textContent: '🎙 录我的发音' };" +
    "document.querySelector = () => __recBtn;");
await run("toggleRecord({ textContent: '🎙 录我的发音' })"); /* detached btn */
assert.ok(run("__recBtn.innerHTML").includes("停止录音"),
  "visible record button shows stop after async start");
run("stopRecording(); recorder = null; document.querySelector = () => null;");


// Import read race (1.2.73): reading a picked backup file is async
// (iCloud/Files can take a while). A slow older pick landing after a
// newer pick overwrote it; landing after 删除本机数据 silently
// resurrected the deleted progress (no confirm, nothing to replace);
// landing after an account switch applied the backup under the new
// account. Latest pick / current state / current account must win.
run("__alerts = []; alert = m => __alerts.push(m);" +
    "account.currentUser = () => null;" +
    "S = freshState(); S.started = true; S.activityDates = [L.todayStr()];" +
    "S.profile.nickname = '现在'; save(false);" +
    "__backup = nick => { const st = freshState(); st.started = true;" +
    "  st.activityDates = [L.todayStr()]; st.profile.nickname = nick;" +
    "  return JSON.stringify({ exportedAt: new Date().toISOString(), state: st }); };" +
    "view = { name: 'records' }; navStack = []; render();" +
    "__fi = document.getElementById('import-input'); __fi.dataset = {};" +
    "__importHandler = null;" +
    "__fi.addEventListener = (n, f) => { __importHandler = f; };" +
    "bindImportInput();");
run("__fi.files = [{ size: 100, text: () => new Promise(r =>" +
    "  { __resolveA = () => r(__backup('旧备份A')); }) }];");
const slowA = run("__importHandler()");
run("__fi.files = [{ size: 100, text: async () => __backup('新备份B') }];");
await run("__importHandler()");
assert.equal(run("S.profile.nickname"), "新备份B", "newer backup pick applied");
run("__resolveA()");
await slowA;
assert.equal(run("S.profile.nickname"), "新备份B",
  "slow older backup does not overwrite the newer pick");
run("__fi.files = [{ size: 100, text: () => new Promise(r =>" +
    "  { __resolveC = () => r(__backup('已删后备份C')); }) }];");
const slowC = run("__importHandler()");
run("deleteLocalNow()");
run("__resolveC()");
await slowC;
assert.equal(run("S.started"), false,
  "backup landing after local deletion does not resurrect progress");
run("account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "S = freshState(); S.started = true; S.activityDates = [L.todayStr()];" +
    "S.profile.nickname = 'u1现在'; save(false);" +
    "setSyncMeta({ userId: 'u1' }); syncConflict = null; __alerts = [];" +
    "__fi.files = [{ size: 100, text: () => new Promise(r =>" +
    "  { __resolveD = () => r(__backup('备份D')); }) }];");
const slowD = run("__importHandler()");
run("account.currentUser = () => ({ id: 'u2', email: 'b@example.com' });" +
    "__resolveD()");
await slowD;
assert.equal(run("S.profile.nickname"), "u1现在",
  "backup landing after account switch is not applied");
assert.equal(run("!!syncMeta().syncHold"), false,
  "stale import sets no sync hold on the new account");
assert.ok(run("__alerts.some(m => m.includes('没有恢复'))"),
  "stale import explains itself instead of vanishing silently");
run("account.currentUser = () => null; __alerts = [];" +
    "__fi.files = [{ size: 100, text: () => new Promise(r =>" +
    "  { __resolveE = () => r('not json'); }) }];");
const slowE = run("__importHandler()");
run("__fi.files = [{ size: 100, text: async () => __backup('新备份G') }];");
await run("__importHandler()");
run("__alerts = []; __resolveE()");
await slowE;
assert.equal(run("S.profile.nickname"), "新备份G",
  "newer valid backup survives slow invalid pick");
assert.equal(run("__alerts.length"), 0,
  "slow invalid pick does not raise a false error after newer import");

// Remaining double-tap holes (1.2.74): game-undo popped two letters,
// record started then instantly stopped, profile-visibility could be
// flipped back by the second half landing on the shifted other button,
// and bedtime-min restarted the sleep timer — all same-spot re-renders
// missing from TAP_LOCKED.
run("S = freshState(); S.started = true; view = { name: 'home' }; navStack = [];" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'spell', picked: [0, 1, 2] } };" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('game-undo', { dataset: {} }, { detail: 1, clientX: 100, clientY: 600 })");
assert.equal(run("S.resume.sub.picked.length"), 2, "first undo pops one letter");
run("act('game-undo', { dataset: {} }, { detail: 1, clientX: 101, clientY: 601 })");
assert.equal(run("S.resume.sub.picked.length"), 2,
  "same-spot double-tap does not undo a second letter");
run("act('game-undo', { dataset: {} }, { detail: 1, clientX: 100, clientY: 300 })");
assert.equal(run("S.resume.sub.picked.length"), 1,
  "deliberate undo tap elsewhere still undoes");
run("account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "S.profile.visibility = 'private'; view = { name: 'privacy' };" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('profile-visibility', { dataset: { v: 'public' } }," +
    " { detail: 1, clientX: 300, clientY: 500 })");
assert.equal(run("S.profile.visibility"), "public", "first tap makes profile public");
run("act('profile-visibility', { dataset: { v: 'private' } }," +
    " { detail: 1, clientX: 301, clientY: 501 })");
assert.equal(run("S.profile.visibility"), "public",
  "same-spot double-tap does not flip visibility back");
run("bedtimeState = { playing: true, idx: 0, minutes: 20, endsAt: 0 };" +
    "view = { name: 'home' }; lastTap = { at: 0, x: null, y: null }; render();");
run("act('bedtime-min', { dataset: { min: '10' } }," +
    " { detail: 1, clientX: 80, clientY: 400 }); bedtimeState.endsAt = 12345;");
run("act('bedtime-min', { dataset: { min: '10' } }," +
    " { detail: 1, clientX: 81, clientY: 401 })");
assert.equal(run("bedtimeState.endsAt"), 12345,
  "same-spot double-tap does not restart the bedtime timer");
run("bedtimeState.playing = false;" +
    "__track = { stopped: false, stop() { this.stopped = true; } };" +
    "navigator.mediaDevices = { getUserMedia: async () =>" +
    "  ({ getTracks: () => [__track] }) };" +
    "globalThis.MediaRecorder = class { constructor() { this.state = 'inactive'; }" +
    "  start() { this.state = 'recording'; } stop() { this.state = 'inactive'; } };" +
    "recorder = null; recStarting = false;" +
    "__recBtn = { dataset: {}, textContent: '🎙 录我的发音' };" +
    "document.querySelector = () => __recBtn;" +
    "lastTap = { at: 0, x: null, y: null };");
run("act('record', __recBtn, { detail: 1, clientX: 200, clientY: 500 })");
await new Promise(r => setTimeout(r, 20));
assert.equal(run("isRecording()"), true, "first record tap starts recording");
run("act('record', __recBtn, { detail: 1, clientX: 201, clientY: 501 })");
assert.equal(run("isRecording()"), true,
  "same-spot double-tap does not instantly stop the recording");
run("act('record', __recBtn, { detail: 1, clientX: 200, clientY: 200 })");
assert.equal(run("isRecording()"), false,
  "deliberate record tap elsewhere still stops");
run("stopRecording(); recorder = null; document.querySelector = () => null;");

// Typing focus/caret (1.2.75): a background re-render (sync finishing,
// no-sound banner) preserved the typed value but rebuilt the DOM, so the
// focused input was destroyed mid-typing — iOS closed the keyboard and
// the caret was lost. Same-context renders must restore focus + caret;
// a context change (submit / page change) must not steal focus back.
run("view = { name: 'profile' }; navStack = [{ name: 'mine' }]; render();" +
    "__nick = document.getElementById('profile-nickname');" +
    "__nick.value = '小明同学'; __nick.selectionStart = 2; __nick.selectionEnd = 2;" +
    "__focusCalls = 0; __selCalls = [];" +
    "__nick.focus = () => { __focusCalls++; };" +
    "__nick.setSelectionRange = (a, b) => { __selCalls.push([a, b]); };" +
    "document.activeElement = __nick;");
run("render()"); /* background re-render, same page/context */
assert.equal(run("__nick.value"), "小明同学",
  "background re-render keeps typed nickname");
assert.equal(run("__focusCalls"), 1,
  "background re-render restores focus to the input being typed in");
assert.equal(run("JSON.stringify(__selCalls)"), "[[2,2]]",
  "background re-render restores the caret position");
run("view = { name: 'home' }; navStack = []; render();");
assert.equal(run("__focusCalls"), 1,
  "page change does not steal focus back to the old input");
run("document.activeElement = null;");

// Flow scroll (1.2.76): flowShell scrolled to top on EVERY render, so
// tapping each spell-game letter / listening shadow line, or a background
// re-render while typing, yanked the page to the top and the tapped
// button/input left the screen. Same-context renders keep scroll; a new
// step/question still opens at the top.
run("S = freshState(); S.started = true; navStack = [{ name: 'home' }];" +
    "view = { name: 'flow', day: 1, stepIdx: 7 };" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'spell', picked: [0] } };" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("window.scrollY = 400");
run("act('game-undo', { dataset: {} }, { detail: 1, clientX: 100, clientY: 600 })");
assert.equal(run("window.scrollY"), 400,
  "same-question re-render keeps scroll (letter tap does not jump to top)");
run("window.scrollY = 400; render()");
assert.equal(run("window.scrollY"), 400,
  "background re-render in flow keeps scroll");
run("view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: {} }; render()");
assert.equal(run("window.scrollY"), 0, "new step still opens at the top");

// Double-tap profile/labels (1.2.77): profile-save's banner shifts the
// page, avatar-remove makes the photo label stretch under the finger,
// listen-replay lands on a listen-play row — none were TAP_LOCKED, and
// the avatar/import <label> picker trigger bypassed act() entirely.
run("S = freshState(); S.started = true; S.profile.avatar = 'data:image/jpeg;base64,AAAA';" +
    "view = { name: 'profile' }; navStack = [{ name: 'mine' }];" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('avatar-remove', { dataset: {} }, { detail: 1, clientX: 300, clientY: 500 })");
assert.equal(run("S.profile.avatar"), "", "first tap removes avatar");
run("S.profile.avatar = 'data:image/jpeg;base64,BBBB'; render();");
run("act('avatar-remove', { dataset: {} }, { detail: 1, clientX: 301, clientY: 501 })");
assert.equal(run("S.profile.avatar"), "data:image/jpeg;base64,BBBB",
  "same-spot double-tap does not remove again / fall through");
run("S.resume = { day: 1, stepIdx: 4, sub: { phase: 1, qIdx: 0, played: {0:true}, shadowed: {} } };" +
    "view = { name: 'flow', day: 1, stepIdx: 4 }; navStack = [{ name: 'home' }];" +
    "lastTap = { at: 0, x: null, y: null }; render();");
run("act('listen-replay', { dataset: {} }, { detail: 1, clientX: 150, clientY: 600 })");
assert.equal(run("S.resume.sub.phase"), 0, "first tap goes back to re-listen");
run("S.resume.sub.phase = 1; S.resume.sub.played = {0:true}; render();");
run("act('listen-replay', { dataset: {} }, { detail: 1, clientX: 151, clientY: 601 })");
assert.equal(run("S.resume.sub.phase"), 1,
  "same-spot double-tap does not replay twice");
run("__label = { dataset: {}, prevented: 0 };" +
    "document.querySelectorAll = sel => sel.includes('label[for=') ? [__label] : [];" +
    "lastTap = { at: Date.now(), x: 300, y: 500 }; bind();");
run("__label.onclick({ detail: 1, clientX: 302, clientY: 502," +
    " preventDefault() { __label.prevented++; } })");
assert.equal(run("__label.prevented"), 1,
  "second half of a double-tap on the picker label is swallowed");
run("__label.onclick({ detail: 1, clientX: 100, clientY: 200," +
    " preventDefault() { __label.prevented++; } })");
assert.equal(run("__label.prevented"), 1,
  "deliberate picker tap elsewhere still opens");
run("document.querySelectorAll = () => []; lastTap = { at: 0, x: null, y: null };" +
    "account.currentUser = () => null;");


// Lesson-resume vocab index (1.2.80): a breakpoint idx that indexes no
// word (negative from a bad prog.resume, or past the end) crashed the
// vocab step / skipped straight to retest. It restarts the step at 0.
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "S.lessonsProgress = { 1: { doneSteps: ['review', 'phoneme'] } };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { idx: -1 } };" +
    "view = { name: 'flow', day: 1, stepIdx: 2 }; navStack = [{ name: 'home' }]; render();");
assert.equal(run("S.resume.sub.idx"), 0, "negative vocab idx restarts at first word");
run("S.resume = { day: 1, stepIdx: 2, sub: { idx: 9999 } }; render();");
assert.equal(run("S.resume.sub.idx"), 0, "past-the-end vocab idx does not skip to retest");
assert.equal(run("S.resume.sub.retest"), null, "no retest before words are taught");

// Breakpoint sub missing fields (1.2.81): sanitizeSub drops a junk idx
// (negative / non-numeric) but keeps the queue/ids/words it belonged to,
// so an imported/cloud review or quiz breakpoint rendered queue[undefined]
// / ids[undefined] and crashed that step on every open; a vocab breakpoint
// with words but no phase landed on the last micro-step with a NaN bar.
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "S.weak = { hello: { term: 'hello', meaning: '你好', phonetic: ''," +
    " status: 'active', streak: 0, stage: 0, wrongCount: 1, correctCount: 0," +
    " nextDate: L.todayStr() } };" +
    "S.resume = { day: 1, stepIdx: 0, sub: { queueDate: L.todayStr()," +
    " queue: [{ kind: 'weak', id: 'weak:hello'," +
    " data: { term: 'hello', meaning: '你好' } }] } };" +
    "view = { name: 'flow', day: 1, stepIdx: 0 };" +
    "navStack = [{ name: 'home' }]; render();");
assert.equal(run("S.resume.sub.idx"), 0, "review breakpoint without idx starts at first item");
assert.ok(html().includes("你好"), "review question renders instead of crashing");
run("S.resume = { day: 1, stepIdx: 6, sub: { ids: [1, 2, 3] } };" +
    "view = { name: 'flow', day: 1, stepIdx: 6 }; render();");
assert.equal(run("S.resume.sub.idx"), 0, "quiz breakpoint without idx starts at first question");
assert.equal(run("S.resume.sub.score"), 0, "quiz breakpoint without score defaults to 0");
assert.ok(html().includes("第 1/3 题"), "quiz question renders instead of crashing");
run("S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello'], idx: 0 } };" +
    "view = { name: 'flow', day: 1, stepIdx: 2 }; render();");
assert.equal(run("S.resume.sub.phase"), 0, "vocab breakpoint without phase starts at listen");
assert.ok(!html().includes("NaN"), "vocab progress bar is not NaN");

// Vocab retest missing order (1.2.82): sanitizeSub keeps a retest object
// whose order was junk/missing (retest:{}) and renderVocabRetest crashed on
// r.order.filter every open; an all-junk order sanitized to [] and the
// step reported 抽测全对 without retesting anything.
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello', 'goodbye']," +
    " idx: 2, phase: 0, retest: {} } };" +
    "view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "navStack = [{ name: 'home' }]; render();");
assert.equal(run("S.resume.sub.retest.order.length"), 2,
  "retest without order rebuilds over all words instead of crashing");
assert.ok(html().includes("最后抽测一下"), "retest question renders");
run("S.resume.sub.retest = { order: [], pos: 0, wrong: [] }; render();");
assert.equal(run("S.resume.sub.retest.order.length"), 2,
  "empty retest order does not skip the retest as all-correct");
run("S.resume.sub.retest = { order: [0, 0], pos: 0, wrong: [1, 1] }; render();");
assert.equal(run("S.resume.sub.retest.order.length"), 2,
  "duplicate retest order rebuilds so no word is skipped");
assert.equal(run("JSON.stringify(S.resume.sub.retest.wrong)"), "[]",
  "rebuilt retest resets wrong so misses are re-earned");

// Quiz empty ids (1.2.83): sanitizeSub turns all-junk ids into [], and a
// content update can remove every selected question; renderQuiz treated
// the empty selection as finished ("都是听音题，没声音先都跳过了") and let
// the step complete without answering anything. Reselect instead.
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "S.resume = { day: 1, stepIdx: 6, sub: { ids: [], idx: 0, score: 0, skipped: 0 } };" +
    "view = { name: 'flow', day: 1, stepIdx: 6 };" +
    "navStack = [{ name: 'home' }]; render();");
assert.ok(run("S.resume.sub.ids.length") > 0,
  "empty quiz ids reselect questions instead of completing the step");
assert.ok(html().includes("第 1/"), "reselected quiz question renders");
assert.ok(!html().includes("先都跳过了"), "empty quiz is not reported as all skipped");
run("S.resume.sub = { ids: [999901, 999902], idx: 1, score: 1, skipped: 0," +
    " feedback: { ok: true, given: 'x' } }; render();");
assert.ok(run("S.resume.sub.ids.length") > 0 &&
  run("S.resume.sub.ids.every(id => QUIZ.sets[0].questions.some(q => q.id === id))"),
  "all-stale quiz ids reselect live questions");
assert.equal(run("S.resume.sub.idx"), 0, "reselected quiz starts at first question");
assert.equal(run("S.resume.sub.score"), 0, "reselected quiz resets score");
assert.equal(run("S.resume.sub.feedback"), null, "reselected quiz drops stale feedback");

// Home/courses title masking (1.3.1): catalog + overview masked due
// terms in lesson titles, but the big home title and the courses card
// title printed lesson.title raw — Day 68's title names must/can't,
// learned on Days 36/22, so a due must leaked before the closed-book
// review step even started.
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "for (let d = 1; d < 68; d++) S.lessonsProgress[d] =" +
    "  { doneSteps: STEPS.map(x => x[0]) };" +
    "S.weak = { must: { term: 'must', meaning: '必须', status: 'active'," +
    "  nextDate: '2000-01-01' } };" +
    "S.wrong = []; S.reviewSchedule = {}; S.resume = null;" +
    "view = { name: 'home' }; navStack = []; render();");
assert.equal(run("currentLesson().day"), 68, "Day 68 is current lesson");
assert.ok(html().includes("home-title"), "home title renders");
assert.ok(!/>[^<]*must/.test(html()), "due must masked in home title");
assert.ok(html().includes("\uD83D\uDD12"), "home title shows lock for due term");
run("view = { name: 'courses' }; navStack = []; render();");
assert.ok(!/<h2>[^<]*must/.test(html()), "due must masked in courses card title");


// Listening wrong book (1.3.15): a listening question missed twice
// (hint + replay in between) must land in the wrong book due tomorrow
// with the passage as review audio, like reading; before, qWrong was
// a boolean and elimination over 3 options left no trace at all.
run("S = freshState(); S.started = true; S.phonemeOffset = 0; S.wrong = [];" +
    "S.resume = { day: 1, stepIdx: 4, sub: { phase: 1, qIdx: 0, qWrong: 0 } };" +
    "view = { name: 'flow', day: 1, stepIdx: 4 }; navStack = [{ name: 'home' }]; render();");
const lq = JSON.parse(run(
  "JSON.stringify(CONTENT.lessons[0].listening.questions[0])"));
const lWrongs = lq.options.filter(o => o !== lq.answer);
assert.equal(lWrongs.length, 2, "listening question has two wrong options");
run(`act('listen-opt', { dataset: { val: ${JSON.stringify(lWrongs[0])} } })`);
assert.equal(run("S.resume.sub.qWrong"), 1, "first listening miss counted");
assert.equal(run("S.wrong.length"), 0, "first listening miss not yet recorded");
assert.ok(html().includes("回去重听"), "first listening miss offers replay");
run(`act('listen-opt', { dataset: { val: ${JSON.stringify(lWrongs[1])} } })`);
assert.equal(run("S.resume.sub.qWrong"), 2, "second listening miss counted");
assert.equal(run("S.wrong.length"), 1, "second listening miss enters wrong book");
assert.equal(run("S.wrong[0].category"), "听力", "listening wrong category");
assert.equal(run("S.wrong[0].answer"), lq.answer, "listening wrong answer kept");
assert.ok(run("S.wrong[0].audioText.length") > 0,
  "listening wrong keeps passage audio for review");
assert.equal(run("S.wrong[0].nextDate"), run("L.addDays(L.todayStr(), 1)"),
  "listening wrong due tomorrow");
assert.ok(html().includes(lq.answer), "answer revealed after second miss");
run(`act('listen-opt', { dataset: { val: ${JSON.stringify(lWrongs[0])} } })`);
assert.equal(run("S.wrong[0].wrongCount"), 1,
  "extra wrong taps after reveal do not inflate wrongCount");
run(`act('listen-opt', { dataset: { val: ${JSON.stringify(lq.answer)} } })`);
assert.equal(run("S.resume.sub.qIdx"), 1, "correct pick after reveal advances");
assert.equal(run("S.resume.sub.qWrong"), 0, "qWrong resets for next question");


// Dictation wrong book + reveal (1.3.16): dictation was a boolean
// dictWrong with unlimited retries and no reveal — 97/180 dictation
// sentences never appear in the shadow-reading lines, so one unheard
// word trapped the learner on the last listening phase forever and
// left no trace. Mirror listening questions: miss 1 = replay hint,
// miss 2 = wrong book due tomorrow + answer revealed to type through.
run("S = freshState(); S.started = true; S.phonemeOffset = 0; S.wrong = [];" +
    "S.resume = { day: 1, stepIdx: 4, sub: { phase: 3, qIdx: 0, dictWrong: 0 } };" +
    "view = { name: 'flow', day: 1, stepIdx: 4 }; navStack = [{ name: 'home' }]; render();");
const dictAns = run("CONTENT.lessons[0].listening.dictation");
run("document.getElementById('dict-input').value = 'totally wrong sentence'");
run("act('listen-dict', { dataset: {} })");
assert.equal(run("S.resume.sub.dictWrong"), 1, "first dictation miss counted");
assert.equal(run("S.wrong.length"), 0, "first dictation miss not yet recorded");
assert.ok(!html().includes("这句是"), "dictation answer not revealed after first miss");
run("document.getElementById('dict-input').value = 'still wrong here'");
run("act('listen-dict', { dataset: {} })");
assert.equal(run("S.resume.sub.dictWrong"), 2, "second dictation miss counted");
assert.equal(run("S.wrong.length"), 1, "second dictation miss enters wrong book");
assert.equal(run("S.wrong[0].category"), "听力听写", "dictation wrong category");
assert.equal(run("S.wrong[0].answer"), dictAns, "dictation wrong answer kept");
assert.equal(run("S.wrong[0].audioText"), dictAns, "dictation review replays the sentence");
assert.equal(run("S.wrong[0].nextDate"), run("L.addDays(L.todayStr(), 1)"),
  "dictation wrong due tomorrow");
assert.ok(html().includes("这句是") && html().includes(dictAns), "dictation answer revealed after second miss");
run("document.getElementById('dict-input').value = 'wrong a third time'");
run("act('listen-dict', { dataset: {} })");
assert.equal(run("S.wrong[0].wrongCount"), 1,
  "extra dictation misses after reveal do not inflate wrongCount");
run(`document.getElementById('dict-input').value = ${JSON.stringify(dictAns)}`);
run("act('listen-dict', { dataset: {} })");
assert.ok(run("lessonProgress(1).doneSteps.includes('listening')"), "typing revealed dictation completes listening step");


// Storage-full warning (1.3.25): when localStorage writes fail (private
// mode / quota), the warning used to sit as small muted text on the
// 我的/账号 pages only — a guest learning in private mode never saw it
// and lost everything on close. It must show on the current page, and
// clear once a save succeeds again.
run("window.__origSetItem = localStorage.setItem;" +
    "localStorage.setItem = (k, v) => { if (k === 'ielts7-state-v1')" +
    " throw new Error('QuotaExceededError'); return window.__origSetItem(k, v); };" +
    "save(); render();");
assert.ok(html().includes("本机存储写不进去了"),
  "storage failure warning shows on the current page");
run("localStorage.setItem = window.__origSetItem; save(); render();");
assert.ok(!html().includes("本机存储写不进去了"),
  "storage warning clears after a successful save");

// Overnight second round (1.3.26): leaving mid-second-round (practice
// re-run of yesterday's wrong answers) and returning today used to skip
// every item that became due today for a whole extra day — the cross-day
// merge exempts secondRound, and finishing practice just ended the step
// with yesterday's stale deferred count. Finishing the practice round
// must roll into today's fresh due queue (practiced items excluded, they
// stay due tomorrow), capped as usual.
run("S = freshState(); S.started = true; S.phonemeOffset = 0; S.wrong = [];" +
    "S.weak = { hello: { term: 'hello', meaning: '你好', phonetic: ''," +
    "  status: 'active', streak: 0, stage: 0, wrongCount: 1, correctCount: 0," +
    "  nextDate: L.todayStr() }," +
    " goodbye: { term: 'goodbye', meaning: '再见', phonetic: ''," +
    "  status: 'active', streak: 0, stage: 0, wrongCount: 1, correctCount: 0," +
    "  nextDate: L.todayStr() } };" +
    "S.resume = { day: 1, stepIdx: 0, sub: { idx: 1, again: []," +
    " secondRound: true, deferred: 0," +
    " queueDate: L.addDays(L.todayStr(), -1)," +
    " queue: [{ kind: 'weak', id: 'weak:hello'," +
    "   data: { term: 'hello', meaning: '你好' } }] } };" +
    "view = { name: 'flow', day: 1, stepIdx: 0 };" +
    "navStack = [{ name: 'home' }]; render();");
assert.deepEqual(run("S.resume.sub.queue.map(x => x.id)"), ["weak:goodbye"],
  "finishing overnight practice rolls into today's fresh due queue");
assert.equal(run("S.resume.sub.secondRound"), false,
  "fresh due queue is graded, not practice");
assert.equal(run("S.resume.sub.queueDate"), run("L.todayStr()"),
  "fresh due queue stamped today");
assert.equal(run("S.resume.sub.current.id"), "weak:goodbye",
  "today's fresh due item is actually presented");
assert.equal(run("S.weak.hello.nextDate"), run("L.todayStr()"),
  "practiced item stays due (not rescheduled by practice)");

// Future queueDate (1.3.77): same practice round stamped by a fast-clock
// device / imported backup. Finishing it must not end the step and skip
// today's due items — any stamp that is not today is a stale queue.
run("S = freshState(); S.started = true; S.phonemeOffset = 0; S.wrong = [];" +
    "S.weak = { hello: { term: 'hello', meaning: '你好', phonetic: ''," +
    "  status: 'active', streak: 0, stage: 0, wrongCount: 1, correctCount: 0," +
    "  nextDate: L.todayStr() }," +
    " goodbye: { term: 'goodbye', meaning: '再见', phonetic: ''," +
    "  status: 'active', streak: 0, stage: 0, wrongCount: 1, correctCount: 0," +
    "  nextDate: L.todayStr() } };" +
    "S.resume = { day: 1, stepIdx: 0, sub: { idx: 1, again: []," +
    " secondRound: true, deferred: 0," +
    " queueDate: L.addDays(L.todayStr(), 2)," +
    " queue: [{ kind: 'weak', id: 'weak:hello'," +
    "   data: { term: 'hello', meaning: '你好' } }] } };" +
    "view = { name: 'flow', day: 1, stepIdx: 0 };" +
    "navStack = [{ name: 'home' }]; render();");
assert.deepEqual(run("S.resume.sub.queue.map(x => x.id)"), ["weak:goodbye"],
  "finishing future-stamped practice rolls into today's fresh due queue");
assert.equal(run("S.resume.sub.queueDate"), run("L.todayStr()"),
  "future stamp replaced with today");

// Recording clip belongs to its card (1.3.29): a clip recorded on hello
// (or the first symbol) used to stay in the player under the next word /
// symbol, so comparing playback against the card on screen compared
// against the previous card's word.
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "recUrl = 'blob:hello-clip'; recUrlKey = 'vocab:hello';" +
    "view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello', 'goodbye']," +
    " idx: 0, phase: 2, shadowSlow: 0, shadowNormal: 0 } }; render();");
assert.ok(html().includes("blob:hello-clip"),
  "clip shows on the word it was recorded on");
run("S.resume.sub.idx = 1; render();");
assert.ok(html().includes("goodbye") && !html().includes("blob:hello-clip"),
  "previous word's clip does not show under the next word");
run("view = { name: 'flow', day: 1, stepIdx: 1 };" +
    "S.resume = { day: 1, stepIdx: 1, sub: { idx: 1, shadow: 0," +
    " batchOffset: 0, percept: {} } }; render();");
assert.ok(!html().includes("blob:hello-clip"),
  "vocab clip does not show under a phoneme card");
run("recUrl = null; recUrlKey = null;");

// Recall countdown ticks (1.3.31): the "还剩约 15 秒" line was static
// text, so it still said 15 seconds right up to the sudden timeout.
run("S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    "view = { name: 'flow', day: 1, stepIdx: 7 };" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'recall'," +
    " queue: ['hello'], pos: 0, done: 0," +
    " opts: ['hello','hi','goodbye'], optsFor: 0," +
    " deadline: Date.now() + 5200 } }; render();");
assert.ok(html().includes('id="recall-clock"'), "recall clock element present");
assert.ok(html().includes("还剩约 6 秒"), "recall clock shows real seconds left");
run("updateRecallClock(Date.now() + 3200)");
assert.ok(run("document.getElementById('recall-clock').textContent")
  .includes("还剩约 4 秒"), "recall clock ticks down without re-render");
run("clearTimeout(gameTimer); stopRecallTick();");

// Reading countdown ticks (1.3.32): the "约 X 秒后下一段按钮会出现" line
// was static text, still promising the full wait as the button appeared.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 5 };" +
    "S.resume = { day: 1, stepIdx: 5, sub: { seg: 0, qIdx: 0," +
    " readAt: Date.now() - 1000 } }; render();");
assert.ok(html().includes('id="reading-clock"'), "reading clock element present");
assert.ok(html().includes("约 7 秒后"), "reading clock shows real seconds left");
run("updateReadingClock(Date.now() - 6000, 8)");
assert.ok(run("document.getElementById('reading-clock').textContent")
  .includes("约 2 秒后"), "reading clock ticks down without re-render");
run("stopReadingTick();");

// Bedtime countdown ticks (1.3.33): playback showed only the current
// word, never how much of the chosen minutes was left. Day-1 ledger
// dueDates are fixed calendar dates, so push them into the future or
// this test rots as real time passes them (it did on 2026-12-21, when
// hi came due and every Day-1 word was masked out of bedtime).
run("S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    "for (const x of CONTENT.ledger) if (x.learnedDay === 1)" +
    " S.reviewSchedule[x.id] = { nextDate: L.addDays(L.todayStr(), 30) };" +
    "bedtimeState = { playing: true, idx: 0, minutes: 20," +
    " endsAt: Date.now() + 19 * 60000 + 30000, label: 'hello' };" +
    "view = { name: 'bedtime' }; render();");
assert.ok(html().includes('id="bedtime-clock"'), "bedtime clock element present");
assert.ok(html().includes("还剩") && html().includes("19:3") &&
  html().includes('id="bedtime-now"') && html().includes("hello"),
  "bedtime clock shows time left, word on its own now row");
run("bedtimeState.endsAt = Date.now() + 65000; updateBedtimeClock();");
assert.ok(run("document.getElementById('bedtime-clock').textContent")
  .includes("1:05"), "bedtime clock ticks down without re-render");
run("stopBedtime(); bedtimeState.label = '';");

// Bedtime empty because everything learned is due (1.3.67): the empty
// state used to say 先学完今天的新词 even when the words were already
// learned and only waiting on today's review test — contradicting the
// masked-count line right above it.
run("S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    "for (const w of CONTENT.lessons[0].vocab)" +
    " S.weak[w.term] = { term: w.term, nextDate: L.todayStr() };" +
    "view = { name: 'bedtime' }; render();");
assert.ok(html().includes("先把今天的复习测完"),
  "all-due bedtime empty state points at the review test");
assert.ok(!html().includes("先学完今天的新词"),
  "all-due bedtime empty state does not claim words are unlearned");

// Buffer estimate (1.3.35): overview must quote focused minutes plus
// the 30-50% distraction buffer, splittable — not focused time alone.
run("S = freshState(); S.started = true; renderLessonOverview(1);");
assert.ok(html().includes("预计专注学习约 75 分钟") && html().includes("98–113 分钟，可以拆开学"),
  "overview shows focused + buffer estimate");

// Slow login must not yank the user away (1.3.37): on a weak signal the
// login + sync can take seconds, and the guest/back/tab buttons stay
// usable meanwhile. If the user already left the account page (e.g.
// started learning as guest), the late success used to navigate to 我的
// mid-lesson. Staying on the account page still lands on 我的 as before.
run("S = freshState(); S.started = true; authBusy = false; authMsg = '';" +
    "window.__origLogin = account.login;" +
    "account.login = () => new Promise(res => { window.__resolveLogin = res; });" +
    "view = { name: 'account' }; navStack = [{ name: 'mine' }]; render();");
els["auth-email"].value = "a@b.com"; els["auth-password"].value = "123456";
run("act('auth-login', { dataset: {}, textContent: '' })");
run("navigate({ name: 'home' }, { tab: true })");
run("window.__resolveLogin({ user: { id: 'u1', email: 'a@b.com' } })");
await new Promise(r => setTimeout(r, 50));
assert.equal(viewName(), "home",
  "late login success does not yank user off the page they moved to");
assert.equal(run("authBusy"), false, "auth guard released after late login");
run("account.login = async () => ({ user: { id: 'u1', email: 'a@b.com' } });" +
    "view = { name: 'account' }; navStack = [{ name: 'mine' }]; render();");
els["auth-email"].value = "a@b.com"; els["auth-password"].value = "123456";
run("act('auth-login', { dataset: {}, textContent: '' })");
await new Promise(r => setTimeout(r, 50));
assert.equal(viewName(), "mine",
  "login finished on the account page still lands on 我的");
run("account.login = window.__origLogin; authMsg = ''; syncStatus = '';");

// Queued local deletion must not wipe newer learning (1.3.38): tapping
// 删除本机数据 while a slow sync is in flight queues the deletion behind
// it; the tab bar stays usable, so the user can go learn meanwhile. The
// landing deletion used to wipe that brand-new progress too (pullAll
// already pauses on edits made while downloading; deletion had no such
// guard). It must pause and ask for a fresh tap instead. With no edits
// in between, the deletion still goes through as before.
run("S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['review'] } };" +
    "S._meta = { updatedAt: '2026-12-20T00:00:00.000Z' };" +
    "window.__origCurrentUser = account.currentUser;" +
    "account.currentUser = () => ({ id: 'u1', email: 'a@b.com' });" +
    "deleteBusy = ''; syncing = true; syncQueued = false;" +
    "syncQueuedMode = null; syncWaiters = [];" +
    "view = { name: 'privacy' }; navStack = [{ name: 'mine' }]; render();");
run("act('delete-local', { dataset: {}, textContent: '' })");
assert.equal(run("syncQueuedMode"), "delete-local",
  "local deletion queued behind the in-flight sync");
// User goes and learns something new while the deletion waits.
run("S.lessonsProgress[1].doneSteps.push('vocab'); save();" +
    "clearTimeout(syncTimer);");
// The queued deletion now lands.
await run("syncing = false; syncQueued = false; syncQueuedMode = null;" +
          "syncWaiters = []; runSync('delete-local')");
assert.deepEqual(run("S.lessonsProgress[1].doneSteps"), ["review", "vocab"],
  "queued local deletion does not wipe learning done after the tap");
assert.ok(run("authMsg").includes("删除已暂停"),
  "paused deletion explains itself and asks for a fresh tap");
run("deleteBusy = '';");
// No edits between tap and landing: deletion still works.
run("syncing = true; syncQueued = false; syncQueuedMode = null;" +
    "syncWaiters = []; view = { name: 'privacy' }; render();");
run("act('delete-local', { dataset: {}, textContent: '' })");
await run("syncing = false; syncQueued = false; syncQueuedMode = null;" +
          "syncWaiters = []; runSync('delete-local')");
assert.equal(run("S.started"), false,
  "local deletion with no intervening edits still deletes");
assert.ok(run("authMsg").includes("本机记录已删除"),
  "completed local deletion still reports success");
run("deleteBusy = ''; account.currentUser = window.__origCurrentUser;" +
    "authMsg = ''; syncStatus = '';");

// Queued cloud restore must not wipe newer learning (1.3.39): tapping
// 从云端恢复/用云端进度 while a slow auto-sync is in flight queues the
// pull behind it; the tab bar stays usable, so the user can go learn
// meanwhile. pullAll only guarded edits made while downloading, so the
// landing restore silently overwrote learning done after the tap. It
// must pause and ask for a fresh tap. With no edits, restore still works.
run("window.__origCurrentUser2 = account.currentUser;" +
    "account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "__pullN = 0;" +
    "account.pullState = () => { __pullN++;" +
    "  const row = { updated_at: '2026-12-19T01:00:00.000Z', state: {" +
    "    started: true, activityDates: [L.addDays(L.todayStr(), -1)]," +
    "    profile: { nickname: '云端昵称', bio: '', avatar: ''," +
    "      visibility: 'private' } } };" +
    "  return __pullN === 1" +
    "    ? new Promise(res => { window.__resolveAutoPull = () => res(row); })" +
    "    : Promise.resolve(row); };" +
    "account.pullProfile = async () => null;" +
    "S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['review'] } };" +
    "S._meta = { updatedAt: '2026-12-19T00:30:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true," +
    "  lastSyncedCloudUpdatedAt: '2026-12-18T00:00:00.000Z' });" +
    "syncConflict = null; syncStatus = '';");
run("syncNow('auto'); act('sync-pull', { dataset: {}, textContent: '' })");
assert.equal(run("syncQueuedMode"), "pull",
  "cloud restore queued behind the in-flight sync");
run("S.lessonsProgress[1].doneSteps.push('vocab'); save();" +
    "clearTimeout(syncTimer);");
run("window.__resolveAutoPull()");
await new Promise(r => setTimeout(r, 100));
assert.deepEqual(run("S.lessonsProgress[1].doneSteps"), ["review", "vocab"],
  "queued cloud restore does not wipe learning done after the tap");
assert.ok(run("syncStatus").includes("恢复已暂停"),
  "paused restore explains itself and asks for a fresh tap");
// No edits between tap and landing: restore still works.
run("__pullN = 0; S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['review'] } };" +
    "S._meta = { updatedAt: '2026-12-19T00:30:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true," +
    "  lastSyncedCloudUpdatedAt: '2026-12-18T00:00:00.000Z' });" +
    "syncConflict = null; syncStatus = '';");
run("syncNow('auto'); act('sync-pull', { dataset: {}, textContent: '' })");
run("window.__resolveAutoPull()");
await new Promise(r => setTimeout(r, 100));
assert.equal(run("S.profile.nickname"), "云端昵称",
  "cloud restore with no intervening edits still restores");
run("account.currentUser = window.__origCurrentUser2;" +
    "authMsg = ''; syncStatus = ''; syncConflict = null;");

// Queued explicit sync must not land on a different account (1.3.40):
// 删除云端数据 tapped for account u1 queues behind a slow sync; the tab
// bar stays usable, so the user can log out and into u2 meanwhile. The
// landing deletion used to delete u2's cloud data (same for queued
// 上传/恢复). It must pause; with the same account it still runs.
run("window.__origCurrentUser3 = account.currentUser;" +
    "window.__uid = 'u1';" +
    "account.currentUser = () => ({ id: window.__uid, email: 'a@example.com' });" +
    "__delN = 0; account.deleteCloudState = async () => { __delN++; };" +
    "account.pullState = () => new Promise(res => {" +
    "  window.__resolveAutoPull2 = () => res(null); });" +
    "S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['review'] } };" +
    "S._meta = { updatedAt: '2026-12-19T00:30:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true });" +
    "deleteBusy = ''; syncConflict = null; syncStatus = ''; authMsg = '';" +
    "view = { name: 'privacy' }; navStack = [{ name: 'mine' }]; render();");
run("syncNow('auto'); act('delete-cloud', { dataset: {}, textContent: '' })");
assert.equal(run("syncQueuedMode"), "delete-cloud",
  "cloud deletion queued behind the in-flight sync");
run("window.__uid = 'u2'"); // logged out of u1, into u2 while it waited
run("window.__resolveAutoPull2()");
await new Promise(r => setTimeout(r, 100));
assert.equal(run("__delN"), 0,
  "queued cloud deletion does not delete the new account's cloud data");
assert.ok(run("authMsg").includes("已暂停"),
  "paused queued deletion explains itself");
// Same account the whole time: deletion still goes through.
run("window.__uid = 'u1'; deleteBusy = ''; syncStatus = ''; authMsg = '';" +
    "setSyncMeta({ userId: 'u1', pending: true }); render();");
run("syncNow('auto'); act('delete-cloud', { dataset: {}, textContent: '' })");
run("window.__resolveAutoPull2()");
await new Promise(r => setTimeout(r, 100));
assert.equal(run("__delN"), 1,
  "queued cloud deletion for the same account still deletes");
run("deleteBusy = ''; account.currentUser = window.__origCurrentUser3;" +
    "authMsg = ''; syncStatus = ''; syncConflict = null;");

// Superseded queued sync must not claim success (1.3.41): 用云端进度
// queues behind a slow sync, then 删除云端数据 replaces it (latest tap
// wins). The pull waiter used to resolve with the deletion's result, so
// its handler overwrote the deletion message with a false
// "已用云端进度覆盖本机" — the opposite of what just happened.
run("window.__origCurrentUser4 = account.currentUser;" +
    "account.currentUser = () => ({ id: 'u1', email: 'a@example.com' });" +
    "__delN2 = 0; account.deleteCloudState = async () => { __delN2++; };" +
    "account.pushState = async () => ({ updated_at: '2026-12-19T02:00:00.000Z' });" +
    "account.pushProfile = async () => null;" +
    "account.pullState = () => new Promise(res => {" +
    "  window.__resolveAutoPull3 = () => res(null); });" +
    "S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['review'] } };" +
    "S._meta = { updatedAt: '2026-12-19T00:30:00.000Z' }; save(false);" +
    "setSyncMeta({ userId: 'u1', pending: true });" +
    "deleteBusy = ''; syncConflict = null; syncStatus = ''; authMsg = '';" +
    "view = { name: 'privacy' }; navStack = [{ name: 'mine' }]; render();");
run("syncNow('auto'); act('sync-use-cloud', { dataset: {}, textContent: '' })");
assert.equal(run("syncQueuedMode"), "pull",
  "cloud restore queued behind the in-flight sync");
run("act('delete-cloud', { dataset: {}, textContent: '' })");
assert.equal(run("syncQueuedMode"), "delete-cloud",
  "later deletion tap replaces the queued restore");
run("window.__resolveAutoPull3()");
await new Promise(r => setTimeout(r, 100));
assert.equal(run("__delN2"), 1, "the replacing deletion actually ran");
assert.ok(!run("authMsg").includes("已用云端进度覆盖本机"),
  "superseded restore does not claim it restored");
assert.ok(run("authMsg").includes("云端数据已删除"),
  "final message is the deletion that actually happened");
run("deleteBusy = ''; account.currentUser = window.__origCurrentUser4;" +
    "authMsg = ''; syncStatus = ''; syncConflict = null;");


// Renamed/BOM backup (1.3.42): a backup that came back through
// WeChat/QQ or a Windows editor with a UTF-8 BOM used to fail
// JSON.parse and be reported as "不是备份" though its content is fine.
run("account.currentUser = () => null; __alerts = [];" +
    "S = freshState(); save(false);" +
    "view = { name: 'records' }; navStack = []; render();" +
    "__fi = document.getElementById('import-input'); __fi.dataset = {};" +
    "__importHandler = null;" +
    "__fi.addEventListener = (n, f) => { __importHandler = f; };" +
    "bindImportInput();" +
    "__fi.files = [{ size: 100, text: async () => '\\uFEFF' + __backup('转手备份') }];");
await run("__importHandler()");
assert.equal(run("S.profile.nickname"), "转手备份",
  "BOM-prefixed backup restores instead of false rejection");
run("view = { name: 'records' }; navStack = []; render();");
assert.ok(html().includes('accept=".json,.txt,application/json,text/plain"'),
  "renamed .txt backup is pickable in the file picker");

console.log("dom boot ok: welcome+tabs+back-chain+nine-steps,", html().length, "chars");

// Reading look-back (1.3.43): question phase hid the passage while the
// hint said go back and look; the English text must be reachable again.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 5 };" +
    "S.resume = { day: 1, stepIdx: 5, sub: { seg: 6, qIdx: 0, qWrong: 1 } };" +
    "render();");
assert.ok(html().includes("回看短文"),
  "reading question phase offers passage look-back");
assert.ok(html().includes("Li Ming is happy"),
  "look-back contains the passage text");

// Countdown ticks survive an app switch (1.3.44): hiding the page stops
// the reading/bedtime tick intervals, but coming back never re-armed
// them, so both countdown lines stayed frozen at the pre-switch seconds
// until some other tap happened to re-render.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 5 };" +
    "S.resume = { day: 1, stepIdx: 5, sub: { seg: 0, qIdx: 0," +
    " readAt: Date.now() - 1000 } }; save(); render();");
assert.ok(html().includes("约 7 秒后"), "reading clock before app switch");
assert.notEqual(run("readingTick"), null, "reading tick armed before hide");
run("document.hidden = true; __vis = null;");
listeners["doc:visibilitychange"]();
assert.equal(run("readingTick"), null, "reading tick stopped while hidden");
run("S.resume.sub.readAt = Date.now() - 6000; save();" +
    "document.hidden = false;");
listeners["doc:visibilitychange"]();
assert.ok(html().includes("约 2 秒后"),
  "reading clock refreshes on return from app switch");
assert.notEqual(run("readingTick"), null, "reading tick re-armed on return");
run("stopReadingTick();");
run("S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['vocab'] } }; S.carryVocab = [];" +
    /* Same date-rot guard as the 1.3.33 bedtime clock test above. */
    "for (const x of CONTENT.ledger) if (x.learnedDay === 1)" +
    " S.reviewSchedule[x.id] = { nextDate: L.addDays(L.todayStr(), 30) };" +
    "bedtimeState = { playing: true, idx: 0, minutes: 20," +
    " endsAt: Date.now() + 19 * 60000 + 30000, label: 'hello' };" +
    "view = { name: 'bedtime' }; save(); render();");
assert.ok(html().includes("还剩") && html().includes("19:3"), "bedtime clock before app switch");
run("document.hidden = true;");
listeners["doc:visibilitychange"]();
assert.equal(run("bedtimeTick"), null, "bedtime tick stopped while hidden");
run("bedtimeState.endsAt = Date.now() + 65000; document.hidden = false;");
listeners["doc:visibilitychange"]();
assert.ok(/1:0[45]/.test(html()),
  "bedtime clock refreshes on return from app switch");
assert.notEqual(run("bedtimeTick"), null, "bedtime tick re-armed on return");
run("stopBedtime(); bedtimeState.label = '';");

// Listening replay before answering (1.3.45): question phase had no
// replay until after a miss, so a next-day breakpoint resume forced
// guessing from memory.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 4 };" +
    "S.resume = { day: 1, stepIdx: 4, sub: { phase: 1, qIdx: 0, qWrong: 0," +
    " played: {0:true,1:true,2:true,3:true,4:true,5:true} } }; render();");
assert.ok(html().includes("再听第 1 句") && html().includes("再听第 6 句"),
  "listening question phase offers replay of every line before answering");
assert.ok(!html().includes("My name is Tom"),
  "replay does not reveal the listening text");


// Skeleton fragment (1.3.46): substitution with only the skeleton words
// must not advance; completing the sentence does.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 3 };" +
    "S.resume = { day: 1, stepIdx: 3, sub: { idx: 0, stage: 1, tries: 0," +
    " backAnswer: 'My name is Tom.' } }; render();");
els["pattern-input"].value = "My name is";
run("act('pattern-sub', { dataset: {} })");
assert.equal(run("S.resume.sub.idx"), 0,
  "skeleton-only substitution does not advance");
assert.ok(html().includes("补上词写成整句"),
  "fragment hint asks for a complete sentence");
els["pattern-input"].value = "My name is Anna.";
run("act('pattern-sub', { dataset: {} })");
assert.equal(run("S.resume.sub.idx"), 1,
  "completed substitution advances");

// Shadow-count cap + phoneme answer lock (1.3.47): extra shadow taps
// (replaying the sound) pushed the counter past its denominator
// (4/3, 3/2), and tapping a wrong phoneme option after the correct
// one showed "差一点点" and "✅ 对上了" at the same time.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello'], idx: 0," +
    " phase: 2, shadowSlow: 3, shadowNormal: 1, exShadow: 2 } }; render();");
run("act('vocab-shadow-slow', { dataset: {} });" +
    "act('vocab-shadow-normal', { dataset: {} })");
assert.equal(run("S.resume.sub.shadowSlow"), 3,
  "slow shadow count caps at 3/3 on replay taps");
assert.equal(run("S.resume.sub.shadowNormal"), 1,
  "normal shadow count caps at 1/1 on replay taps");
assert.ok(html().includes("慢速跟读（3/3）") && !html().includes("4/3"),
  "shadow counter never shows past its denominator");
run("S.resume.sub.phase = 6; render();" +
    "act('vocab-example-shadow', { dataset: {} })");
assert.equal(run("S.resume.sub.exShadow"), 2,
  "example shadow count caps at 2/2 on replay taps");
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "view = { name: 'flow', day: 1, stepIdx: 1 };" +
    "S.resume = { day: 1, stepIdx: 1, sub: { batchOffset: 0, idx: 0," +
    " shadow: 2, percept: {} } }; render();");
{
  const sym = run("L.phonemeBatch(CONTENT.lessons, 0).items[0].symbol");
  run(`act('phoneme-opt', { dataset: { val: ${JSON.stringify(sym)} } })`);
  assert.ok(html().includes("对上了"), "phoneme correct pick passes");
  const wrong = run("S.resume.sub.opts.find(o => o !== " +
    JSON.stringify(sym) + ")");
  run(`act('phoneme-opt', { dataset: { val: ${JSON.stringify(wrong)} } })`);
  assert.ok(html().includes("对上了") && !html().includes("差一点点"),
    "wrong tap after phoneme pass shows no contradictory feedback");
  assert.equal(run("S.resume.sub.perceptWrong"), false,
    "phoneme pass stays clean after a later wrong tap");
}

// Game done cap (1.3.48): imported breakpoint done=99 showed
// "答对了 99 次" for a game that passes at 10.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 7 };" +
    "S.resume = { day: 1, stepIdx: 7, sub: { mode: 'spell', done: 99 } }; render();");
assert.ok(html().includes("答对了 10 次") && !html().includes("99"),
  "game completion count caps at the 10 target");
assert.equal(run("S.resume.sub.done"), 10,
  "game done count is pulled back to target");

// Review deferred cap (1.3.49): imported breakpoint deferred=9999
// showed "还有 9999 项这次没测"; an empty queue with due items
// skipped today's review entirely.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 0 };" +
    "S.resume = { day: 1, stepIdx: 0, sub: { queue: [], idx: 0, again: []," +
    " deferred: 9999, queueDate: IeltsLogic.todayStr() } }; render();");
assert.ok(html().includes("今天没有要复习的") && !html().includes("9999"),
  "review deferred count never exceeds actual due items");
run("S.wrong = [{ id: 'w1', prompt: '姐妹用英语怎么说？', answer: 'sister'," +
    " explanation: '', status: 'active', nextDate: IeltsLogic.todayStr() }];" +
    "S.resume.sub = { queue: [], idx: 0, again: [], deferred: 9999," +
    " queueDate: IeltsLogic.todayStr() }; render();");
assert.ok(html().includes("姐妹用英语怎么说") && !html().includes("9999"),
  "empty review queue rebuilds from today's due items");

// Vocab empty words (1.3.50): imported breakpoint words:[] (or all
// words pruned as unknown) completed the vocab step untested with
// "抽测全对", skipping this lesson's new words entirely.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: [], idx: 5, phase: 3 } }; render();");
assert.ok(html().includes("新词 1/") && !html().includes("抽测全对"),
  "empty vocab words rebuilds this lesson's word list");
assert.equal(run("S.resume.sub.idx"), 0,
  "empty vocab words restarts at the first word");
run("S.resume.sub = { words: ['no-such-word-xyz'], idx: 0, phase: 0 }; render();");
assert.ok(html().includes("新词 1/") && !html().includes("抽测全对"),
  "all-unknown vocab words rebuilds this lesson's word list");

// Overshoot index (1.3.51): an imported/cloud breakpoint whose index
// is past the end (idx/seg/qIdx=999, sanitize caps only at 999) is
// impossible from real use (== length is the legit done screen), yet
// every step treated it as finished and skipped untested.
run("S = freshState(); S.started = true;" +
    "S.wrong = [{ id: 'w1', prompt: '姐妹用英语怎么说？', answer: 'sister'," +
    " explanation: '', status: 'active', nextDate: IeltsLogic.todayStr() }];" +
    "view = { name: 'flow', day: 1, stepIdx: 0 };" +
    "S.resume = { day: 1, stepIdx: 0, sub: { queue: [{ kind: 'wrong', id: 'w1'," +
    " data: S.wrong[0] }], idx: 999, again: [], deferred: 0," +
    " queueDate: IeltsLogic.todayStr() } }; render();");
assert.ok(html().includes("姐妹用英语怎么说") && !html().includes("复习测完了"),
  "review idx past queue end restarts review instead of skipping");
run("S = freshState(); S.started = true; S.phonemeOffset = 0;" +
    "view = { name: 'flow', day: 1, stepIdx: 1 };" +
    "S.resume = { day: 1, stepIdx: 1, sub: { batchOffset: 0, idx: 999," +
    " shadow: 0, percept: {} } }; render();");
assert.ok(html().includes("这是第 1 个") && !html().includes("学完了 👏"),
  "phoneme idx past batch end restarts batch instead of skipping");
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 3 };" +
    "S.resume = { day: 1, stepIdx: 3, sub: { idx: 999, stage: 0, tries: 0 } }; render();");
assert.ok(html().includes("句型 1/") && !html().includes("句型都练完了"),
  "pattern idx past end restarts patterns instead of skipping");
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 4 };" +
    "S.resume = { day: 1, stepIdx: 4, sub: { phase: 1, qIdx: 999, qWrong: 0 } }; render();");
assert.ok(html().includes("问题 1/"),
  "listening qIdx past end restarts questions instead of skipping to text");
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 5 };" +
    "S.resume = { day: 1, stepIdx: 5, sub: { seg: 999, qIdx: 999 } }; render();");
assert.ok(html().includes("第 1/") && !html().includes("问题也答完了"),
  "reading seg past end restarts passage instead of skipping");
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 6 };" +
    "S.resume = { day: 1, stepIdx: 6, sub: { ids: null, idx: 0 } }; render();" +
    "S.resume.sub.idx = 999; S.resume.sub.score = 999; render();");
assert.ok(html().includes("第 1/") && !html().includes("答完了"),
  "quiz idx past end restarts quiz instead of fake completion");
assert.equal(run("S.resume.sub.score"), 0,
  "quiz overshoot reset clears fake score");
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 1, stepIdx: 2 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: { words: ['hello','goodbye']," +
    " idx: 2, phase: 0, retest: { order: [0,1], pos: 999, wrong: [] } } }; render();");
assert.ok(html().includes("最后抽测一下") && !html().includes("抽测全对"),
  "vocab retest pos past end restarts retest instead of all-correct");

// Bogus resume day (1.3.52): sanitizeState allows any resume.day >= 1,
// so an imported/cloud/other-window breakpoint for a lesson that does
// not exist (day 9999) moved a window sitting in the flow onto that
// day and every step renderer crashed on the missing lesson.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 9999, stepIdx: 2 };" +
    "S.resume = { day: 9999, stepIdx: 2, sub: {} }; render();");
assert.ok(html().includes("继续学习") || html().includes("开始学习"),
  "flow on a nonexistent lesson day falls back home instead of crashing");
assert.equal(run("S.resume"), null,
  "bogus-day breakpoint is cleared so it cannot re-crash");
run("view = { name: 'flow', day: 1, stepIdx: 99 };" +
    "S.resume = { day: 1, stepIdx: 2, sub: {} }; render();");
assert.ok(html().includes("继续学习") || html().includes("开始学习"),
  "flow with a junk step index falls back home instead of crashing");
assert.equal(run("S.resume && S.resume.day"), 1,
  "valid breakpoint survives a junk view");

// Duplicate-term sense (1.3.55): 357 terms recur in later lessons with
// a new sense (book 书 day13 -> 预订 day43, table 桌子 -> 表格 day115),
// but the vocab step resolved every term to its FIRST lesson entry, so
// day43 taught book=书 with the old example while its quiz tested 预订.
run("S = freshState(); S.started = true;" +
    "view = { name: 'flow', day: 43, stepIdx: 2 };" +
    "S.resume = { day: 43, stepIdx: 2, sub: {} }; render();" +
    "S.resume.sub.idx = S.resume.sub.words.indexOf('book');" +
    "S.resume.sub.phase = 3; S.resume.sub.revealed = true; render();");
assert.ok(html().includes("预订（房间、票）"),
  "day43 vocab teaches book in this lesson's sense （预订）");
assert.ok(!html().includes("意思：<b>书</b>"),
  "day43 vocab does not teach the day13 sense （书）");
// A carried-over word keeps its source lesson's sense too: book queued
// from day43 and taught in a later lesson is still 预订， not 书.
run("S = freshState(); S.started = true;" +
    "S.carryVocab = ['book']; S.carryVocabDays = [43];" +
    "view = { name: 'flow', day: 44, stepIdx: 2 };" +
    "S.resume = { day: 44, stepIdx: 2, sub: {} }; render();" +
    "S.resume.sub.phase = 3; S.resume.sub.revealed = true; render();");
assert.equal(run("S.resume.sub.words[0]"), "book",
  "carried book is taught first in the next lesson");
assert.ok(html().includes("预订（房间、票）"),
  "carried book keeps its day43 sense （预订）");
// Source days survive sanitize (backup/cloud/other window), aligned
// with their terms; junk days drop to the fallback instead of shifting.
assert.equal(run("(() => { const st = Sync.sanitizeState(" +
  "{ carryVocab: ['book','table'], carryVocabDays: [43,'x']," +
  "  resume: { day: 43, stepIdx: 2, sub: { words: ['book'], wordDays: [43] } } }," +
  " freshState()); return JSON.stringify([st.carryVocabDays," +
  " st.resume.sub.wordDays]); })()"), "[[43,0],[43]]",
  "carry/word source days survive sanitize, junk becomes fallback 0");

// Bedtime newest-first (1.3.60): the list was built oldest lesson
// first and playback always starts at index 0, but slow TTS covers
// only ~130 items in 20 minutes while day 10 already queues 180 —
// the most recently learned words were never reached at bedtime.
run("S = freshState(); S.started = true;" +
    "S.lessonsProgress = { 1: { doneSteps: ['vocab','listening'] }," +
    " 10: { doneSteps: ['vocab','listening'] } };" +
    "S.carryVocab = []; S.weak = {}; S.wrong = []; S.resume = null;");
assert.equal(run("bedtimeList().items[0].label"), "clock",
  "bedtime starts with the most recently learned lesson");

// TTS/recording cross-talk (1.3.61): tapping listen while the mic was
// still recording recorded the TTS voice into the clip, and starting a
// recording while TTS was still speaking did the same — the playback
// comparison then compared against a mix of both voices.
run("recorder = { state: 'recording', stopped: false," +
    " stop() { this.state = 'inactive'; this.stopped = true; } };");
run("speak('hello', false)");
assert.equal(run("recorder.stopped"), true,
  "tapping listen stops an in-progress recording first");
run("recorder = null; recStarting = false;" +
    "globalThis.speechSynthesis = { speaking: true, pending: false," +
    " cancelled: false, cancel() { this.cancelled = true; }," +
    " resume() {}, getVoices: () => [] };" +
    "__track = { stop() {} };" +
    "navigator.mediaDevices = { getUserMedia: async () =>" +
    "  ({ getTracks: () => [__track] }) };" +
    "globalThis.MediaRecorder = class { constructor() { this.state = 'inactive'; }" +
    "  start() { this.state = 'recording'; } stop() { this.state = 'inactive'; } };" +
    "__recBtn = { dataset: { recKey: 'hello' }, textContent: 'x' };" +
    "document.querySelector = () => __recBtn;");
await run("toggleRecord(__recBtn)");
assert.equal(run("speechSynthesis.cancelled"), true,
  "starting a recording cancels TTS still speaking");
assert.equal(run("isRecording()"), true, "recording still starts after cancelling TTS");
run("stopRecording(); recorder = null; document.querySelector = () => null;" +
    "delete globalThis.speechSynthesis;");

// Final-lesson carry (1.3.62): the carry queue is a permanent one-lesson
// lag (day2's 21 words), so the last lesson's vocab step taught the
// previous carry plus only part of its own list and queued the rest
// (gap…evidence-based) for a next lesson that does not exist — course
// complete with 8 words never taught.
run("S = freshState(); S.started = true;" +
    "S.carryVocab = ['hello','goodbye']; S.carryVocabDays = [1,1];" +
    "view = { name: 'flow', day: 180, stepIdx: 2 };" +
    "S.resume = { day: 180, stepIdx: 2, sub: {} }; render();");
assert.equal(run("S.carryVocab.length"), 0,
  "last lesson queues nothing for a nonexistent next lesson");
assert.ok(run("S.resume.sub.words.includes('evidence-based')"),
  "last lesson teaches its final vocab word");
assert.ok(run("S.resume.sub.words.includes('hello')"),
  "last lesson still teaches carried words first");
// Already finished the course before this fix, carry still queued:
// 开始学习 must route to a vocab catch-up of just the queued words,
// not only review, and must not re-teach the whole last lesson.
run("S = freshState(); S.started = true;" +
    "for (const l of CONTENT.lessons) S.lessonsProgress[l.day] =" +
    "  { doneSteps: STEPS.map(s => s[0]) };" +
    "S.carryVocab = ['gap','consistent']; S.carryVocabDays = [180,180];" +
    "S.resume = null; view = { name: 'home' }; startFlow();");
assert.equal(run("view.stepIdx"), 2,
  "finished course with queued carry goes to vocab catch-up");
assert.equal(run("JSON.stringify(S.resume.sub.words)"),
  JSON.stringify(["gap", "consistent"]),
  "catch-up teaches only the queued words");
assert.equal(run("S.carryVocab.length"), 0,
  "catch-up clears the carry queue");
// Interrupted catch-up: entering it clears the queue into the
// breakpoint, so re-entering must still route back to those words.
run("view = { name: 'home' }; startFlow();");
assert.equal(run("view.stepIdx"), 2,
  "interrupted final catch-up resumes instead of dropping its words");
assert.equal(run("JSON.stringify(S.resume.sub.words)"),
  JSON.stringify(["gap", "consistent"]),
  "interrupted catch-up keeps its word list");

// Review options missing the answer (1.3.63): a due wrong item whose
// snapshot options exclude the answer must render typed input, not
// options that can only be graded wrong.
run("S = freshState(); S.started = true;" +
    "S.wrong = [{ id: 'w-bad-opts', prompt: '姐妹用英语怎么说？'," +
    "  options: ['brother','mother','father'], answer: 'sister'," +
    "  accept: [], audioText: '', myAnswer: 'brother', category: '词汇'," +
    "  explanation: '', stage: 0, nextDate: L.todayStr()," +
    "  wrongCount: 1, status: 'active' }];" +
    "view = { name: 'flow', day: 1, stepIdx: 0 };" +
    "S.resume = { day: 1, stepIdx: 0, sub: {} }; render();");
assert.ok(html().includes('id="review-input"'),
  "answerless options fall back to typed review input");
assert.ok(!html().includes('data-act="review-opt"'),
  "no impossible review options are rendered");

// Friends load failure must not loop (1.3.315): loadFriends' finally
// re-renders mine/friends/profile and those renders call loadFriends
// again; with no cooldown recorded on error, a fast-failing request
// looped render -> load -> fail -> render forever, freezing the page
// (this also hung this very test at the delete-local case, whose mock
// account had no listFriendships). One attempt, then cool down.
run("__friendCalls = 0;" +
    "account.currentUser = () => ({ id: 'u-friend-fail', email: 'f@example.com' });" +
    "account.listFriendships = async () => { __friendCalls++;" +
    "  throw new Error('offline'); };" +
    "friendsState.loadedFor = ''; friendsState.retryFor = '';" +
    "friendsState.retryAfter = 0; friendsState.error = '';" +
    "navigate({ name: 'mine' }, { tab: true })");
await new Promise(r => setTimeout(r, 200));
assert.equal(run("__friendCalls"), 1,
  "failed friends load cools down instead of render-looping");
assert.ok(run("friendsState.error").includes("好友数据没加载出来"),
  "friends load error is recorded for the friends page");
run("render(); render()");
await new Promise(r => setTimeout(r, 50));
assert.equal(run("__friendCalls"), 1,
  "re-rendering mine during cooldown does not retry friends load");

console.log("dom-boot ok: all assertions passed");
process.exit(0);
