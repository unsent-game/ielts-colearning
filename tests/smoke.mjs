import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const L = require("../assets/logic.js");
const Sync = require("../assets/sync.js");
globalThis.IeltsSync = Sync;
const Account = require("../assets/account.js");
const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const read = p => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));

// JSON validity + content shape
const lessons = read("content/lessons.json"), quiz = read("content/quiz.json"),
      version = read("content/version.json"), initial = read("private/initial-data.json"),
      manifest = read("manifest.json");
assert.equal(lessons.lessons.length, 180, "full A1-C1 course 180 lessons");
assert.equal(lessons.resources.length, 19, "19 in-Space lessons exported");
assert.equal(lessons.ledger.length, 27);
assert.equal(quiz.sets.length, 180); assert.deepEqual(quiz.sets.slice(0,4).map(s => s.questions.length), [10, 20, 20, 20]); assert.ok(quiz.sets.slice(4).every(s => s.questions.length === 10));
for (const s of quiz.sets) for (const q of s.questions) {
  assert.ok(q.answer, `q${q.id} has answer key`);
  assert.ok(q.explanation, `q${q.id} has explanation`);
}
// Day 3 synced from co-learning space (2026-12-19 quest + 20-question set)
const day3 = lessons.lessons.find(l => l.day === 3);
assert.ok(day3 && day3.date === "2026-12-19", "Day3 lesson present");
assert.equal(day3.phonemes.length, 12, "Day3 12 consonants");
assert.deepEqual(day3.phonemes.map(p => p.symbol), ["/p/","/b/","/t/","/d/","/k/","/g/","/f/","/v/","/θ/","/ð/","/s/","/z/"]);
assert.deepEqual(day3.vocab.slice(0, 6).map(w => w.term), ["father","mother","parents","brother","sister","son"]);
assert.equal(L.vocabCountFor(day3, 29), 3, "backlog 29 cuts Day3 new words to 3");
assert.ok(day3.patterns.some(p => p.pattern.includes("This is my mother")));
// Day 4 synced from co-learning space (2026-12-20 quest + 20-question set ids 51-70)
const day4 = lessons.lessons.find(l => l.day === 4);
assert.ok(day4 && day4.date === "2026-12-20", "Day4 lesson present");
assert.deepEqual(day4.vocab.map(w => w.term),
  ["eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen","twenty","hundred"],
  "Day4 vocab eleven-twenty + hundred");
assert.equal(L.vocabCountFor(day4, 0), 11, "Day4 normal amount 11");
assert.equal(L.vocabCountFor(day4, 29), 3, "backlog 29 cuts Day4 new words to 3");
assert.deepEqual(day4.phonemes.map(p => p.symbol),
  ["/ʃ/","/ʒ/","/tʃ/","/dʒ/","/m/","/n/","/ŋ/","/l/","/r/","/w/","/j/","/h/"],
  "Day4 remaining 12 consonants queue 3 a day");
assert.ok(day4.patterns.some(p => p.pattern.includes("These are my parents")));
const day4quiz = quiz.sets.find(x => x.day === 4);
assert.deepEqual(day4quiz.questions.map(q => q.id),
  Array.from({ length: 20 }, (_, i) => 51 + i), "Day4 quiz ids 51-70");
assert.equal(manifest.name, "起步说");
assert.ok(manifest.icons.length >= 3);
for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, icon.src)), icon.src);
assert.equal(initial.state.stats.quizAttempts, 10);
assert.equal(initial.state.stats.quizCorrect, 9);
assert.equal(initial.state.stats.gameAttempts, 74);
assert.equal(Object.keys(initial.state.weak).length, 5);
assert.equal(initial.state.wrong.length, 1);

// Scheduling: 1/3/7/14/30, wrong -> tomorrow, retire after 30
assert.deepEqual(L.reschedule(0, true, "2026-12-18"), { stage: 1, nextDate: "2026-12-21", retired: false });
assert.deepEqual(L.reschedule(2, false, "2026-12-18"), { stage: 0, nextDate: "2026-12-19", retired: false });
assert.equal(L.reschedule(4, true, "2026-12-18").retired, true);

// Fixed normal amount: review cap 15 + deferral (missed-day rule)
const items = Array.from({ length: 40 }, (_, i) => ({ kind: "ledger", id: i, nextDate: "2026-12-18" }));
items.push({ kind: "wrong", id: "w", nextDate: "2026-12-18" });
const { queue, deferred } = L.buildReviewQueue(items);
assert.equal(queue.length, 15); assert.equal(deferred.length, 26);
assert.equal(queue[0].kind, "wrong", "wrong questions first");
assert.equal(L.capForTier(), 15, "review cap fixed at 15");
assert.equal(L.quizCountForTier(), 10, "quiz fixed at 10");

// New words shrink under backlog (fixed normal amount)
const lesson = lessons.lessons[1];
assert.equal(L.vocabCountFor(lesson, 0), 11);
assert.ok(L.vocabCountFor(lesson, 25) < 11);

// Grading tolerance
assert.ok(L.gradeAnswer({ answer: "My name is Xiaoming.", accept: ["my name is xiao ming"] }, "my name is xiao ming"));
assert.ok(!L.gradeAnswer({ answer: "is" }, "are"));
assert.ok(L.skeletonOk("This is my bag.", ["this", "is"]));

// Closed-book masking
const masked = L.maskContent("hello /həˈləʊ/ 你好\n其他行", ["hello"]);
assert.ok(!masked.includes("həˈləʊ") && masked.includes("其他行"));

// Note validation
assert.equal(L.validateNote({ hardWords: ["hello", "goodbye", "student"], pattern: "My name is Tom", cause: "重音放错了位置" }), null);
assert.ok(L.validateNote({ hardWords: ["a", "a", "b"], pattern: "x", cause: "短" }));

// Cloud-update detection: bumped version in a test copy is detected
const bumped = { ...version, contentVersion:
  version.contentVersion.replace(/-(\d+)$/, (_, n) => "-" + (Number(n) + 1)) };
assert.ok(L.isNewer(bumped, version));
assert.ok(!L.isNewer(version, version));
assert.ok(!L.isNewer(version, bumped));

// SW + shell references
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
for (const f of ["content/lessons.json", "content/quiz.json", "content/version.json", "SKIP_WAITING", "CACHE_VERSION"])
  assert.ok(sw.includes(f), "sw mentions " + f);
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
assert.ok(html.includes("manifest.json") && html.includes("apple-touch-icon"));
const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
/* The one pinned gallery-model URL is allowed (asserted below); any
   other external URL is not. (Comment-stripping alone was vacuous:
   accept="image/*" opens a fake comment that swallowed the import.) */
assert.ok(!/https?:\/\//.test(app
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2", "")),
  "no external URLs in app.js besides pinned gallery model");

// Privacy: personal snapshot/exports are NOT in the deployable bundle
assert.ok(!fs.existsSync(path.join(root, "content/initial-data.json")),
  "initial-data must not be in content/ (public)");
assert.ok(fs.existsSync(path.join(root, "private/initial-data.json")));
const pagesYml = fs.readFileSync(path.join(root, ".github/workflows/pages.yml"), "utf8");
assert.ok(pagesYml.includes("_site") && pagesYml.includes("cp -r assets content icons"),
  "Pages deploys allowlist _site only");
assert.ok(!pagesYml.includes("path: .\n"), "Pages must not upload repo root");
const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
assert.ok(gitignore.includes("private/"), "private/ gitignored");
assert.ok(!sw.includes("initial-data"), "SW must not cache personal snapshot");

// Account config placeholders -> local-only mode, never half-configured
assert.equal(Sync.isConfigured({ SUPABASE_URL: "", SUPABASE_ANON_KEY: "" }), false);
assert.equal(Sync.isConfigured({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "" }), false);
assert.equal(Sync.isConfigured({ SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon-key" }), true);
assert.equal(Sync.isConfigured({ SUPABASE_URL: "https://example.com", SUPABASE_ANON_KEY: "k" }), false);
const configJs = fs.readFileSync(path.join(root, "assets/config.js"), "utf8");
assert.ok(configJs.includes("SUPABASE_URL") && configJs.includes("service_role"),
  "config documents placeholders + service_role warning");
const accountJs = fs.readFileSync(path.join(root, "assets/account.js"), "utf8");
for (const ep of ["/auth/v1/signup", "/auth/v1/token?grant_type=password",
                  "/auth/v1/recover", "/rest/v1/user_state", "/rest/v1/profiles"])
  assert.ok(accountJs.includes(ep), "account client uses " + ep);
/* No CDN for app/materials; sole exception is the boss-approved
   lazy on-device recognition model (2026-12-21 图库), pinned version,
   downloaded only after explicit consent in the photo page. */
assert.ok(!/unpkg/.test(accountJs + app), "no unpkg at runtime");
assert.equal((app.match(/cdn\.jsdelivr\.net/g) || []).length, 1,
  "exactly one pinned jsdelivr import (gallery model)");
assert.ok(app.includes("cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2"),
  "gallery model import is version-pinned");

// RLS schema: own-row policies + profile private-by-default
const schema = fs.readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
for (const frag of ["enable row level security", "auth.uid() = user_id",
                    "create table if not exists public.user_state",
                    "create table if not exists public.profiles",
                    "default 'private'", "visibility = 'public'"])
  assert.ok(schema.includes(frag), "schema has " + frag);
assert.ok(!schema.toLowerCase().includes("service_role key here"),
  "schema never embeds a service key");

// Sync merge decisions: never silently overwrite either side
const T = h => `2026-12-18T${h}:00:00.000Z`;
assert.equal(Sync.decideSync({ cloudHasState: false, localHasProgress: true }).action, "upload");
assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("10"),
  localHasProgress: false }).action, "download");
assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("10"),
  lastSyncedCloudUpdatedAt: T("10"), localUpdatedAt: T("11"),
  localHasProgress: true }).action, "upload", "only local changed");
assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("12"),
  lastSyncedCloudUpdatedAt: T("10"), localUpdatedAt: T("10"),
  localHasProgress: true }).action, "download", "only cloud changed");
assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("12"),
  lastSyncedCloudUpdatedAt: T("10"), localUpdatedAt: T("11"),
  localHasProgress: true }).action, "conflict", "both changed -> ask user");
assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("10"),
  lastSyncedCloudUpdatedAt: T("10"), localUpdatedAt: T("10"),
  localHasProgress: true }).action, "none");
assert.ok(Sync.hasProgress(initial.state));
assert.ok(!Sync.hasProgress({ stats: {}, lessonsProgress: {}, activityDates: [] }));

// Profile defaults private + public-safe stats
assert.equal(Sync.defaultProfile().visibility, "private");
assert.equal(Sync.normalizeProfile({ visibility: "friends" }).visibility, "private");
assert.equal(Sync.normalizeProfile({ visibility: "public" }).visibility, "public");
assert.equal(Sync.normalizeProfile({ avatar: "https://evil.example/x.png" }).avatar, "",
  "avatar only data URLs");
const stats = Sync.computeStats(initial.state, 27);
assert.equal(stats.ledger, 27);
assert.ok(stats.days >= 0 && stats.conquered >= 0);
assert.deepEqual(Object.keys(stats).sort(), ["conquered", "days", "ledger"],
  "stats summary is counts only");

// --- 1.1.2 bug-fix regressions ---
// Study dates pinned to Asia/Shanghai; addDays is timezone-proof
assert.equal(L.todayStr(new Date("2026-12-18T16:30:00Z")), "2026-12-19",
  "Shanghai date rolls at 16:00Z");
assert.equal(L.addDays("2026-12-31", 1), "2027-01-01");
assert.equal(L.addDays("2026-03-01", -1), "2026-02-28");
// CONTENT_BASE_URL filled for native cloud updates
assert.ok(configJs.includes('CONTENT_BASE_URL: "https://unsent-game.github.io/ielts-colearning/"'),
  "native shell cloud content host set");
/* Version strings must agree with each other, not with a hard-coded
   number: hard-coding broke smoke on the 1.3.33 bump (assertions left
   at 1.3.32/-133 while version.json/sw/index moved on), masking every
   later regression behind an early failure. */
assert.match(version.appVersion, /^\d+\.\d+\.\d+$/);
assert.ok(sw.includes("shuo-yingyu-v" + version.appVersion), "SW cache matches appVersion");
// Auth: redirect_to on signup/recover, callback hash, Chinese errors
{
  const calls = [];
  const store = new Map();
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon",
      CONTENT_BASE_URL: "https://unsent-game.github.io/ielts-colearning/" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) },
      fetch: async (url, opts) => {
        calls.push(url);
        const body = url.includes("/auth/v1/user")
          ? { id: "u1", email: "a@b.c" }
          : url.includes("/auth/v1/signup")
            ? { user: { id: "u1", identities: [{ id: "i1" }] } }
            : {};
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      } });
  assert.equal(acct.redirectTo(), "https://unsent-game.github.io/ielts-colearning/");
  const r = await acct.register("a@b.c", "secret1");
  assert.equal(r.needsConfirm, true);
  assert.ok(calls[0].includes("/auth/v1/signup?redirect_to=" +
    encodeURIComponent("https://unsent-game.github.io/ielts-colearning/")),
    "signup carries redirect_to");
  await acct.forgotPassword("a@b.c");
  assert.ok(calls[1].includes("/auth/v1/recover?redirect_to="),
    "recover carries redirect_to");
  const cb = await acct.handleAuthCallback(
    "#access_token=tok&refresh_token=ref&expires_in=3600&type=recovery");
  assert.equal(cb.type, "recovery");
  assert.equal(acct.currentUser().email, "a@b.c", "callback session stored");
  await assert.rejects(
    acct.handleAuthCallback("#error=access_denied&error_description=Email+link+is+invalid+or+has+expired"),
    /过期/, "expired link message in Chinese");
  // already-registered (empty identities) + wrong-password messages
  const acct2 = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      fetch: async url => url.includes("signup")
        ? { ok: true, status: 200,
            text: async () => JSON.stringify({ user: { id: "u2", identities: [] } }) }
        : { ok: false, status: 400,
            text: async () => JSON.stringify({ msg: "Invalid login credentials" }) } });
  await assert.rejects(acct2.register("a@b.c", "secret1"), /已经注册/);
  await assert.rejects(acct2.login("a@b.c", "wrong"), /邮箱或密码不对/);
}
// iOS/readability guards in CSS + import accept
const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
assert.ok(css.includes("safe-area-inset-top") && css.includes("100dvh"), "safe-area + dvh");
assert.ok(/input\[type=text\][\s\S]*?font-size:16px/.test(css), "inputs 16px, no iOS zoom");
assert.ok(css.includes("prefers-color-scheme:dark") && css.includes(".hero"), "dark mode + hero");
assert.ok(app.includes('accept=".json,.txt,application/json,text/plain"'), "iOS file picker accepts .json");
assert.ok(!app.includes("handleAuthCallback") && app.includes("onvoiceschanged"),
  "no-login: auth callback not triggered, async voices wired");
assert.ok(app.includes("ielts7-update-dismissed"), "update banner dismiss sticks");

console.log("smoke ok: content, scheduling, caps, grading, masking, update detection, SW shell, privacy/sync/profile");
// --- update-button regressions (1.1.3) ---
assert.ok(app.includes("L.compareVersion(remote.appVersion, SHELL_VERSION)"), "update check compares remote to embedded shell version");
assert.ok(app.includes('lsSet(LS_VER, JSON.stringify(version))'), "version marker tracks loaded version");
assert.ok(app.includes('btn.textContent = "更新中…"'), "update button shows progress + guards double tap");
assert.ok(app.includes('location.replace(location.pathname + "?v="'), "cache-busting reload after update");
console.log("update-button regressions ok");
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(css.includes("[hidden]{display:none!important}"),
    "hidden wins over banner flex (banner can actually hide)");
}
console.log("hidden-banner regression ok");

// --- human-friendly + update-banner root fix (1.1.5) ---
{
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.ok(index.includes("<style>[hidden]{display:none!important}</style>"),
    "index inlines hidden rule, immune to stale cached CSS");
  for (const f of ["assets/app.css", "assets/logic.js", "assets/sync.js",
                   "assets/config.js", "assets/account.js", "assets/app.js"]) {
    assert.ok(index.includes(f + "?v=" + version.appVersion),
      "index versions " + f + " to bypass old SW cache");
    assert.ok(sw.includes(f + "?v=" + version.appVersion),
      "SW shell caches versioned " + f + " for offline");
  }
  assert.ok(index.includes('getElementById("update-btn")'),
    "inline fallback binds update button even if app.js stale");
  assert.ok(app.includes("bindUpdateFallback()"),
    "checkUpdate binds fallback handlers in every state");
  assert.ok(app.includes("STEP_GUIDE") && app.includes("还剩"),
    "each step explains itself + remaining steps");
  assert.ok(!app.includes("少学一点") && !app.includes("多学一点") &&
            !app.includes('data-act="tier"') && !app.includes("STEP_MINUTES"),
    "no pace/minutes choice anywhere (1.2.23)");
  assert.ok(app.includes("大概一到两个小时，可以拆开学，累了关掉下次接着学"),
    "one small line under the start button");
  assert.ok(!app.includes("量档") && !app.includes("行级权限（RLS）"),
    "no jargon in UI copy");
  assert.ok(app.includes("ENTER_ACT"), "phone keyboard return submits answers");
}
console.log("human-friendly 1.1.5 regressions ok");
assert.ok(app.includes("s.feedback = { ok, answer: cur.answer, prompt: cur.prompt, given:"),
  "review feedback snapshots this question answer");
assert.ok(app.includes("never the next item"), "review feedback cannot show next answer");
console.log("review-feedback regression ok");

// --- Claude 美化方案 (1.2.0) ---
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(css.includes("--bg:#F5F6FA"), "cool grey-white ground (indigo palette 2026-12-21)");
  assert.ok(css.includes("--accent:#4F46E5") && css.includes("--accent-soft:#ECEBFF"),
    "indigo + soft indigo");
  assert.ok(css.includes("--orange:#5B54E8") && css.includes("--orange-soft:#ECEBFF"),
    "indigo main-action + soft indigo");
  assert.ok(/button\.primary\{[^}]*background:var\(--orange\)/.test(css),
    "primary button uses main-action colour");
  assert.ok(css.includes("box-shadow:0 4px 0 var(--orange-deep)") &&
            css.includes("translateY(4px)"), "Duolingo-style 3D press");
  assert.ok(css.includes("--good:#2FB36D") && css.includes("--bad:#F26B5B") &&
            css.includes("--gold:#8B7FF0"), "good/coral/violet palette (gold banned with orange theme)");
  assert.ok(!app.includes('class="ring"') && !app.includes("ringDeg"),
    "no ring on home (1.2.23 declutter)");
  assert.ok(app.includes('class="timeline"') && app.includes("tl-item"),
    "nine-step vertical timeline");
  assert.ok(css.includes(".tl-item.now .tl-dot") && css.includes("@keyframes breathe"),
    "current timeline node breathes");
  assert.ok(app.includes("greetingWord()") && app.includes("home-greeting"),
    "one greeting line on home");
  assert.ok(app.includes("rec-summary-v3") && app.includes("连续天"), "streak summary on records");
  assert.ok(app.includes("STEP_ICONS") && css.includes(".step-badge"),
    "per-step badge");
  assert.ok(css.includes("prefers-reduced-motion:reduce") &&
            css.includes("animation:none!important"), "reduced motion kills animation");
  assert.ok(css.includes("cubic-bezier(.2,.8,.2,1)"), "shared easing curve");
  assert.ok(css.includes("@keyframes pop") && css.includes("@keyframes shake"),
    "right-answer pop + wrong-answer shake");
  assert.ok(app.includes("PRAISE") && app.includes("praiseFor("),
    "rotating completion praise");
}
console.log("claude-beautify 1.2.0 regressions ok");

// --- import/backup validation regressions (1.2.1) ---
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false,
    profile: Sync.defaultProfile(), _meta: { updatedAt: null } };
  // Wrong files are refused (null), so current progress is never wiped.
  for (const bad of [{}, { hello: 1 }, { state: 123 }, { state: "x" }, [], 42, null,
                     { state: { notes: {} } }]) {
    assert.equal(Sync.parseBackup(bad, defaults), null,
      "non-backup rejected: " + JSON.stringify(bad));
  }
  // A real export round-trips; mistyped fields fall back instead of bricking.
  const good = Sync.parseBackup({ exportedAt: "2026-12-18T00:00:00Z", state: {
    tier: "30", voice: "en-US", started: true,
    lessonsProgress: { 1: { doneSteps: ["review", 7] }, bad: "x" },
    notes: { 1: { hardWords: ["hello", 3], pattern: "I am…", cause: 9 } },
    activityDates: ["2026-12-17", 5], stats: { quizAttempts: 10, quizCorrect: -2 },
    wrong: [{ id: "w1", prompt: "p", answer: "hello" }, { term: "junk" }, "junk"],
    profile: { visibility: "public" } } }, defaults);
  assert.equal(good.tier, "60", "old tier migrates to fixed normal, progress kept"); assert.equal(good.voice, "en-US");
  assert.deepEqual(good.lessonsProgress, { 1: { doneSteps: ["review"] } });
  assert.deepEqual(good.notes, { 1: { hardWords: ["hello"], pattern: "I am…", cause: "" } });
  assert.deepEqual(good.activityDates, ["2026-12-17"]);
  assert.equal(good.stats.quizAttempts, 10); assert.equal(good.stats.quizCorrect, 0);
  assert.equal(good.wrong.length, 1, "malformed wrong entries dropped");
  assert.equal(good.wrong[0].answer, "hello");
  assert.equal(good.profile.visibility, "public");
  // Corrupted local/cloud state sanitizes to renderable shapes.
  const healed = Sync.sanitizeState(
    { notes: null, activityDates: "x", lessonsProgress: [], stats: "y" }, defaults);
  assert.deepEqual(healed.notes, {}); assert.deepEqual(healed.activityDates, []);
  assert.deepEqual(healed.lessonsProgress, {}); assert.equal(healed.stats.quizAttempts, 0);
  assert.equal(Sync.sanitizeState("junk", defaults), null);
  assert.ok(app.includes("Sync.parseBackup(data, freshState())"),
    "import validates before replacing state");
  assert.ok(!app.includes("Object.assign(freshState(), data"),
    "import no longer merges untrusted file over fresh state");
}
console.log("import-validation 1.2.1 regressions ok");

// --- Claude second-round polish (1.2.1) ---
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  // home declutter (1.2.23): greeting + title + one button only
  const homeFn2 = app.slice(app.indexOf("function renderHome()"),
    app.indexOf("function renderCourses()"));
  for (const banned of ["hero-stats", "chip", "lesson.goal", "连续学了"])
    assert.ok(!homeFn2.includes(banned), "home has no " + banned);
  assert.ok(homeFn2.includes("home-title") && homeFn2.includes("home-footnote"),
    "home is title + button + one small line");
  assert.ok(app.includes("第 ${lesson.day} 课") && !app.includes("还没到\""), "第X天 + no 还没到");
  assert.ok(!app.includes("STEP_MINUTES") && app.includes("step-done-check") && app.includes("继续"), "timeline shows state, no minutes");
  assert.ok(lessons.lessons[0].title.includes("打招呼的话"), "plain lesson title");
  assert.ok(lessons.lessons[0].goal.includes("今天学会：打招呼"), "plain lesson goal");
  // contrast + button colour rule
  assert.ok(css.includes("--muted:#667085"), "aux text contrast colour");
  assert.ok(/button\.primary\{[^}]*color:#FFFFFF;\s*font-weight:700/.test(css),
    "primary button white 700 text");
  assert.ok(css.includes("button.btn-teal{background:var(--accent)"), "indigo next/submit buttons");
  assert.ok(app.includes('vocab-next" data-act="review-submit"'), "review submit is solid indigo (pass 54)");
  assert.ok(app.includes('class="big-start primary" data-act="start"'), "home start stays primary");
  assert.ok(css.includes(".tl-name{font-size:17px;font-weight:600"), "step name 17/600");
  // focus mode + single progress + guide dismiss
  assert.ok(css.includes("body.flow-focus .top-actions{display:none}"), "flow hides top entries");
  assert.ok(app.includes('classList.toggle("flow-focus"'), "focus mode toggled in render");
  assert.ok(css.includes(".progress{flex:1;height:12px;background:#ECEBFF"), "12px soft progress bar");
  assert.ok(app.includes("progress-count") && css.includes(".step-dots") && app.includes("home-hero"), "flow one progress + home glass hero step dots (boss overhaul 2026-12-21)");
  assert.ok(css.includes(".question{font-size:24px;font-weight:700;line-height:1.4"), "question 24/700/1.4");
  assert.ok(css.includes(".flow-card{padding:28px}"), "flow card padding 28");
  assert.ok(app.includes('class="guide-line"') && !app.includes("guide-dismiss"),
    "one small guide line, no dismiss chrome");
  assert.ok(css.includes("bottom:calc(env(safe-area-inset-bottom) + 10px)"), "sticky safe-area CTA/sheet");
  // feedback sheet
  assert.ok(css.includes(".feedback-sheet.bad{background:#FFF1EC}"), "wrong sheet bg");
  assert.ok(css.includes(".feedback-sheet.good{background:#E8F8EF}"), "right sheet bg");
  assert.ok(css.includes(".feedback-sheet.bad .fb-title{color:#B4432F}"), "wrong title colour");
  assert.ok(css.includes(".feedback-sheet.good .fb-title{color:#1E8E52}"), "right title colour");
  assert.ok(css.includes(".fb-answer{font-size:32px;font-weight:700"), "big answer 32/700");
  assert.ok(css.includes("color:#4338CA") && css.includes(".fb-speak{flex:none;width:48px;height:48px"),
    "answer indigo + 48px speaker");
  assert.ok(app.includes("你写的：") && app.includes("这个词稍后再练一次，不用担心"),
    "given shown + gentle wording");
  assert.ok(!app.includes("明天还会再测你") && !app.includes("明天起会再测你"),
    "no threatening retest wording");
  assert.ok(css.includes("animation:sheet-in .22s"), "sheet slides in 220ms");
  assert.ok(css.includes("border-radius:24px 24px 0 0"), "sheet top radius 24, bottom 0");
  // svg icons
  assert.ok(app.includes("STEP_ICONS") && app.includes('stroke-width="2"'), "inline svg line icons");
  assert.ok(!app.includes("STEP_META") && !app.includes("🎮"), "no emoji step icons");
  assert.ok(css.includes(".tl-dot{flex:none;width:44px;height:44px"), "44px icon circles");
  assert.ok(css.includes("background:#ECEBFF;border:2px solid #ECEBFF;color:#4338CA"),
    "icon circle soft indigo");
  assert.ok(css.includes(".tl-item.now .tl-dot{background:#ECEBFF") &&
            css.includes("color:#4338CA"), "current icon indigo");
  assert.ok(css.includes(".tl-item.done .tl-dot{background:#7C6CF0"), "done icon solid violet");
  assert.ok(css.includes("min-height:60px") && css.includes("width:2px"), "timeline row 60, line 2px");
  // ground + footer version moved
  assert.ok(css.includes("html,body{margin:0;padding:0;background:#F5F6FA;min-height:100vh;min-height:100dvh}"),
    "cool ground everywhere");
  assert.ok(!index.includes("version-line"), "no footer version on home");
  assert.ok(app.includes('class="mine-brand-mark">起</span>') &&
    app.includes("起步说 · 版本 "), "brand footer version on mine page (pass 108)");
}
console.log("claude-polish 1.2.1 regressions ok");

// --- full bug audit regressions (1.2.1) ---
{
  assert.ok(app.includes("s.queue = queue.map(it => ({ kind: it.kind, id: it.id, data: it.data }))"),
    "review queue carries data so second round is not skipped");
  assert.ok(app.includes("s.again.push({ kind: cur.kind, id: cur.id, data: it.data })"),
    "wrong items reappear same round with data");
  assert.ok(!app.includes('case "tier"'), "no pace switch handler");
  assert.ok(app.includes("(s.tries >= 2 && L.skeletonSentenceOk(v, p.skeleton))"),
    "pattern empty answer cannot pass");
  assert.ok(app.includes("nowMs - s.readAt > 12 * 3600 * 1000"),
    "reading timer resets after overnight leave");
  assert.ok(app.includes("built.length < need"), "incomplete spelling submit ignored with hint");
  assert.ok(app.includes("function stopBedtime()") && app.includes('next.name !== "bedtime") stopBedtime()'),
    "bedtime stops when leaving page");
  assert.ok(app.includes('if ("speechSynthesis" in window) speechSynthesis.cancel()'),
    "bedtime stop guards missing speechSynthesis");
  assert.ok(app.includes("(!ok && !wasNoSound))) {"), "no-sound banner surfaces immediately");
  assert.ok(app.includes('e.name !== "AbortError") downloadBackup()'),
    "export share failure falls back to download");
  assert.ok(app.includes("words.length >= 4 ? words : lesson.vocab"),
    "tiny relearn list borrows distractors");
  assert.ok(!app.includes('style="width:${(phase + 1) / 7 * 100}%"') &&
            !app.includes('style="width:${(s.phase + 1) / 4 * 100}%"'),
    "no duplicate inner progress bars");
  assert.ok(app.includes('view = { name: "courses" }'),
    "unknown resource id does not crash");
  assert.ok(app.includes('active: "还没记住"'), "weak status in plain words");
  assert.ok(app.includes("while (s.draft.hardWords.length < 3)"), "notes draft guard");
}
console.log("bug-audit 1.2.1 regressions ok");

// --- Claude pre-launch checklist (1.2.2) ---
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(version.contentVersion, /^\d{4}\.\d{2}\.\d{2}-\d+$/);
  assert.ok(index.includes("?v=" + version.appVersion) &&
            sw.includes("?v=" + version.appVersion), "version strings synced");
  // 1 question split
  assert.ok(app.includes("function reviewQuestionHtml"), "review prompt split helper");
  assert.ok(css.includes(".q-label{font-size:13px;font-weight:600;color:#667085;"), "q label 13/600");
  assert.ok(css.includes(".q-main{font-size:32px;font-weight:700"), "q main 32/700");
  assert.ok(css.includes(".q-note{font-size:15px;color:#667085"), "q note 15");
  // 2 sheet pinned bottom
  assert.ok(css.includes(".feedback-sheet{position:fixed;left:0;right:0;bottom:0"), "sheet fixed bottom");
  assert.ok(css.includes("max-width:640px;margin:0 auto;text-align:left"), "sheet 640 centred left");
  assert.ok(css.includes("padding:24px 24px calc(env(safe-area-inset-bottom) + 20px)"), "sheet safe-area padding");
  assert.ok(css.includes("box-shadow:0 -8px 32px"), "sheet upward shadow");
  assert.ok(css.includes(".flow-card.has-sheet{padding-bottom:380px}"), "page padding avoids sheet cover");
  assert.ok(css.includes(".feedback-sheet .big-start{min-height:56px}"), "sheet button 56");
  assert.ok(app.includes('inner.includes("feedback-sheet") ? " has-sheet"'), "has-sheet toggled");
  // 3 title grading + contrast line, wording order
  assert.ok(app.includes("function editDistance") && app.includes("editDistance(fb.given, fb.answer) <= 2"),
    "edit distance <=2 is near miss");
  assert.ok(app.includes('"这两个容易混"') && app.includes("function givenMeaning"),
    "different word title + real gloss lookup");
  assert.ok(app.includes("（${esc(contrast)}）") && !app.includes("＝${esc(contrast)}"),
    "given line deduped: word once + gloss");
  assert.ok(app.indexOf("先点喇叭，听一遍") < app.indexOf("这个词稍后再练一次"),
    "speaker first, practise later");
  // 4 svg icons
  assert.ok(app.includes("function speakerIcon") && app.includes('stroke="currentColor"'), "volume-2 svg");
  assert.ok(css.includes(".fb-speak{background:#FFFFFF;border:1.5px solid #D9D6FF"), "speaker white/indigo border");
  assert.ok(css.includes(".fb-speak:active{transform:scale(.94)}"), "speaker press scale");
  assert.ok(!app.includes("bulbIcon"), "guide bulb removed, plain small line");
  assert.ok(app.includes("m9.5 14.5 2.5-6 2.5 6"), "vocab book-a icon");
  assert.ok(app.includes("M21 15a2 2 0 0 1-2 2H7l-4 4V5"), "pattern message-square icon");
  // 5 progress semantics
  assert.ok(app.includes("本步 ${Math.min(s.idx + 1, total)}/${total}"), "review 本步 x/y");
  assert.ok(!app.includes("step-count") && !app.includes("后面还有 ${8"),
    "flow keeps one top progress only");
  assert.ok(css.includes(".rest-btn{min-height:44px"), "rest tap target 44");
  // 6 home details
  assert.ok(!app.includes('home-kicker">今天这一课') && app.includes("home-title"), "home title without duplicate kicker");
  assert.ok(css.includes(".home-title{font-size:32px"), "home title big and alone");
  // 7 rest point
  assert.ok(app.includes('key === "vocab" || key === "reading"'), "rest after step3/6");
  assert.ok(app.includes("function renderRestPoint") && app.includes('data-act="rest-continue"'),
    "rest screen continue/rest");
  assert.ok(!app.includes("confetti") && !app.includes("rest-ring"),
    "rest point is one message + buttons");
  // 8 empty review pool: message + completable next step, never a dead end
  assert.ok(app.includes("今天没有要复习的，直接学新内容。"), "empty review message");
  assert.ok(/今天没有要复习的[\s\S]{0,300}true\)/.test(app),
    "empty review step completable");
}
console.log("claude-prelaunch 1.2.2 regressions ok");

// --- Claude final five (1.2.3) ---
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(app.includes("先点喇叭，听一遍") && !app.includes("喇叭\\"),
    "speaker copy comma, no stray backslash");
  assert.ok(app.includes("const CONFUSABLE_GROUPS") && app.includes("function confusablePair"),
    "hand-picked confusable groups");
  assert.ok(app.includes('"good morning", "good afternoon", "good evening", "good night"'),
    "greeting group confusable");
  assert.ok(app.includes('return editDistance(fb.given, fb.answer) <= 2 ? "差一点点" : "正确答案是"'),
    "non-confusable wrong word title is 正确答案是");
  assert.ok(css.includes(".feedback-sheet{left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom) + 12px)"),
    "sheet inset 12 + safe-area bottom");
  assert.ok(css.includes("border-radius:20px;padding:24px;max-width:640px"),
    "sheet radius 20 all corners");
  assert.ok(css.includes(".flow-card>.term+.phonetic{margin-top:6px"),
    "term to phonetic exactly 6px");
  assert.ok(css.includes(".flow-card>.q-main+.q-note{margin-top:6px"),
    "question word to gloss exactly 6px");
  assert.ok(app.includes("s.feedback = { ok, given: given == null ? \"\" : given }"),
    "game feedback stores given for title/given line");
}
console.log("claude-final-five 1.2.3 regressions ok");

// --- carry-vocab queue (1.2.4) ---
{
  // Carry learned in a short lesson must clear, not repeat forever.
  assert.deepEqual(L.planVocab(["a","b"], ["x","y"], 12),
    { words: ["x","y","a","b"], carry: [] }, "empty carry stored, no stale repeat");
  // Backlog cap applies to carry+new together; excess stays queued, none lost.
  assert.deepEqual(L.planVocab(["a","b","c"], ["x","y","z","w","v"], 4),
    { words: ["x","y","z","w"], carry: ["v","a","b","c"] }, "cap includes carry, rest queued");
  // Duplicates (carry also in this lesson) taught once.
  assert.deepEqual(L.planVocab(["a","b"], ["a","a"], 5),
    { words: ["a","b"], carry: [] }, "carry deduped against lesson");
  // Floor of 4 never exceeds a tiny lesson's vocab.
  assert.equal(L.vocabCountFor({ vocab: [1,2], vocabTierCounts: { "60": 2 } }, 50), 2,
    "backlog floor capped by lesson size");
  assert.ok(app.includes("S.carryVocab = carry; S.carryVocabDays = carryDays; save();"), "carry queue always saved");
  assert.ok(!app.includes("if (rest.length) { S.carryVocab = rest;"), "stale-carry branch gone");
}
console.log("carry-vocab 1.2.4 regressions ok");

// --- app structure: welcome + tabs + back + bug deep-check (1.2.4) ---
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const syncJs = fs.readFileSync(path.join(root, "assets/sync.js"), "utf8");
  const accountJs = fs.readFileSync(path.join(root, "assets/account.js"), "utf8");
  assert.ok(app.includes("function shouldWelcome()") && app.includes("return false;"),
    "no-login: no welcome gate, straight into learning");
  assert.ok(!app.includes('data-act="welcome-login"') && !app.includes("先看看，游客模式") &&
    !app.includes("登录 / 注册") && !app.includes("发送验证码"),
    "no login/register/code interface left");
  assert.ok(app.includes('["account", "friends", "friend-profile"].includes(next.name)'),
    "deleted account/friends routes redirect to mine");
  assert.ok(app.includes('view.name === "gallery" || view.name === "photo") {') &&
    app.includes("Unknown view name (stale snapshot"),
    "deleted gallery/unknown stale views normalize to home, tab bar intact");
  for (const t of ["home", "courses", "records", "mine"])
    assert.ok(index.includes(`data-nav="${t}"`), "tab " + t);
  assert.ok(index.includes('id="tabbar"') && css.includes(".tabbar{position:fixed"),
    "fixed bottom tab bar");
  assert.ok(index.includes('class="tab-lens"') &&
            css.includes("saturate(2.4) blur(10px)") &&
            css.includes(".tabbar button.on{background:transparent") &&
            app.includes("initTabLens"),
    "clear glass tab bar with sliding lens, no solid selected block");
  // boss 13:33: drag-to-switch on the tab bar, not click-only —
  // pointer capture, drag threshold, momentum snap, click kept,
  // touch-action none so the page never scrolls mid-drag.
  assert.ok(app.includes("setPointerCapture") &&
            app.includes("pointermove") &&
            app.includes("suppressClick") &&
            app.includes("Momentum projection") &&
            css.includes(".tabbar{touch-action:none") &&
            css.includes("--tab-tint"),
    "tab bar drag gesture with spring lens + proximity tint");
  assert.ok(css.includes("pass 110") && app.includes("getCoalescedEvents") &&
            app.includes("--lens-glow") && app.includes("1:1 follow") &&
            css.includes(".tabbar.tinting button,.tabbar.tinting button .tab-icon"),
    "pass 110 liquid tab bar: 1:1 drag, flowing highlight, no transition fight");
  assert.ok(app.includes("Already settled on this tab: do not kick"),
    "lens settle must not re-kick via MutationObserver (page freeze)");
  assert.ok(app.includes("Pressed and settled: stop the loop") &&
            app.includes("btn.setPointerCapture") &&
            app.includes("lostpointercapture"),
    "lens loop stops when settled; capture on button; lost capture cancels");
  const homeFn = app.slice(app.indexOf("function renderHome()"),
    app.indexOf("function renderCourses()"));
  for (const banned of ["accountStatusCard", "第一次用", "从文件导入"])
    assert.ok(!homeFn.includes(banned), "home has no " + banned);
  assert.ok(homeFn.includes("home-hero") && homeFn.includes("睡前听一听") && homeFn.includes("明日预览"),
    "home glass hero + bedtime tile + tomorrow preview (boss overhaul 2026-12-21)");
  // boss 11:20 self-check: no stats capsules / task list on home, and no
  // emoji as interface icons anywhere in app.js (line SVG only; the two
  // pictographs left are inside comments, not rendered).
  for (const banned of ["home-capsules", "glass-capsule", "streakDays()", "今天复习", "没有到期复习", "今天的安排"])
    assert.ok(!homeFn.includes(banned), "home decluttered: no " + banned);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}]/u.test(
    app.replace(/\/\*[\s\S]*?\*\//g, "")), "no emoji UI icons in app.js");
  assert.ok(app.includes("function renderCourses()") &&
            app.includes('uiIcon("book")') && app.includes("${CONTENT.resources.length} 份") &&
            app.includes("资料全在应用内"),
    "courses: step list + bedtime + folded resources (pass 100 grouped card)");
  const coursesFn = app.slice(app.indexOf("function renderCourses()"),
    app.indexOf("function startFlow()"));
  assert.ok(coursesFn.includes('<details class="fold courses-more-fold">') &&
            !coursesFn.includes("page-sub") && !coursesFn.includes("lesson.goal"),
    "resources folded, no sub/goal pile-up");
  assert.ok(app.includes("function renderMine()") && app.includes("数据与隐私") && app.includes("本机学习者"),
    "mine owns local profile/privacy entries, no account");
  assert.ok(app.includes("function goBack()") && app.includes("navStack"),
    "in-app back stack");
  assert.ok(app.includes('addEventListener("popstate"'), "browser/phone back gesture");
  assert.ok(app.includes("historyDepth++") && app.includes("writeHistory(false)"),
    "subpages push history, tabs replace");
  assert.ok(app.includes('class="back-btn" data-act="back"') &&
            css.includes(".back-btn{min-height:48px"), "big back tap target");
  /* Account pass 75: back row + large title like privacy/profile. */
  assert.ok(!app.includes('<h1 class="page-title">账号</h1>'), "account page deleted");
  /* Bedtime pass 44: back row + 34pt large title like records. */
  assert.ok(app.includes('backHeader("")') &&
            app.includes('<h1 class="page-title">睡前听力</h1>') &&
            app.includes('<h1 class="page-title">本机资料</h1>') &&
            app.includes('<h1 class="page-title">数据与隐私</h1>'),
    "bedtime/profile back row + large title");
  /* Resource pass 48: back row + kicker + large title + document card. */
  assert.ok(app.includes('class="res-card"') && css.includes(".res-li::before"),
    "resource detail document skeleton");
  /* Notes pass 49: three grouped form cards, borderless rows. */
  assert.ok(app.includes('class="notes-card"') &&
            css.includes(".notes-row:focus-within"),
    "notes step grouped form skeleton");
  /* Flow pass 50: nine segments + done/rest completion skeleton. */
  assert.ok(app.includes('class="flow-seg"') && app.includes('class="done-page done-v3"') &&
            !app.includes('card celebrate'),
    "flow segments + done page, no old celebrate card");
  assert.ok(css.includes("body.flow-focus .topbar"), "flow focus hides chrome");
  /* Vocab pass 51: white word card + seven micro-segments, no naked term. */
  assert.ok(app.includes('class="vocab-card"') && app.includes('class="vocab-segs"') &&
            css.includes(".vocab-term{font-size:40px"),
    "vocab step word-card skeleton");
  /* Pattern+listening pass 52: grouped rows + flat segments, no seg boxes. */
  assert.ok(app.includes('class="step-pattern"') && app.includes('class="step-num"') &&
            css.includes(".step-line-en{font-size:20px"),
    "pattern/listening step skeleton");
  /* Reading+quiz+game pass 53: grouped rows/options, solid feedback primary. */
  assert.ok(css.includes("pass 55") && css.includes(".topbar{width:100%"), "pass 55 chrome teardown");
  assert.ok(css.includes("pass 56") && css.includes(".group-title .ui-icon"), "pass 56 records/mine + chrome");
  assert.ok(css.includes("pass 60") && css.includes("width:calc((100% - 12px)/4 - 16px)"), "pass 60 chrome/state weight");
  assert.ok(css.includes("pass 62") && css.includes("flex-direction:column-reverse") && app.includes("btn.offsetWidth - 16") && app.includes("dragging ? 1.0"), "pass 62 records teardown + lens tracking");
  assert.ok(css.includes("pass 63") && !app.includes("acct-footnote") && !app.includes("注册一个账号，进度就能存到云端") && !app.includes("home-hero-meta") && app.includes("catalog-day"), "pass 63 account teardown + repeat sweep");
  assert.ok(css.includes("pass 64") && css.includes("max-height:760px"), "pass 64 nav handoff + home first screen");
  assert.ok(css.includes("pass 78") && css.includes(".tl-item+.tl-item .tl-dot{margin-left:0}") && css.includes(".home-hero .big-start.primary") && css.includes("background:#007AFF;background-image:none"), "pass 78 tile inset + system blue primary");
  assert.ok(css.includes("pass 77") && css.includes("--accent:#007AFF") && css.includes("--bg:#F2F2F7") && css.includes(".progress-ring") && css.includes(".tl-dot.c0{background:#007AFF}") && css.includes("blur(20px) saturate(180%)"), "pass 77 whole-app teardown system blue");
  assert.ok(css.includes("pass 76") && css.includes(".card.flow-card{background:transparent") && css.includes(".feedback-sheet::before"), "pass 76 flow shell second skeleton");
  assert.ok(css.includes("pass 75") && !app.includes("acct-identity") && !app.includes("acct-primary") && !app.includes('data-act="auth-logout"'), "pass 75 account second skeleton");
  assert.ok(css.includes("pass 74") && app.includes("home-kicker") && app.includes("hero-next") && !app.includes("home-stats") && !app.includes("day-pill") && app.includes("今晚和明天"), "pass 74 home second skeleton");
  assert.ok(css.includes("pass 59") && app.includes("course-all") && !app.includes("mine-privacy-pill"), "pass 59 duplicate teardown");
  assert.ok(css.includes("pass 57") && app.includes("courses-v5") && !app.includes("▶ 继续学习"), "pass 57 courses teardown + unified segments");
  assert.ok(css.includes("pass 54") && app.includes("step-symbol-card") && app.includes("复习 ${s.idx + 1}/${total} 项"), "pass 54 review+phoneme teardown");
  assert.ok(app.includes('class="step-read-en"') && app.includes('class="step-question"') &&
            app.includes('class="vocab-group step-modes"') &&
            css.includes(".feedback-sheet button.big-start"),
    "reading/quiz/game step skeleton");
  assert.ok(app.includes("if (s.feedback) return; /* double-tap"), "review double-tap guard");
  assert.ok(app.includes("s.emptyWarn = true"), "empty answer not graded wrong");
  assert.ok(app.includes("s.feedback = null; s.opts = null; s.optsFor = null;"),
    "game reshuffle clears stale options");
  assert.ok(app.includes("recallDeadlineState(s.deadline"), "recall deadline resets on re-enter");
  assert.ok(app.includes("returnResume"), "inserted review preserves breakpoint");
  assert.ok(app.includes("authBusy"), "auth double-submit guard");
  assert.ok(app.includes("PRESERVE_INPUTS"), "re-render keeps typed input");
  assert.ok(!app.includes('reason: "imported"'), "no-login import is local only, no cloud conflict");
  assert.ok(app.includes("meta.userId"), "sync bookkeeping bound to account");
  assert.ok(syncJs.includes("malformed breakpoint"), "corrupt resume sanitized");
  assert.ok(accountJs.includes("claims.sub"), "auth callback JWT user fallback");
}
console.log("app-structure 1.2.4 regressions ok");

// --- scroll position: open at top, back restores (1.2.5) ---
{
  assert.ok(app.includes("function rememberScroll()") && app.includes("function restoreScroll(v)"),
    "scroll remember/restore helpers");
  assert.ok(app.includes("scrollPositions[viewScrollKey(view)] = y"),
    "scroll saved per view");
  const navFn = app.slice(app.indexOf("function navigate(next, opts)"),
    app.indexOf("function goBack()"));
  assert.ok(navFn.includes("rememberScroll();") && navFn.includes("scrollPageTo(0);"),
    "navigate saves outgoing scroll, opens new page at top");
  const backFn = app.slice(app.indexOf("function goBack()"),
    app.indexOf("function backHeader("));
  assert.ok(backFn.includes("restoreScroll(view);"),
    "goBack restores previous page scroll");
  assert.ok(app.includes('history.scrollRestoration = "manual"'),
    "browser does not fight manual scroll restore");
  assert.ok(app.includes("renderCourses(); scrollPageTo(0);"),
    "unknown resource fallback opens courses at top");
}
console.log("scroll-position 1.2.5 regressions ok");

// --- speech/recording races (1.2.6) ---
{
  assert.ok(app.includes("let speakSeq = 0") && app.includes("seq === speakSeq"),
    "only the latest utterance reports success/failure (no false no-sound)");
  assert.ok(app.includes("if (seq === speakSeq) queueAll()"),
    "superseded delayed utterances never speak out of turn");
  const stopFn = app.slice(app.indexOf("function stopBedtime()"),
    app.indexOf("function bind()"));
  assert.ok(stopFn.includes("speakSeq++"),
    "stopping bedtime invalidates the cancelled utterance");
  assert.ok(app.includes("function stopRecording()") && app.includes("recStarting"),
    "recording stop helper + double-tap mic guard");
  for (const fn of ["function navigate(next, opts)", "function goBack()",
                    "function completeStep()"]) {
    const body = app.slice(app.indexOf(fn), app.indexOf(fn) + 520);
    assert.ok(body.includes("stopRecording()"), fn + " stops the mic");
  }
  assert.ok(app.includes('addEventListener("popstate"') &&
            app.includes("stopRecording();\n      const st"),
    "browser back gesture stops the mic");
  assert.ok(app.includes("function recordUi(key)") &&
            (app.match(/recordUi\(/g) || []).length >= 3,
    "record button/playback re-derived from state on every render");
  assert.ok(app.includes("URL.revokeObjectURL(recUrl)"),
    "previous recording blob URL revoked");
  assert.ok(app.includes('typeof MediaRecorder === "undefined"'),
    "unsupported recording falls back to the friendly alert");
}
console.log("speech-recording 1.2.6 regressions ok");

// --- auth session refresh races (1.2.7) ---
{
  const expired = () => JSON.stringify({ access_token: "old", refresh_token: "ref1",
    expires_at: Math.floor(Date.now() / 1000) - 10,
    user: { id: "u1", email: "a@b.c" } });
  const mk = (store, fetch) => Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) }, fetch });
  // Transient network failure during refresh must NOT log the user out.
  let store = new Map([["ielts7-session-v1", expired()]]);
  let acct = mk(store, async () => { throw new Error("offline"); });
  await assert.rejects(acct.pullState(), /网络连接失败/,
    "offline refresh reports network, not expired login");
  assert.ok(store.get("ielts7-session-v1") && acct.currentUser(),
    "offline refresh keeps the stored session for the next try");
  // Concurrent callers share ONE refresh (rotating tokens invalidate reuse).
  store = new Map([["ielts7-session-v1", expired()]]);
  let rcalls = 0;
  acct = mk(store, async url => {
    if (url.includes("grant_type=refresh_token")) {
      rcalls++; await new Promise(r => setTimeout(r, 20));
      if (rcalls > 1) return { ok: false, status: 400, text: async () =>
        JSON.stringify({ error_code: "refresh_token_already_used" }) };
      return { ok: true, status: 200, text: async () => JSON.stringify(
        { access_token: "new", refresh_token: "ref2", expires_in: 3600,
          user: { id: "u1", email: "a@b.c" } }) };
    }
    return { ok: true, status: 200, text: async () => "[]" };
  });
  const rs = await Promise.allSettled(
    [acct.pullState(), acct.pullProfile(), acct.changePassword("secret2")]);
  assert.equal(rcalls, 1, "concurrent refresh deduped to one request");
  assert.ok(rs.every(r => r.status === "fulfilled"),
    "all concurrent callers survive the shared refresh");
  assert.ok(store.get("ielts7-session-v1"), "session kept after shared refresh");
  // Definitive rejection of the refresh token still clears the session.
  store = new Map([["ielts7-session-v1", expired()]]);
  acct = mk(store, async () => ({ ok: false, status: 400, text: async () =>
    JSON.stringify({ error_code: "refresh_token_not_found" }) }));
  await assert.rejects(acct.pullState(), /登录已过期/);
  assert.ok(!store.get("ielts7-session-v1"), "rejected refresh token clears session");
  // Mail-link callback: server-rejected token is not stored as a fake login,
  // and a malformed "%" in the hash does not throw URIError.
  store = new Map();
  acct = mk(store, async () => ({ ok: false, status: 401, text: async () =>
    JSON.stringify({ msg: "invalid JWT" }) }));
  await assert.rejects(
    acct.handleAuthCallback("#access_token=bad&refresh_token=r&type=recovery"),
    /过期/, "rejected mail-link token reported as expired");
  assert.ok(!store.get("ielts7-session-v1"), "rejected mail-link token not stored");
  assert.equal(acct.parseAuthHash("#error_description=100%expired").error_description,
    "100%expired", "malformed hash percent does not throw");
}
console.log("auth-refresh 1.2.7 regressions ok");

// --- sync conflict / device-clock skew (1.2.8) ---
{
  const T = h => `2026-12-18T${h}:00:00.000Z`;
  // First sync, both sides have (different) progress: ask, whichever
  // timestamp is larger — guest progress used to be silently overwritten
  // whenever the cloud copy happened to be newer.
  assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("12"),
    localUpdatedAt: T("10"), localHasProgress: true }).action, "conflict",
    "first sync both-progress (cloud newer) asks user");
  assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("10"),
    localUpdatedAt: T("12"), localHasProgress: true }).action, "conflict",
    "first sync both-progress (local newer) asks user");
  assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("12"),
    localUpdatedAt: T("10"), localHasProgress: true,
    sameState: true }).action, "none", "identical progress is not a conflict");
  // Slow device clock: fresh local edit stamped before the baseline must
  // upload, not be overwritten by the unchanged cloud copy.
  assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("12"),
    lastSyncedCloudUpdatedAt: T("12"), localUpdatedAt: T("11"),
    localPending: true, localHasProgress: true }).action, "upload",
    "pending edit with slow clock uploads");
  // Slow-clock upload from another device moved cloud ts backwards: that
  // is still a cloud change, local unchanged must download, not upload over.
  assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("10"),
    lastSyncedCloudUpdatedAt: T("12"), localUpdatedAt: T("12"),
    localHasProgress: true }).action, "download",
    "cloud timestamp moving backwards still counts as cloud change");
  // Both moved since baseline (either direction) -> ask.
  assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("10"),
    lastSyncedCloudUpdatedAt: T("12"), localUpdatedAt: T("11"),
    localPending: true, localHasProgress: true }).action, "conflict",
    "both changed since baseline asks user");
  // Edits during an in-flight sync are kept pending / queued, and a
  // download never lands on top of edits made while it was fetching.
  assert.ok(app.includes("syncQueued") && app.includes("stampAtStart"),
    "in-flight sync edits queued, not dropped");
  assert.ok(app.includes("同步期间本机有新改动，已暂停覆盖"),
    "download pauses instead of overwriting fresh local edits");
  assert.ok(app.includes("localPending: !!meta.pending") &&
            app.includes("sameState:"),
    "app passes pending + identical-state into the merge decision");
}
console.log("sync-conflict 1.2.8 regressions ok");

// --- profile avatar / privacy sync (1.2.10) ---
{
  // A quote-carrying avatar from an imported backup or cloud row used to
  // break out of <img src="...">; SVG payloads were kept too.
  assert.equal(Sync.normalizeProfile({
    avatar: 'data:image/x" onerror="alert(1)' }).avatar, "",
    "avatar attribute-breakout rejected");
  assert.equal(Sync.normalizeProfile({
    avatar: "data:image/svg+xml,<svg onload=alert(1)>" }).avatar, "",
    "svg avatar rejected");
  // Oversized avatar: the profiles table caps avatar_data at 200000 chars,
  // so keeping a bigger one failed every profile push — including a
  // visibility change back to private, which then never reached the cloud.
  assert.equal(Sync.normalizeProfile({
    avatar: "data:image/jpeg;base64," + "A".repeat(200001) }).avatar, "",
    "oversized avatar rejected before it can jam profile sync");
  const okAvatar = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  assert.equal(Sync.normalizeProfile({ avatar: okAvatar }).avatar, okAvatar,
    "app-produced jpeg avatar kept");
  // Rendering escapes the src anyway, unsaved nickname/bio survive an
  // avatar change/remove re-render, and a failed profile push keeps the
  // sync pending (baseline already recorded) instead of inventing a
  // conflict or silently leaving stale visibility in the cloud.
  assert.ok(app.includes('src="${esc(pr.avatar)}"'), "avatar src escaped");
  assert.ok(app.includes("captureProfileInputs"),
    "unsaved profile inputs captured before avatar re-render");
  assert.ok(app.includes("m2.pending = true") &&
            app.indexOf("meta.lastSyncedCloudUpdatedAt") <
            app.indexOf("account.pushProfile"),
    "profile push failure keeps pending, baseline recorded first");
}
console.log("profile-avatar 1.2.10 regressions ok");

// --- nine-step flow audit (1.2.10) ---
{
  // Every ledger entry must be answerable: 12 pronunciation entries have an
  // empty example and used to grade every answer wrong forever; the grammar
  // skeleton used to demand a literal "/" in the sentence.
  for (const e of lessons.ledger) {
    const r = L.reviewAnswerFor(e);
    assert.ok(r.answer, `ledger ${e.id} has a review answer`);
    if (r.skeletonWords) {
      assert.ok(!r.skeletonWords.includes("/"), `ledger ${e.id} skeleton has no slash`);
      assert.ok(L.skeletonOk(r.skeletonWords.join(" ") + " something", r.skeletonWords),
        `ledger ${e.id} skeleton passable`);
    } else {
      assert.ok(L.gradeAnswer(r, r.answer), `ledger ${e.id} answer grades correct`);
      for (const a of r.accept) assert.ok(L.gradeAnswer(r, a), `ledger ${e.id} accept ${a}`);
    }
  }
  assert.deepEqual(L.reviewAnswerFor({ kind: "pronunciation", term: "/iː/ see · sheep", example: "" }),
    { answer: "see", accept: ["sheep"], skeletonWords: null });
  assert.deepEqual(L.reviewAnswerFor({ kind: "grammar", term: "I am ... / You are ... / He-She is ..." }).skeletonWords,
    ["i", "am"]);
  // Wrong-question accept answers survive sanitize (import/cloud) round-trip.
  const cleaned = Sync.sanitizeState({ wrong: [{ id: "w1", prompt: "p", answer: "My name is Xiaoming.",
    accept: ["my name is xiao ming", 42], status: "active" }] }, {});
  assert.deepEqual(cleaned.wrong[0].accept, ["my name is xiao ming"], "accept kept, junk dropped");
  // Flow guards wired in app.js.
  assert.ok(app.includes("if (!s.secondRound) applyReviewResult"),
    "second-round practice does not cancel wrong->tomorrow");
  assert.ok(app.includes("accept: q.accept || []") && app.includes("accept: cur.accept"),
    "quiz accept flows into wrong book and review grading");
  assert.ok(app.includes("only wrong answers create/revive") && app.includes("weak.stage = 0"),
    "game correct answers invent no weak entry; wrong resets stage");
  assert.ok(app.includes("s.queueDate") && app.includes("merge in items that became due"),
    "cross-day review queue merges newly due items");
  assert.ok(app.includes("TAP_LOCKED") && app.includes("lastTap"),
    "double-tap lock on options without feedback sheet");
  assert.ok(app.includes("Browser forward can resurrect"),
    "popstate stale flow snapshot redirected to current step");
  assert.ok(app.includes('"pattern-input"') && app.includes("s.guess"),
    "pattern input preserved; vocab guess shown after reveal");
  assert.ok(app.includes("第 ${esc(d)} 天"), "notes day key escaped");
  assert.ok(app.includes("liveIds") && app.includes("Array.isArray(r.order)"),
    "stale breakpoint refs filtered after content update");
}
console.log("nine-step-flow 1.2.10 regressions ok");

// --- SW / update-banner robustness (1.2.11) ---
{
  // Simulate sw.js with mocked Cache Storage + fetch: HTTP 5xx and slow
  // networks must fall back to the cached lessons instead of killing boot,
  // and cache cleanup must only ever touch our own caches.
  const vm = require("node:vm");
  const swSrc = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  function loadSw({ fetchImpl, cached, cacheNames, instantTimer }) {
    const listeners = {};
    const deleted = [], puts = [];
    const cacheObj = {
      addAll: async () => {}, add: async () => {},
      put: async (k, v) => { puts.push(k); }
    };
    const self = {
      location: { origin: "https://unsent-game.github.io" },
      addEventListener: (t, fn) => { listeners[t] = fn; },
      skipWaiting: () => {}, clients: { claim: async () => {} }
    };
    const ctx = vm.createContext({
      self, console, URL, Response, Promise, Error,
      setTimeout: instantTimer ? (fn) => { fn(); return 0; } : setTimeout,
      clearTimeout,
      fetch: fetchImpl,
      caches: {
        open: async () => cacheObj,
        keys: async () => cacheNames || [],
        delete: async k => { deleted.push(k); return true; },
        match: async k => (cached && cached[k] && cached[k].clone()) || undefined
      }
    });
    vm.runInContext(swSrc, ctx);
    return { listeners, deleted, puts };
  }
  const req = (url, mode) => ({ url, method: "GET", mode: mode || "cors" });
  async function dispatchFetch(sw, request) {
    let out;
    sw.listeners.fetch({ request, respondWith: p => { out = p; } });
    return out;
  }
  const lessonsUrl = "https://unsent-game.github.io/ielts-colearning/content/lessons.json";
  const cachedLessons = { [lessonsUrl]: new Response('{"cached":1}', { status: 200 }) };

  // Host 5xx + cached lessons -> serve cache, not the error.
  let sw = loadSw({ cached: cachedLessons,
    fetchImpl: async () => new Response("err", { status: 503 }) });
  let res = await dispatchFetch(sw, req(lessonsUrl + "?cb=1"));
  assert.equal(res.status, 200, "content 5xx falls back to cache");
  assert.equal(await res.text(), '{"cached":1}');

  // Network down + no cache -> 503 JSON (retry card), not 200 "{}" crash.
  sw = loadSw({ cached: {}, fetchImpl: async () => { throw new Error("offline"); } });
  res = await dispatchFetch(sw, req(lessonsUrl));
  assert.equal(res.status, 503, "content offline without cache is a real error");

  // Slow network + cached lessons -> cache wins after the timeout instead
  // of hanging the boot screen; the late response still refreshes cache.
  sw = loadSw({ cached: cachedLessons, instantTimer: true,
    fetchImpl: () => new Promise(r => setTimeout(
      () => r(new Response('{"fresh":1}', { status: 200 })), 20)) });
  res = await dispatchFetch(sw, req(lessonsUrl));
  assert.equal(await res.text(), '{"cached":1}', "slow network falls back to cache");

  // Fresh content is cached under the query-less key the app reads offline.
  sw = loadSw({ cached: {},
    fetchImpl: async () => new Response('{"fresh":1}', { status: 200 }) });
  res = await dispatchFetch(sw, req(lessonsUrl + "?cb=2"));
  assert.equal(await res.text(), '{"fresh":1}');
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(sw.puts, [lessonsUrl], "content cached under query-less key");

  // Navigation 5xx -> cached shell.
  sw = loadSw({ cached: { "index.html": new Response("<html>shell", { status: 200 }) },
    fetchImpl: async () => new Response("err", { status: 500 }) });
  res = await dispatchFetch(sw,
    req("https://unsent-game.github.io/ielts-colearning/", "navigate"));
  assert.equal(await res.text(), "<html>shell", "navigation 5xx falls back to shell");

  // Activate deletes only our own stale caches, never other apps' on the origin.
  sw = loadSw({ fetchImpl: async () => new Response("ok"),
    cacheNames: ["shuo-yingyu-v1.2.10", "shuo-yingyu-v1.2.11", "shuo-yingyu-v1.2.12", "shuo-yingyu-v1.2.13", "shuo-yingyu-v1.2.20", "shuo-yingyu-v1.2.21", "other-app-v3"] });
  let done;
  sw.listeners.activate({ waitUntil: p => { done = p; } });
  await done;
  assert.deepEqual(sw.deleted, ["shuo-yingyu-v1.2.10", "shuo-yingyu-v1.2.11", "shuo-yingyu-v1.2.12", "shuo-yingyu-v1.2.13", "shuo-yingyu-v1.2.20", "shuo-yingyu-v1.2.21"],
    "activate deletes only own stale caches");

  // Update button keeps the new precache and doesn't race controllerchange.
  assert.ok(app.includes('const keep = "shuo-yingyu-v" + remote.appVersion') &&
            app.includes('k.startsWith("shuo-yingyu-") && k !== keep'),
    "update click keeps new precache, deletes only own stale caches");
  assert.ok(!app.includes("for (const k of await caches.keys()) await caches.delete(k)"),
    "update click no longer wipes every cache");
  assert.ok(app.includes("if (updateReloading) return;"),
    "controllerchange does not race the update-button reload");
}
console.log("sw-update 1.2.11 regressions ok");

// --- iOS Safari / PWA storage + CSS fallbacks (1.2.12) ---
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  // dvh (iOS 15.4+) and color-mix (iOS 16.2+) need fallbacks declared first,
  // else older Safari drops them: no min-height, transparent top/tab bars.
  assert.ok(css.indexOf("min-height:100vh") > -1 &&
            css.indexOf("min-height:100vh") < css.indexOf("min-height:100dvh"),
    "100vh fallback before 100dvh");
  assert.ok(css.includes("background:var(--bg);\n  background:color-mix") &&
            css.includes("background:var(--card);\n  background:color-mix"),
    "solid bar background before color-mix");
  assert.ok(css.includes("min-height:calc(100vh - 60px);min-height:calc(100dvh - 60px)"),
    "welcome height vh fallback");
  assert.ok(css.includes("-webkit-text-size-adjust:100%"),
    "iOS landscape text inflation off");
  // Bookkeeping storage writes go through the guarded helpers: an unguarded
  // boot write landed in the content catch (false 课本没打开), an unguarded
  // update-button write stuck it on 更新中… in private mode / full storage.
  assert.ok(app.includes("function lsSet(k, v)") && app.includes("function lsRemove(k)"),
    "guarded storage helpers exist");
  assert.ok(!app.includes("localStorage.setItem(LS_VER") &&
            !app.includes('localStorage.setItem("ielts7-update-dismissed"') &&
            !app.includes("localStorage.removeItem(LS_SYNC)"),
    "no unguarded bookkeeping storage writes");
  assert.ok(app.includes("lsSet(LS_VER, JSON.stringify(version))"),
    "boot version marker write is guarded");
  // Login that succeeded server-side must not fail on a throwing store
  // (iOS private mode / quota): session lives in memory for the visit.
  const quota = () => { throw new Error("QuotaExceededError"); };
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: () => null, setItem: quota, removeItem: quota },
      fetch: async () => ({ ok: true, status: 200, text: async () =>
        JSON.stringify({ access_token: "at", refresh_token: "rt",
          expires_in: 3600, user: { id: "u1", email: "a@b.c" } }) }) });
  const sess = await acct.login("a@b.c", "secret1");
  assert.equal(sess.user.email, "a@b.c", "login succeeds despite throwing storage");
  assert.equal(acct.currentUser().email, "a@b.c",
    "session kept in memory when storage throws");
  await acct.logout();
  assert.equal(acct.currentUser(), null, "logout clears memory session");
}
console.log("ios-pwa 1.2.12 regressions ok");

// --- readability: small-text contrast, wrapping, sheet cap (1.2.13) ---
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const lum = hex => {
    const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const varOf = name => css.match(new RegExp(name + ":(#[0-9A-Fa-f]{6})"))[1];
  // Light-mode small text on its soft background must clear 4.5:1
  // (was: orange 3.24, good 2.70, accent 4.36 before 1.2.13).
  for (const [fg, bg] of [["--accent-text", "--accent-soft"],
                          ["--orange-text", "--orange-soft"],
                          ["--good-text", "--good-soft"]]) {
    assert.ok(ratio(varOf(fg), varOf(bg)) >= 4.5,
      fg + " on " + bg + " contrast >= 4.5");
  }
  assert.ok(css.includes(".chip.streak{color:var(--orange-text)}") &&
            css.includes(".tl-item.done .tl-state{color:var(--good-text)}") &&
            css.includes(".tabbar button.on{color:var(--accent-text)}"),
    "small coloured text uses the darker text shades");
  assert.ok(css.includes("overflow-wrap:anywhere"),
    "long words wrap instead of overflowing the phone screen");
  assert.ok(css.includes(".feedback-sheet{max-height:calc(100vh") &&
            css.includes("overflow-y:auto"),
    "feedback sheet capped to viewport with inner scroll");
  assert.ok(css.includes(".update-banner{flex-wrap:wrap}"),
    "update banner wraps instead of squeezing its buttons");
  assert.ok(css.includes("button:focus-visible"),
    "keyboard focus is visible");
  assert.ok(css.includes(".rest-btn{min-height:48px}") &&
            css.includes(".auth-pass-toggle{min-height:48px}"),
    "tap targets at least 48px");
}
console.log("readability 1.2.13 regressions ok");

// --- no-sound fallback: banner shows, listening defers, game switches (1.2.14) ---
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(!app.includes("(!ok && !wasNoSound && !onDone)"),
    "speak failure renders banner even when caller passed onDone");
  assert.ok(app.includes("((ok && wasNoSound) || (!ok && !wasNoSound))) {"),
    "speak failure surfaces no-sound banner");
  assert.ok(app.includes("10000 + String(text || \"\").length"),
    "hung utterance has a finish cap (bedtime loop cannot stall forever)");
  assert.ok(app.includes('data-act="listen-defer"') &&
            app.includes('"listen-defer-" + lesson.day') &&
            app.includes("s.phase === 0 || s.phase === 1"),
    "blind listening phases can defer when no sound, recorded for tomorrow");
  assert.ok(!app.includes('data-act="complete-step">先跳过，完成这一步'),
    "dictation skip no longer completes listening into oblivion");
  assert.ok(app.includes('data-act="game-switch"') &&
            app.includes('case "game-switch"'),
    "listen game can switch to spell mode when no sound");
  const sw = app.slice(app.indexOf('case "game-switch"'),
                       app.indexOf('case "game-opt"'));
  assert.ok(!sw.includes("s.done = 0"),
    "game switch keeps already-earned correct count");
}
console.log("no-sound-fallback 1.2.14 regressions ok");

// --- bedtime/masking whole-word match (1.2.15) ---
{
  // Short due words must not mask unrelated words containing them.
  assert.ok(!L.containsTerm("This is my book. Thirteen, ship, white.", "hi"),
    "hi does not match this/thirteen/ship/white");
  assert.ok(!L.containsTerm("Listen to the money.", "ten") &&
            !L.containsTerm("Listen to the money.", "one"),
    "ten/one do not match listen/money");
  assert.ok(L.containsTerm("Hi, Tom.", "hi"), "hi matches as a word");
  assert.ok(L.containsTerm("Hello! Good morning. My name is Tom.", "good morning"),
    "phrase matches across punctuation");
  assert.ok(!L.containsTerm("Good night. Goodbye.", "good morning"),
    "different phrase does not match");
  const m = L.maskContent("EN: This is my book.\nEN: Hi, Tom.\n中文说明", ["hi"]);
  assert.ok(m.includes("This is my book") && !m.includes("Hi, Tom") && m.includes("中文说明"),
    "masking locks only lines with the due word itself");
  // Bedtime: spoken text (term + example) checked whole-word, so an example
  // containing another due term cannot speak its answer before the test.
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("L.containsTerm(w.term + \". \" + w.example, t)") &&
            app.includes("L.containsTerm(ln.en, t)"),
    "bedtime excludes due terms in examples and listening lines whole-word");
  assert.ok(!app.includes("ln.en.toLowerCase().includes(t)"),
    "bedtime no longer substring-matches listening lines");
}
console.log("bedtime-masking 1.2.15 regressions ok");

// --- scheduling dates/stage sanitize (1.2.16) ---
{
  // Malformed dates compared as strings never came due: the item vanished
  // from review and its answer unlocked in records.
  const today = L.todayStr();
  const cleaned = Sync.sanitizeState({
    lessonsProgress: { 1: { doneSteps: ["review", "review", "junk", "vocab",
      "a", "b", "c", "d", "e", "f", "g"] } },
    reviewSchedule: {
      ok: { stage: 2, nextDate: "2026-12-25", retired: false },
      badDate: { stage: 1, nextDate: "2026-99-99", retired: false },
      unpadded: { stage: 1, nextDate: "2026-1-5", retired: false },
      hugeStage: { stage: 99, nextDate: "2026-12-25", retired: false },
      done: { stage: 0, nextDate: "2020-01-01", retired: true }
    },
    weak: {
      hello: { term: "hello", meaning: "你好", status: "active", stage: 99,
        nextDate: "garbage" },
      bye: { term: "bye", meaning: "再见", status: "retired", stage: 5,
        nextDate: "2020-01-01" }
    },
    wrong: [{ id: "w1", prompt: "p", answer: "a", status: "active",
      stage: -3, nextDate: null }],
    activityDates: ["2026-12-18", "2026-12-18", "junk", "2026-02-30", "2026-12-17"],
    quizDone: { 1: { score: 99, total: 10, date: "junk" }, 2: { score: 1, total: 0 } },
    lastReviewDate: "not-a-date"
  }, {});
  assert.deepEqual(cleaned.lessonsProgress[1].doneSteps, ["review", "vocab"],
    "junk/duplicate doneSteps cannot fake a finished lesson");
  assert.deepEqual(cleaned.reviewSchedule.ok,
    { stage: 2, nextDate: "2026-12-25", retired: false }, "valid schedule kept");
  assert.ok(!("badDate" in cleaned.reviewSchedule) &&
            !("unpadded" in cleaned.reviewSchedule),
    "broken schedule dates dropped so ledger dueDate applies again");
  assert.equal(cleaned.reviewSchedule.hugeStage.stage, 5, "stage clamped");
  assert.deepEqual(cleaned.reviewSchedule.done,
    { stage: 5, nextDate: null, retired: true }, "retired schedule normalized");
  assert.equal(cleaned.weak.hello.nextDate, today,
    "weak word with broken date is due today, not never");
  assert.equal(cleaned.weak.hello.stage, 5, "weak stage clamped");
  assert.equal(cleaned.weak.bye.nextDate, null, "retired weak word has no due date");
  assert.equal(cleaned.wrong[0].nextDate, today,
    "active wrong question with no date is due today");
  assert.equal(cleaned.wrong[0].stage, 0, "negative stage clamped");
  assert.deepEqual(cleaned.activityDates, ["2026-12-17", "2026-12-18"],
    "activity dates real, deduped, sorted");
  assert.deepEqual(cleaned.quizDone[1], { score: 10, total: 10, date: "" },
    "quiz score clamped to total, junk date cleared");
  assert.ok(!("2" in cleaned.quizDone), "quizDone with no total dropped");
  assert.ok(!("lastReviewDate" in cleaned), "junk lastReviewDate dropped");
  // reschedule itself must never yield a NaN date from a corrupt stage.
  assert.deepEqual(L.reschedule(-3, true, "2026-12-18"),
    { stage: 1, nextDate: "2026-12-21", retired: false });
  assert.deepEqual(L.reschedule("2", true, "2026-12-18"),
    { stage: 3, nextDate: "2027-01-01", retired: false });
  assert.equal(L.reschedule(NaN, true, "2026-12-18").nextDate, "2026-12-21");
  assert.equal(L.reschedule(99, true, "2026-12-18").retired, true);
  // Retired weak words are excluded from due items and records locking.
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('w.status !== "retired" && w.nextDate && w.nextDate <= today'),
    "retired weak words never come due or lock again");
}
console.log("schedule-dates 1.2.16 regressions ok");

// --- quiz/review no-sound audio skip + refail reschedule (1.2.17) ---
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  // Audio quiz questions must be skippable when TTS is dead, deferred as a
  // deterministic 补听 item, and kept out of the score denominator.
  assert.ok(app.includes('data-act="quiz-skip-audio"') &&
            app.includes("noSound && q.audioText && !s.feedback"),
    "quiz audio questions offer no-sound skip");
  assert.ok(app.includes('"quiz-audio-" + lesson.day + "-" + q.id') &&
            app.includes("s.skipped = (s.skipped || 0) + 1"),
    "quiz audio skip records one 补听 item, counts as skipped not wrong");
  assert.ok(app.includes("attempted = s.ids.length - skipped") &&
            app.includes("total: attempted"),
    "skipped audio questions excluded from quiz score denominator");
  // Listening review items: skip leaves them due (no reschedule/second round).
  assert.ok(app.includes('data-act="review-skip-audio"') &&
            app.includes("noSound && q.audio && !s.feedback"),
    "listening review items offer no-sound skip");
  const rskip = app.slice(app.indexOf('case "review-skip-audio"'),
                          app.indexOf('case "game-mode"'));
  assert.ok(rskip.length > 0 && !rskip.includes("applyReviewResult(") &&
            !rskip.includes("again.push"),
    "review audio skip neither reschedules nor queues a second round");
  // Re-failing a question already in 错题本 pulls it back to tomorrow.
  assert.ok(!app.includes('!S.wrong.some(w => w.prompt === q.prompt'),
    "refail no longer leaves existing wrong entry on its far-off date");
  assert.ok((app.match(/exist\.nextDate = L\.addDays\(L\.todayStr\(\), 1\)/g) || []).length >= 3,
    "quiz + reading refail reschedule existing wrong entry to tomorrow");
  // Every audio quiz question is listening-dependent, so the skip gate
  // (audioText present) covers exactly the questions that need sound.
  for (const set of quiz.sets) for (const q of set.questions)
    if (q.audioText) assert.ok(/听/.test(q.prompt), `q${q.id} audio prompt says 听`);
}
console.log("quiz-audio-skip 1.2.17 regressions ok");

// --- resume sub-state + stats sanitizing (1.2.18) ---
{
  // A corrupt breakpoint sub (words:"hello", queue:[null], ...) used to
  // crash that step's render on every open; malformed pieces are dropped
  // so the step re-initializes them, valid pieces survive.
  const cleaned = Sync.sanitizeState({
    stats: { quizAttempts: 2, quizCorrect: 99, gameAttempts: 1, gameCorrect: 50,
      byCategory: [{ category: { x: 1 }, attempts: "x", correct: 99 },
        { category: "词汇", attempts: 1, correct: 5 },
        { category: "词汇", attempts: 2, correct: 1 },
        { category: "语法", attempts: 0, correct: 0 }] },
    resume: { day: 1, stepIdx: 2, sub: { words: "hello", idx: "x", phase: 99,
      retest: "x", ids: "x", opts: "x", percept: "x", draft: "x",
      picked: "x", feedback: "x", mode: "hack", unknownField: 1,
      queue: [null, { kind: "wrong", id: "w1",
        data: { prompt: "p", answer: "a", options: "no" } },
        { kind: "junk", id: 1 }],
      letters: [{ c: "ab", i: 0 }, { c: "a", i: 1 }],
      played: { 0: true, 1: false }, current: { kind: "weak", id: 5 } } }
  }, {});
  const sub = cleaned.resume.sub;
  assert.ok(!("words" in sub) && !("idx" in sub) && !("retest" in sub) &&
            !("ids" in sub) && !("opts" in sub) && !("percept" in sub) &&
            !("draft" in sub) && !("picked" in sub) && !("feedback" in sub) &&
            !("mode" in sub) && !("current" in sub) && !("unknownField" in sub),
    "malformed breakpoint sub fields dropped, step can re-initialize");
  assert.equal(sub.phase, 6, "vocab phase clamped to last micro-step");
  assert.deepEqual(sub.queue,
    [{ kind: "wrong", id: "w1", data: { prompt: "p", answer: "a" } }],
    "review queue keeps only well-shaped items, options must be an array");
  assert.deepEqual(sub.letters, [{ c: "a", i: 1 }], "game letters cleaned");
  assert.deepEqual(sub.played, { 0: true }, "bool maps keep only true entries");
  // Valid breakpoints survive untouched in substance.
  const good = Sync.sanitizeState({ resume: { day: 1, stepIdx: 2,
    sub: { words: ["hello", "hi"], idx: 1, phase: 4,
      quizOpts: ["你好", "嗨"], quizFor: 1, revealed: true, guess: "你好" } } }, {});
  assert.deepEqual(good.resume.sub.words, ["hello", "hi"]);
  assert.equal(good.resume.sub.idx, 1);
  assert.equal(good.resume.sub.phase, 4);
  const game = Sync.sanitizeState({ resume: { day: 2, stepIdx: 7,
    sub: { mode: "spell", done: 3, queue: ["one", "two"], pos: 1,
      letters: [{ c: "o", i: 0 }], picked: [0], currentTerm: "one" } } }, {});
  assert.deepEqual(game.resume.sub.queue, ["one", "two"],
    "game term queue stays strings, not review items");
  assert.equal(game.resume.sub.mode, "spell");
  // Stats: correct never exceeds attempts; categories merged, no NaN rows.
  assert.equal(cleaned.stats.quizCorrect, 2, "quizCorrect clamped to attempts");
  assert.equal(cleaned.stats.gameCorrect, 1, "gameCorrect clamped to attempts");
  assert.deepEqual(cleaned.stats.byCategory,
    [{ category: "词汇", attempts: 3, correct: 2 }],
    "byCategory merged, clamped, junk/zero rows dropped");
}
console.log("resume-sub-stats 1.2.18 regressions ok");

// --- deletion must stick (1.2.19) ---
{
  // After 删除云端数据: cloud empty + local progress used to re-upload on
  // the next auto-sync, silently undoing the privacy deletion.
  assert.deepEqual(Sync.decideSync({ cloudHasState: false,
    localHasProgress: true, cloudDeleted: true }),
    { action: "none", reason: "cloud-deleted" },
    "auto-sync never re-uploads after cloud deletion");
  // After 删除本机数据 while logged in: local empty + cloud progress used
  // to download straight back on boot/online auto-sync.
  const T = h => `2026-12-18T${h}:00:00.000Z`;
  assert.deepEqual(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("10"), localHasProgress: false, localDeleted: true }),
    { action: "none", reason: "local-deleted" },
    "auto-sync never downloads back after local deletion");
  // Fresh local progress after a local deletion still asks, never silently
  // overwrites the cloud copy (no baseline is recorded during the hold).
  assert.equal(Sync.decideSync({ cloudHasState: true, cloudUpdatedAt: T("10"),
    localHasProgress: true, localDeleted: true }).action, "conflict",
    "new local progress after deletion conflicts instead of overwriting");
  // Without the flags the old behaviour is unchanged.
  assert.equal(Sync.decideSync({ cloudHasState: false,
    localHasProgress: true }).action, "upload");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("meta.cloudDeleted = true") &&
            app.includes("localDeleted: true"),
    "delete handlers set the deletion holds");
  assert.ok(app.includes("delete meta.cloudDeleted") &&
            app.includes("delete meta.localDeleted"),
    "only explicit upload/restore clears the holds");
  assert.ok(app.includes('decision.reason === "in-sync"'),
    "no sync baseline recorded while a deletion hold is on");
  assert.ok(app.includes('"ielts7-auth-email"') &&
            app.slice(app.indexOf('function deleteLocalNow'),
              app.indexOf('function syncNow')).includes("lsRemove"),
    "delete-local also removes the saved email");
  assert.ok(!app.includes('case "reset"'), "dead reset path removed");
}
console.log("deletion-sticks 1.2.19 regressions ok");

// --- Chinese-IME typed answers (1.2.20) ---
{
  // Full-width letters/punctuation, smart quotes, zero-width marks and
  // hyphen-vs-space are typographic variants, not wrong answers.
  assert.ok(L.gradeAnswer({ answer: "hello" }, "ｈｅｌｌｏ"), "full-width letters grade correct");
  assert.ok(L.gradeAnswer({ answer: "don't" }, "don＇t"), "full-width apostrophe grades correct");
  assert.ok(L.gradeAnswer({ answer: "My name is Tom." }, "“My name is Tom”"), "smart quotes grade correct");
  assert.ok(L.gradeAnswer({ answer: "good morning" }, "good-morning"), "hyphen for space grades correct");
  assert.ok(L.gradeAnswer({ answer: "well-known" }, "well known"), "space for hyphen grades correct");
  assert.ok(L.gradeAnswer({ answer: "hello" }, "\u200bhello…"), "zero-width + ellipsis grade correct");
  assert.ok(L.skeletonOk("Ｉ ａｍ ａ ｓｔｕｄｅｎｔ", ["i", "am"]), "full-width skeleton ok");
  assert.equal(L.validateNote({ hardWords: ["ｈｅｌｌｏ", "goodbye", "student"],
    pattern: "Ｍｙ ｎａｍｅ ｉｓ Ｔｏｍ", cause: "重音放错了位置" }), null,
    "full-width English note passes validation");
  // Real spelling errors stay wrong; the apostrophe in don't still matters.
  assert.ok(!L.gradeAnswer({ answer: "hello" }, "helo"), "misspelling still wrong");
  assert.ok(!L.gradeAnswer({ answer: "don't" }, "dont"), "missing apostrophe still wrong");
  assert.ok(!L.gradeAnswer({ answer: "good morning" }, "good night"), "other phrase still wrong");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("e.isComposing || e.keyCode === 229"),
    "IME-composition Enter never submits a half-typed answer");
  assert.ok((app.match(/autocorrect="off"/g) || []).length >= 6,
    "typed-answer inputs disable autocorrect");
}
console.log("ime-typing 1.2.20 regressions ok");

// --- sound symbols 3-a-day + correspondence (1.2.21) ---
{
  const queue = L.phonemeQueue(lessons.lessons);
  assert.equal(queue.length, 44, "12+8+12+12 symbols all queued, none deleted");
  assert.ok(queue.every(p => p.symbol && p.example && p.letters),
    "every symbol card names its example word and corresponding letters");
  const ae = queue.find(p => p.symbol === "/æ/");
  assert.equal(ae.example, "cat"); assert.equal(ae.letters, "a",
    "/æ/ = the a in cat");
  // Day1's 12 split over four days of 3, then Day2's, then Day3's.
  assert.deepEqual(L.phonemeBatch(lessons.lessons, 0).items.map(p => p.symbol),
    ["/iː/", "/ɪ/", "/e/"], "first day only 3 symbols");
  assert.deepEqual(L.phonemeBatch(lessons.lessons, 9).items.map(p => p.symbol),
    ["/ʌ/", "/ɜː/", "/ə/"], "fourth batch finishes Day1's 12");
  assert.deepEqual(L.phonemeBatch(lessons.lessons, 12).items.map(p => p.symbol),
    ["/eɪ/", "/aɪ/", "/ɔɪ/"], "then Day2 symbols queue on");
  assert.deepEqual(L.phonemeBatch(lessons.lessons, 32).items.map(p => p.symbol),
    ["/ʃ/", "/ʒ/", "/tʃ/"], "Day4 consonants queue after Day3's");
  assert.equal(L.phonemeBatch(lessons.lessons, 44).items.length, 0,
    "queue exhausts cleanly");
  // Migration: boss finished Day1 学发音, breakpoint in vocab -> offset 12,
  // nothing repeated; fresh -> 0; mid-old-step -> its 3-symbol batch.
  assert.equal(L.inferPhonemeOffset({ lessonsProgress:
    { 1: { doneSteps: ["review", "phoneme"] } },
    resume: { day: 1, stepIdx: 2, sub: { idx: 3, phase: 4 } } },
    lessons.lessons), 12, "boss Day1 phoneme done -> offset 12");
  assert.equal(L.inferPhonemeOffset(initial.state, lessons.lessons), 12,
    "imported initial-data progress migrates the same way");
  assert.equal(L.inferPhonemeOffset({}, lessons.lessons), 0, "fresh starts at 0");
  assert.equal(L.inferPhonemeOffset({ resume:
    { day: 1, stepIdx: 1, sub: { idx: 7 } } }, lessons.lessons), 6,
    "mid-old-step breakpoint lands in its batch");
  assert.equal(L.inferPhonemeOffset({ lessonsProgress:
    { 1: { doneSteps: ["phoneme"] }, 2: { doneSteps: ["phoneme"] } } },
    lessons.lessons), 20, "two finished old steps -> 12+8");
  assert.equal(L.inferPhonemeOffset({ phonemeOffset: 3, lessonsProgress:
    { 1: { doneSteps: ["phoneme"] } } }, lessons.lessons), 3,
    "stored offset wins, never re-inferred");
  // Sanitize keeps a stored offset, absent stays null for inference.
  const defaults = { lessonsProgress: {}, wrong: [], weak: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], resume: null,
    stats: { byCategory: [] }, profile: Sync.defaultProfile() };
  assert.equal(Sync.sanitizeState({ phonemeOffset: 12 }, defaults).phonemeOffset, 12);
  assert.equal(Sync.sanitizeState({}, defaults).phonemeOffset, null);
  assert.equal(Sync.sanitizeState({ hidePhonetic: true }, defaults).hidePhonetic, true);
  // Quiz: same ids/counts, no pure-IPA options or answers anywhere.
  assert.deepEqual(quiz.sets.slice(0,4).map(x => x.questions.length), [10, 20, 20, 20]); assert.equal(quiz.sets.length,180);
  for (const set of quiz.sets) for (const q of set.questions) {
    assert.ok(!q.options.some(o => /^\/[^/]+\/$/.test(o)),
      `q${q.id} has no IPA options`);
    assert.ok(!/^\/[^/]+\/$/.test(q.answer), `q${q.id} answer is not IPA`);
  }
  const byId = Object.fromEntries(quiz.sets.flatMap(x => x.questions)
    .map(q => [q.id, q]));
  for (const id of [10, 11, 31]) {
    assert.equal(byId[id].answer, "你好", `hello q${id} is listen-choose-meaning`);
    assert.equal(byId[id].audioText, "hello");
  }
  assert.equal(byId[18].answer, "day（天）", "day is listen-choose-word");
  assert.equal(byId[49].answer, "day（天）");
  assert.ok(!JSON.stringify(quiz).includes("音标") &&
            !JSON.stringify(quiz).includes("双元音"), "quiz copy is plain words");
  // Lesson/resource titles carry no jargon; content itself is kept.
  for (const t of [...lessons.lessons.map(l => l.title),
                   ...lessons.resources.map(r => r.title)])
    assert.ok(!/音素|双元音|辅音|基础发音/.test(t), "plain title: " + t);
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("这个符号") && app.includes("发的声音"),
    "correspondence line on the card");
  assert.ok(app.includes("一次学 3 个声音"), "guide says 3 a day, plain words");
  assert.ok(app.includes("downgradeIpaWrong") &&
            app.includes("听一听，跟着读一遍，再选意思"),
    "hello wrong item re-asked as listen+shadow+meaning");
  assert.ok(app.includes("howToReadHtml") && app.includes("这个词怎么读"),
    "vocab word expand shows its one key sound");
  assert.ok(app.includes("hidePhonetic") && app.includes("小符号看不懂？先藏起来"),
    "small symbols can be hidden");
  assert.ok(!app.includes("kbd-row"), "no IPA keyboard for typed answers");
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(css.includes(".symbol-big{font-size:64px"), "big symbol card");
  assert.ok(css.includes(".phonetic{font-size:14px"), "phonetic is small print");
}
console.log("sound-symbols-3-a-day 1.2.21 regressions ok");

/* phoneme-batch-guard 1.2.22: a breakpoint whose batchOffset disagrees
   with phonemeOffset (imported/cloud state) must restart the batch at
   the learned offset — ahead used to skip symbols forever, and stale
   percept answers pre-passed the next batch's test. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("s.batchOffset !== (S.phonemeOffset || 0)"),
    "batch restarts unless it starts exactly at the learned offset");
  assert.ok(app.includes("s.percept = {}; s.perceptWrong = false;"),
    "batch restart clears previous answers");
  assert.ok(app.includes(
    "const batch = L.phonemeBatch(CONTENT.lessons, S.phonemeOffset);"),
    "completing advances from the learned offset, not the breakpoint");
  assert.ok(app.includes("s.shadow = Math.min(2, (s.shadow || 0) + 1);"),
    "shadow count caps at 2/2");
}
console.log("phoneme-batch-guard 1.2.22 regressions ok");

// --- declutter + no pace choice (1.2.23) ---
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false,
    profile: Sync.defaultProfile(), _meta: { updatedAt: null } };
  // Old 30/120 saves migrate to fixed normal; progress + breakpoint intact.
  for (const old of ["30", "120"]) {
    const migrated = Sync.sanitizeState({ tier: old, started: true,
      lessonsProgress: { 1: { doneSteps: ["review", "phoneme"] } },
      resume: { day: 1, stepIdx: 2, sub: { idx: 3, phase: 4 } },
      activityDates: ["2026-12-17"] }, defaults);
    assert.equal(migrated.tier, "60", "tier " + old + " -> fixed normal");
    assert.deepEqual(migrated.lessonsProgress, { 1: { doneSteps: ["review", "phoneme"] } });
    assert.equal(migrated.resume.sub.idx, 3, "breakpoint kept in migration");
    assert.deepEqual(migrated.activityDates, ["2026-12-17"]);
  }
  assert.equal(L.REVIEW_CAP, 15); assert.equal(L.QUIZ_COUNT, 10);
  const homeFn = app.slice(app.indexOf("function renderHome()"),
    app.indexOf("function renderCourses()"));
  assert.equal((homeFn.match(/data-act="start"/g) || []).length, 2,
    "home: one start button per state");
  assert.ok(!/分钟|少学|多学|正常学/.test(homeFn), "home: no pace/minutes copy");
  const mineFn = app.slice(app.indexOf("function renderMine()"),
    app.indexOf("function renderPrivacy()"));
  assert.equal((mineFn.match(/class="menu-item[ "]/g) || []).length, 5,
    "mine: more/privacy/night/voice/test-sound rows, no friends/account/gallery");
  assert.ok(mineFn.includes('class="mine-band focus-panel" data-act="nav" data-view="profile"') &&
    !mineFn.includes("friends") && !mineFn.includes("登录"),
    "mine: hero card is local profile entry, no login");
  assert.ok(mineFn.includes('class="mine-band focus-panel"') && mineFn.includes('class="menu-value"')
    && !mineFn.includes("声音与版本"),
    "mine: profile hero + pass 72 sound value rows, no fold");
  const recFn = app.slice(app.indexOf("function renderRecords()"),
    app.indexOf("function bindImportInput()"));
  assert.ok(recFn.indexOf("错题本") < recFn.indexOf("我的成绩") &&
            recFn.indexOf("还没记住的词") < recFn.indexOf("我的成绩"),
    "records: wrong + weak first");
  assert.ok(!recFn.includes('class="fold" open'), "records extras folded shut");
  assert.ok(app.includes('class="guide-line"') && app.includes("progress-row"),
    "flow: one guide line + one top progress");
}
console.log("declutter-no-pace 1.2.23 regressions ok");

/* network-timeout 1.2.23: a hung fetch (weak signal, captive portal)
   never rejects on its own — login stayed 正在处理… forever and one
   hung sync blocked every later sync via the syncing flag. Account
   requests now cap out as transient status-0 (session kept), and
   remote native content caps out into the bundled fallback. */
{
  const store = new Map();
  const hang = () => new Promise(() => {}); /* never settles */
  const mkT = fetch => Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) }, fetch, timeoutMs: 30 });
  await assert.rejects(mkT(hang).login("a@b.c", "secret1"), /超时/,
    "hung login times out instead of spinning forever");
  // Hung refresh: transient, session must survive for the next try.
  store.set("ielts7-session-v1", JSON.stringify(
    { access_token: "old", refresh_token: "r1",
      expires_at: Math.floor(Date.now() / 1000) - 10,
      user: { id: "u1", email: "a@b.c" } }));
  const acct = mkT(hang);
  await assert.rejects(acct.pullState(), /超时/,
    "hung refresh times out");
  assert.ok(store.get("ielts7-session-v1") && acct.currentUser(),
    "refresh timeout keeps the stored session (not a logout)");
  // Hung response body also caps out.
  await assert.rejects(mkT(async () => ({ ok: true, status: 200,
    text: hang })).login("a@b.c", "secret1"), /超时/,
    "hung response body times out");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("async function fetchTimeout") &&
            app.includes("fetchTimeout(url, { cache: \"no-store\" }, 6000)"),
    "remote content fetch capped, bundled fallback reachable");
  assert.ok(app.includes("fetchTimeout(contentUrl(\"version.json\")"),
    "update check fetch capped");
  const acctJs = fs.readFileSync(path.join(root, "assets/account.js"), "utf8");
  assert.ok(acctJs.includes("deps.timeoutMs || 15000") &&
            acctJs.includes("err.status = 0"),
    "account requests capped as transient");
}
console.log("network-timeout 1.2.23 regressions ok");

/* learned-words-only 1.2.24: carry-queue words are not learned yet.
   Day3's vocab step teaches ten..twenty (carried from Day2) while
   father..family queue onward, so game/bedtime taking lesson.vocab
   wholesale tested/played untaught words and missed just-learned
   ones. Functional coverage in dom-boot; here pin the carry plan and
   that both consumers consult unlearnedVocabTerms. */
{
  let carry = [];
  const plans = lessons.lessons.map(l => {
    const plan = L.planVocab(l.vocab.map(w => w.term), carry,
      L.vocabCountFor(l, 0));
    carry = plan.carry;
    return plan;
  });
  assert.deepEqual(plans[2].words.slice(0, 3), ["ten", "eleven", "twelve"],
    "Day3 teaches carried numbers, not family words");
  assert.ok(plans[2].carry.includes("father") && plans[2].carry.includes("family"),
    "family words queue onward untaught after Day3");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const gameFn = app.slice(app.indexOf("function gamePool()"),
    app.indexOf("function renderGame()"));
  const bedFn = app.slice(app.indexOf("function bedtimeList()"),
    app.indexOf("let bedtimeState"));
  assert.ok(gameFn.includes("unlearnedVocabTerms()") &&
            !gameFn.includes("for (const w of lesson.vocab) pool.set(w.term, w);\n  for (const x of CONTENT.ledger)"),
    "game pool excludes unlearned carry words");
  assert.ok(bedFn.includes("unlearnedVocabTerms()") &&
            bedFn.includes("!unlearned.has(w.term)"),
    "bedtime excludes unlearned carry words");
}
console.log("learned-words-only 1.2.24 regressions ok");

/* logout-delete-partial 1.2.25: logout always cleared the local session
   (finally) but a failed server call made the UI say 退出时出错 while
   already logged out; deleteCloudState's two deletes were sequential,
   so state-deleted + profile-failed looked like total failure and the
   next auto-sync re-uploaded everything, undoing the deletion. */
{
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const seed = () => store.set("ielts7-session-v1", JSON.stringify(
    { access_token: "tok", refresh_token: "ref",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "u1", email: "a@b.c" } }));
  const mkA = fetch => Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage, fetch });
  const okRes = { ok: true, status: 200, text: async () => "[]" };
  const failRes = { ok: false, status: 500,
    text: async () => JSON.stringify({ message: "boom" }) };
  // Offline logout: local session gone, serverConfirmed false, no throw.
  seed();
  let acct = mkA(async () => { throw new Error("offline"); });
  let r = await acct.logout("global");
  assert.equal(r.serverConfirmed, false, "offline logout unconfirmed");
  assert.equal(acct.currentUser(), null, "offline logout still clears local");
  // Confirmed logout.
  seed();
  acct = mkA(async () => okRes);
  r = await acct.logout("local");
  assert.equal(r.serverConfirmed, true, "online logout confirmed");
  assert.equal(acct.currentUser(), null);
  // Partial cloud deletion: state ok, profile fails -> partial flag,
  // and BOTH deletes were attempted.
  seed();
  const seen = [];
  acct = mkA(async url => { seen.push(url);
    return url.includes("/profiles") ? failRes : okRes; });
  await assert.rejects(acct.deleteCloudState(),
    e => e.partial === true && /云端进度已删/.test(e.message),
    "partial deletion flagged");
  assert.equal(seen.length, 3, "state+profile+friendships deletes attempted");
  // First fails, second still attempted; both fail -> not partial.
  seed(); seen.length = 0;
  acct = mkA(async url => { seen.push(url); return failRes; });
  await assert.rejects(acct.deleteCloudState(),
    e => !e.partial, "total failure not partial");
  assert.equal(seen.length, 3, "later deletes attempted after first fails");
  // Session without user: readable expiry error, not a TypeError.
  store.set("ielts7-session-v1", JSON.stringify(
    { access_token: "tok", refresh_token: "ref",
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: null }));
  acct = mkA(async () => okRes);
  await assert.rejects(acct.pullState(), /登录已过期/,
    "user-less session gives readable error");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("serverConfirmed") && app.includes("e.partial") &&
            app.includes("删除了一半"), "UI reports partial logout/deletion");
}
console.log("logout-delete-partial 1.2.25 regressions ok");

/* recall-background-timeout 1.2.26: the 15s recall game's timer is
   suspended when the phone backgrounds the app (call, lock, app switch)
   and fired immediately on return, grading a timeout + weak entry for
   an interruption. A timer firing seconds late must restart the round;
   only an on-time expiry counts as a real timeout. */
{
  const t0 = 1_700_000_000_000;
  assert.equal(L.recallDeadlineState(t0 + 15000, t0), "waiting");
  assert.equal(L.recallDeadlineState(t0, t0), "timeout", "on-time expiry is a timeout");
  assert.equal(L.recallDeadlineState(t0, t0 + 2500), "timeout", "small jitter still timeout");
  assert.equal(L.recallDeadlineState(t0, t0 + 2501), "restart", "suspended timer restarts");
  assert.equal(L.recallDeadlineState(t0, t0 + 600000), "restart", "10min background restarts");
  assert.equal(L.recallDeadlineState(null, t0), "waiting");
  assert.equal(L.recallDeadlineState("junk", t0), "waiting");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("recallDeadlineState(deadlineAtArm"),
    "timer callback checks suspension before grading");
  assert.ok(app.includes("document.hidden") && app.includes("clearTimeout(gameTimer)"),
    "backgrounding stops the recall clock");
  assert.ok(!app.includes("s.deadline < Date.now()) { s.deadline = Date.now() + 15000"),
    "render no longer resets every expired deadline (real timeouts still grade)");
}
console.log("recall-background-timeout 1.2.26 regressions ok");

/* double-tap-guard 1.2.27: the 450ms tap lock keyed on idx/phase/pos —
   exactly what the first tap changes — so the second half of a double-tap
   (landing on the new button in the same spot) never matched and skipped
   a sub-step or blind-answered the next question; review/quiz/game
   options were not locked at all. Guard is by tap place + time now. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("Math.hypot(e.clientX - lastTap.x"),
    "tap guard compares tap position, not mutable step state");
  assert.ok(!app.includes("lastTap.key === key"),
    "old state-keyed lock (never matched after advancing) is gone");
  for (const a of ["review-opt", "quiz-opt", "game-opt", "listen-phase", "read-next"])
    assert.ok(app.includes('"' + a + '"'), "tap guard covers " + a);
  assert.ok(app.includes("act(b.dataset.act, b, e)"),
    "click event (coordinates) reaches the guard");
  assert.ok(app.includes("e.detail === 0"), "keyboard activation locks on time alone");
}
console.log("double-tap-guard 1.2.27 regressions ok");

/* spell-tiles-sync-time 1.2.28: letter tiles strip non-letters, so a term
   like don't / well-known could never be spelled right in the tile game
   (built "dont" !== "don't") and was marked weak every time; grading now
   compares letters only. And 上次同步 sliced the raw UTC ISO string,
   showing a time 8 hours behind Beijing. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("lettersOnly(given) === lettersOnly(w.term)"),
    "game grading compares letters only (tiles have no apostrophe/hyphen)");
  assert.ok(!app.includes('L.normalize(given).replace(/ /g, "")'),
    "old space-only comparison is gone");
  assert.ok(app.includes("function formatSyncTime") &&
            app.includes("formatSyncTime(at)"),
    "last-sync time formatted for Asia/Shanghai, not raw UTC slice");
  assert.ok(!app.includes('meta.lastSyncAt.replace("T"'),
    "raw UTC slice display is gone");
  const fmt = new Intl.DateTimeFormat("sv-SE",
    { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  assert.equal(fmt.format(new Date("2026-12-18T16:05:00Z")), "2026-12-19 00:05",
    "UTC 16:05 is Beijing 00:05 next day");
}
console.log("spell-tiles-sync-time 1.2.28 regressions ok");

/* stale-options 1.2.29: breakpoint options are keyed only by position, so
   after a content update (or importing an older backup) the saved options
   could belong to another question and not contain the correct answer —
   phoneme/vocab/retest/game steps then graded every pick wrong forever,
   and stale spell tiles + a picked index with no tile crashed the game
   render on every open. Cached options/tiles are validated against the
   current answer and rebuilt when stale. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function optsStale"), "stale-options guard exists");
  for (const frag of ["optsStale(s.opts, p.symbol)",
                      "meaningOptsStale(s.quizOpts, w.meaning)",
                      "meaningOptsStale(r.opts, w.meaning)",
                      "gameOptsStale(s.opts, pool, w)"])
    assert.ok(app.includes(frag), "options validated: " + frag);
  assert.equal(app.split("gameOptsStale(s.opts, pool, w)").length - 1, 2,
    "both game modes (listen + recall) validate options");
  assert.ok(app.includes("lettersOk") &&
            app.includes("s.picked.every(i => s.letters.some(x => x.i === i))"),
    "spell tiles + picked indices validated before render");
}
console.log("stale-options 1.2.29 regressions ok");

/* due-masking 1.2.30: closed-book masking only collected vocab/weak
   words, so due grammar patterns, pronunciation examples and wrong
   answers stayed readable/hearable in resources, daily notes and
   bedtime listening before today's test. */
{
  const terms = L.maskTermsForDue([
    { kind: "ledger", data: { kind: "grammar",
      term: "I am ... / You are ... / He-She is ..." } },
    { kind: "ledger", data: { kind: "grammar", term: "My name is ..." } },
    { kind: "ledger", data: { kind: "pronunciation", term: "/iː/ see · sheep" } },
    { kind: "ledger", data: { kind: "vocab", term: "hello" } },
    { kind: "weak", data: { term: "goodbye" } },
    { kind: "wrong", data: { answer: "am; is", accept: ["am is"] } },
    { kind: "wrong", data: { answer: "a", accept: ["a"] } },
    { kind: "wrong", data: { answer: "你好", audioText: "hello" } },
  ]);
  for (const t of ["i am", "you are", "he is", "she is", "my name is",
                   "see", "sheep", "hello", "goodbye", "am", "is", "你好"])
    assert.ok(terms.includes(t), "mask term " + t);
  assert.ok(!terms.includes("a"), "single-letter answer does not mask everything");
  const masked = L.maskContent(
    ["EN: My name is Tom.", "EN: She is Anna.", "sheep 拉长 ship 短促",
     "中文：你好", "a cat and a dog", "普通一行"].join("\n"), terms);
  const lines = masked.split("\n");
  assert.ok(lines.slice(0, 4).every(l => l.startsWith("🔒")),
    "grammar/pronunciation/wrong answers locked before test");
  assert.equal(lines[4], "a cat and a dog", "single letter does not over-mask");
  assert.equal(lines[5], "普通一行", "unrelated line stays readable");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function dueMaskTerms()"), "app mask helper exists");
  assert.equal(app.split("dueMaskTerms()").length - 1, 11,
    "bedtime + records + courses + resource + quiz-review + home title + tomorrow preview + spotcheck + widget pattern + widget word masking all use dueMaskTerms");
  assert.ok(!app.includes("function dueTerms()"), "vocab-only masking removed");
}
console.log("due-masking 1.2.30 regressions ok");

/* learned-stats 1.2.31: profile "学过的内容" passed CONTENT.ledger.length,
   so a fresh user showed 27 learned items and the count grew with every
   content update. It must count only finished vocab/pattern steps and
   learned sound symbols. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function learnedContentCount()"), "learned count helper");
  assert.ok(app.includes("Sync.computeStats(S, learnedContentCount())"),
    "stats use learned count");
  assert.ok(!app.includes("CONTENT.ledger.length : 0"),
    "ledger total no longer reported as learned");
  assert.equal(Sync.computeStats({ activityDates: [], weak: {} }, 0).ledger, 0,
    "fresh user learned count is zero");
}
console.log("learned-stats 1.2.31 regressions ok");

/* resource-title-masking 1.2.32: resource bodies were masked, but the
   courses list and resource header showed titles/notes naming due
   example words (sheep/cat/bed) before today's test. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.equal(L.maskInline("第一批：sheep、cat 这类词", ["sheep", "cat"]),
    "第一批：\uD83D\uDD12、\uD83D\uDD12 这类词", "due words locked in title");
  assert.equal(L.maskInline("sheepish cat", ["sheep"]), "sheepish cat",
    "whole-word only, no substring masking");
  assert.equal(L.maskInline("Good morning!", ["good", "good morning"]),
    "\uD83D\uDD12!", "longest phrase wins");
  assert.ok(app.includes("L.maskInline(r.title, dueTerms)"),
    "resource titles masked in list and detail");
  assert.ok(!app.includes("${esc(r.title)}"), "raw resource title never rendered");
}
console.log("resource-title-masking 1.2.32 regressions ok");

/* records-notes-masking 1.2.33: ledger/weak/wrong rows locked due
   answers, but the user's own daily notes in 记录 rendered raw —
   hardWords are exactly the words most likely due today, and the
   pattern/cause lines quote them, so the answer was readable pre-test. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("L.maskInline(S.notes[d].hardWords.join"),
    "own hard words masked in records");
  assert.ok(app.includes("L.maskInline(S.notes[d].pattern, [...due])"),
    "own pattern sentence masked in records");
  assert.ok(app.includes("L.maskInline(S.notes[d].cause, [...due])"),
    "own cause note masked in records");
  assert.ok(app.includes("L.maskInline(l.title, [...due])"),
    "daily log titles masked in records");
  assert.ok(!app.includes("${esc(S.notes[d].pattern)}"),
    "raw own note never rendered");
}
console.log("records-notes-masking 1.2.33 regressions ok");

/* wrong-prompt-masking 1.2.34: records locked a due wrong item's answer
   column but rendered its prompt raw — and prompts often quote the
   answer verbatim ("姐妹…（sister）", "moth__（妈妈 mother）"). The quiz
   「看题目与讲解」 list likewise showed due questions in full. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('locked ? inlineIcon("lock") : esc(L.maskInline(w.prompt, [...due]))'),
    "due wrong prompt locked in records");
  assert.ok(!app.includes("<td>${esc(w.prompt)}</td>"),
    "raw wrong prompt never rendered");
  assert.ok(app.includes("function quizReviewLocked(q)"),
    "quiz review lock helper present");
  assert.ok(app.includes("quizReviewLocked(q)"),
    "quiz review list locks due questions");
  // Real content really has answer-quoting prompts (the leak was live).
  const quoting = quiz.sets.flatMap(s => s.questions)
    .filter(q => q.answer.length >= 2 && q.prompt.includes(q.answer));
  assert.ok(quoting.length >= 3,
    "content has prompts quoting their answer: " + quoting.length);
}
console.log("wrong-prompt-masking 1.2.34 regressions ok");

/* account-switch-sync-hold 1.2.35: logging into a fresh account used to
   silently upload the previous account's local progress into it (meta
   reset + cloud-empty -> upload), and a backup imported while logged
   in was uploaded over the cloud by the next auto-sync before the user
   picked which copy to keep. foreignLocal/syncHold must turn any auto
   upload/download into a conflict until the explicit buttons clear it. */
{
  const T = h => "2026-12-19T" + h + ":00:00Z";
  // Foreign local progress + empty cloud: was "upload", must conflict.
  assert.deepEqual(Sync.decideSync({ cloudHasState: false,
    localHasProgress: true, localPending: true, foreignLocal: true }),
    { action: "conflict", reason: "account-switch" });
  // Foreign local + cloud progress that would download over it: conflict.
  assert.equal(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("12"), lastSyncedCloudUpdatedAt: T("10"),
    localUpdatedAt: T("10"), localHasProgress: true,
    foreignLocal: true }).action, "conflict");
  // Import hold: cloud unchanged + pending was "upload", must conflict.
  assert.deepEqual(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("10"), lastSyncedCloudUpdatedAt: T("10"),
    localUpdatedAt: T("12"), localHasProgress: true,
    localPending: true, syncHold: true }),
    { action: "conflict", reason: "sync-hold" });
  // Identical copies stay in-sync even under a hold (nothing to protect).
  assert.equal(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("10"), localHasProgress: true, sameState: true,
    foreignLocal: true }).action, "none");
  // Guest progress (no foreign/hold) still claims an empty cloud.
  assert.equal(Sync.decideSync({ cloudHasState: false,
    localHasProgress: true }).action, "upload");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function scheduleSync()") && app.includes("never triggered"),
    "no-login: sync retained dormant, import never uploads");
  assert.ok(app.includes("meta.foreignLocal = true"),
    "account switch with local progress sets foreignLocal");
  assert.ok(app.includes("foreignLocal: !!meta.foreignLocal") &&
    app.includes("syncHold: !!meta.syncHold"),
    "auto-sync passes the holds to decideSync");
  assert.ok(app.includes("云端还没有进度，本机进度先原样保留"),
    "用云端 with empty cloud under a hold refuses instead of fake success");
}
console.log("account-switch-sync-hold 1.2.35 regressions ok");

/* bedtime-listening-unlearned 1.2.36: bedtime vocab items were filtered
   against the carry queue, but listening lines only against due terms,
   so Day2's "Look at page ten." played (and showed in the list) while
   ten..twenty were still queued untaught. Functional coverage in
   dom-boot; here pin that the listening branch consults unlearned too. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const bedFn = app.slice(app.indexOf("function bedtimeList()"),
    app.indexOf("let bedtimeState"));
  assert.ok(bedFn.includes("[...masked, ...unlearned].some(t => L.containsTerm(ln.en, t))"),
    "bedtime listening lines exclude unlearned carry words");
}
console.log("bedtime-listening-unlearned 1.2.36 regressions ok");

/* recording-mic-orphan 1.2.37: advancing past the card that owns the
   record button (vocab phase 2 -> 3 has no record UI at all) left the
   mic running with nowhere to stop it; backgrounding the app did too,
   and a forgotten recording had no duration cap. A stale onstop could
   also clobber a newer recording's button/clip. Functional coverage in
   dom-boot; here pin the guards. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('["phoneme-next", "vocab-next", "vocab-word-done"].includes(name)') &&
    app.includes("stopRecording();"),
    "advancing past the record card stops the mic");
  assert.ok(app.includes("if (document.hidden) { clearTimeout(gameTimer); stopRecallTick(); stopReadingTick(); clearBedtimeTick(); stopRecording();"),
    "backgrounding stops the mic");
  assert.ok(app.includes("REC_MAX_MS = 60000") &&
    app.includes("recTimer = setTimeout"),
    "recording auto-stops at one minute");
  assert.ok(app.includes("if (recorder !== rec) return;"),
    "stale onstop cannot clobber a newer recording");
}
console.log("recording-mic-orphan 1.2.37 regressions ok");

/* records-learned-ledger 1.2.38: the records page listed the whole
   ledger under 学过的内容（27 条） for a brand-new user — the fake count
   1.2.31 removed from the profile, plus unlearned terms/meanings
   readable before they were taught. Rows must be only items actually
   reached (finished vocab/pattern steps, learned symbols, or already
   review-tested), and the header counts those rows. Functional
   coverage in dom-boot; here pin the filter. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function learnedLedgerItems()"), "learned ledger filter exists");
  assert.ok(app.includes("学过的内容<small>") && app.includes("<span class=\"menu-value\">${learnedLedger.length} 条</span>"),
    "records header counts learned rows, not the whole ledger");
  assert.ok(!app.includes("CONTENT.ledger.length} 条"),
    "ledger total no longer shown as learned");
  assert.ok(app.includes("const ledgerRows = learnedLedger.map"),
    "records rows come from the learned filter");
}
console.log("records-learned-ledger 1.2.38 regressions ok");

/* import-confirm 1.2.39: a valid-but-old (or empty) backup replaced
   current local progress instantly with no confirmation — as a guest
   that loss was irreversible. Restoring over real, different progress
   must ask first (showing the backup date); a fresh phone or an
   identical backup restores without friction. A huge wrong file was
   also read whole into memory. Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function importNeedsConfirm(current, restored)"),
    "import confirm guard exists");
  assert.ok(app.includes("Sync.hasProgress(current) && !Sync.sameState(normalized, restoredNorm)"),
    "confirm only when real progress would change (both sides sanitized first)");
  assert.ok(app.includes("已取消恢复，你现在的进度没有动。"),
    "cancelling import keeps progress and says so");
  assert.ok(app.includes("file.size > 20 * 1024 * 1024"),
    "oversized wrong file refused before reading");
  assert.ok(app.includes("new FileReader()"),
    "import falls back when file.text is unavailable");
}
console.log("import-confirm 1.2.39 regressions ok");

/* stale-vocab-words 1.2.40: a breakpoint word removed by a content
   update / old backup was filtered out of the render but not out of
   s.words, so shadow/quiz/spell taps indexed the unfiltered list and
   crashed on the missing word (or graded a different word than shown).
   The breakpoint itself must be pruned, idx kept on the same surviving
   word, and an in-flight retest rebuilt. Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("const knownWords = knownIdx.map"),
    "stale vocab words pruned from breakpoint");
  assert.ok(app.includes("const curPos = knownIdx.indexOf(s.idx)") &&
    app.includes("else if (curPos >= 0) s.idx = curPos;"),
    "idx stays on the same surviving entry (by index, not spelling)");
  assert.ok(app.includes("if (s.retest) { s.retest = null; s.idx = knownWords.length; }"),
    "retest rebuilt over surviving words");
}
console.log("stale-vocab-words 1.2.40 regressions ok");

/* future-timestamps 1.2.41: a breakpoint synced/imported from a
   fast-clock device carries readAt/deadline in the future. Reading
   then waited hours-to-days for its next-segment button (far-future
   stamps overflow setTimeout into a re-render loop), and 15s recall
   with a missing/far-future deadline armed a ~0ms timer and graded an
   instant timeout. Both must restart their wait instead. Functional
   coverage in dom-boot; here pin the guards. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("s.readAt > nowMs"),
    "future reading start restarts the wait");
  assert.ok(app.includes("!s.deadline || s.deadline > nowMs + 15000"),
    "missing/far-future recall deadline restarts the round");
}
console.log("future-timestamps 1.2.41 regressions ok");

/* due-ledger-learned-only 1.2.42: the shared ledger grows daily, but
   due review and the game pool took the WHOLE ledger by dueDate, so a
   fresh or behind learner (missed a day, still on Day1) was graded on
   words/grammar/symbols never taught to them. Both must go through
   learnedLedgerItems(). Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("for (const item of learnedLedgerItems())"),
    "due review only from learned ledger items");
  assert.ok(!app.includes("for (const item of CONTENT.ledger)"),
    "due review never scans whole ledger");
  assert.ok(app.includes("for (const x of learnedLedgerItems()) if (x.kind === \"vocab\""),
    "game pool only learned ledger vocab");
}
console.log("due-ledger-learned-only 1.2.42 regressions ok");

/* future-activity-dates 1.2.43: activity/quiz/review dates in the future
   (fast-clock device synced or imported, then the clock corrected) were
   kept verbatim, so 累计学习天数 counted days not lived yet — including in
   the public profile summary — and a finished quiz showed a future date.
   Sanitize drops future activity/review stamps and blanks future quiz
   dates; computeStats never counts a future day. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false,
    profile: Sync.defaultProfile(), _meta: { updatedAt: null } };
  const today = L.todayStr();
  const cleaned = Sync.sanitizeState({
    activityDates: ["2020-01-01", today, "2999-01-01"],
    lastReviewDate: "2999-01-01",
    quizDone: { 1: { score: 5, total: 10, date: "2999-01-01" },
                2: { score: 6, total: 10, date: today } } }, defaults);
  assert.deepEqual(cleaned.activityDates, ["2020-01-01", today],
    "future activity day dropped, real days kept");
  assert.equal(cleaned.lastReviewDate, undefined, "future review stamp dropped");
  assert.equal(cleaned.quizDone[1].date, "", "future quiz date blanked");
  assert.equal(cleaned.quizDone[2].date, today, "today quiz date kept");
  assert.equal(Sync.computeStats(cleaned, 0).days, 2, "stats count real days only");
  assert.equal(Sync.computeStats(
    { activityDates: [today, "2999-01-01", "junk"] }, 0).days, 1,
    "computeStats ignores future/junk days even unsanitized");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("S.activityDates.filter(d => d <= today).length"),
    "records total excludes future days");
}
console.log("future-activity-dates 1.2.43 regressions ok");

/* stale-quiz-ids 1.2.44: a content update removing quiz questions
   mid-breakpoint only filtered ids and clamped the positional idx, so
   unanswered questions were skipped (or answered ones re-asked),
   feedback for a removed question rendered with the next question's
   answer, and score could finish above the total (5/4). idx is now
   recomputed from surviving answered ids, removed-current feedback is
   dropped, and score/skipped are clamped to the surviving total.
   Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("const survivingAnswered = [...new Set(answered)]"),
    "quiz idx recomputed from surviving answered ids");
  assert.ok(app.includes("if (currentGone) s.feedback = null;"),
    "feedback for removed question dropped, not shown with next answer");
  assert.ok(app.includes("s.score = Math.min(s.score || 0, attempted);"),
    "quiz score never exceeds attempted total");
}
console.log("stale-quiz-ids 1.2.44 regressions ok");

/* stale-step-content 1.2.45: pattern/listening/reading breakpoints are
   positional (idx/qIdx/seg/phase, played/shadowed, tries/qWrong), so a
   content update removing/reordering items mid-step skipped unanswered
   questions, credited lines never heard, and revealed the new item's
   answer via carried tries/qWrong; a corrupt listening phase 4-6 also
   rendered "第 6/4 小步：undefined". Each step now fingerprints its own
   lesson content in the breakpoint (sanitizeSub must keep the key, or
   every load/sync would silently re-adopt changed content) and restarts
   only that step's micro-progress on a mismatch. Functional coverage in
   dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function guardStepContent(s, parts, reset)"),
    "step content fingerprint guard exists");
  assert.ok(app.includes("guardStepContent(s, lesson.patterns"),
    "pattern step guarded");
  assert.ok(app.includes("guardStepContent(s, li,"),
    "listening step guarded");
  assert.ok(app.includes("guardStepContent(s, rd,"),
    "reading step guarded");
  assert.ok(app.includes("s.phase = Math.min(3, s.phase || 0);"),
    "listening phase clamped to four real phases");
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], resume: null, seeded: false,
    started: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const cleaned = Sync.sanitizeState({
    resume: { day: 1, stepIdx: 4,
      sub: { phase: 1, qIdx: 1, contentKey: "123:abc" } } }, defaults);
  assert.equal(cleaned.resume.sub.contentKey, "123:abc",
    "sanitize keeps breakpoint contentKey across load/sync/import");
}
console.log("stale-step-content 1.2.45 regressions ok");

/* stale-game-queue 1.2.46: pruning game terms a content update removed
   only filtered the queue while pos stayed positional, so a removed
   earlier term skipped the current word unanswered and a removed
   current term left its feedback sheet showing the next word's
   answer/meaning. pos is now recomputed from surviving terms and a
   removed current term drops its feedback/cached options.
   Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("const survivingBefore = s.queue.slice(0, s.pos)"),
    "game pos recomputed from surviving terms");
  assert.ok(app.includes("if (s.queue[s.pos] !== currentTerm)"),
    "removed current game term detected");
  assert.ok(app.includes("if (!s.queue.length || s.pos >= s.queue.length)"),
    "empty/exhausted game queue reshuffles without stale feedback");
}
console.log("stale-game-queue 1.2.46 regressions ok");

/* stale-review-queue 1.2.47: review queue snapshots whose source item
   was removed (ledger entry deleted by a content update, weak/wrong
   gone) rendered from the snapshot and crashed on answering when
   rescheduling the missing record. Removed items are pruned, idx
   follows the surviving current item, removed-current feedback is
   dropped, and applyReviewResult guards missing sources.
   Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("const reviewItemExists = ref =>"),
    "review queue items checked against live sources");
  assert.ok(app.includes("const prunedQueue = s.queue.filter(reviewItemExists)"),
    "removed review items pruned");
  assert.ok(app.includes("if (!it.data) { touchActivity(); save(); return; }"),
    "reschedule guards missing source item");
}
console.log("stale-review-queue 1.2.47 regressions ok");

/* stale-phoneme-batch 1.2.48: the phoneme breakpoint is positional
   (idx/shadow/percept) but had no content fingerprint, so a content
   update changing the current batch's symbols carried the old batch's
   shadow count and percept passes onto symbols never heard. The batch
   is fingerprinted like pattern/listening/reading. Functional
   coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("guardStepContent(s, batch.items, () => {"),
    "phoneme batch fingerprinted against content updates");
}
console.log("stale-phoneme-batch 1.2.48 regressions ok");

/* input-preserve-context 1.2.49: render() preserved typed inputs by id
   alone and only into an empty field. A correct pattern sentence was
   carried into the substitution box (the one sentence that must differ),
   while edits to prefilled profile/email fields — including clearing
   them — were overwritten by the old saved value on a background
   re-render. Preserve only within the same page/question context, and
   let the typed value (even empty) win there. Functional coverage in
   dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function inputContextKey()"),
    "typed-input preservation is context-aware");
  assert.ok(app.includes("if (context === lastInputContext)"),
    "typed inputs restored only in the same context");
  assert.ok(!app.includes("if (el && el.value) typed[id] = el.value;"),
    "cleared prefilled fields stay cleared");
  assert.ok(!app.includes("if (el && !el.value) el.value = typed[id];"),
    "edited prefilled fields are not overwritten by saved values");
}
console.log("input-preserve-context 1.2.49 regressions ok");

/* reading-slow-reader 1.2.50: the reading wait restarted whenever a
   re-render found readAt older than needSec+30s, so reading a segment
   carefully for a minute (or a short interruption) made the earned
   下一段 button vanish. Only an overnight-scale leave restarts it.
   Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("nowMs - s.readAt > 12 * 3600 * 1000"),
    "reading wait only restarts after overnight leave");
  assert.ok(!app.includes("nowMs - s.readAt > (needSec + 30) * 1000"),
    "slow reader no longer loses next-segment button");
}
console.log("reading-slow-reader 1.2.50 regressions ok");

/* shadow-double-tap 1.2.51: shadow-count buttons re-render in the same
   spot but were missing from TAP_LOCKED, so a double-tap instantly
   filled the 跟读遍数 (2-3) while the second speak() cancelled the
   first — requirement met without shadowing. Bedtime toggle and
   notes-save had the same double-tap hazard. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const locked = app.slice(app.indexOf("const TAP_LOCKED"),
    app.indexOf("];", app.indexOf("const TAP_LOCKED")));
  for (const name of ["phoneme-shadow", "vocab-shadow-slow",
      "vocab-shadow-normal", "vocab-example-shadow", "listen-play",
      "listen-shadow", "bedtime-toggle", "notes-save"])
    assert.ok(locked.includes('"' + name + '"'),
      name + " double-tap locked");
}
console.log("shadow-double-tap 1.2.51 regressions ok");

/* nav-double-tap 1.2.52: page-changing taps (back/nav) were missing
   from TAP_LOCKED — ← 返回 is in the same top-left spot on every
   sub-page, so a double-tap in a two-level page went back two levels
   at once; a menu double-tap could land on the next page's menu
   button and jump one page further. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const locked = app.slice(app.indexOf("const TAP_LOCKED"),
    app.indexOf("];", app.indexOf("const TAP_LOCKED")));
  for (const name of ["back", "nav"])
    assert.ok(locked.includes('"' + name + '"'),
      name + " double-tap locked");
}
console.log("nav-double-tap 1.2.52 regressions ok");

/* records-cross-row-masking 1.2.53: a word due in one records row
   (ledger hello due today) still showed in rows whose own date is
   later (weak hello due tomorrow, pronunciation row naming hello),
   leaking the answer before today's test. Cross-row due terms lock
   the whole row; other due terms in meaning/category are masked. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("L.containsTerm(x.term, t)"),
    "ledger row locks when its term contains a due term");
  assert.ok(app.includes("L.containsTerm(w.term, t)"),
    "weak row locks when its term is due in another row");
  assert.ok(app.includes("L.maskInline(c.category, [...due])"),
    "category row masks due terms");
}
console.log("records-cross-row-masking 1.2.53 regressions ok");

/* logout-refresh 1.2.54: logout was the only account operation that
   never refreshed an expired access token, so 退出所有设备 after the
   token expired (idle >1h, or boot sync failed transiently) was
   rejected by the server, other devices stayed signed in, and the
   local session was already cleared so the UI's "联网后再点一次"
   could never be done. Refresh first, like every other operation. */
{
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  store.set("ielts7-session-v1", JSON.stringify(
    { access_token: "old-expired", refresh_token: "r1",
      expires_at: Math.floor(Date.now() / 1000) - 3600,
      user: { id: "u1", email: "a@b.c" } }));
  const seen = [];
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage, fetch: async (url, opts) => {
        seen.push([url, opts && opts.headers && opts.headers.Authorization]);
        if (url.includes("grant_type=refresh_token"))
          return { ok: true, status: 200, text: async () => JSON.stringify(
            { access_token: "new-token", refresh_token: "r2",
              expires_in: 3600, user: { id: "u1", email: "a@b.c" } }) };
        if (url.includes("/auth/v1/logout"))
          return opts.headers.Authorization === "Bearer new-token"
            ? { ok: true, status: 204, text: async () => "" }
            : { ok: false, status: 401,
                text: async () => JSON.stringify({ message: "invalid JWT" }) };
        return { ok: false, status: 404, text: async () => "{}" };
      } });
  const r = await acct.logout("global");
  assert.equal(r.serverConfirmed, true,
    "expired-token global logout refreshes first and confirms");
  assert.ok(seen.some(([u]) => u.includes("grant_type=refresh_token")),
    "logout refreshed the expired token");
  assert.equal(acct.currentUser(), null, "local session still cleared");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(!app.includes("联网后可以再点一次"),
    "UI no longer promises an impossible retry after local logout");
}
console.log("logout-refresh 1.2.54 regressions ok");

/* profile-emoji 1.2.55: nickname/bio were truncated by UTF-16 code
   unit, so an emoji straddling the 30/120 boundary left a lone
   surrogate in the profile — broken fallback-avatar glyph and
   invalid-unicode JSON that failed every profile push (visibility
   back to private never reached the cloud). Truncate by character
   and drop lone surrogates already present. */
{
  const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  const p = Sync.normalizeProfile({
    nickname: "a".repeat(29) + "😀b",
    bio: "b".repeat(119) + "😀x" });
  assert.ok(!lone.test(p.nickname), "nickname has no lone surrogate");
  assert.equal([...p.nickname].length, 30, "nickname keeps 30 whole characters");
  assert.ok(p.nickname.endsWith("😀"), "boundary emoji kept whole");
  assert.ok(!lone.test(p.bio), "bio has no lone surrogate");
  assert.equal([...p.bio].length, 120, "bio keeps 120 whole characters");
  assert.equal(Sync.normalizeProfile({ nickname: "😀小明" }).nickname, "😀小明",
    "emoji-first nickname intact");
  assert.equal(Sync.normalizeProfile({ nickname: "a\ud83db" }).nickname, "ab",
    "pre-existing lone surrogate dropped");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("avatarInitial(pr.nickname)"),
    "fallback avatar initial is a whole grapheme");
  assert.ok(!app.includes(".slice(0, 30)") && !app.includes(".slice(0, 120)"),
    "no code-unit truncation of nickname/bio left in app");
}
console.log("profile-emoji 1.2.55 regressions ok");

/* local-deleted-stale 1.2.56: after 删除本机数据, learning fresh and
   uploading (cloud empty, or 用本机进度 after the conflict) re-established
   sync but never cleared the localDeleted hold — pushAll cleared
   cloudDeleted/syncHold/foreignLocal only. The next cloud-side change
   (other device learns and uploads) then decided "download" but was
   blocked as local-deleted forever, with a misleading 本机数据已删除
   status, stranding the cloud progress. An upload that lands (and an
   identical-copies in-sync) makes the deletion hold moot, like the
   download path already did. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const pushSeg = app.slice(app.indexOf("async function pushAll"),
    app.indexOf("async function pullAll"));
  assert.ok(pushSeg.includes("delete meta.localDeleted"),
    "a landed upload clears the localDeleted hold");
  assert.ok(pushSeg.includes("delete meta.cloudDeleted"),
    "a landed upload still clears the cloudDeleted hold");
  const inSyncSeg = app.slice(app.indexOf('decision.reason === "in-sync"'),
    app.indexOf('decision.reason === "in-sync"') + 700);
  assert.ok(inSyncSeg.includes("delete m2.localDeleted") &&
            inSyncSeg.includes("delete m2.cloudDeleted"),
    "identical copies clear stale deletion holds");
  // The hold itself still works before sync is re-established.
  const T = h => `2026-12-19T${h}:00:00.000Z`;
  assert.deepEqual(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("10"), lastSyncedCloudUpdatedAt: T("09"),
    localUpdatedAt: T("09"), localHasProgress: true, localDeleted: true }),
    { action: "none", reason: "local-deleted" },
    "hold still blocks download while it is genuinely on");
  assert.equal(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("10"), lastSyncedCloudUpdatedAt: T("09"),
    localUpdatedAt: T("09"), localHasProgress: true }).action, "download",
    "once the hold is cleared the cloud change downloads normally");
}
console.log("local-deleted-stale 1.2.56 regressions ok");

/* cross-day-foreground 1.2.57: the PWA is resumed, not reloaded.
   Left open on 记录/资料 overnight, yesterday's render stayed up in
   the morning: a word that became due today still showed term+meaning
   before its test, greeting/streak/due counts were yesterday's, and
   bedtime kept yesterday's list. render() now stamps renderedOnDate;
   refreshIfNewDay() re-renders once when the Shanghai date rolls
   over (foreground resume + a minute tick for sitting open past
   midnight) and stops yesterday's bedtime list. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("renderedOnDate = L.todayStr()"),
    "render stamps the Shanghai date it was built for");
  const seg = app.slice(app.indexOf("function refreshIfNewDay"),
    app.indexOf("function refreshIfNewDay") + 700);
  assert.ok(seg.includes("renderedOnDate === L.todayStr()") &&
            seg.includes("stopBedtime()") && seg.includes("render()"),
    "new day re-renders once and stops yesterday's bedtime list");
  const vis = app.slice(app.indexOf('"visibilitychange"'),
    app.indexOf('"visibilitychange"') + 560);
  assert.ok(vis.includes("refreshIfNewDay()"),
    "foreground resume checks for a new day");
  assert.ok(app.includes("setInterval(refreshIfNewDay, 60000)"),
    "sitting open past midnight is caught by the minute tick");
}
console.log("cross-day-foreground 1.2.57 regressions ok");

/* update-precache-race 1.2.58: clicking 点此更新 right after a release,
   reg.update() finds the new worker still INSTALLING (precaching), so
   reg.waiting was null and no SKIP_WAITING was sent — yet the click
   still deleted every own cache except the new version's, which did
   not hold a shell yet. Losing network during the reload then left
   nothing to open offline. reg.update() also had no timeout (hung
   network = button stuck on 更新中…), and a foreground checkUpdate
   mid-click re-bound/re-enabled the button under the running update. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("async function checkUpdate"),
    app.indexOf("/* ---------- boot ---------- */"));
  assert.ok(seg.indexOf("if (updateReloading) return;") > -1 &&
            seg.indexOf("if (updateReloading) return;") <
              seg.indexOf("bindUpdateFallback();"),
    "checkUpdate does not re-bind the banner mid-update");
  assert.ok(seg.includes("reg.installing") &&
            seg.includes('"statechange"') &&
            seg.includes('installing.state === "installed"'),
    "update click waits (bounded) for the installing worker");
  assert.ok(seg.includes("Promise.race([reg.update()"),
    "reg.update() wait is capped so a hung network cannot stick the button");
  assert.ok(seg.includes("keepReady") &&
            seg.includes('keepCache.match("index.html")') &&
            seg.includes("if (keepReady)"),
    "stale caches drop only once the new precache holds a shell");
  assert.ok(seg.includes("names.includes(keep)"),
    "keep-cache probe does not create an empty cache");
}
console.log("update-precache-race 1.2.58 regressions ok");

/* avatar-image-guard 1.2.59: a transparent PNG avatar composited onto
   JPEG's black background (black-box avatar), a huge photo file was
   decoded whole with no size cap (tab freeze/OOM on the phone, same
   hazard the backup import already guards), and a null canvas context
   threw inside onload with no message at all. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function processAvatar"),
    app.indexOf("let syncTimer"));
  assert.ok(seg.includes("file.size > 20 * 1024 * 1024"),
    "oversized avatar file rejected before decode");
  assert.ok(seg.indexOf("file.size") < seg.indexOf("new Image"),
    "size check runs before any image decode");
  assert.ok(seg.includes('fillStyle = "#ffffff"') &&
            seg.indexOf("fillRect") < seg.indexOf("drawImage"),
    "white background painted before drawImage so transparency is not black");
  assert.ok(seg.includes("if (!ctx") && seg.includes("img.width"),
    "null context / zero-size image fail with a message, not silently");
}
console.log("avatar-image-guard 1.2.59 regressions ok");

/* enter-key-forms 1.2.60: bind() promises phone-keyboard return submits
   instead of doing nothing, and answer inputs do — but the form inputs
   (new password, profile nickname/bio, daily-note fields) were missing
   from ENTER_ACT, so return only blurred the field: typing a new
   password and pressing return looked like nothing happened, and the
   note fields could not be tabbed through with the keyboard. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("const ENTER_ACT"),
    app.indexOf("function stopBedtime"));
  assert.ok(seg.includes('"profile-bio": "profile-save"'),
    "return in profile bio saves the profile");
  assert.ok(seg.includes('"profile-nickname": "profile-bio"') &&
            seg.includes('"note-w0": "note-w1"') &&
            seg.includes('"note-w1": "note-w2"') &&
            seg.includes('"note-w2": "note-pattern"') &&
            seg.includes('"note-pattern": "note-cause"'),
    "return moves to the next field in profile and note forms");
  const bindSeg = app.slice(app.indexOf("function bind()"),
    app.indexOf("let lastTap"));
  assert.ok(bindSeg.includes("ENTER_NEXT[inp.id]") &&
            bindSeg.includes(".focus()"),
    "bind() focuses the next field on return");
  assert.ok(!app.includes('id="new-password"'), "no password form left");
}
console.log("enter-key-forms 1.2.60 regressions ok");

/* avatar-pick-ios 1.2.61: boss on iPhone tapped 换一张头像照片 and
   nothing happened — the button programmatic-clicked a hidden
   (display:none) file input, which iOS Safari/PWA refuses to open.
   Visible labels must trigger a visually-hidden (not display:none)
   input, and the big avatar itself is tappable too. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = app.slice(app.indexOf("function renderProfile"),
    app.indexOf("function captureProfileInputs"));
  assert.ok(seg.includes('<label class="btn-like profile-row" for="avatar-input"><span>换一张头像照片</span>'),
    "avatar button is a label bound to the file input");
  assert.ok(seg.includes('<label class="avatar-pick" for="avatar-input"') &&
            seg.includes("点头像换照片"),
    "big avatar itself tappable with hint");
  assert.ok(seg.includes('<input type="file" id="avatar-input" class="visually-hidden-input" accept="image/*">'),
    "avatar input visually hidden, accept image kept");
  assert.ok(!seg.includes("hidden>") && !app.includes('data-act="avatar-pick"') &&
            !app.includes('getElementById("avatar-input").click()'),
    "no hidden input / programmatic click left for avatar pick");
  assert.ok(seg.includes('data-act="avatar-remove"'),
    "remove-avatar button kept");
  const vh = css.slice(css.indexOf(".visually-hidden-input"),
    css.indexOf(".avatar-pick"));
  assert.ok(vh.includes("position:absolute") && vh.includes("opacity:0") &&
            !vh.includes("display:none"),
    "visually-hidden input is not display:none");
}
console.log("avatar-pick-ios 1.2.61 regressions ok");

/* import-pick-ios 1.2.62: backup restore had the same iOS bug as the
   avatar pick (1.2.61) — a button programmatic-clicked a hidden
   (display:none) file input, so on iPhone 从备份文件恢复进度 could not
   open the file picker at all. Visible label + visually-hidden input. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('<label class="rec-action" for="import-input"><span>从备份文件恢复进度</span>'),
    "import button is a label bound to the file input");
  assert.ok(app.includes('<input type="file" id="import-input" class="visually-hidden-input" accept=".json,.txt,application/json,text/plain">'),
    "import input visually hidden, accept json kept");
  assert.ok(!app.includes('data-act="import-file"') &&
            !app.includes('getElementById("import-input").click()'),
    "no hidden input / programmatic click left for import pick");
}
console.log("import-pick-ios 1.2.62 regressions ok");

/* explicit-sync-queue 1.2.63: tapping 从云端恢复/上传本机进度 during an
   in-flight auto-sync queued it as a plain auto follow-up, which was
   dropped when the auto-sync ended in a conflict — the explicit choice
   silently never ran (and as auto it could upload over the cloud the
   user meant to restore from). 用云端/用本机 also called pullAll/pushAll
   directly, racing a concurrent auto-sync. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("syncQueuedMode") && app.includes("syncWaiters"),
    "queued sync keeps its mode and its waiters");
  assert.ok(app.includes('if (mode !== "auto" || !syncQueuedMode) syncQueuedMode = mode'),
    "explicit mode wins over queued auto");
  const seg = app.slice(app.indexOf('case "sync-use-cloud"'),
    app.indexOf('case "delete-cloud"'));
  assert.ok(seg.includes('await syncNow("pull")') &&
            seg.includes('await syncNow("push")') &&
            !seg.includes("await pullAll()") &&
            !seg.includes("await pushAll()"),
    "conflict choices go through the sync queue, not direct pull/push");
}
console.log("explicit-sync-queue 1.2.63 regressions ok");

/* auth-single-flight 1.2.64: change-password and logout had no busy
   guard (login/register/forgot did), so slow-network double taps fired
   concurrent requests — password changes could land out of order and
   the second logout reported a false 服务器没确认. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf('case "auth-logout"'),
    app.indexOf('case "sync-now"'));
  assert.ok((seg.match(/if \(authBusy\) break;/g) || []).length === 2,
    "logout and change-password both single-flight");
  assert.ok(seg.includes("正在退出…") && seg.includes("正在修改…"),
    "logout/change-password show progress");
  assert.ok(seg.includes("L.normalizePassword(pwEl.value) === pw"),
    "change-password success clears only the submitted value");
  assert.ok(!app.includes('data-act="auth-change-password"'),
    "no change-password button left");
}
console.log("auth-single-flight 1.2.64 regressions ok");

/* delete-vs-sync 1.2.65: cloud/local deletion ran concurrently with an
   in-flight auto-sync upload — the upload could land after the cloud
   deletion and re-create the deleted rows (pushAll cleared the
   cloudDeleted hold), or clear localDeleted so the next sync
   downloaded the cloud copy straight back. Double taps also fired
   two deletions. Deletion now queues through syncNow. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('mode === "delete-cloud"') &&
            app.includes('mode === "delete-local"'),
    "deletion modes run inside the sync queue");
  const seg = app.slice(app.indexOf('case "delete-cloud"'),
    app.indexOf('case "profile-save"'));
  assert.ok(seg.includes("if (deleteBusy) break;") &&
            seg.includes("deleteLocalNow()") &&
            !seg.includes("account.deleteCloudState()"),
    "local delete single-flight, direct local only");
  assert.ok(!app.includes('data-act="delete-cloud"'),
    "no cloud-delete button left");
}
console.log("delete-vs-sync 1.2.65 regressions ok");

/* import-vs-sync 1.2.66: restoring a backup while logged in sets
   syncHold + an "imported" conflict, but an upload already in flight
   landed afterwards and pushAll cleared both (and pushed the imported
   profile), so the next auto-sync silently uploaded the backup over
   the cloud. Import now bumps stateGen, cancels any queued sync, and
   in-flight landings keep the hold/conflict. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function applyImportedBackup(restored)") &&
            app.includes("stateGen++"),
    "import is a state replacement with a generation bump");
  const seg = app.slice(app.indexOf("function applyImportedBackup"),
    app.indexOf("function bindImportInput"));
  assert.ok(seg.includes("syncQueued = false") &&
            !seg.includes("syncHold"),
    "import cancels queued sync, local only");
  const push = app.slice(app.indexOf("async function pushAll()"),
    app.indexOf("async function pullAll()"));
  assert.ok(push.includes("const replaced = stateGen !== genAtStart") &&
            push.includes("if (replaced) return;"),
    "in-flight upload landing keeps import hold/conflict/profile");
}
console.log("import-vs-sync 1.2.66 regressions ok");

/* multi-tab 1.2.67: two windows share localStorage; an idle window
   holding stale state used to save it over progress made in the other
   window (and upload it). Windows now adopt a newer copy written on
   top of the exact base they last saw, ignore stale-base overwrites,
   and re-read on visibility resume in case events were missed. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function adoptExternalState(raw, oldRaw)") &&
            app.includes("oldRaw !== lastStateRaw"),
    "adoption requires the writer's base to match our last copy");
  assert.ok(app.includes('window.addEventListener("storage"') &&
            app.includes("e.key === LS_KEY"),
    "storage events from other windows are handled");
  assert.ok(app.includes("adoptExternalState(lsGet(LS_KEY))"),
    "visibility resume re-reads stored progress");
  const seg = app.slice(app.indexOf("function adoptExternalState"),
    app.indexOf("function touchActivity"));
  assert.ok(seg.includes("stateGen++") && seg.includes("syncQueued = false"),
    "adoption is a state replacement: in-flight/queued sync superseded");
}
console.log("multi-tab 1.2.67 regressions ok");

/* skip-toggle-double-tap 1.2.68: no-sound skip buttons re-render in the
   same spot for the next audio question, so a double-tap skipped two
   questions; toggle buttons flipped twice back; a double-tap on
   游客模式/开始学习 landed on the next page's start/game-mode button. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const locked = app.slice(app.indexOf("const TAP_LOCKED"),
    app.indexOf("];", app.indexOf("const TAP_LOCKED")));
  for (const name of ["quiz-skip-audio", "review-skip-audio", "listen-defer",
                      "review-submit", "review-giveup", "quiz-submit",
                      "game-mode", "game-switch", "game-spell-submit",
                      "vocab-reveal", "start", "welcome-guest", "welcome-login",
                      "voice", "phonetic-toggle", "vocab-how", "quiz-review",
                      "auth-toggle-password", "export", "rest-continue",
                      "resource"])
    assert.ok(locked.includes('"' + name + '"'),
      name + " double-tap locked");
}
console.log("skip-toggle-double-tap 1.2.68 regressions ok");

/* update-check-race 1.2.69: a checkUpdate fetch already in flight when
   the user tapped 点此更新/✕ resolved afterwards and re-enabled the
   button mid-update (or re-showed a just-dismissed banner, because the
   recheck had swapped in the hide-only fallback dismiss). Out-of-order
   checks could also hide a banner a newer check had just shown. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("async function checkUpdate"),
    app.indexOf("/* ---------- boot ---------- */"));
  assert.ok(seg.includes("const seq = ++checkUpdateSeq;"),
    "each update check takes a sequence number");
  assert.ok((seg.match(/seq !== checkUpdateSeq \|\| updateReloading/g) || []).length >= 2,
    "stale/in-flight check results are dropped after fetch and after json");
  assert.ok(seg.includes("bannerEl.hidden) bindUpdateFallback();"),
    "recheck does not swap handlers while the banner is visible");
  const fb = app.slice(app.indexOf("function bindUpdateFallback"),
    app.indexOf("let updateReloading"));
  assert.ok(fb.includes("if (updateReloading) return;"),
    "fallback update click cannot race a running update");
}
console.log("update-check-race 1.2.69 regressions ok");

/* avatar-decode-race 1.2.70: photo decoding is async — removing the
   avatar, picking another photo, replacing state (import/delete/adopt)
   or switching account before the decode landed let the stale photo
   resurrect a removed avatar / overwrite the newer pick / land on the
   wrong profile, and finishing off-page re-rendered the current page. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function processAvatar"),
    app.indexOf("let syncTimer"));
  assert.ok(seg.includes("const seq = ++avatarSeq;"),
    "each avatar pick takes a sequence number");
  assert.ok(seg.includes("seq !== avatarSeq || S !== stateAtPick"),
    "stale decode dropped after newer pick/remove/state replacement");
  assert.ok(seg.includes("userIdAtPick"),
    "decode landing after account switch is dropped");
  assert.ok(/case "avatar-remove":[\s\S]{0,220}avatarSeq\+\+;/.test(app),
    "removing the avatar invalidates an in-flight decode");
  assert.ok(seg.includes('if (view.name === "profile")'),
    "off-page decode finish does not re-render the current page");
}
console.log("avatar-decode-race 1.2.70 regressions ok");

/* recording-async-start 1.2.71: the mic stream is acquired before the
   MediaRecorder exists — creating/starting it throwing left the mic
   tracks open with no UI to close them; a permission denial landing
   after leaving the page alerted on the new page; and a re-render
   while permission was pending left the visible button saying
   录我的发音 while recording. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("async function toggleRecord"),
    app.indexOf("/* ---------- lesson / queue ---------- */"));
  assert.ok(seg.includes("let stream = null, started = false;"),
    "stream tracked outside the recorder setup");
  assert.ok(seg.includes("if (!started) {") &&
    seg.includes("stream.getTracks().forEach(t => t.stop());"),
    "start failure stops the mic tracks");
  assert.ok(seg.includes("if (seq === recSeq && !started)"),
    "stale permission failure after leaving stays silent");
  assert.ok(seg.includes("document.querySelector('[data-act=\"record\"]')"),
    "visible record button synced after async start");
}
console.log("recording-async-start 1.2.71 regressions ok");

/* multi-tab-session 1.2.72: the in-memory session fallback (for private
   mode) resurrected a session another window had logged out — stored
   key gone but memorySession still answered currentUser()/sync — and a
   slow logout finishing after another window logged in (different
   account) unconditionally cleared that newer session. */
{
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const mkA = fetch => Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage, fetch });
  const sess = (id, tok) => JSON.stringify({ access_token: "at-" + tok,
    refresh_token: "rt-" + tok,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id, email: id + "@b.c" } });
  const okRes = { ok: true, status: 200, text: async () => "{}" };
  // Login in this window, logout in another (key removed): no resurrection.
  let acct = mkA(async () => ({ ok: true, status: 200,
    text: async () => JSON.stringify({ access_token: "at-1",
      refresh_token: "rt-1", expires_in: 3600,
      user: { id: "u1", email: "u1@b.c" } }) }));
  await acct.login("u1@b.c", "secret1");
  assert.equal(acct.currentUser().id, "u1", "logged in");
  store.delete("ielts7-session-v1"); /* other window logged out */
  assert.equal(acct.currentUser(), null,
    "other-window logout is not resurrected from memory");
  // Slow logout, other window logs in as u2 meanwhile: u2 survives.
  store.set("ielts7-session-v1", sess("u1", "1"));
  acct = mkA(async url => {
    if (url.includes("/auth/v1/logout"))
      store.set("ielts7-session-v1", sess("u2", "2"));
    return okRes;
  });
  const r = await acct.logout("local");
  assert.equal(r.superseded, true, "logout reports it was superseded");
  assert.equal(acct.currentUser().id, "u2",
    "slow logout does not clear the newer login");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("ielts7-session-v1"),
    "session changes in another window re-render this one");
}
console.log("multi-tab-session 1.2.72 regressions ok");

/* import-read-race 1.2.73: reading a picked backup is async — a slow
   older pick overwrote a newer import, resurrected progress deleted
   while it read, or landed under a different account after a switch. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function bindImportInput"),
    app.indexOf("function renderResource"));
  assert.ok(seg.includes("const seq = ++importSeq;"),
    "each backup pick takes a sequence number");
  assert.ok(seg.includes("seq !== importSeq || S !== stateAtPick"),
    "stale backup dropped after newer pick/state replacement");
  assert.ok(seg.includes("userIdAtPick"),
    "backup landing after account switch is dropped");
  assert.ok(seg.includes("if (stale()) return;"),
    "stale backup read error stays silent");
}
console.log("import-read-race 1.2.73 regressions ok");

/* double-tap-leftovers 1.2.74: the last same-spot re-render buttons were
   missing from TAP_LOCKED — game-undo popped two letters, record started
   then instantly stopped, profile-visibility could flip back when the
   feedback banner shifted the row under the second half of the tap, and
   bedtime-min restarted the sleep timer. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const locked = app.slice(app.indexOf("const TAP_LOCKED"),
    app.indexOf("];", app.indexOf("const TAP_LOCKED")));
  for (const name of ["game-undo", "record", "profile-visibility", "bedtime-min"])
    assert.ok(locked.includes('"' + name + '"'),
      name + " double-tap locked");
}
console.log("double-tap-leftovers 1.2.74 regressions ok");

/* typing-focus 1.2.75: background re-renders preserved typed values but
   destroyed the focused input, closing the iOS keyboard mid-typing and
   losing the caret. render() now restores focus + selection, only in
   the same input context. Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function render()"),
    app.indexOf("function refreshIfNewDay()"));
  assert.ok(seg.includes("document.activeElement") &&
            seg.includes("PRESERVE_INPUTS.includes(active.id)"),
    "render remembers which preserved input has focus");
  assert.ok(seg.includes("el.focus({ preventScroll: true })") &&
            seg.includes("el.setSelectionRange(selStart, selEnd)"),
    "render restores focus and caret without scrolling");
  assert.ok(seg.indexOf("const el = document.getElementById(focusId)") >
            seg.indexOf("if (context === lastInputContext)"),
    "focus restored only in the same context, never stolen back");
}
console.log("typing-focus 1.2.75 regressions ok");

/* flow-scroll 1.2.76: flowShell scrolled to top on every render — each
   spell-letter / shadow tap and every background re-render while typing
   yanked the page up. Scroll to top only when the step/question context
   actually changes. Functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function flowShell"),
    app.indexOf("/* ---------- step 1: review"));
  assert.ok(seg.includes("lastFlowScrollKey") &&
            seg.includes("scrollKey !== lastFlowScrollKey"),
    "flowShell scrolls to top only on context change");
  assert.ok(!/bind\(\);\s*scrollPageTo\(0\);/.test(seg),
    "flowShell no longer unconditionally scrolls to top");
}
console.log("flow-scroll 1.2.76 regressions ok");

/* double-tap-profile-labels 1.2.77: profile-save / avatar-remove /
   listen-replay re-render with a layout shift (feedback banner appears,
   the remove button vanishes and the photo label stretches full-width),
   so the second half of a double-tap landed on 移除头像 or on the
   avatar/import <label> and popped the photo/file picker unasked.
   The label is not a [data-act] button, so TAP_LOCKED alone never
   guarded it; bind() must swallow a same-spot label click that is
   really the second half of the previous tap. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const locked = app.slice(app.indexOf("const TAP_LOCKED"),
    app.indexOf("];", app.indexOf("const TAP_LOCKED")));
  for (const name of ["avatar-remove", "profile-save", "listen-replay"])
    assert.ok(locked.includes('"' + name + '"'),
      name + " double-tap locked");
  const bindSeg = app.slice(app.indexOf("function bind()"),
    app.indexOf("let lastTap"));
  assert.ok(bindSeg.includes('label[for="avatar-input"]') &&
            bindSeg.includes('label[for="import-input"]'),
    "bind guards avatar/import picker labels");
  assert.ok(bindSeg.includes("preventDefault"),
    "same-spot label click is swallowed, picker does not pop");
}
console.log("double-tap-profile-labels 1.2.77 regressions ok");

/* duplicate-wrong-ids 1.2.78: imported/cloud wrong items sharing an id
   (or a generated w-imported-N colliding with a real one) made review
   grading find() the FIRST item every time — the second item's schedule
   never moved and it stayed due forever. Ids must come out unique, both
   items kept, and a stored review queue must not carry the same
   kind+id twice. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const cleaned = Sync.sanitizeState({ wrong: [
    { id: "w1", prompt: "Q1", answer: "a", status: "active", nextDate: "2026-12-19" },
    { id: "w1", prompt: "Q2", answer: "b", status: "active", nextDate: "2026-12-19" },
    { prompt: "Q3", answer: "c" },
    { id: "w-imported-2", prompt: "Q4", answer: "d" },
    { id: "w1", prompt: "Q5", answer: "e" }],
    resume: { day: 1, stepIdx: 0, sub: { queue: [
      { kind: "wrong", id: "w1", data: { prompt: "Q1", answer: "a" } },
      { kind: "wrong", id: "w1", data: { prompt: "Q2", answer: "b" } },
      { kind: "ledger", id: "w1", data: { term: "hello" } }] } } }, defaults);
  assert.equal(cleaned.wrong.length, 5, "duplicate-id wrong items are kept, not dropped");
  assert.equal(new Set(cleaned.wrong.map(w => w.id)).size, 5,
    "wrong ids unique after sanitize: " + cleaned.wrong.map(w => w.id).join(","));
  assert.equal(cleaned.wrong[0].id, "w1", "first item keeps its id");
  assert.deepEqual(cleaned.resume.sub.queue.map(q => q.kind + ":" + q.id),
    ["wrong:w1", "ledger:w1"], "stored review queue deduped by kind+id");
}
console.log("duplicate-wrong-ids 1.2.78 regressions ok");

/* weak-key-term 1.2.79: an imported/cloud weak entry whose map key
   differs from its term (hello -> goodbye) was graded against
   S.weak[data.term], which does not exist, so its schedule never moved
   and it stayed due forever. Sanitize re-keys weak by term and merges
   two entries for one term. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const cleaned = Sync.sanitizeState({ weak: {
    hello: { term: "goodbye", meaning: "再见", status: "active",
      nextDate: "2026-12-20", stage: 1, wrongCount: 2, correctCount: 1, streak: 1 },
    bye: { term: "goodbye", meaning: "", status: "conquered",
      nextDate: "2026-12-19", stage: 0, wrongCount: 3, correctCount: 4, streak: 3 },
    hi: { term: "hi", meaning: "嗨", status: "retired", nextDate: null } } }, defaults);
  assert.deepEqual(Object.keys(cleaned.weak).sort(), ["goodbye", "hi"],
    "weak re-keyed by term, duplicates merged");
  const g = cleaned.weak.goodbye;
  assert.ok(g && g.term === "goodbye" && g.meaning === "再见",
    "grading lookup S.weak[data.term] now finds the record");
  assert.equal(g.status, "active", "active beats conquered on merge");
  assert.equal(g.nextDate, "2026-12-19", "earliest due date wins on merge");
  assert.equal(g.wrongCount, 5, "wrong counts add on merge");
  assert.equal(g.correctCount, 5, "correct counts add on merge");
  assert.equal(cleaned.weak.hi.nextDate, null, "retired stays retired");
}
console.log("weak-key-term 1.2.79 regressions ok");

/* lesson-resume-vocab-index 1.2.80: lessonsProgress entries kept every
   extra field verbatim, so an imported/cloud prog.resume with
   vocabIndex -1 / "abc" / 1.5 fed startFlow an idx that indexes no word
   and crashed the vocab step on every open; a junk step also counted
   as past-phoneme in inferPhonemeOffset. Entries are rebuilt as
   {doneSteps, resume?} with a real step key and a clean index. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const cleaned = Sync.sanitizeState({ lessonsProgress: {
    1: { doneSteps: ["review", "phoneme"],
      resume: { step: "vocab", vocabIndex: -1 }, junk: { x: 1 } },
    2: { doneSteps: ["review"], resume: { step: "vocab", vocabIndex: "abc" } },
    3: { doneSteps: [], resume: { step: "junk-step", vocabIndex: 3 } },
    4: { doneSteps: ["review", "phoneme"],
      resume: { step: "vocab", vocabIndex: 2 } } } }, defaults);
  assert.deepEqual(cleaned.lessonsProgress[1],
    { doneSteps: ["review", "phoneme"], resume: { step: "vocab", vocabIndex: 0 } },
    "negative vocabIndex cleaned, junk fields dropped");
  assert.equal(cleaned.lessonsProgress[2].resume.vocabIndex, 0,
    "non-numeric vocabIndex cleaned to 0");
  assert.deepEqual(cleaned.lessonsProgress[3], { doneSteps: [] },
    "junk resume step dropped entirely");
  assert.equal(cleaned.lessonsProgress[4].resume.vocabIndex, 2,
    "a real breakpoint index survives");
}
console.log("lesson-resume-vocab-index 1.2.80 regressions ok");

/* breakpoint-sub-missing-fields 1.2.81: sanitizeSub drops a junk idx/phase
   but keeps the queue/ids/words it belonged to; renderReview/renderQuiz/
   renderVocab must default those counters instead of indexing undefined
   (dom-boot covers the renders). Lock the sanitized shape here. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const quiz = Sync.sanitizeState({ resume: { day: 1, stepIdx: 6,
    sub: { ids: [1, 2, 3], idx: -1, score: "x" } } }, defaults);
  assert.deepEqual(quiz.resume.sub, { ids: [1, 2, 3] },
    "junk quiz idx/score dropped, ids kept for render defaults");
  const vocab = Sync.sanitizeState({ resume: { day: 1, stepIdx: 2,
    sub: { words: ["hello"], idx: 0, phase: "x" } } }, defaults);
  assert.deepEqual(vocab.resume.sub, { idx: 0, words: ["hello"] },
    "junk vocab phase dropped, words kept for render defaults");
}
console.log("breakpoint-sub-missing-fields 1.2.81 regressions ok");

/* vocab-retest-missing-order 1.2.82: sanitizeSub keeps a retest object
   whose order was junk/missing; renderVocabRetest must rebuild the
   retest over all words instead of crashing on r.order.filter or
   reporting all-correct for an empty order (dom-boot covers renders).
   Lock the sanitized shape here. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const bad = Sync.sanitizeState({ resume: { day: 1, stepIdx: 2,
    sub: { words: ["hello", "goodbye"], idx: 2, retest: { order: "x" } } } }, defaults);
  assert.deepEqual(bad.resume.sub.retest, {},
    "junk retest order dropped, retest object kept for render rebuild");
  const empty = Sync.sanitizeState({ resume: { day: 1, stepIdx: 2,
    sub: { words: ["hello"], idx: 1, retest: { order: [-1, "x"], pos: 0, wrong: [] } } } }, defaults);
  assert.deepEqual(empty.resume.sub.retest.order, [],
    "all-junk retest order sanitizes to empty for render rebuild");
}
console.log("vocab-retest-missing-order 1.2.82 regressions ok");

/* quiz-empty-ids 1.2.83: all-junk quiz ids sanitize to [] (and a content
   update can remove every selected question); renderQuiz must reselect
   from the live set instead of completing the step unanswered
   (dom-boot covers renders). Lock the sanitized shape here. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const bad = Sync.sanitizeState({ resume: { day: 1, stepIdx: 6,
    sub: { ids: [-1, "x", null], idx: 0, score: 0, skipped: 0 } } }, defaults);
  assert.deepEqual(bad.resume.sub.ids, [],
    "all-junk quiz ids sanitize to empty for render reselection");
  assert.ok(app.includes("if (!s.ids.length && set.questions.length)"),
    "empty quiz selection reselects instead of completing");
}
console.log("quiz-empty-ids 1.2.83 regressions ok");

/* junk-number-coercion 1.2.85: Number("")/Number(false)/Number([]) are 0
   and Number(true) is 1, so junk numeric fields became real values: a
   phonemeOffset of "" sanitized to 0 (blocking inference, relearn
   finished symbols), resume day "" became day 0, sub idx true became 1.
   Only numbers and numeric strings count now. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  for (const junk of ["", "  ", false, true, [], {}]) {
    const cleaned = Sync.sanitizeState({ phonemeOffset: junk,
      lessonsProgress: { 1: { doneSteps: ["phoneme"] } } }, defaults);
    assert.equal(cleaned.phonemeOffset, null,
      "junk phonemeOffset " + JSON.stringify(junk) + " stays null for inference");
    assert.equal(L.inferPhonemeOffset({ phonemeOffset: junk,
      lessonsProgress: { 1: { doneSteps: ["phoneme"] } } }, lessons.lessons),
      lessons.lessons[0].phonemes.length,
      "junk phonemeOffset infers finished symbols, no relearn");
  }
  assert.equal(Sync.sanitizeState({ phonemeOffset: "6" }, defaults).phonemeOffset, 6,
    "numeric-string offset still counts");
  assert.equal(Sync.sanitizeState({ phonemeOffset: 6 }, defaults).phonemeOffset, 6,
    "real offset still counts");
  const badResume = Sync.sanitizeState(
    { resume: { day: "", stepIdx: "", sub: { idx: 0 } } }, defaults);
  assert.equal(badResume.resume, null, "empty-string resume day/step dropped");
  const sub = Sync.sanitizeState({ resume: { day: 1, stepIdx: 2,
    sub: { idx: true, batchOffset: "", currentQ: false, words: ["hello"] } } },
    defaults);
  assert.deepEqual(sub.resume.sub, { words: ["hello"] },
    "junk sub counters dropped, words kept");
  const realSub = Sync.sanitizeState({ resume: { day: 1, stepIdx: 2,
    sub: { idx: 1, batchOffset: "3", currentQ: 2 } } }, defaults);
  assert.deepEqual(realSub.resume.sub, { idx: 1, batchOffset: 3, currentQ: 2 },
    "real sub counters survive");
}
console.log("junk-number-coercion 1.2.85 regressions ok");

/* profile-pull-failure 1.2.86: pullAll swallowed a failed profile fetch
   (pullProfile().catch(() => null)), applied the cloud state and cleared
   pending, leaving the local profile — including public-vs-private —
   diverged from the cloud with nothing queued to retry it; a later
   upload could push a stale "public" back over a private setting made
   on another device. A missing profile row resolves null, so a
   rejection must fail the pull before anything is applied. */
{
  const seg = app.slice(app.indexOf("async function pullAll()"),
    app.indexOf("async function deleteCloudNow()"));
  assert.ok(seg.includes("const pr = await account.pullProfile();"),
    "profile pull failure propagates instead of being swallowed");
  assert.ok(!seg.includes("pullProfile().catch"),
    "no catch turning a failed profile pull into 'no profile'");
  assert.ok(seg.indexOf("account.pullProfile()") <
            seg.indexOf("S = Sync.sanitizeState(row.state"),
    "profile is fetched before cloud state is applied");
}
console.log("profile-pull-failure 1.2.86 regressions ok");

/* stale-access-token-401 1.2.87: local expiry is not proof the server
   still accepts the token — a slow device clock thinks an expired
   token is valid, so every sync failed with a raw "JWT expired" and
   never refreshed until the device clock caught up. A 401 now forces
   one refresh and retries once; an account switch mid-flight must
   never retry under the other account. */
{
  const valid = () => JSON.stringify({ access_token: "stale",
    refresh_token: "ref1", expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "u1", email: "a@b.c" } });
  const mk = (store, fetch) => Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) }, fetch });
  const okRefresh = { ok: true, status: 200, text: async () => JSON.stringify(
    { access_token: "fresh", refresh_token: "ref2", expires_in: 3600,
      user: { id: "u1", email: "a@b.c" } }) };
  const jwt401 = { ok: false, status: 401, text: async () =>
    JSON.stringify({ message: "JWT expired" }) };
  // 401 on a locally-valid token: refresh once, retry, succeed.
  let store = new Map([["ielts7-session-v1", valid()]]);
  let refreshes = 0;
  let acct = mk(store, async (url, opts) => {
    if (url.includes("grant_type=refresh_token")) { refreshes++; return okRefresh; }
    return opts.headers.Authorization === "Bearer stale" ? jwt401
      : { ok: true, status: 200, text: async () => "[]" };
  });
  assert.equal(await acct.pullState(), null,
    "401 on locally-valid token refreshes and retries");
  assert.equal(refreshes, 1, "exactly one forced refresh");
  // Refresh itself rejected: Chinese expired message, session cleared.
  store = new Map([["ielts7-session-v1", valid()]]);
  acct = mk(store, async url => url.includes("grant_type=refresh_token")
    ? { ok: false, status: 400, text: async () =>
        JSON.stringify({ error_code: "refresh_token_not_found" }) }
    : jwt401);
  await assert.rejects(acct.pullState(), /登录已过期/,
    "rejected forced refresh reports expired login in Chinese");
  assert.ok(!store.get("ielts7-session-v1"),
    "rejected forced refresh clears the session");
  // Account switched in another window during the 401: no retry under it.
  store = new Map([["ielts7-session-v1", valid()]]);
  let dataCalls = 0;
  acct = mk(store, async (url, opts) => {
    if (url.includes("grant_type=refresh_token")) return okRefresh;
    dataCalls++;
    store.set("ielts7-session-v1", JSON.stringify({ access_token: "other",
      refresh_token: "refX", expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "u2", email: "x@y.z" } }));
    return jwt401;
  });
  await assert.rejects(acct.pullState(), /登录已过期/,
    "account switch mid-401 does not retry");
  assert.equal(dataCalls, 1, "no data call under the other account");
  // Concurrent 401s share the one forced refresh.
  store = new Map([["ielts7-session-v1", valid()]]);
  refreshes = 0;
  acct = mk(store, async (url, opts) => {
    if (url.includes("grant_type=refresh_token")) {
      refreshes++; await new Promise(r => setTimeout(r, 20)); return okRefresh;
    }
    return opts.headers.Authorization === "Bearer stale" ? jwt401
      : { ok: true, status: 200, text: async () => "[]" };
  });
  const rs = await Promise.allSettled([acct.pullState(), acct.pullProfile()]);
  assert.ok(rs.every(r => r.status === "fulfilled"),
    "concurrent 401 retries both succeed");
  assert.equal(refreshes, 1, "concurrent forced refresh deduped");
}
console.log("stale-access-token-401 1.2.87 regressions ok");

/* profile-only-sync 1.2.88: a profile set up before any learning is real
   user data. It used to count as "no progress", so logging in on a new
   phone decided both-empty, never pulled nickname/avatar/visibility,
   and the first lesson's upload overwrote them with defaults. */
{
  const base = { started: false, activityDates: [], stats: {},
    lessonsProgress: {} };
  const prof = p => ({ ...base, profile: { nickname: "", bio: "",
    avatar: "", visibility: "private", ...p } });
  assert.ok(!Sync.hasProgress(prof({})), "default profile is not progress");
  assert.ok(!Sync.hasProgress(prof({ nickname: "  " })),
    "blank nickname is not progress");
  for (const p of [{ nickname: "小明" }, { bio: "冲雅思" },
                   { avatar: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" },
                   { visibility: "public" }])
    assert.ok(Sync.hasProgress(prof(p)),
      "profile-only state counts: " + JSON.stringify(p));
  // New phone, empty local, profile-only cloud -> download, not both-empty.
  assert.equal(Sync.decideSync({ localHasProgress: false,
    cloudHasState: Sync.hasProgress(prof({ nickname: "小明",
      visibility: "public" })),
    cloudUpdatedAt: "2026-12-19T00:00:00Z", localUpdatedAt: null,
    lastSyncedCloudUpdatedAt: null, sameState: false }).action, "download",
    "profile-only cloud downloads to a fresh phone");
  // Guest learning progress meeting a profile-only cloud must ask, not
  // silently upload over the nickname/avatar/public setting.
  assert.equal(Sync.decideSync({ localHasProgress: true,
    cloudHasState: Sync.hasProgress(prof({ nickname: "小明" })),
    cloudUpdatedAt: "2026-12-19T00:00:00Z",
    localUpdatedAt: "2026-12-19T01:00:00Z",
    lastSyncedCloudUpdatedAt: null, sameState: false }).action, "conflict",
    "guest progress vs profile-only cloud asks instead of overwriting");
}
console.log("profile-only-sync 1.2.88 regressions ok");

/* settings-only-sync 1.2.89: data created without the started flag
   (US-voice / hide-phonetics settings before the first lesson, or
   wrong/weak/notes/quiz/schedule/carry/resume/symbols in an old backup
   or partial cloud row) counted as "empty": a settings-only account
   never uploaded, and a settings-only phone was silently overwritten
   by download instead of being asked. */
{
  const base = { started: false, activityDates: [], stats: {},
    lessonsProgress: {}, profile: { nickname: "", bio: "", avatar: "",
      visibility: "private" }, voice: "en-GB", hidePhonetic: false,
    wrong: [], weak: {}, notes: {}, quizDone: {}, reviewSchedule: {},
    carryVocab: [], resume: null, phonemeOffset: null };
  assert.ok(!Sync.hasProgress(base), "fresh default state is empty");
  assert.ok(!Sync.hasProgress({ ...base, notes: { 1: { hardWords: [],
    pattern: " ", cause: "" } }, phonemeOffset: 0 }),
    "empty containers/defaults are not progress");
  for (const [name, patch] of Object.entries({
    voice: { voice: "en-US" }, hidePhonetic: { hidePhonetic: true },
    wrong: { wrong: [{ id: "w1" }] }, weak: { weak: { hello: {} } },
    notes: { notes: { 1: { hardWords: ["hello"] } } },
    quizDone: { quizDone: { 1: { score: 9, total: 10 } } },
    reviewSchedule: { reviewSchedule: { a: { stage: 1 } } },
    carryVocab: { carryVocab: ["ten"] },
    resume: { resume: { day: 1, stepIdx: 2, sub: {} } },
    phonemeOffset: { phonemeOffset: 3 },
    lastReviewDate: { lastReviewDate: "2026-12-19" },
    lessonResume: { lessonsProgress: { 1: { doneSteps: [],
      resume: { step: "vocab", vocabIndex: 2 } } } }
  }))
    assert.ok(Sync.hasProgress({ ...base, ...patch }),
      name + "-only state counts as real data");
  // Settings-only cloud downloads to a fresh phone (not both-empty),
  // and settings-only local meeting cloud progress asks (not download).
  assert.equal(Sync.decideSync({ localHasProgress: false,
    cloudHasState: Sync.hasProgress({ ...base, voice: "en-US" }),
    cloudUpdatedAt: "2026-12-19T00:00:00Z", localUpdatedAt: null,
    lastSyncedCloudUpdatedAt: null, sameState: false }).action, "download",
    "settings-only cloud downloads to a fresh phone");
  assert.equal(Sync.decideSync({
    localHasProgress: Sync.hasProgress({ ...base, voice: "en-US" }),
    cloudHasState: true, cloudUpdatedAt: "2026-12-19T00:00:00Z",
    localUpdatedAt: "2026-12-19T01:00:00Z",
    lastSyncedCloudUpdatedAt: null, sameState: false }).action, "conflict",
    "settings-only local vs cloud asks instead of overwriting");
}
console.log("settings-only-sync 1.2.89 regressions ok");

/* inline-mask-tokens 1.3.0: maskInline used a literal regex, so a due
   phrase leaked in titles/own notes whenever it was written with a
   hyphen, punctuation, double spaces, full-width letters or an iOS
   smart apostrophe — and a due term carrying trailing punctuation
   ("Nice to meet you.") never masked "Nice to meet you too".
   containsTerm already matched token sequences; inline masking now
   does too, while whole-token boundaries and Chinese terms hold. */
{
  const lock = "\uD83D\uDD12";
  for (const [text, terms, want] of [
    ["Good-morning, Tom", ["good morning"], lock + ", Tom"],
    ["Good, morning!", ["good morning"], lock + "!"],
    ["good  morning", ["good morning"], lock],
    ["ｇｏｏｄ morning", ["good morning"], lock],
    ["My  name—is Tom", ["my name is"], lock + " Tom"],
    ["don’t worry", ["don't"], lock + " worry"],
    ["dont worry", ["don't"], lock + " worry"],
    ["Nice to meet you too.", ["nice to meet you."], lock + " too."],
    ["sheepish cat", ["sheep"], "sheepish cat"],
    ["good 和 morning 分开", ["good morning"], "good 和 morning 分开"],
    ["早上好", ["早上好"], lock],
    ["Good morning!", ["good", "good morning"], lock + "!"]
  ])
    assert.equal(L.maskInline(text, terms), want,
      "inline mask " + JSON.stringify(text));
  // The real due-term pipeline: grammar ledger term with trailing period.
  const terms = L.maskTermsForDue([{ kind: "ledger",
    data: { kind: "grammar", term: "Nice to meet you." } }]);
  assert.equal(L.maskInline("Nice to meet you too.", terms), lock + " too.",
    "due grammar phrase locked in own note");
}
console.log("inline-mask-tokens 1.3.0 regressions ok");

/* home-title-masking 1.3.1: catalog/overview masked due terms in
   lesson titles, but renderHome/renderCourses printed lesson.title
   raw — later titles name earlier words (Day 68 must/can't, Day 89
   will, Day 152 true/false), so a due word leaked on the home screen
   before the closed-book review. Both titles now use lessonTitle(). */
{
  const appSrc = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(appSrc.includes("lessonTitle(lesson, dueMaskTerms())"),
    "home title masked with due terms");
  assert.ok(appSrc.includes("lessonTitle(l, dueTerms)"),
    "courses card title masked with due terms");
  assert.ok(!appSrc.includes("lesson.title.replace"),
    "no raw lesson title rendering left");
  // Data proof the leak was real: an earlier-learned term sits in a
  // later lesson title.
  const d68 = lessons.lessons.find(l => l.day === 68);
  assert.ok(/must/.test(d68.title), "Day 68 title names must (Day 36 word)");
}
console.log("home-title-masking 1.3.1 regressions ok");

/* game-synonym-distractor 1.3.2: recall mode shows only the Chinese
   meaning and listen mode only the sound, but distractors excluded
   only the same term — a synonym with identical meaning
   (similarly/likewise 同样地, Day 114) or a homophone (right/write)
   could appear as an option and the other right answer was graded
   wrong + marked weak. Distractors now exclude both, cached unfair
   options are stale, and vocab quiz/retest no longer offer duplicate
   meaning buttons. */
{
  const appSrc = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(appSrc.includes("function gameAmbiguous(x, w)"),
    "game ambiguity guard exists");
  assert.ok(appSrc.includes("L.meaningOverlap(x.meaning, w.meaning)") &&
            appSrc.includes("x.phonetic === w.phonetic"),
    "same-meaning and same-sound distractors excluded");
  assert.equal((appSrc.match(/s\.opts = gameOpts\(pool, w\)/g) || []).length, 2,
    "listen + recall both use guarded options");
  assert.equal((appSrc.match(/gameOptsStale\(s\.opts, pool, w\)/g) || []).length, 2,
    "cached unfair options regenerated in both modes");
  assert.ok(!appSrc.includes("pool.filter(x => x.term !== w.term)).slice(0, 3)"),
    "no unguarded distractor pick left");
  // Data proof the collision was real in the shipped lessons.
  const d114 = lessons.lessons.find(l => l.day === 114);
  const sim = d114.vocab.find(w => w.term === "similarly");
  const lik = d114.vocab.find(w => w.term === "likewise");
  assert.ok(sim && lik && sim.meaning === lik.meaning,
    "Day 114 similarly/likewise share one meaning");
  const all = lessons.lessons.flatMap(l => l.vocab);
  const right = all.find(w => w.term === "right");
  const write = all.find(w => w.term === "write");
  assert.ok(right && write && right.phonetic === write.phonetic,
    "right/write are homophones in the pool");
}
console.log("game-synonym-distractor 1.3.2 regressions ok");

/* quiz-synonym-distractor 1.3.3: four vocab choice questions shipped a
   distractor whose gloss overlaps the prompt (11003 influence=影响 vs
   effect 影响；效果， 14502 scarcely identical to hardly, 14702
   in addition=此外 vs moreover, 15310 heading=标题 vs title), so the
   other right answer was graded wrong and filed in the wrong book.
   Distractors replaced with distinct same-lesson words; the general
   rule is enforced in tests/content-integrity.mjs. */
{
  const byId = new Map(quiz.sets.flatMap(x => x.questions).map(q => [q.id, q]));
  assert.deepEqual(byId.get(11003).options, ["trigger", "due to", "link", "effect"]);
  assert.deepEqual(byId.get(14502).options, ["rarely", "no sooner", "only then", "hardly"]);
  assert.deepEqual(byId.get(14702).options, ["however", "moreover", "in contrast", "on the other hand"]);
  assert.deepEqual(byId.get(15310).options, ["summary", "paragraph", "main idea", "title"]);
  for (const id of [11003, 14502, 14702, 15310]) {
    const q = byId.get(id);
    assert.ok(q.options.includes(q.answer), id + " answer still selectable");
    assert.equal(new Set(q.options).size, q.options.length, id + " no duplicate options");
  }
  // Data proof the collision was real in the shipped lessons.
  const d145 = lessons.lessons.find(l => l.day === 145);
  assert.equal(d145.vocab.find(w => w.term === "hardly").meaning,
    d145.vocab.find(w => w.term === "scarcely").meaning,
    "Day 145 hardly/scarcely share one meaning");
}
console.log("quiz-synonym-distractor 1.3.3 regressions ok");

/* contraction-spelling-grading 1.3.4: typed answers were compared
   literally, so "I'm a student" against the stored "I am a student"
   (33 quiz fill/translate items), "do not" against "don't", 133
   pattern back-translations with the other form, and American
   spellings against British stored answers (color/colour) all graded
   wrong and landed in the wrong book. gradeAnswer/sameAnswer/
   skeletonOk now canonicalize contractions and UK/US spellings on
   both sides; pattern-back, pattern-sub and dictation use sameAnswer. */
{
  const appSrc = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(L.gradeAnswer({ answer: "My name is Xiaoming. I am a student." },
    "My name is Xiaoming. I'm a student."), "I'm counts for I am");
  assert.ok(L.gradeAnswer({ answer: "Don't throw rubbish on the ground." },
    "Do not throw rubbish on the ground"), "do not counts for don't");
  assert.ok(L.gradeAnswer({ answer: "can't" }, "cannot"), "cannot counts for can't");
  assert.ok(L.gradeAnswer({ answer: "We cannot afford a new car." },
    "We can't afford a new car"), "can't counts for cannot");
  assert.ok(L.gradeAnswer({ answer: "what colour is your bag" },
    "What color is your bag?"), "color counts for colour");
  assert.ok(L.gradeAnswer({ answer: "neighbour" }, "neighbor"),
    "neighbor counts for neighbour");
  assert.ok(L.sameAnswer("he's my father", "he is my father"),
    "pattern back-translation contraction");
  assert.ok(L.skeletonOk("I'm hungry", ["i", "am"]),
    "skeleton matches contracted sentence");
  assert.ok(!L.gradeAnswer({ answer: "don't" }, "dont"),
    "missing apostrophe is still a spelling slip");
  assert.ok(!L.sameAnswer("four", "for"), "four/for stay distinct");
  assert.ok(!L.sameAnswer("the student's book", "the student is book"),
    "possessive 's is not expanded");
  assert.ok(appSrc.includes("L.sameAnswer(a, v)"), "pattern-back uses sameAnswer");
  assert.ok(appSrc.includes("!L.sameAnswer(v, s.backAnswer"), "pattern-sub uses sameAnswer");
  assert.ok(appSrc.includes("L.sameAnswer(v, lesson.listening.dictation)"),
    "dictation uses sameAnswer");
  // Data proof the gap was real in the shipped quiz (id 16, Day 1).
  const q16 = quiz.sets.flatMap(x => x.questions).find(q => q.id === 16);
  assert.ok(/I am a student/.test(q16.answer) &&
            !(q16.accept || []).some(a => /I'm/.test(a)),
    "Day 1 translate stored only the full form");
}
console.log("contraction-spelling-grading 1.3.4 regressions ok");

/* apostrophe-less-answer 1.3.5: six pattern back-translations stored
   didnt/mustnt/dont/doesnt, so the correctly typed contraction (or
   its expansion) graded wrong and the revealed "answer" taught the
   misspelling. Stored answers now carry the apostrophe; the
   content-integrity scan guards the whole bank. */
{
  const BAD = /\b(dont|didnt|cant|wont|isnt|arent|wasnt|werent|doesnt|havent|hasnt|hadnt|wouldnt|couldnt|shouldnt|mustnt)\b/i;
  const lessonsDoc = JSON.parse(fs.readFileSync(
    path.join(root, "content/lessons.json"), "utf8"));
  for (const l of lessonsDoc.lessons) for (const pat of l.patterns || [])
    for (const a of pat.backTranslation?.answers || [])
      assert.ok(!BAD.test(a), `day ${l.day} back-translation answer: ${a}`);
  for (const s of quiz.sets) for (const q of s.questions) {
    assert.ok(!BAD.test(q.answer || ""), `quiz ${q.id} answer`);
    for (const a of q.accept || [])
      assert.ok(!BAD.test(a), `quiz ${q.id} accept: ${a}`);
  }
  const d31 = lessonsDoc.lessons[30].patterns
    .find(p => /didn't/.test(p.pattern));
  assert.ok(d31.backTranslation.answers
    .some(a => L.sameAnswer(a, "We didn't cook at home.")),
    "day 31 correct contraction now passes");
  assert.ok(d31.backTranslation.answers
    .some(a => L.sameAnswer(a, "we did not cook at home")),
    "day 31 expansion now passes");
}
console.log("apostrophe-less-answer 1.3.5 regressions ok");

/* pattern-skeleton 1.3.6: the first-wrong hint said 句子开头用
   <skeleton>, but the skeleton is not the sentence opening in
   174/527 patterns ("is used for", "not thursday"), sending the
   learner to start with mid-sentence words. And 21 skeletons held
   example content words absent from the stored answer, so the
   substitution stage rejected correct structural sentences
   ("The more you practise, the better you get" for the-more). */
{
  assert.ok(!app.includes("句子开头用"), "hint must not claim skeleton is the opening");
  assert.ok(app.includes("句子里按顺序用上"), "hint says use skeleton words in order");
  const lessonsDoc = JSON.parse(fs.readFileSync(
    path.join(root, "content/lessons.json"), "utf8"));
  for (const l of lessonsDoc.lessons) for (const pat of l.patterns || [])
    assert.ok(L.skeletonOk(pat.backTranslation.answers[0], pat.skeleton),
      `day ${l.day} skeleton inside its answer: ${pat.skeleton}`);
  assert.ok(L.skeletonOk("The more you practise, the better you get.",
    lessonsDoc.lessons[121].patterns[2].skeleton),
    "day 122 the-more substitution with different words passes");
}
console.log("pattern-skeleton 1.3.6 regressions ok");

/* british-spelling-canon 1.3.7: typed answers/vocab terms stored with
   British -ise/-isation spellings (globalisation d120, urbanisation
   d169, standardised test d125, practising d167) rejected the American
   spelling, although quiz 12010 already accepted "globalization" for
   the same sentence 12006 rejected. "40 percent" likewise passed on
   day 109 but not day 157 ("40%"). */
{
  const pairs = [["globalisation", "globalization"],
    ["urbanisation", "urbanization"], ["standardised test", "standardized test"],
    ["standardise", "standardize"], ["memorisation", "memorization"],
    ["nominalisation", "nominalization"], ["practising", "practicing"]];
  for (const [uk, us] of pairs) {
    assert.ok(L.gradeAnswer({ answer: uk }, us), `${us} accepted for ${uk}`);
    assert.ok(L.gradeAnswer({ answer: us }, uk), `${uk} accepted for ${us}`);
  }
  assert.ok(L.gradeAnswer(
    { answer: "Housing accounted for the largest proportion, at 40%." },
    "housing accounted for the largest proportion at 40 percent"),
    "40 percent accepted for 40%");
  assert.ok(L.gradeAnswer({ answer: "40 percent" }, "40%"),
    "40% accepted for 40 percent");
  assert.ok(!L.gradeAnswer({ answer: "globalisation" }, "globalisationn"),
    "misspelling still rejected");
}
console.log("british-spelling-canon 1.3.7 regressions ok");

/* british-spelling-leftovers 1.3.8: sweeping every typed answer source
   (vocab terms, quiz answers, pattern back-translations) found four
   British spellings the 1.3.7 table still missed — favour (d72
   "be in favour of"), summarise (d116), penalise (d163), subsidise
   (d163 back-translation) — so favor/summarize/penalize/subsidize
   graded wrong. */
{
  const pairs = [["be in favour of", "be in favor of"],
    ["summarise", "summarize"], ["penalise", "penalize"],
    ["subsidise", "subsidize"], ["summarised", "summarized"],
    ["penalised", "penalized"]];
  for (const [uk, us] of pairs) {
    assert.ok(L.gradeAnswer({ answer: uk }, us), `${us} accepted for ${uk}`);
    assert.ok(L.gradeAnswer({ answer: us }, uk), `${uk} accepted for ${us}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "summarise" }, "summarisee"),
    "misspelling still rejected");
}
console.log("british-spelling-leftovers 1.3.8 regressions ok");

/* number-words-grading 1.3.9: six typed answers carry digits (500
   students d108, between 2010 and 2020 d115, 450 pounds d148, 30 and
   45 d158, 40% d109/d157) and the spelled-out English graded wrong:
   "five hundred", "twenty ten", "four hundred and fifty",
   "forty-five", "forty percent". Number phrases (incl. year
   readings) now canonicalize to digits on both sides. */
{
  const yes = [
    ["The study was based on a sample of 500 students.",
     "the study was based on a sample of five hundred students"],
    ["between 2010 and 2020", "between twenty ten and twenty twenty"],
    ["between 2010 and 2020",
     "between two thousand and ten and two thousand and twenty"],
    ["The rent is 450 pounds a month", "the rent is £450 a month"],
    ["The rent is 450 pounds a month",
     "the rent is four hundred and fifty pounds a month"],
    ["were 30 and 45 respectively", "were thirty and forty-five respectively"],
    ["account for 40% of the staff", "account for forty percent of the staff"],
    ["in 1999", "in nineteen ninety nine"],
    ["in 2005", "in twenty oh five"],
    ["a sample of 1000", "a sample of 1,000"],
    ["hundred", "a hundred"],
    ["one hundred and twenty", "120"],
  ];
  for (const [a, b] of yes) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const no = [["five hundred", "six hundred"], ["forty five", "forty six"],
    ["one two", "three"], ["twenty ten", "twenty eleven"],
    ["a student", "one student"]];
  for (const [a, b] of no) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} still rejected for ${a}`);
  }
}
console.log("number-words-grading 1.3.9 regressions ok");

/* slash-and-glued-grading 1.3.10: the stored accept "am / is" rejected
   "am/is" (slash was the one separator normalize did not fold), and the
   stored mnemonic "task2 first plan 5 minutes write 32 check 3"
   rejected "task 2 ..." and "task two ...". Canon now treats slash as
   a separator and splits glued letter-digit tokens on both sides. */
{
  const yes = [
    ["am; is", "am/is"], ["am / is", "am/is"], ["is; is", "is/is"],
    ["task2 first plan 5 minutes write 32 check 3",
     "task 2 first plan 5 minutes write 32 check 3"],
    ["task2 first plan 5 minutes write 32 check 3",
     "task two first plan five minutes write thirty-two check three"],
    ["account for 40% of students", "account for 40percent of students"],
  ];
  for (const [a, b] of yes) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const no = [["am; is", "am are"], ["task2", "task3"],
    ["don't", "dont"], ["o'clock", "oclock"]];
  for (const [a, b] of no)
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} still rejected for ${a}`);
}
console.log("slash-and-glued-grading 1.3.10 regressions ok");

/* compound-spacing-grading 1.3.11: 15 stored vocab terms are hyphenated
   compounds (hard-working d59, well-being d124, note-taking d137,
   evidence-based d180 ...) and their glued spellings (hardworking,
   wellbeing, notetaking) graded wrong, as did e-mail for the stored
   email (d19/d47), web site for website and on-line for online.
   Recognized compound variants now canonicalize on both sides;
   arbitrary glued spacing (amastudent, every day vs everyday) and
   missing apostrophes stay wrong. */
{
  const yes = [
    ["hard-working", "hardworking"], ["full-time", "fulltime"],
    ["part-time", "parttime"], ["self-control", "selfcontrol"],
    ["well-being", "wellbeing"], ["note-taking", "notetaking"],
    ["long-term", "longterm"], ["self-discipline", "selfdiscipline"],
    ["trade-off", "tradeoff"], ["error-free", "errorfree"],
    ["self-assessment", "selfassessment"],
    ["evidence-based", "evidencebased"],
    ["email", "e-mail"], ["website", "web site"], ["online", "on-line"],
    ["She is hard-working.", "she is hardworking"],
  ];
  for (const [a, b] of yes) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const no = [["hard-working", "hardwork"], ["email", "gmail"],
    ["every day", "everyday"], ["a student", "astudent"],
    ["don't", "dont"], ["well-being", "wellbeingx"]];
  for (const [a, b] of no)
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} still rejected for ${a}`);
}
console.log("compound-spacing-grading 1.3.11 regressions ok");

/* spell-step-canon 1.3.12: the vocab spelling phase graded with
   normalize only, unlike every other typed grading (sameAnswer/canon),
   so hardworking for hard-working (d59), e-mail for email (d19),
   web site / on-line and American spellings (program for programme
   d51, neighbor, behavior, globalization) were marked wrong there
   even after 1.3.7/1.3.11 accepted them in quiz/review. Also three
   dictations (d166/d168/d176) start with the speaker label
   "Candidate:" — omitting the label graded wrong. */
{
  assert.ok(app.includes('L.sameAnswer(document.getElementById("spell-input").value, w.term)'),
    "vocab spell step uses canon grading like quiz/review");
  assert.ok(!app.includes('L.normalize(document.getElementById("spell-input").value)'),
    "vocab spell step no longer normalize-only");
  for (const [term, typed] of [["hard-working", "hardworking"],
      ["well-being", "wellbeing"], ["email", "e-mail"],
      ["website", "web site"], ["online", "on-line"],
      ["programme", "program"], ["neighbour", "neighbor"],
      ["behaviour", "behavior"], ["globalisation", "globalization"]])
    assert.ok(L.sameAnswer(typed, term), `${typed} accepted spelling ${term}`);
  assert.ok(!L.sameAnswer("dont", "don't"), "missing apostrophe still wrong");
  assert.ok(!L.sameAnswer("hardwork", "hard-working"), "truncated still wrong");
  const dicts = lessons.lessons.filter(l =>
    /^Candidate:/.test(l.listening.dictation));
  assert.deepEqual(dicts.map(l => l.day), [166, 168, 176],
    "candidate-label dictations are d166/d168/d176");
  for (const l of dicts) {
    const bare = l.listening.dictation.replace(/^Candidate:\s*/, "");
    assert.ok(L.sameAnswer(bare, l.listening.dictation),
      `day ${l.day} dictation without speaker label passes`);
    assert.ok(L.sameAnswer(l.listening.dictation, l.listening.dictation),
      `day ${l.day} dictation with label still passes`);
    assert.ok(!L.sameAnswer("candidate", l.listening.dictation),
      `day ${l.day} label alone still wrong`);
  }
  assert.ok(!L.sameAnswer("candidate i work", "I work"),
    "candidate without colon is a real word, not a label");
}
console.log("spell-step-canon 1.3.12 regressions ok");

/* wrong-identity 1.3.13: wrong-book dedup matched prompt only, but
   generic prompts are reused across lessons with different audio/
   answers ("听音选意思：点播放，听到的话是什么意思？" x81, 283 quiz
   questions share a prompt with a different answer/audio; reading
   "哪句适合做总览？" x3). Failing lesson B's listening question then
   merged into lesson A's entry: B never entered the wrong book, and
   A's entry was reset to tomorrow with B's myAnswer. Identity must
   be prompt + answer + audioText (quiz, reading, review-lock). */
{
  const byPrompt = new Map();
  for (const s of quiz.sets) for (const q of s.questions) {
    if (!byPrompt.has(q.prompt)) byPrompt.set(q.prompt, new Set());
    byPrompt.get(q.prompt).add(q.answer + "|" + (q.audioText || ""));
  }
  const reused = [...byPrompt.values()].filter(v => v.size > 1);
  assert.ok(reused.length >= 20, "generic quiz prompts reused with different answers");
  assert.ok(app.includes("function sameWrongQuestion(w, q)"),
    "wrong identity helper compares prompt+answer+audio");
  assert.equal((app.match(/w\.prompt === q\.prompt/g) || []).length, 1,
    "prompt comparison only inside sameWrongQuestion");
  assert.equal((app.match(/sameWrongQuestion\(w, q\)/g) || []).length, 4,
    "quiz + reading + review-lock all use full identity");
}
console.log("wrong-identity 1.3.13 regressions ok");

/* option-position-bias 1.3.14: stored options put the answer first
   far too often (reading 368/543, listening 335/483, 3-option quiz
   ~49%) and quiz/reading/listening/review rendered them in stored
   order, so always tapping the first option scored ~50-69% without
   knowing anything — inflated scores, real gaps never reached the
   wrong book. Options must be shuffled once per presentation and
   kept stable across re-renders of the same question (wrong pick,
   background sync), via presentedOptions stored in the breakpoint. */
{
  const firstShare = qs => {
    const withOpts = qs.filter(q => q.options && q.options.length > 1);
    return withOpts.filter(q => q.options[0] === q.answer).length / withOpts.length;
  };
  assert.ok(firstShare(lessons.lessons.flatMap(l => l.reading.questions)) > 0.4,
    "reading stored answer-first bias is real");
  assert.ok(firstShare(lessons.lessons.flatMap(l => l.listening.questions)) > 0.4,
    "listening stored answer-first bias is real");
  assert.ok(app.includes("function presentedOptions(s, key, options)"),
    "presentedOptions helper shuffles once per question");
  assert.equal((app.match(/presentedOptions\(s, s\./g) || []).length, 4,
    "review + listening + reading + quiz all present shuffled options");
  assert.ok(!/q\.options\.map\(o => `<button class="opt" data-act="(review-opt|listen-opt|read-opt|quiz-opt)"/.test(app),
    "no choice step renders stored option order directly");
}
console.log("option-position-bias 1.3.14 regressions ok");

/* listening-wrong-book 1.3.15: listening questions were the only
   scored step whose failures never reached the wrong book — qWrong
   was a boolean, the hint showed after one miss, and with 3 options
   elimination always reached the answer, so a passage the learner
   could not understand left no trace and was never retested.
   Mirror reading: first miss = hint + replay, second miss records
   the question (with the passage as review audio) due tomorrow and
   reveals the answer; further wrong taps must not inflate it. */
{
  const listenCase = app.slice(app.indexOf('case "listen-opt"'),
    app.indexOf('case "listen-shadow"'));
  assert.ok(listenCase.includes("S.wrong.push"),
    "second listening miss records a wrong-book entry");
  assert.ok(listenCase.includes('category: "听力"'),
    "listening wrong entry is categorised 听力");
  assert.ok(listenCase.includes("sameWrongQuestion"),
    "listening wrong entry dedupes by prompt+answer+audio");
  assert.ok(!app.includes("s.qWrong = true"),
    "listening qWrong is a counter, not a boolean");
}
console.log("listening-wrong-book 1.3.15 regressions ok");

/* dictation-wrong-book 1.3.17: dictation (last listening phase) was a
   boolean dictWrong with unlimited retries and no reveal; 97/180
   dictation sentences are not in the shadow-reading lines, so one
   unheard word trapped the learner forever with no wrong-book trace.
   Mirror listening questions: counter, second miss records + reveals. */
{
  const dictCase = app.slice(app.indexOf('case "listen-dict"'),
    app.indexOf('case "read-next"'));
  assert.ok(dictCase.includes("S.wrong.push"),
    "second dictation miss records a wrong-book entry");
  assert.ok(dictCase.includes('category: "听力听写"'),
    "dictation wrong entry is categorised 听力听写");
  assert.ok(dictCase.includes("sameWrongQuestion"),
    "dictation wrong entry dedupes by prompt+answer+audio");
  assert.ok(!app.includes("s.dictWrong = true"),
    "dictWrong is a counter, not a boolean");
}
console.log("dictation-wrong-book 1.3.16 regressions ok");

/* review-synonym-accept 1.3.17: weak/ledger review prompts give only
   the Chinese meaning ("写出英文：「因此」") with no context, but 63
   meaning glosses are shared by 2+ vocab terms (therefore/consequently/
   hence, rarely/seldom, similarly/likewise...). Writing a correct
   synonym was graded wrong and reset the review stage. Accept every
   vocab term sharing the stripped gloss; unrelated words still fail. */
{
  const allVocab = lessons.lessons.flatMap(l => l.vocab);
  const acc = L.synonymAccepts(allVocab, "因此", "therefore");
  assert.ok(acc.includes("consequently") && acc.includes("hence"),
    "synonyms sharing the gloss are accepted");
  assert.ok(!acc.includes("therefore"), "the term itself is not duplicated");
  assert.ok(L.gradeAnswer({ answer: "therefore", accept: acc }, "consequently"),
    "consequently passes a 因此 review");
  assert.ok(!L.gradeAnswer({ answer: "therefore", accept: acc }, "however"),
    "unrelated word still fails");
  assert.ok(L.synonymAccepts(allVocab, "（中小学）学生", "pupil").includes("student"),
    "parenthetical gloss notes do not block synonym matching");
  assert.deepEqual(L.synonymAccepts(allVocab, "你好（重音在第二音节）", "hello"), [],
    "unique gloss gains no accepts");
  const rp = app.slice(app.indexOf("function reviewPrompt"),
    app.indexOf("function applyReviewResult"));
  assert.ok((rp.match(/synonymAccepts/g) || []).length >= 2,
    "weak and ledger-vocab review prompts both carry synonym accepts");
}
console.log("review-synonym-accept 1.3.17 regressions ok");

/* review-contrast-note 1.3.18: synonymAccepts stripped parenthetical
   notes, so a prompt whose note IS the distinction accepted the
   contrast term: 「是（过去，单数）」 took "were", 「许多（可数）」
   took "much", 「一些（肯定句）」 took "any", 「跑步」 took the
   gerund "running", 「评分标准（单数）」 took "criteria". Contrast
   notes (number/countability/polarity/POS/mood) now require an exact
   full-meaning match; plain synonyms and ordinary notes still pass. */
{
  const allVocab = lessons.lessons.flatMap(l => l.vocab);
  const no = (meaning, term, bad) => assert.ok(
    !L.synonymAccepts(allVocab, meaning, term).includes(bad),
    `${meaning} (${term}) must not accept ${bad}`);
  no("是（过去，单数）", "was", "were");
  no("是（过去，复数）", "were", "was");
  no("许多（可数）", "many", "much");
  no("许多（可数）", "many", "a lot of");
  no("许多（不可数）", "much", "many");
  no("许多", "a lot of", "many");
  no("一些（肯定句）", "some", "any");
  no("一些（疑问/否定）", "any", "some");
  no("跑步", "run", "running");
  no("跑步（动名词）", "running", "run");
  no("评分标准（单数）", "criterion", "criteria");
  no("预测（名词）", "prediction", "predict");
  assert.ok(L.synonymAccepts(allVocab, "因此", "therefore")
    .includes("consequently"), "plain synonyms still accepted");
  assert.ok(L.synonymAccepts(allVocab, "（中小学）学生", "pupil")
    .includes("student"), "ordinary notes still do not block");
  assert.ok(L.synonymAccepts(allVocab, "处理；应对（问题）", "tackle")
    .includes("address"), "exact full-meaning match still accepted");
}
console.log("review-contrast-note 1.3.18 regressions ok");

/* pattern-wrong-book 1.3.19: pattern back-translation was a scored
   step whose failures never reached the wrong book — two misses
   revealed the answer, copying it passed, and of 527 patterns only
   3 grammar ledger entries are ever scheduled for review, so a
   pattern the learner could not produce left no trace and was never
   retested. Mirror listening/dictation: second miss records the
   back-translation (accept = the other accepted answers) due
   tomorrow; post-reveal misses must not inflate wrongCount. */
{
  const patCase = app.slice(app.indexOf('case "pattern-back"'),
    app.indexOf('case "pattern-sub"'));
  assert.ok(patCase.includes("S.wrong.push"),
    "second pattern miss records a wrong-book entry");
  assert.ok(patCase.includes('category: "句型"'),
    "pattern wrong entry is categorised 句型");
  assert.ok(patCase.includes("sameWrongQuestion"),
    "pattern wrong entry dedupes by prompt+answer+audio");
  assert.ok(patCase.includes("s.tries === 2"),
    "only the revealing second miss records, later misses do not inflate");
  assert.ok(patCase.includes("answers.slice(1)"),
    "other accepted answers ride along as review accepts");
}
console.log("pattern-wrong-book 1.3.19 regressions ok");

/* vocab-meaning-overlap 1.3.20: vocab quiz/retest distractors only
   excluded the identical meaning string, so a same-lesson synonym
   sharing one gloss component (Day 23 like=喜欢 vs enjoy=享受；喜欢,
   Day 71 therefore=因此 vs as a result=结果；因此; 84 directed pairs
   in the 180 lessons) could appear as an option — picking that other
   right meaning was graded wrong, and in the retest it marked the
   word weak and forced a relearn. Game recall had the same hole
   (prompt 喜欢, options like/enjoy). Distractors must share no gloss
   component with the target; cached unfair options regenerate. */
{
  assert.equal(typeof L.meaningOverlap, "function", "meaningOverlap exported");
  assert.ok(L.meaningOverlap("喜欢", "享受；喜欢"), "like/enjoy overlap");
  assert.ok(L.meaningOverlap("因此", "结果；因此"), "therefore/as a result overlap");
  assert.ok(L.meaningOverlap("同样地", "同样地"), "identical meanings overlap");
  assert.ok(!L.meaningOverlap("喜欢", "讨厌"), "distinct meanings do not overlap");
  assert.ok(!L.meaningOverlap("学生", "老师"), "distinct roles do not overlap");
  const d23 = lessons.lessons.find(l => l.day === 23);
  const like = d23.vocab.find(w => w.term === "like");
  const enjoy = d23.vocab.find(w => w.term === "enjoy");
  assert.ok(like && enjoy && L.meaningOverlap(like.meaning, enjoy.meaning),
    "Day 23 like/enjoy really collide");
  const appSrc = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.equal((appSrc.match(/!L\.meaningOverlap\(x\.meaning, w\.meaning\)/g) || []).length, 3,
    "vocab quiz + retest + spotcheck all exclude overlapping distractors");
  assert.ok(appSrc.includes("L.meaningOverlap(x.meaning, w.meaning)"),
    "game ambiguity guard excludes overlapping meanings");
  assert.equal((appSrc.match(/meaningOptsStale\(/g) || []).length, 3,
    "cached unfair vocab options regenerate (helper + quiz + retest)");
  // Every lesson still leaves at least 3 fair distractors per word.
  for (const l of lessons.lessons) for (const w of l.vocab) {
    const fair = l.vocab.filter(x => x.term !== w.term &&
      !L.meaningOverlap(x.meaning, w.meaning));
    assert.ok(fair.length >= 3, `Day ${l.day} ${w.term} keeps 3 fair distractors`);
  }
}
console.log("vocab-meaning-overlap 1.3.20 regressions ok");

/* auth-email-ime 1.3.21: the auth email was only trim()ed, so an email
   typed/pasted with a Chinese IME — full-width letters and ＠, the
   Chinese full stop 。 for the dot, stray spaces / zero-width marks —
   failed the format check even though it reads as a perfectly good
   address to a zero-base user. Typed answers and notes already fold
   width; the email now does too (register/login/forgot share it). */
{
  assert.equal(typeof L.normalizeEmail, "function", "normalizeEmail exported");
  assert.equal(L.normalizeEmail("ｙｏｕ＠ｅｘａｍｐｌｅ．ｃｏｍ"),
    "you@example.com", "full-width email folds");
  assert.equal(L.normalizeEmail(" You＠QQ。com "), "you@qq.com",
    "Chinese full stop becomes the dot, case/space cleaned");
  assert.equal(L.normalizeEmail("you @ example.com"), "you@example.com",
    "stray spaces removed");
  assert.equal(L.normalizeEmail("you\u200b@example.com"), "you@example.com",
    "zero-width mark removed");
  assert.equal(L.normalizeEmail("you@example.com"), "you@example.com",
    "plain email unchanged");
  assert.ok(app.includes("L.normalizeEmail(document.getElementById(\"auth-email\").value)"),
    "auth actions normalize the email before validating/sending");
}
console.log("auth-email-ime 1.3.21 regressions ok");

/* tts-long-chunks 1.3.22: long listening texts (20 quiz audioTexts over
   200 chars, longest 487) were spoken as ONE utterance; Chrome stalls
   long utterances mid-sentence (~15s remote-voice bug), so the tail of
   the recording was never heard at normal speed, worse at slow speed.
   speak() must queue sentence-sized chunks instead. */
{
  assert.equal(typeof L.speechChunks, "function", "speechChunks exported");
  const long = "Guide: Welcome to the City Museum. I will outline today's visit. " +
    "Guide: The exhibition on the ground floor shows old maps of the river. " +
    "Guide: A guided tour starts here at eleven and again at two. " +
    "Guide: Admission to the main rooms is free for everyone. " +
    "Guide: However, the photography room requires a ticket. " +
    "Guide: Please leave large bags at the desk near the entrance. " +
    "Guide: The cafe on the top floor closes at half past four. " +
    "Guide: Brochures with the full schedule are by the door.";
  const chunks = L.speechChunks(long);
  assert.ok(chunks.length >= 3, "long text splits into several chunks");
  assert.ok(chunks.every(c => c.length <= 140), "every chunk is short enough");
  assert.equal(chunks.join(" "), long, "no words lost or reordered");
  assert.deepEqual(L.speechChunks("Hello. Good morning."),
    ["Hello. Good morning."], "short text stays one chunk");
  assert.deepEqual(L.speechChunks("hello"), ["hello"], "single word unchanged");
  const oneLong = "word ".repeat(60).trim() + ".";
  assert.ok(L.speechChunks(oneLong).every(c => c.length <= 140),
    "one over-long sentence still caps chunk length");
  assert.ok(app.includes("L.speechChunks(text)"),
    "speak queues chunks, not one long utterance");
}
console.log("tts-long-chunks 1.3.22 regressions ok");

/* auth-password-ime 1.3.23: the email folds full-width IME input
   (1.3.21) but the password did not: registering with a Chinese IME
   full-width password (ａｂｃ１２３) succeeded, then logging in with
   the half-width abc123 failed as wrong password — the dots look
   identical. Register/login/change-password must all fold width the
   same way, keeping case and spaces (only IME width/zero-width
   marks are cleaned). */
{
  assert.equal(typeof L.normalizePassword, "function", "normalizePassword exported");
  assert.equal(L.normalizePassword("ａｂｃ１２３"), "abc123",
    "full-width password folds to half-width");
  assert.equal(L.normalizePassword("ＡｂＣ１２３"), "AbC123",
    "case is preserved");
  assert.equal(L.normalizePassword("abc\u200b123"), "abc123",
    "zero-width mark removed");
  assert.equal(L.normalizePassword("my pass word"), "my pass word",
    "spaces inside a password are kept");
  assert.equal(L.normalizePassword("abc123"), "abc123",
    "plain password unchanged");
  assert.ok(app.includes("L.normalizePassword(document.getElementById(\"auth-password\").value)"),
    "register/login normalize the password before sending");
  assert.ok(app.includes("L.normalizePassword(pwEl0 ? pwEl0.value : \"\")"),
    "change-password normalizes the new password the same way");
}
console.log("auth-password-ime 1.3.23 regressions ok");

/* sync-same-state-key-order 1.3.24: cloud state is Postgres jsonb,
   which does not preserve object key order, so an identical local and
   cloud copy came back with keys reordered (weak terms, schedule ids)
   and sameState's plain JSON.stringify called them different — first
   sync / importing a backup identical to the cloud then demanded a
   conflict choice between two identical copies. Comparison must be
   key-order-insensitive (array order still matters). */
{
  const a = { started: true, _meta: { updatedAt: "2026-12-20T00:00:00.000Z" },
    weak: { hello: { term: "hello", stage: 1 },
            goodbye: { term: "goodbye", stage: 0 } },
    wrong: [{ id: "w1" }, { id: "w2" }] };
  const b = { wrong: [{ id: "w1" }, { id: "w2" }],
    weak: { goodbye: { stage: 0, term: "goodbye" },
            hello: { stage: 1, term: "hello" } },
    started: true, _meta: { updatedAt: "2026-12-19T00:00:00.000Z" } };
  assert.equal(Sync.sameState(a, b), true,
    "identical progress with reordered keys is the same state");
  const c = JSON.parse(JSON.stringify(b));
  c.weak.hello.stage = 2;
  assert.equal(Sync.sameState(a, c), false,
    "a real difference is still detected");
  const d = JSON.parse(JSON.stringify(b));
  d.wrong.reverse();
  assert.equal(Sync.sameState(a, d), false,
    "array order still matters");
}
console.log("sync-same-state-key-order 1.3.24 regressions ok");

/* storage-full-banner 1.3.25: a failed localStorage write (iOS private
   mode / quota) only set syncStatus, rendered as small muted text on
   我的/账号 — invisible while learning, so a guest could study a whole
   lesson and lose it on close; and a later successful save never
   cleared the stale warning. The failure must banner every page until
   a save succeeds again. */
{
  assert.ok(app.includes("storageFailed"),
    "storage failure tracked as its own flag");
  assert.ok(app.includes("本机存储写不进去了"),
    "storage failure banner text present");
  assert.ok(!app.includes('syncStatus = "⚠️ 本机存储写不进去了'),
    "storage failure no longer hidden in syncStatus");
}
console.log("storage-full-banner 1.3.25 regressions ok");

/* overnight-second-round 1.3.26: the cross-day review merge exempts the
   practice second round, so leaving mid-practice and returning next day
   skipped everything that became due that day for a whole extra day.
   Finishing overnight practice must roll into today's fresh due queue. */
{
  assert.ok(app.includes("Practice round left overnight"),
    "overnight practice rolls into today's fresh due queue");
  assert.ok(app.includes("s.queueDate !== L.todayStr()"),
    "a practice round stamped any day but today rolls over (1.3.77)");
}
console.log("overnight-second-round 1.3.26 regressions ok");

/* dictation-count-persist 1.3.27: dictWrong became a counter (second
   miss reveals + records), but sanitizeSub still whitelisted it as a
   boolean and never kept dictRecorded — closing the app mid-dictation
   reset the miss count and the revealed answer, so the learner had to
   miss twice more (and could re-inflate wrongCount). Legacy boolean
   qWrong/dictWrong (one miss) was likewise dropped by the numeric
   whitelist before render could convert it. */
{
  const sub = Sync.sanitizeState({ resume: { day: 1, stepIdx: 4,
    sub: { phase: 3, dictWrong: 2, dictRecorded: true } } }, {}).resume.sub;
  assert.equal(sub.dictWrong, 2, "dictation miss count survives reload");
  assert.equal(sub.dictRecorded, true, "dictation recorded flag survives reload");
  const legacy = Sync.sanitizeState({ resume: { day: 1, stepIdx: 4,
    sub: { phase: 1, qWrong: true, dictWrong: true } } }, {}).resume.sub;
  assert.equal(legacy.qWrong, 1, "legacy boolean qWrong counts as one miss");
  assert.equal(legacy.dictWrong, 1, "legacy boolean dictWrong counts as one miss");
}
console.log("dictation-count-persist 1.3.27 regressions ok");

/* profile-junk-avatar 1.3.28: normalizeProfile only checked the avatar
   charset, so an imported/cloud avatar like "data:image/png;base64,===="
   (padding with no data, or padding mid-payload) passed and rendered as a
   broken <img> instead of the fallback initial — and hasProgress counted
   any non-empty avatar string as progress worth a sync conflict.
   Nickname/bio likewise kept raw newlines and bidi controls from an
   imported/cloud profile, which break the menu/profile layout and can
   spoof text direction on the public profile. */
{
  for (const bad of ["data:image/png;base64,====",
                     "data:image/png;base64,A",
                     "data:image/png;base64,AB=C",
                     "data:image/png;base64,AB==CD",
                     "data:image/png;base64,"])
    assert.equal(Sync.normalizeProfile({ avatar: bad }).avatar, "",
      "malformed base64 avatar rejected: " + bad);
  const okPng = "data:image/png;base64,iVBORw0KGgo=";
  assert.equal(Sync.normalizeProfile({ avatar: okPng }).avatar, okPng,
    "well-formed png avatar kept");
  assert.equal(Sync.hasProgress({ profile: { avatar: "not-an-image" } }),
    false, "junk avatar alone is not progress");
  assert.equal(Sync.hasProgress({ profile: { avatar: okPng } }), true,
    "real avatar still counts as progress");
  const p = Sync.normalizeProfile({
    nickname: "小\n明\u202Eabc", bio: "你好\r\n世界\u2066x" });
  assert.ok(!/[\n\r\u202A-\u202E\u2066-\u2069]/.test(p.nickname),
    "nickname control/bidi chars stripped");
  assert.ok(!/[\n\r\u202A-\u202E\u2066-\u2069]/.test(p.bio),
    "bio control/bidi chars stripped");
  assert.ok(p.nickname.includes("小") && p.nickname.includes("明"),
    "nickname text itself kept");
}
console.log("profile-junk-avatar 1.3.28 regressions ok");

/* recording-clip-card 1.3.29: the recorded clip lived in one global
   recUrl with no card identity, so after recording on hello and moving
   to the next word/symbol, the player under the new card still held
   the previous card's clip — playback comparison compared against the
   wrong word. The clip is now keyed to the card it was recorded on;
   functional coverage in dom-boot. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("recUrlKey === key"),
    "clip only shows on its own card");
  assert.ok(app.includes('recordUi("vocab:" + w.term)') &&
    app.includes('recordUi("phoneme:" + p.symbol'),
    "vocab/phoneme cards key their recording clip");
  assert.ok(app.includes("b.dataset.recKey === recKey"),
    "async onstop does not write the clip into another card's player");
}
console.log("recording-clip-card 1.3.29 regressions ok");

/* notes-curly-apostrophe 1.3.30: validateNote folded full-width IME
   letters but not the curly apostrophe a Chinese keyboard / iOS smart
   punctuation produces, so writing a course word like can't / o'clock
   as a hard word (can’t / o’clock) was rejected as "not English" and
   the notes step could not be finished with that word. The duplicate
   check must also treat can’t and can't as the same word. */
{
  assert.equal(L.validateNote({ hardWords: ["can’t", "o’clock", "hello"],
    pattern: "I can not go today", cause: "重音放错了位置" }), null,
    "curly-apostrophe hard words accepted");
  assert.ok(L.validateNote({ hardWords: ["can’t", "can't", "hello"],
    pattern: "I can not go today", cause: "重音放错了位置" }),
    "curly/straight apostrophe duplicates still rejected");
}
console.log("notes-curly-apostrophe 1.3.30 regressions ok");

/* recall-countdown 1.3.31: the 15-second recall round showed a static
   "还剩约 15 秒" line that never ticked, so the timeout grading arrived
   with no visible warning. The clock line now updates in place and
   the ticker stops on answer / re-render / backgrounding. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('id="recall-clock"'), "recall clock element");
  assert.ok(app.includes("function updateRecallClock(deadline)"),
    "recall clock updater");
  assert.ok(app.includes("recallTick = setInterval("), "recall ticker armed");
  assert.ok(app.includes("clearTimeout(gameTimer); stopRecallTick();"),
    "ticker stops with the round timer");
}
console.log("recall-countdown 1.3.31 regressions ok");

/* reading-countdown 1.3.32: the reading wait line ("约 X 秒后「下一段」
   按钮会自动出现") was static text computed once at render, so it still
   promised the full wait right up to the button appearing (same class
   as the recall clock). The line now ticks in place and the ticker
   stops on re-render / backgrounding. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('id="reading-clock"'), "reading clock element");
  assert.ok(app.includes("function updateReadingClock(readAt, needSec)"),
    "reading clock updater");
  assert.ok(app.includes("readingTick = setInterval("), "reading ticker armed");
  assert.ok(app.includes("stopRecallTick(); stopReadingTick();"),
    "ticker stops on re-render");
}
console.log("reading-countdown 1.3.32 regressions ok");

/* bedtime-countdown 1.3.33: bedtime playback showed only the current
   word on the clock line — picking 20 minutes gave no visible
   remaining time, so the auto-stop arrived unannounced (same class
   as the recall/reading clocks). The clock now shows 还剩 m:ss and
   ticks in place; the ticker stops on re-render / backgrounding. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('id="bedtime-clock"'), "bedtime clock element");
  assert.ok(app.includes("function updateBedtimeClock()"),
    "bedtime clock updater");
  assert.ok(app.includes("bedtimeTick = setInterval("), "bedtime ticker armed");
  assert.ok(app.includes("stopReadingTick(); clearBedtimeTick();"),
    "ticker stops on re-render");
}
console.log("bedtime-countdown 1.3.33 regressions ok");

/* cross-day-flow-review 1.3.34: left open mid-lesson overnight, the
   morning refresh re-rendered the interrupted step directly, bypassing
   today's due review for the whole remaining lesson (startFlow inserts
   it, the resume path did not). refreshIfNewDay now inserts the due
   review first, preserving the breakpoint as returnResume. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function refreshIfNewDay"),
    app.indexOf("function refreshIfNewDay") + 700);
  assert.ok(seg.includes("insertCrossDayReview()"),
    "new-day refresh inserts due review before resuming mid-lesson");
  const helper = app.slice(app.indexOf("function insertCrossDayReview"),
    app.indexOf("function insertCrossDayReview") + 1200);
  assert.ok(helper.includes("dueItems().length") &&
            helper.includes("S.lastReviewDate") && helper.includes("L.todayStr()") &&
            helper.includes("returnResume"),
    "insertion gated on due items + not-yet-reviewed today, breakpoint kept");
}
console.log("cross-day-flow-review 1.3.34 regressions ok");

/* buffer-estimate 1.3.35: lessons carry 75 focused minutes but the home
   line promised "大概一小时左右" and the overview quoted focused time
   only — no 30-50% distraction buffer, no splittable note (missed-day
   rule). Estimates now show focused + buffer range. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.deepEqual(L.estimateMinutes(75), { focused: 75, low: 98, high: 113 },
    "75 focused minutes -> 98-113 with buffer");
  assert.deepEqual(L.estimateMinutes(82), { focused: 82, low: 107, high: 123 },
    "82 focused minutes -> 107-123 with buffer");
  assert.equal(L.estimateMinutes(0), null, "zero estimate hidden");
  assert.equal(L.estimateMinutes("junk"), null, "junk estimate hidden");
  assert.equal(L.estimateMinutes(null), null, "missing estimate hidden");
  assert.ok(app.includes("走神休息也算上大概") && app.includes("可以拆开学"),
    "overview shows buffer range + splittable");
  assert.ok(!app.includes("大概一小时左右"), "home no longer understates the lesson");
}
console.log("buffer-estimate 1.3.35 regressions ok");

/* dark-mode-icons 1.3.36: in dark mode the step badge / current timeline
   dot kept their light-mode pale backgrounds (#ECEBFF) while their icon
   colour switched to the bright dark-mode orange (#5B54E8) — 2.12:1,
   nearly invisible at bedtime. The speaker icon likewise hard-coded the
   light teal (3.34:1 on the dark card), and theme-color stayed light so
   iPhone chrome showed a pale strip over the dark app. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.ok(css.includes(".tl-dot{background:var(--accent-soft)"),
    "timeline dot uses themed soft background in dark mode");
  assert.ok(css.includes(".step-badge{background:var(--orange-soft)"),
    "step badge uses themed soft background in dark mode");
  assert.ok(app.includes('stroke="currentColor"') &&
            !app.includes('stroke="#4F46E5"'),
    "speaker icon inherits themed colour");
  assert.ok(css.includes(".fb-speak{color:var(--accent-text)}"),
    "speaker button colour is the readable text shade");
  assert.ok(index.includes('media="(prefers-color-scheme: dark)"') &&
            index.includes('content="#211D19"'),
    "dark theme-color matches dark background");
  assert.ok(css.includes("color-scheme:light"),
    "native controls follow the colour scheme");
}
console.log("dark-mode-icons 1.3.36 regressions ok");

/* slow-login-yank 1.3.37: login/register + sync on a weak signal takes
   seconds while guest/back/tab buttons stay usable; a late success
   used to navigate to 我的 unconditionally, yanking the user out of
   the lesson they had already started. Success now only lands on
   我的 when still on the account page. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("function finishAuthNav()"),
    "auth finish navigation helper present");
  assert.ok(app.includes('if (view.name === "account") navigate({ name: "mine" }'),
    "only navigate to 我的 when still on account page");
  assert.equal((app.match(/finishAuthNav\(\); return;/g) || []).length, 3,
    "login, register and email-code success use the guarded finish");
  assert.ok(!app.includes('authBusy = false; navigate({ name: "mine" }'),
    "no unconditional yank to 我的 after auth");
}
console.log("slow-login-yank 1.3.37 regressions ok");

/* queued-delete-local 1.3.38: 删除本机数据 queues behind an in-flight
   sync on a slow network while the tab bar stays usable; learning done
   after the tap used to be wiped when the deletion landed. The stamp
   captured at the tap must be checked before deleting. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("deleteLocalStamp = (S._meta && S._meta.updatedAt)"),
    "local deletion captures the state stamp at tap time");
  assert.ok(app.includes('((S._meta && S._meta.updatedAt) || "") !== deleteLocalStamp'),
    "landing deletion pauses when the state changed after the tap");
  assert.ok(app.includes("删除已暂停"), "paused deletion explains itself");
  assert.ok(app.includes("!deleteLocalAborted && view.name === \"privacy\""),
    "paused deletion stays on the privacy page for a fresh tap");
}
console.log("queued-delete-local 1.3.38 regressions ok");

/* queued-pull-restore 1.3.39: 从云端恢复 queues behind an in-flight
   sync on a slow network while the tab bar stays usable; learning done
   after the tap used to be overwritten when the restore landed
   (pullAll only guarded edits during the download itself). The stamp
   captured when the pull queues must be checked before restoring. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('queuedPullStamp = (S._meta && S._meta.updatedAt)'),
    "queued cloud restore captures the state stamp at tap time");
  assert.ok(app.includes('mode === "pull" && pullStamp != null'),
    "landing restore pauses when the state changed after the tap");
  assert.ok(app.includes("恢复已暂停"), "paused restore explains itself");
  assert.ok(app.includes("syncNow(qMode, qPullStamp, qUserId)"),
    "queued pull carries its tap stamp into the landing run");
}
console.log("queued-pull-restore 1.3.39 regressions ok");

/* queued-sync-account 1.3.40: an explicit 上传/恢复/删除 tapped for one
   account queues behind a slow sync while the tab bar stays usable;
   logging out and into another account meanwhile used to land the
   operation on the NEW account (queued 删除云端数据 deleted its cloud
   data). The tap's account id must be carried and checked. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("queuedSyncUserId = u ? u.id"),
    "queued explicit sync remembers whose tap it was");
  assert.ok(app.includes("expectedUserId != null"),
    "landing explicit sync pauses when the account changed");
  assert.ok(app.includes("syncNow(qMode, qPullStamp, qUserId)"),
    "queued sync carries its account id into the landing run");
  assert.ok(app.includes("登录账号变了"), "paused queued sync explains itself");
}
console.log("queued-sync-account 1.3.40 regressions ok");

/* superseded-queued-sync 1.3.41: a queued explicit tap replaced by a
   later one (用云端进度 then 删除云端数据) resolved with the replacing
   run's result, so its handler overwrote the deletion message with a
   false "已用云端进度覆盖本机". Waiters must remember their mode and
   only report success when their own mode actually ran. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("syncWaiters.push({ resolve, reject, mode })"),
    "queued sync waiter remembers which tap it was");
  assert.ok(app.includes('const ranFor = w => w.mode === "auto" || w.mode === qMode'),
    "only the mode that actually ran may report success");
  assert.ok(app.includes("ranFor(w) ? w.reject(e) : w.resolve(false)"),
    "superseded waiter does not inherit the replacing run's failure");
}
console.log("superseded-queued-sync 1.3.41 regressions ok");

/* renamed-backup 1.3.42: a backup passed through WeChat/QQ or a Windows
   editor can come back renamed .txt (picker greyed it out under the old
   .json-only accept) or with a UTF-8 BOM (JSON.parse rejects it), so a
   good backup was unpickable or reported as "不是备份". Widen accept and
   strip the BOM; parseBackup validation still guards progress. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes('accept=".json,.txt,application/json,text/plain"'),
    "renamed .txt backup is pickable");
  assert.ok(app.includes('JSON.parse(String(text).replace(/^\\uFEFF/, ""))'),
    "BOM-prefixed backup parses");
  assert.ok(app.includes("Sync.parseBackup(data, freshState())"),
    "content validation still runs after BOM strip");
}
console.log("renamed-backup 1.3.42 regressions ok");

/* reading-lookback 1.3.43: the reading question phase hid the passage
   entirely while its own hint said "回去看看那一段" — there was nowhere
   to go back to, so a beginner had to answer from memory or guess twice
   until the answer was revealed. Offer a collapsed look-back of the
   English text (no Chinese translation, so it stays a reading task). */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("回看短文"), "reading questions offer passage look-back");
  assert.ok(app.includes("rd.segments.map((g, i) =>"),
    "look-back renders the passage segments");
}
console.log("reading-lookback 1.3.43 regressions ok");

/* countdown-resume 1.3.44: hiding the page stopped the reading/bedtime
   countdown tick intervals, but the visibility-resume branch only
   re-rendered the recall game — both countdown lines stayed frozen at
   the pre-switch seconds after an app switch / screen lock. Resume
   must re-render those two screens (readAt/endsAt preserved). */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const vis = app.slice(app.indexOf('"visibilitychange"'),
    app.indexOf('"visibilitychange"') + 2400);
  assert.ok(vis.includes('view.name === "bedtime"') &&
            vis.includes('STEPS[view.stepIdx][0] === "reading"'),
    "foreground resume re-renders reading/bedtime countdown screens");
  assert.ok(vis.includes("stopReadingTick(); clearBedtimeTick();"),
    "backgrounding still stops the countdown ticks");
}
console.log("countdown-resume 1.3.44 regressions ok");

/* listening-replay-before-answer 1.3.45: the listening question phase
   offered no way to hear the lines again until after a wrong answer —
   resuming the breakpoint next day (or after an interruption) meant
   answering from stale memory or guessing, and the miss was recorded.
   Replay buttons must be on the question phase itself, without
   revealing the line text. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("} else if (s.phase === 1) {"),
    app.indexOf("} else if (s.phase === 2) {"));
  assert.ok(seg.includes("再听第") && seg.includes('data-act="listen-play"'),
    "listening questions offer replay before answering");
  assert.ok(!seg.includes("ln.en") && !seg.includes("ln.zh"),
    "replay buttons do not reveal line text");
}
console.log("listening-replay-before-answer 1.3.45 regressions ok");

/* skeleton-fragment 1.3.46: producing only the skeleton words
   ("My name is" / "I am" / "Consequently") passed pattern substitution,
   post-reveal back-translation and grammar review as a finished
   sentence, so a fragment counted as recall. Grading must require at
   least one word beyond the skeleton; exact standard answers that
   equal their skeleton still pass via sameAnswer. */
{
  assert.ok(!L.skeletonSentenceOk("My name is", ["my", "name", "is"]),
    "skeleton alone is not a sentence");
  assert.ok(L.skeletonSentenceOk("My name is Anna.", ["my", "name", "is"]),
    "completed skeleton sentence passes");
  assert.ok(!L.skeletonSentenceOk("I'm", ["i", "am"]),
    "contracted skeleton alone fails");
  assert.ok(L.skeletonSentenceOk("I'm happy", ["i", "am"]),
    "contracted completed sentence passes");
  assert.ok(!L.skeletonSentenceOk("Consequently", ["consequently"]),
    "single linking word alone fails");
  assert.ok(L.skeletonSentenceOk("Consequently, sales fell.", ["consequently"]),
    "linking word in a sentence passes");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("L.skeletonSentenceOk(given, cur.skeletonWords)"),
    "grammar review grades whole sentences");
  assert.ok(app.includes("L.patternSubOk(v, p) && !L.sameAnswer"),
    "pattern substitution grades whole sentences");
  assert.ok(app.includes("后面还要补上词写成整句"),
    "substitution hint says to complete the sentence");
}
console.log("skeleton-fragment 1.3.46 regressions ok");

/* shadow-count-cap 1.3.47: replaying the shadow sound after reaching
   the required count pushed the counter past its denominator (4/3),
   and a wrong phoneme tap after passing showed both feedbacks. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("s.shadowSlow = Math.min(3,"),
    "slow shadow count capped");
  assert.ok(app.includes("s.shadowNormal = Math.min(1,"),
    "normal shadow count capped");
  assert.ok(app.includes("s.exShadow = Math.min(2,"),
    "example shadow count capped");
  assert.ok(app.includes("s.percept && s.percept[s.idx]"),
    "phoneme option locked after passing");
}
console.log("shadow-count-cap 1.3.47 regressions ok");

/* game-done-cap 1.3.48: an imported/cloud game breakpoint with done
   past the target (sanitize caps it only at 999) rendered
   "游戏过关，答对了 99 次" for a 10-correct game. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("s.done = Math.min(target,"),
    "game correct count capped at target");
}
console.log("game-done-cap 1.3.48 regressions ok");

/* review-deferred-cap 1.3.49: an imported/cloud review breakpoint
   with queue:[] + deferred:9999 (sanitize caps it only at 9999)
   completed the step untested and read "还有 9999 项这次没测". */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("s.deferred = Math.min(s.deferred || 0, dueItems().length)"),
    "review deferred count capped at actual due items");
  assert.ok(app.includes("!s.queue.length && !s.feedback && !s.secondRound"),
    "empty review queue rebuilds from due items");
}
console.log("review-deferred-cap 1.3.49 regressions ok");

/* vocab-empty-words 1.3.50: an imported/cloud vocab breakpoint with
   words:[] (sanitize keeps the empty array), or every word pruned as
   unknown after a content update, rendered "抽测全对" and completed
   the step without teaching any of this lesson's new words. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("emptyVocabWords"),
    "empty vocab word list rebuilds from the lesson");
  assert.ok(app.includes("!knownWords.length"),
    "all-pruned vocab word list rebuilds from the lesson");
}
console.log("vocab-empty-words 1.3.50 regressions ok");

/* overshoot-index 1.3.51: an imported/cloud breakpoint index past
   the end (999) is impossible from real use (== length is the legit
   done screen) yet completed review/phoneme/pattern/listening/
   reading/quiz/vocab-retest untested. Each step restarts instead. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  for (const guard of [
    "s.idx > s.queue.length",
    "s.idx > batch.items.length",
    "r.pos > r.order.length",
    "s.idx > lesson.patterns.length",
    "s.qIdx > li.questions.length",
    "s.seg > rd.segments.length",
    "s.qIdx > rd.questions.length",
    "s.idx > s.ids.length",
  ]) assert.ok(app.includes(guard), "overshoot guard present: " + guard);
}
console.log("overshoot-index 1.3.51 regressions ok");

/* bogus-resume-day 1.3.52: resume.day had no upper bound in sanitize,
   so a breakpoint for a nonexistent lesson (9999) crashed every flow
   step renderer (lesson undefined) when another window/cloud adopted
   it mid-flow. render() now falls back home and clears that breakpoint. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("bogusFlowDay"),
    "render guards flow against a nonexistent lesson day");
}
console.log("bogus-resume-day 1.3.52 regressions ok");

/* speech-chunk-hard-cut 1.3.53: a >140-char run with no space/comma
   (long compound/URL-like token in a listening text) hit the hard-cut
   fallback, which sliced the remainder from cut+1 and silently dropped
   the character at the cut — TTS spoke a mangled word. */
{
  const token = "a".repeat(200);
  assert.equal(L.speechChunks(token).join(""), token,
    "hard cut loses no character");
  const mixed = "Listen carefully " + "b".repeat(160) + " then answer.";
  assert.equal(L.speechChunks(mixed).join(" ").replace(/ /g, ""),
    mixed.replace(/ /g, ""), "mixed long token loses no character");
  assert.ok(L.speechChunks(token).every(c => c.length <= 140),
    "hard-cut chunks still cap length");
}
console.log("speech-chunk-hard-cut 1.3.53 regressions ok");

/* speech-chunk-decimal: a dot inside 7.0 / e.g. / Dr. was treated as a
   sentence end in long texts, and rejoining chunks inserted a space —
   TTS read "7. 0" / "e. g." instead of the number/abbreviation. */
{
  const texts = [
    "Dr. Smith paid 3.5 pounds, e.g. for tea. ".repeat(10).trim(),
    "Mr. Lee met Mrs. Chen at 9.30 a.m. in the U.K. ".repeat(6).trim(),
    "The score rose from 6.5 to 7.0 in one year. ".repeat(8).trim(),
  ];
  for (const t of texts) {
    const chunks = L.speechChunks(t);
    assert.equal(chunks.join(" "), t, "decimal/abbreviation dots stay intact");
    assert.ok(chunks.every(c => c.length <= 140), "chunks still cap length");
    assert.ok(!chunks.some(c => /\d\. \d|e\. g\.|a\. m\./.test(c)),
      "no space inserted inside a number or abbreviation");
  }
}
console.log("speech-chunk-decimal regressions ok");

/* phoneme-distractor-ambiguous 1.3.54: symbol-test distractors picked
   by fixed queue offsets (+3/+7) sometimes named a sound also present
   in the example word (boy -> /b/, tour -> /t/, book -> /k/, measure
   -> /m/, sing -> /ɪ/, we -> /iː/), so hearing correctly still graded
   wrong. Both symbol tests must skip in-example distractors, and a
   cached breakpoint holding one must regenerate its options. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("PHONEME_EXAMPLE_SOUNDS") &&
    app.includes("function symbolInExample"),
    "example-sound table guards symbol distractors");
  assert.ok(app.includes("!symbolInExample(x.symbol, p.example)"),
    "phoneme percept distractors skip sounds in the example");
  assert.ok(app.includes("!symbolInExample(p.symbol, x.example)"),
    "pronunciation review distractors skip words containing the sound");
  assert.ok(app.includes(
    "s.opts.some(o => o !== p.symbol && symbolInExample(o, p.example))"),
    "cached ambiguous phoneme options regenerate");
  const sounds = eval("(" + app.match(
    /const PHONEME_EXAMPLE_SOUNDS = (\{[\s\S]*?\n\});/)[1] + ")");
  const queue = lessons.lessons.flatMap(l => l.phonemes || []);
  const inEx = (sym, ex) => !!sounds[ex] &&
    sounds[ex].includes(sym.replace(/\//g, ""));
  for (const p of queue)
    assert.ok(sounds[p.example],
      "example sounds known for " + p.symbol + " " + p.example);
  queue.forEach((p, i) => {
    const others = [];
    for (let off = 3; others.length < 2 && off < queue.length + 3; off += 4) {
      const x = queue[(i + off) % queue.length];
      if (x.symbol !== p.symbol && !others.includes(x.symbol) &&
          !inEx(x.symbol, p.example)) others.push(x.symbol);
    }
    assert.equal(others.length, 2,
      p.symbol + " " + p.example + " still gets two distractors");
    assert.ok(others.every(o => !inEx(o, p.example)),
      p.symbol + " " + p.example + " distractors are not in the word");
  });
}
console.log("phoneme-distractor-ambiguous 1.3.54 regressions ok");

/* duplicate-term-sense 1.3.55: 357 terms recur in a later lesson with
   a new sense (book 书 day13 -> 预订 day43, table 桌子 -> 表格 day115,
   left 左边 -> 离开了 day32, one 一 -> 替代名词 day146), but the vocab
   step resolved every term to its first lesson entry, so the new
   sense was never taught while that lesson's quiz tested it. Queued
   and in-step words now carry their source lesson day. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const sync = fs.readFileSync(path.join(root, "assets/sync.js"), "utf8");
  assert.ok(app.includes("function vocabEntry(term, day)"),
    "vocab entries resolve by source lesson day");
  assert.ok(app.includes("carryVocabDays") && app.includes("s.wordDays"),
    "carry queue and vocab breakpoint keep source days");
  assert.ok(!app.includes("plan.words.map(t => allVocab.find"),
    "lesson vocab no longer resolves to first entry");
  assert.ok(sync.includes("function dayArray") &&
    sync.includes('"carryVocabDays"'),
    "sanitize keeps aligned source days (junk -> 0, never shifted)");
  const byTerm = {};
  for (const l of lessons.lessons)
    for (const w of l.vocab) (byTerm[w.term] = byTerm[w.term] || []).push(w);
  const multiSense = Object.values(byTerm).filter(a =>
    new Set(a.map(w => w.meaning)).size > 1).length;
  assert.ok(multiSense >= 100,
    "content really has many multi-sense terms: " + multiSense);
}
console.log("duplicate-term-sense 1.3.55 regressions ok");

/* auth-error-messages 1.3.56: reachable Supabase auth errors leaked raw
   English to zero-base users: setting the new password equal to the old
   one (same_password, common in the recovery flow), re-requesting a
   reset/confirmation email inside the 60s window when the server
   answers non-429 ("For security purposes..."), the email_exists
   wording "has already been registered", a known-weak password being
   misreported as too short, and the 72-char bcrypt limit. */
{
  const acctErr = (status, body, seedSession) => {
    const store = new Map();
    if (seedSession) store.set("ielts7-session-v1", JSON.stringify({
      access_token: "tok", refresh_token: "ref",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "u1", email: "a@b.c" } }));
    return Account.createAccount(
      { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
      { storage: { getItem: k => store.get(k) ?? null,
                   setItem: (k, v) => store.set(k, v),
                   removeItem: k => store.delete(k) },
        fetch: async () => ({ ok: false, status,
          text: async () => JSON.stringify(body) }) });
  };
  await assert.rejects(
    acctErr(422, { error_code: "same_password",
      msg: "New password should be different from the old password." }, true)
      .changePassword("secret1"),
    /不能和旧密码一样/, "same password explained in Chinese");
  await assert.rejects(
    acctErr(400, { error_code: "over_email_send_rate_limit",
      msg: "For security purposes, you can only request this after 47 seconds." })
      .forgotPassword("a@b.c"),
    /太频繁/, "resend-too-soon explained in Chinese even when not 429");
  await assert.rejects(
    acctErr(422, { error_code: "email_exists",
      msg: "A user with this email address has already been registered" })
      .register("a@b.c", "secret1"),
    /已经注册/, "email_exists wording explained in Chinese");
  await assert.rejects(
    acctErr(422, { error_code: "weak_password",
      msg: "Password is known to be weak and easy to guess, please choose a different one." })
      .register("a@b.c", "password"),
    /太弱|太常见/, "known-weak password not misreported as too short");
  await assert.rejects(
    acctErr(400, { error_code: "validation_failed",
      msg: "Password cannot be longer than 72 characters" })
      .register("a@b.c", "x".repeat(80)),
    /太长/, "over-long password explained in Chinese");
}
console.log("auth-error-messages 1.3.56 regressions ok");

/* cleared-state-sync 1.3.57: clearing the last bit of data (profile-only
   user removes nickname/avatar and switches back to private, or turns
   US-voice/hide-phonetics back off) makes hasProgress false, and
   decideSync treated that side as "never had anything": the cleared
   phone downloaded the old public profile straight back, and a phone
   that had not changed re-uploaded the old profile over the cleared
   cloud copy. With a sync baseline, an emptied side is a real change:
   it wins when the other side is unchanged, and asks when both moved.
   No baseline (new phone / guest) keeps the old behaviour. */
{
  const T = h => `2026-12-20T${h}:00:00.000Z`;
  // Cleared locally since baseline, cloud unchanged -> upload the clearing.
  assert.deepEqual(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("10"), lastSyncedCloudUpdatedAt: T("10"),
    localUpdatedAt: T("11"), localPending: true,
    localHasProgress: false, sameState: false }),
    { action: "upload", reason: "local-changed" },
    "locally cleared profile uploads instead of resurrecting public");
  // Cleared locally AND cloud moved since baseline -> ask.
  assert.equal(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("12"), lastSyncedCloudUpdatedAt: T("10"),
    localUpdatedAt: T("11"), localPending: true,
    localHasProgress: false, sameState: false }).action, "conflict",
    "cleared local vs changed cloud asks");
  // Fresh phone (no baseline, nothing pending) still downloads.
  assert.equal(Sync.decideSync({ cloudHasState: true,
    cloudUpdatedAt: T("10"), lastSyncedCloudUpdatedAt: null,
    localUpdatedAt: null, localPending: false,
    localHasProgress: false, sameState: false }).action, "download",
    "new phone still downloads profile-only cloud");
  // Cleared in the cloud since baseline, local unchanged -> download.
  assert.deepEqual(Sync.decideSync({ cloudHasState: false,
    cloudUpdatedAt: T("11"), lastSyncedCloudUpdatedAt: T("10"),
    localUpdatedAt: T("10"), localPending: false,
    localHasProgress: true, sameState: false }),
    { action: "download", reason: "cloud-changed" },
    "cloud-side clearing downloads instead of being re-uploaded over");
  // Cleared in the cloud AND local edited since baseline -> ask.
  assert.equal(Sync.decideSync({ cloudHasState: false,
    cloudUpdatedAt: T("11"), lastSyncedCloudUpdatedAt: T("10"),
    localUpdatedAt: T("12"), localPending: true,
    localHasProgress: true, sameState: false }).action, "conflict",
    "cloud clearing vs local edit asks");
  // Guest progress vs never-synced empty cloud still uploads.
  assert.equal(Sync.decideSync({ cloudHasState: false,
    cloudUpdatedAt: T("10"), lastSyncedCloudUpdatedAt: null,
    localUpdatedAt: T("11"), localPending: true,
    localHasProgress: true, sameState: false }).action, "upload",
    "guest progress still claims an empty cloud");
}
console.log("cleared-state-sync 1.3.57 regressions ok");

/* profile-whitespace 1.3.58: an imported/cloud nickname or bio with
   leading/trailing whitespace (or only whitespace) survived
   normalizeProfile — the fallback avatar initial was a blank space,
   the menu showed blanks instead of 我的主页, and 30 leading spaces
   ate the whole nickname limit so the real name was truncated away.
   Zero-width characters likewise rendered as an invisible initial.
   Profile save already trims typed input; normalize must too. */
{
  assert.equal(Sync.normalizeProfile({ nickname: "   " }).nickname, "",
    "whitespace-only nickname becomes empty");
  assert.equal(Sync.normalizeProfile({ nickname: "\n\nAlice  " }).nickname,
    "Alice", "nickname edges trimmed");
  assert.equal(
    Sync.normalizeProfile({ nickname: " ".repeat(30) + "Alice" }).nickname,
    "Alice", "leading spaces do not eat the nickname limit");
  assert.equal(Sync.normalizeProfile({ bio: "\t hello world  " }).bio,
    "hello world", "bio edges trimmed");
  assert.equal(Sync.normalizeProfile({ nickname: "\u200BAlice" }).nickname,
    "Alice", "zero-width space does not become the avatar initial");
  assert.equal(Sync.normalizeProfile({ nickname: "小 明" }).nickname,
    "小 明", "inner spaces kept");
}
console.log("profile-whitespace 1.3.58 regressions ok");

/* wrong-file-backup 1.3.59: parseBackup counted known key names only,
   so another app's JSON sharing generic keys (profile/notes/stats) or
   junk-typed fields passed as a backup, sanitized to an empty state,
   and "restored" over current progress. A real export carries nearly
   every state field with the right type; require several typed fields. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  assert.equal(Sync.parseBackup({ profile: { name: "x" }, notes: {},
    stats: {} }, defaults), null,
    "generic-key JSON from another app is not a backup");
  assert.equal(Sync.parseBackup({ state: { tier: 1, voice: 2,
    started: "yes", wrong: {}, weak: [], notes: null } }, defaults), null,
    "junk-typed fields do not count as a backup");
  const real = Sync.parseBackup({ exportedAt: "2026-12-20T00:00:00Z",
    state: { ...defaults, started: true,
      activityDates: ["2026-12-20"] } }, defaults);
  assert.ok(real && real.started &&
    real.activityDates.includes("2026-12-20"),
    "a real full export still restores");
  const old = Sync.parseBackup({ tier: "30", voice: "en-GB",
    lessonsProgress: {}, wrong: [], weak: {}, stats: defaults.stats,
    notes: {}, activityDates: [], started: true }, defaults);
  assert.ok(old && old.started, "an old partial-field backup still restores");
}
console.log("wrong-file-backup 1.3.59 regressions ok");

/* bedtime-newest-first 1.3.60: bedtimeList built oldest lesson first
   and playback starts at index 0, but slow TTS covers only ~130 items
   in 20 minutes while day 10 already queues 180, so the most recently
   learned words were never reached at bedtime. */
{
  const bedFn = app.slice(app.indexOf("function bedtimeList()"),
    app.indexOf("let bedtimeState"));
  assert.ok(bedFn.includes("CONTENT.lessons.slice().reverse()"),
    "bedtime list is newest lesson first");
}
console.log("bedtime-newest-first 1.3.60 regressions ok");

/* tts-recording-crosstalk 1.3.61: listen-while-recording and
   record-while-speaking both fed the TTS voice into the mic clip. */
{
  const speakFn = app.slice(app.indexOf("function speak(text, slow, onDone)"),
    app.indexOf("function playBtns"));
  assert.ok(speakFn.includes("if (isRecording() || recStarting) stopRecording();"),
    "speak stops an in-progress recording");
  const recFn = app.slice(app.indexOf("async function toggleRecord"),
    app.indexOf("/* ---------- lesson / queue"));
  assert.ok(recFn.includes("speechSynthesis.cancel()"),
    "starting a recording cancels TTS");
}
console.log("tts-recording-crosstalk 1.3.61 regressions ok");

/* final-lesson-carry 1.3.62: the carry lag queued the last lesson's
   final words for a nonexistent next lesson. */
{
  const lvFn = app.slice(app.indexOf("function lessonVocab(lesson)"),
    app.indexOf("function howToReadHtml"));
  assert.ok(lvFn.includes("const isLast =") &&
    lvFn.includes("catchUpOnly"),
    "last lesson teaches all remaining words, catch-up is carry-only");
  assert.ok(app.includes("stepIdx: finalCarryPending() ? 2 : 0"),
    "finished course routes queued carry to vocab catch-up");
}
console.log("final-lesson-carry 1.3.62 regressions ok");

/* review-options-missing-answer 1.3.63: a wrong-book snapshot whose
   options do not contain the answer (old backup / drifted cloud row)
   graded every review pick wrong forever. Sanitize drops such options
   (typed input instead) and reviewPrompt guards in-memory state too. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const bad = Sync.sanitizeState({ wrong: [{ id: "w1",
    prompt: "姐妹用英语怎么说？", options: ["brother", "mother", "father"],
    answer: "sister", status: "active", nextDate: "2026-12-20" }] },
    defaults);
  assert.deepEqual(bad.wrong[0].options, [],
    "options without the answer are dropped for typed review");
  const good = Sync.sanitizeState({ wrong: [{ id: "w2",
    prompt: "姐妹用英语怎么说？",
    options: ["brother", "sister", "sister"],
    answer: "sister", status: "active", nextDate: "2026-12-20" }] },
    defaults);
  assert.deepEqual(good.wrong[0].options, ["brother", "sister"],
    "valid options kept, duplicates removed");
  assert.ok(app.includes("d.options.includes(d.answer)"),
    "reviewPrompt guards snapshot options in memory too");
}
console.log("review-options-missing-answer 1.3.63 regressions ok");

/* neighbourhood-spelling 1.3.64: Day 166 teaches the vocab term
   "neighbourhood", but the CANON map only had neighbour/neighbours —
   typing the American "neighborhood" in the spell step / typed review
   was graded wrong and the word landed in the weak list. */
{
  const pairs = [["neighbourhood", "neighborhood"],
    ["neighbourhoods", "neighborhoods"]];
  for (const [uk, us] of pairs) {
    assert.ok(L.gradeAnswer({ answer: uk }, us), `${us} accepted for ${uk}`);
    assert.ok(L.gradeAnswer({ answer: us }, uk), `${uk} accepted for ${us}`);
    assert.ok(L.sameAnswer(us, uk), `spell step accepts ${us} for ${uk}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "neighbourhood" }, "neighborhod"),
    "misspelling still rejected");
}
console.log("neighbourhood-spelling 1.3.64 regressions ok");

/* kilometre-spelling 1.3.65: Day 60 dictation is "Once, I walked five
   kilometres to school every day." — CANON had metre/litre/centre
   singulars but no kilometre(s) and no -tre plurals, so typing the
   American "kilometers" in dictation was graded wrong and recorded. */
{
  const pairs = [["kilometre", "kilometer"], ["kilometres", "kilometers"],
    ["centres", "centers"], ["metres", "meters"], ["litres", "liters"]];
  for (const [uk, us] of pairs) {
    assert.ok(L.gradeAnswer({ answer: uk }, us), `${us} accepted for ${uk}`);
    assert.ok(L.gradeAnswer({ answer: us }, uk), `${uk} accepted for ${us}`);
  }
  assert.ok(L.sameAnswer(
    "Once, I walked five kilometers to school every day.",
    "Once, I walked five kilometres to school every day."),
    "day60 dictation accepts American kilometers");
  assert.ok(!L.gradeAnswer({ answer: "kilometres" }, "kilometrs"),
    "misspelling still rejected");
}
console.log("kilometre-spelling 1.3.65 regressions ok");

/* ordinal-digits 1.3.66: cardinal number words and digits are the same
   answer ("ten" = "10"), but ordinal words rejected the digit form:
   typing "2nd floor" for the day43 dictation "second floor", or "1st"
   for "first" (118 typed occurrences), graded wrong and recorded. */
{
  const pairs = [["first", "1st"], ["second", "2nd"], ["third", "3rd"],
    ["tenth", "10th"], ["twentieth", "20th"], ["twenty-first", "21st"],
    ["twenty-second", "22nd"], ["twenty-third", "23rd"],
    ["thirty-first", "31st"]];
  for (const [word, digit] of pairs) {
    assert.ok(L.gradeAnswer({ answer: word }, digit), `${digit} accepted for ${word}`);
    assert.ok(L.gradeAnswer({ answer: digit }, word), `${word} accepted for ${digit}`);
  }
  assert.ok(L.sameAnswer(
    "Yes, breakfast is from seven to nine on the 2nd floor.",
    "Yes, breakfast is from seven to nine on the second floor."),
    "day43 dictation accepts 2nd floor");
  assert.ok(!L.gradeAnswer({ answer: "first" }, "1th"),
    "wrong ordinal suffix still rejected");
  assert.ok(!L.gradeAnswer({ answer: "second" }, "2"),
    "bare cardinal still rejected for ordinal");
  /* Superseded 1.3.86: firstly is a taught term (d93) whose stored
     translate answers accept the standard "First, ... Second, ..."
     listing form, so firstly now folds to first (see firstly-wards
     below); a different ordinal still fails. */
  assert.ok(!L.gradeAnswer({ answer: "first" }, "secondly"),
    "secondly still rejected for first");
}
console.log("ordinal-digits 1.3.66 regressions ok");

/* date-ordinal 1.3.68: the day173 dictation stores the British date
   "7 April, not 1 April", but the same date written "7th April",
   "the seventh of April" or American order "April 7" graded wrong
   and landed in the wrong book. A day-of-month ordinal next to a
   month name is the same date; a wrong suffix ("7st April") and a
   different day still fail, and bare ordinals elsewhere keep their
   suffix ("2nd floor" is not "2 floor"). */
{
  const stored =
    "Our spring courses begin on Monday, 7 April, not 1 April as printed.";
  for (const variant of [
    "Our spring courses begin on Monday, 7th April, not 1st April as printed.",
    "Our spring courses begin on Monday, seventh April, not first April as printed.",
    "Our spring courses begin on Monday, the seventh of April, not the first of April as printed.",
    "Our spring courses begin on Monday, April 7, not April 1 as printed.",
    "Our spring courses begin on Monday, April 7th, not April 1st as printed."
  ]) {
    assert.ok(L.sameAnswer(stored, variant), `date variant accepted: ${variant}`);
  }
  assert.ok(!L.sameAnswer(stored,
    "Our spring courses begin on Monday, 7st April, not 1 April as printed."),
    "wrong date suffix still rejected");
  assert.ok(!L.sameAnswer(stored,
    "Our spring courses begin on Monday, 8 April, not 1 April as printed."),
    "different day still rejected");
  assert.ok(!L.sameAnswer("on the second floor", "on the 2 floor"),
    "bare ordinal outside a date keeps its suffix");
  assert.ok(!L.sameAnswer("in June 2020", "in 2020 June"),
    "month-year is not reordered");
}
console.log("date-ordinal 1.3.68 regressions ok");

/* per-cent 1.3.69: stored percentage answers use "%" (day109 pattern
   45%, day109 dictation 60%, day157 pattern 40%) and "40 percent" was
   already accepted, but the standard British two-word spelling
   "45 per cent" (also hyphenated "per-cent") graded wrong and landed
   in the wrong book. "per cent" is the same word as "percent"; a bare
   "cent" (currency) and a different figure still fail. */
{
  const pairs = [
    ["women account for 45% of students",
     "women account for 45 per cent of students"],
    ["women account for 45% of students",
     "women account for forty-five per cent of students"],
    ["Online orders account for 60% of the total now.",
     "Online orders account for 60 per-cent of the total now."],
    ["housing accounted for the largest proportion at 40%",
     "housing accounted for the largest proportion at forty per cent"],
    ["40 percent", "40 per cent"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "45%" }, "46 per cent"),
    "different figure still rejected");
  assert.ok(!L.gradeAnswer({ answer: "one cent" }, "one percent"),
    "bare cent is not percent");
  assert.ok(!L.gradeAnswer({ answer: "45 percent" }, "45 cents"),
    "cents still rejected for percent");
}
console.log("per-cent 1.3.69 regressions ok");

/* clock-time 1.3.70: stored clock answers use the British form
   ("It is half past ten." day10 dictation, "it is half past six"
   day10 back-translation, "At half past nine." day17 dictation),
   but the equally correct digital reading ("ten thirty", "10:30",
   "six thirty", "nine thirty") graded wrong and landed in the
   wrong book. Half/quarter past/to and the H:15/H:30/H:45 readings
   are the same time; a different time and a bare "half"/"quarter"
   (not a clock) still fail. */
{
  const pairs = [
    ["It is half past ten.", "It is ten thirty."],
    ["It is half past ten.", "It is 10:30."],
    ["it is half past six", "it is six thirty"],
    ["At half past nine. That is forty yuan.",
     "At nine thirty. That is forty yuan."],
    ["It is a quarter past nine.", "It is nine fifteen."],
    ["It is quarter past nine.", "It is 9:15."],
    ["It is a quarter to ten.", "It is nine forty-five."],
    ["It is a quarter to ten.", "It is 9:45."],
    ["It is a quarter to one.", "It is twelve forty-five."],
    ["My train is at eleven o'clock.", "My train is at eleven."],
    ["My train is at eleven o'clock.", "My train is at 11 o'clock."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "It is half past ten." },
    "It is eleven thirty."), "different time still rejected");
  assert.ok(!L.gradeAnswer({ answer: "It is half past ten." },
    "It is ten fifteen."), "wrong minutes still rejected");
  assert.ok(!L.gradeAnswer({ answer: "half of the students" },
    "30 of the students"), "bare half is not a clock");
  assert.ok(!L.gradeAnswer({ answer: "a quarter of the class" },
    "15 of the class"), "bare quarter is not a clock");
  assert.ok(!L.gradeAnswer({ answer: "o'clock" }, "eleven"),
    "bare o'clock keeps its meaning");
  /* The day10 pattern skeleton is ["it","is","half","past"]: its own
     standard answer and the digital reading must both pass the
     substitution-step skeleton check, while the bare fragment
     "it is half past" is still not a finished sentence. */
  const skel = ["it", "is", "half", "past"];
  assert.ok(L.skeletonOk("it is half past six", skel),
    "day10 skeleton inside its standard answer");
  assert.ok(L.skeletonSentenceOk("It is half past nine.", skel),
    "half past substitution sentence ok");
  assert.ok(L.skeletonSentenceOk("It is six thirty.", skel),
    "digital reading substitution sentence ok");
  assert.ok(!L.skeletonSentenceOk("It is half past.", skel),
    "bare half past fragment still rejected");
}
console.log("clock-time 1.3.70 regressions ok");

/* yuan-symbol 1.3.71: canon already folded £/$/€ to pounds/dollars/
   euros ("£450" = "450 pounds"), but the yuan sign was missing: the
   day17 dictation stores "That is forty yuan." and typing "¥40" (or
   the full-width ￥ a Chinese keyboard produces, or "RMB 40") graded
   wrong and landed in the wrong book. Same money, same answer; a
   different amount or a different currency still fails. */
{
  const pairs = [
    ["At half past nine. That is forty yuan.",
     "At half past nine. That is ¥40."],
    ["At half past nine. That is forty yuan.",
     "At half past nine. That is ￥40."],
    ["That is forty yuan.", "That is RMB 40."],
    ["That is forty yuan.", "That is 40 RMB."],
    ["That is forty yuan.", "That is CNY 40."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "That is forty yuan." },
    "That is ¥50."), "different amount still rejected");
  assert.ok(!L.gradeAnswer({ answer: "That is forty yuan." },
    "That is £40."), "pounds are not yuan");
  assert.ok(!L.gradeAnswer({ answer: "That is forty yuan." },
    "That is forty dollars."), "dollars are not yuan");
}
console.log("yuan-symbol 1.3.71 regressions ok");

/* rate-per-unit 1.3.72: rate answers store the "a" form ("twice a
   day" d46, "450 pounds a month" d148, "eight yuan a kilo" d40,
   "three times a week" d39/d77) but the equally correct "per" form
   ("twice per day", "450 pounds per month", "8 yuan per kilo") and
   the slash form ("¥8/kg", "£450/month") graded wrong; the day60
   dictation "five kilometres" likewise rejected "5 km", and the
   day40 vocab 公斤 rejected "kg". Only a rate context folds (a bare
   "waiting a day" / "took her a month" is not a rate and stays
   distinct from "per"), and a different rate/unit still fails. */
{
  const pairs = [
    ["you should take this medicine twice a day",
     "you should take this medicine twice per day"],
    ["the rent is 450 pounds a month including utilities",
     "the rent is 450 pounds per month including utilities"],
    ["the rent is six hundred pounds a month",
     "the rent is £600/month"],
    ["Eight yuan a kilo. How many do you want?",
     "8 yuan per kilo. How many do you want?"],
    ["Eight yuan a kilo. How many do you want?",
     "¥8/kg. How many do you want?"],
    ["I usually run in the morning, three times a week.",
     "I usually run in the morning, three times per week."],
    ["staff save two hours a day", "staff save two hours per day"],
    ["Once, I walked five kilometres to school every day.",
     "Once, I walked 5 km to school every day."],
    ["kilo", "kg"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "you should take this medicine twice a day" },
    "you should take this medicine twice a week"),
    "different rate period still rejected");
  assert.ok(!L.gradeAnswer({ answer: "the rent is 450 pounds a month" },
    "the rent is 450 pounds per year"),
    "per year is not per month");
  assert.ok(!L.gradeAnswer({ answer: "Once, I walked five kilometres to school." },
    "Once, I walked six km to school."),
    "different distance still rejected");
  assert.ok(!L.gradeAnswer({ answer: "Waiting a day can prevent impulse buying." },
    "Waiting per day can prevent impulse buying."),
    "bare a day is not a rate");
  assert.ok(!L.gradeAnswer({ answer: "it took her a month to recover" },
    "it took her per month to recover"),
    "bare a month is not a rate");
}
console.log("rate-per-unit 1.3.72 regressions ok");

/* twice-two-times 1.3.73: "twice" is "two times" (d46 translate +
   back-translation "take this medicine twice a day", d34 vocab,
   d157 "twice as many", dictation "been twice with my family") but
   writing "two times a day" / "2 times a day" / "two times as
   many" graded wrong; likewise rate "once a week/month" rejected
   "one time a week". A bare "once" meaning "formerly" ("Once,
   there was a small village" d60) must NOT fold to "one time". */
{
  const pairs = [
    ["you should take this medicine twice a day",
     "you should take this medicine two times a day"],
    ["you should take this medicine twice a day",
     "you should take this medicine 2 times a day"],
    ["twice as many students chose science as chose art",
     "two times as many students chose science as chose art"],
    ["Yes, I have been twice with my family.",
     "Yes, I have been two times with my family."],
    ["twice", "two times"],
    ["twenty minutes every day is better than three hours once a week",
     "twenty minutes every day is better than three hours one time a week"],
    ["meet your supervisor once a month",
     "meet your supervisor one time a month"],
    ["meet your supervisor once a month",
     "meet your supervisor once/month"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(L.skeletonSentenceOk(
    "two times as many students chose science as chose art",
    ["twice", "as", "many"]), "skeleton twice accepts two times");
  assert.ok(!L.gradeAnswer({ answer: "Once, there was a small village." },
    "One time, there was a small village."),
    "bare once (formerly) is not one time");
  assert.ok(!L.gradeAnswer({ answer: "you should take this medicine twice a day" },
    "you should take this medicine three times a day"),
    "three times is not twice");
  assert.ok(!L.gradeAnswer({ answer: "meet your supervisor once a month" },
    "meet your supervisor twice a month"),
    "twice a month is not once a month");
}
console.log("twice-two-times 1.3.73 regressions ok");

/* unit-abbrev 1.3.74: unit abbreviations/plurals canonicalize to the
   singular. "1 km" folded to "1 kilometers" and missed "one
   kilometre"; "5 kms", "2 kg" for "two kilos", "10 mins" (d97 "ten
   minutes", d178 "two minutes"), "1 hr" (d44 "one hour") and
   "5 p.m." for the d94 answer "5 pm / station" all graded wrong.
   "lbs" stays unmapped: the d148 rent pounds are money, not weight. */
{
  const pairs = [
    ["one kilometre", "1 km"],
    ["Once, I walked five kilometres to school every day.",
     "Once, I walked 5 kms to school every day."],
    ["let us take a break for ten minutes",
     "let us take a break for 10 mins"],
    ["let us take a break for ten minutes",
     "let us take a break for 10 min"],
    ["the flight is delayed by one hour",
     "the flight is delayed by 1 hr"],
    ["you need seven or eight hours of sleep",
     "you need 7 or 8 hrs of sleep"],
    ["two kilos", "2 kg"],
    ["two kilos", "2 kilograms"],
    ["5 pm / station", "5 p.m. station"],
    ["meet at 7 am", "meet at 7 a.m."],
    ["two hours a day", "2 hrs per day"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "ten minutes" }, "20 mins"),
    "different minutes still rejected");
  assert.ok(!L.gradeAnswer({ answer: "5 pm" }, "5 a.m."),
    "am is not pm");
  assert.ok(!L.gradeAnswer(
    { answer: "the rent is 450 pounds a month" },
    "the rent is 450 lbs a month"),
    "rent pounds are money, not lbs");
  assert.ok(L.gradeAnswer({ answer: "I am a student" }, "i am a student"),
    "verb am untouched by a.m. fold");
}
console.log("unit-abbrev 1.3.74 regressions ok");

/* fraction-unit-symbols 1.3.75: the slash fold destroyed fractions
   ("1/3 of the homes" for the d121 listening "a third of the homes",
   "1/3 chose" for d175 "one third chose", 1/2 for half, 1/4 for
   quarter all graded wrong), and the remaining unit symbols were
   missing: "100 m" (d84 "100 metres"), "20 l" (d40 "twenty litres"),
   "39°" (d46 "thirty-nine degrees") and "in secs" (d69 "in seconds").
   Single-letter m/l only fold after a digit, so a bare letter or a
   wrong fraction/amount still grades wrong; the clock "a quarter
   past nine" must keep folding as a time, not a fraction. */
{
  const pairs = [
    ["That is why a third of the homes must remain affordable.",
     "That is why 1/3 of the homes must remain affordable."],
    ["Approximately one third chose public transport.",
     "Approximately 1/3 chose public transport."],
    ["Women account for half the workforce.",
     "Women account for 1/2 the workforce."],
    ["quarter", "1/4"],
    ["She broke the school record for the 100 metres.",
     "She broke the school record for the 100 m."],
    ["Those living within 300 metres of a park",
     "Those living within 300m of a park"],
    ["The car needs twenty litres of fuel.",
     "The car needs 20 l of fuel."],
    ["The child has a fever of thirty-nine degrees.",
     "The child has a fever of 39°."],
    ["Nowadays, we send messages in seconds.",
     "Nowadays, we send messages in secs."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "a third of the homes" },
    "1/2 of the homes"), "different fraction still rejected");
  assert.ok(!L.gradeAnswer({ answer: "100 metres" }, "200 m"),
    "different metres still rejected");
  assert.ok(!L.gradeAnswer({ answer: "twenty litres" }, "20 m"),
    "metres are not litres");
  assert.ok(L.gradeAnswer({ answer: "It is a quarter past nine." },
    "It is 9:15."), "clock quarter still folds as time");
}
console.log("fraction-unit-symbols 1.3.75 regressions ok");

/* clipped-word-forms 1.3.76: the course teaches both forms of the
   same word in different lessons (television d27 vocab vs TV d31
   pattern, phone d19 vs telephone d88, maths d38 vs American math,
   advertisement d51/d74/d127 vs ad, bike/fridge/photo/exam/plane
   vocab vs bicycle/refrigerator/photograph/examination/airplane),
   but typing the other form graded wrong and landed in the wrong
   book. Clipped and full forms canonicalize together, plurals too;
   different words (television vs telephone, ad vs add, exam vs
   example) stay distinct. */
{
  const pairs = [
    ["television", "TV"],
    ["Did you watch TV last night?",
     "Did you watch television last night?"],
    ["The telephone was invented more than a hundred years ago.",
     "The phone was invented more than a hundred years ago."],
    ["english is as useful as maths",
     "English is as useful as math."],
    ["We should ask who benefits from this advertisement.",
     "We should ask who benefits from this ad."],
    ["bike", "bicycle"], ["fridge", "refrigerator"],
    ["photo", "photograph"], ["exam", "examination"],
    ["plane", "airplane"], ["plane", "aeroplane"],
    ["advertisements", "ads"], ["photos", "photographs"],
    ["exams", "examinations"], ["bicycles", "bikes"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "television" }, "telephone"),
    "television is not telephone");
  assert.ok(!L.gradeAnswer({ answer: "advertisement" }, "add"),
    "ad is not add");
  assert.ok(!L.gradeAnswer({ answer: "exam" }, "example"),
    "exam is not example");
  assert.ok(!L.gradeAnswer({ answer: "photo" }, "phone"),
    "photo is not phone");
}
console.log("clipped-word-forms 1.3.76 regressions ok");

/* future-queue-date 1.3.77: a review breakpoint synced/imported from a
   fast-clock device (or left open while the clock was corrected back)
   carries a queueDate in the future. The non-practice merge already
   treats any non-today stamp as stale, but finishing the practice
   second round only rolled into today's fresh due queue for a stamp
   in the past — a future stamp ended the step and skipped everything
   due today for a whole extra day, same as the overnight case. */
{
  assert.ok(app.includes("s.secondRound && s.queueDate && s.queueDate !== L.todayStr()"),
    "future-stamped practice round also rolls into today's fresh due queue");
}
console.log("future-queue-date 1.3.77 regressions ok");

/* variant-spellings 1.3.78: standard variant spellings of answers the
   course itself stores graded wrong — "Are you OK?" (d6) rejected
   "okay", the day1 vocab term "goodbye" rejected two-word "good bye",
   the day92 translation "Thanks for your message" rejected "Thank
   you for your message" (and the day1 term "thank you" rejected
   "thanks"), the day60 fill "learned" rejected British "learnt", and
   "towards"/"afterwards" in lesson sentences rejected the equally
   standard "toward"/"afterward". Whole-token/phrase folds only:
   "good night", bare "thank" and "forward" stay distinct. */
{
  const pairs = [
    ["Are you OK?", "Are you okay?"],
    ["goodbye", "good bye"],
    ["Thanks for your message. It was great to hear from you.",
     "Thank you for your message. It was great to hear from you."],
    ["thank you", "thanks"],
    ["learned", "learnt"],
    ["a trend towards online shopping", "a trend toward online shopping"],
    ["afterwards", "afterward"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "goodbye" }, "good night"),
    "goodbye is not good night");
  assert.ok(!L.gradeAnswer({ answer: "thank you" }, "thank"),
    "bare thank is not thank you");
  assert.ok(!L.gradeAnswer({ answer: "towards" }, "forward"),
    "towards is not forward");
}
console.log("variant-spellings 1.3.78 regressions ok");

/* title-family-forms 1.3.79: the full/informal form of a stored title
   or family word graded wrong — "May I speak to Mr Wang, please?"
   (d58 translation, d43 dictation) rejected "Mister Wang", "I was at
   my grandma's house" (d26 dictation) rejected "grandmother's", and
   "This is my mother/father" (d3) rejected mum/mom/dad. Whole-token
   folds only (possessives included): Ms vs Miss, Mr vs Mrs and
   mother vs father stay distinct. */
{
  const pairs = [
    ["May I speak to Mr Wang, please?",
     "May I speak to Mister Wang, please?"],
    ["I was at my grandma's house.", "I was at my grandmother's house."],
    ["i am going to visit my grandma tomorrow",
     "i am going to visit my grandmother tomorrow"],
    ["my grandpa", "my grandfather"],
    ["This is my mother.", "This is my mum."],
    ["This is my mother.", "This is my mom."],
    ["This is my father.", "This is my dad."],
    ["my mother's house", "my mum's house"],
    ["my father's house", "my dad's house"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "May I speak to Ms Chen, please?" },
    "May I speak to Miss Chen, please?"), "Ms is not Miss");
  assert.ok(!L.gradeAnswer({ answer: "Mr Wang" }, "Mrs Wang"),
    "Mr is not Mrs");
  assert.ok(!L.gradeAnswer({ answer: "mother" }, "father"),
    "mother is not father");
  assert.ok(!L.gradeAnswer({ answer: "grandma" }, "grandpa"),
    "grandma is not grandpa");
  assert.ok(!L.gradeAnswer({ answer: "miss" }, "mister"),
    "miss (verb) is not mister");
}
console.log("title-family-forms 1.3.79 regressions ok");

/* british-inflections 1.3.80: base forms analyse/apologise accepted
   American spelling, but inflected forms in typed answers did not —
   dictation "We analysed survey answers" rejected "analyzed", the
   listening sentence "The manager apologised" rejected "apologized",
   and colourful/memorised/recognising likewise. Whole-token folds. */
{
  const pairs = [
    ["We analysed survey answers from two hundred students.",
     "We analyzed survey answers from two hundred students."],
    ["The manager apologised and sent a worker the next day.",
     "The manager apologized and sent a worker the next day."],
    ["a colourful blanket", "a colorful blanket"],
    ["memorised facts", "memorized facts"],
    ["more than memorising facts", "more than memorizing facts"],
    ["to memorise it", "to memorize it"],
    ["recognising bias", "recognizing bias"],
    ["they can be generalised", "they can be generalized"],
    ["what does the clock symbolise", "what does the clock symbolize"],
    ["standardising culture", "standardizing culture"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "analysed" }, "analyst"),
    "analysed is not analyst");
  assert.ok(!L.gradeAnswer({ answer: "colourful" }, "colourless"),
    "colourful is not colourless");
}
console.log("british-inflections 1.3.80 regressions ok");
/* wh-contractions 1.3.81: what's/here's folded but who's/how's/where's
   and modal-'ve did not — stored "where is the bank" (d15) rejected
   "Where's the bank?" and "I would have caught the train" (d101)
   rejected "I would've caught...". Whole-token folds. */
{
  const pairs = [
    ["where is the bank", "Where's the bank?"],
    ["If I had left earlier, I would have caught the train.",
     "If I had left earlier, I would've caught the train."],
    ["how is your family", "How's your family?"],
    ["who is that man", "Who's that man?"],
    ["when is the class", "When's the class?"],
    ["why is it late", "Why's it late?"],
    ["There are two windows in my bedroom.",
     "There're two windows in my bedroom."],
    ["What are you going to do this weekend?",
     "What're you going to do this weekend?"],
    ["you should have told me", "you should've told me"],
    ["we could have won", "we could've won"],
    ["it must have rained", "it must've rained"],
    ["she might have left", "she might've left"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "where is the bank" }, "where is the park"),
    "where's fold does not blur the noun");
  assert.ok(!L.gradeAnswer({ answer: "would have caught" }, "would have missed"),
    "would've fold does not blur the verb");
}
console.log("wh-contractions 1.3.81 regressions ok");
/* s-has-d-had 1.3.82: 's also means has and 'd also means had before a
   past participle, but CANON only folded them to is/would — stored
   "she has already finished her work" (pattern back-translation)
   rejected "She's already finished her work", "It has been raining"
   rejected "It's been raining", "I had finished" rejected "I'd
   finished". Fold is/would to has/had only before a participle (with
   optional already/never/just/not between), so "she is tired" /
   "I would like" stay themselves. */
{
  const pairs = [
    ["she has already finished her work", "She's already finished her work"],
    ["It has been raining all morning.", "It's been raining all morning."],
    ["He has tried many kinds of tea.", "He's tried many kinds of tea."],
    ["She has never travelled alone.", "She's never travelled alone."],
    ["she has already read twenty books", "she's already read twenty books"],
    ["There has been a change.", "There's been a change."],
    ["What has happened?", "What's happened?"],
    ["I had finished before noon.", "I'd finished before noon."],
    ["She had been living here since 2020.", "She'd been living here since 2020."],
    ["she is my sister", "she's my sister"],
    ["I would like some tea.", "I'd like some tea."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "she is tired" }, "she has tired"),
    "is + adjective does not fold to has");
  assert.ok(!L.gradeAnswer({ answer: "she has finished her work" },
    "she's finished her homework"), "has fold does not blur the noun");
  assert.ok(!L.gradeAnswer({ answer: "I would read it" }, "I had read it"),
    "would + base verb stays distinct from had");
}
console.log("s-has-d-had 1.3.82 regressions ok");
/* on-the-hour-clock 1.3.83: digital readings folded for half/quarter
   past ("10:30" = half past ten, 1.3.70) but not on the hour — stored
   "I get up at six every day" (d42) rejected "at 6:00", "The meeting
   is at three on Monday" (d41) rejected "at 3:00", and "eleven
   o'clock" rejected "11:00" / British "11.00". Fold H:00/H.00 (real
   clock hours only) to the bare hour the o'clock fold produces; a
   different hour, half past, and a three-decimal figure still fail. */
{
  const pairs = [
    ["I get up at six every day.", "I get up at 6:00 every day."],
    ["she gets up at six every day", "she gets up at 06:00 every day"],
    ["The meeting is at three on Monday.", "The meeting is at 3.00 on Monday."],
    ["My train is at eleven o'clock.", "My train is at 11:00."],
    ["I usually get up at six.", "I usually get up at 6：00."],
    ["the shop closes at five pm", "the shop closes at 5:00 pm"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "I get up at six every day." },
    "I get up at 7:00 every day."), "different hour still rejected");
  assert.ok(!L.gradeAnswer({ answer: "It is half past ten." },
    "It is 10:00."), "on the hour is not half past");
  assert.ok(!L.gradeAnswer({ answer: "at six" }, "at 6:30"),
    "half past is not on the hour");
  assert.ok(!L.gradeAnswer({ answer: "six" }, "6.000"),
    "three-decimal figure is not a clock");
  assert.ok(!L.gradeAnswer({ answer: "at six" }, "at 18:00"),
    "24-hour 18:00 is not six");
}
console.log("on-the-hour-clock 1.3.83 regressions ok");
/* lots-of 1.3.84: "a lot of" is a taught vocab term and "lots of"
   appears in listening lines (d32 photos, d84 water), but the two
   standard forms graded each other wrong in typed spelling/review.
   Fold both to one form; bare adverb "a lot" and a different noun
   stay distinct. */
{
  const pairs = [
    ["a lot of", "lots of"],
    ["We have a lot of rice at home.", "We have lots of rice at home."],
    ["I took lots of photos.", "I took a lot of photos."],
    ["drink lots of water", "drink a lot of water"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "we laughed a lot" }, "we laughed lots of"),
    "bare adverb a lot is not lots of");
  assert.ok(!L.gradeAnswer({ answer: "a lot of rice" }, "lots of water"),
    "lots-of fold does not blur the noun");
}
console.log("lots-of 1.3.84 regressions ok");
/* till-whilst 1.3.85: "until" (d41 term, "not until" d105/d145,
   translate "Not until midnight did the rain stop") rejected the
   equally standard "till", and "while she was walking..." (d33)
   rejected British "whilst". Fold both variant conjunctions; a
   different time/verb after them stays wrong. */
{
  const pairs = [
    ["until", "till"],
    ["not until", "not till"],
    ["Not until midnight did the rain stop.",
     "Not till midnight did the rain stop."],
    ["while", "whilst"],
    ["while she was walking it started to rain",
     "whilst she was walking it started to rain"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "wait until tomorrow" },
    "wait till Friday"), "till fold does not blur the time");
  assert.ok(!L.gradeAnswer({ answer: "while she was walking" },
    "whilst she was running"), "whilst fold does not blur the verb");
}
console.log("till-whilst 1.3.85 regressions ok");

/* firstly-wards 1.3.86: "firstly" is a taught term (d93) and the
   d93/d171 translate answers store "Firstly, ... Secondly, ...",
   but the equally standard "First, ... Second, ..." graded wrong;
   same adverb-variant family: "among" (d174) rejected "amongst",
   "backwards"/"outwards"/"eastwards" rejected the -ward form and
   "upward" rejected "upwards". Fold them; "look forward to" must
   NOT accept "forwards", and a different point/order stays wrong. */
{
  const pairs = [
    ["firstly", "first"],
    ["Firstly, walking is free. Secondly, it is healthy.",
     "First, walking is free. Second, it is healthy."],
    ["this trend has two main causes firstly housing is expensive secondly jobs are insecure",
     "this trend has two main causes first housing is expensive second jobs are insecure"],
    ["thirdly", "third"],
    ["The effect was strongest among residents over sixty years old.",
     "The effect was strongest amongst residents over sixty years old."],
    ["point backwards", "point backward"],
    ["expands outwards", "expands outward"],
    ["grown eastwards", "grown eastward"],
    ["The overall trend is upward.", "The overall trend is upwards."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "I look forward to seeing you." },
    "I look forwards to seeing you."), "forwards stays wrong after look");
  assert.ok(!L.gradeAnswer({ answer: "firstly walking is free" },
    "secondly walking is free"), "firstly fold does not blur the order");
}
console.log("firstly-wards 1.3.86 regressions ok");

/* calendar-abbrev 1.3.87: stored answers carry full month/weekday
   names ("7 April"/"15 March" d173, "in June" d11, "since January"
   d61, "on Monday"), but the standard written abbreviation
   ("7 Apr", "in Jun", "on Mon") graded wrong and landed in the
   wrong book. Fold whole-token abbreviations; "sat"/"sun" stay
   themselves (past of sit / the sun), and a different date or
   weekday stays wrong. */
{
  const pairs = [
    ["7 April", "7 Apr"],
    ["7 April", "Apr 7"],
    ["7 April", "7th Apr"],
    ["15 March", "15 Mar."],
    ["28 March", "28 Mar"],
    ["My birthday is in June.", "My birthday is in Jun."],
    ["since January", "since Jan"],
    ["from January to June", "from Jan to Jun"],
    ["first of June", "1st of Jun"],
    ["in December", "in Dec"],
    ["in September", "in Sept"],
    ["on Monday", "on Mon"],
    ["on Tuesday", "on Tues"],
    ["on Thursday", "on Thurs"],
    ["on Friday", "on Fri"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "7 April" }, "7 May"),
    "abbrev fold does not blur the month");
  assert.ok(!L.gradeAnswer({ answer: "on Monday" }, "on Fri"),
    "abbrev fold does not blur the weekday");
  assert.ok(!L.gradeAnswer({ answer: "the sun is hot" },
    "the Sunday is hot"), "sun never folds to Sunday");
  assert.ok(!L.gradeAnswer({ answer: "she sat down" },
    "she Saturday down"), "sat never folds to Saturday");
}
console.log("calendar-abbrev 1.3.87 regressions ok");
/* for-example-instance 1.3.88: "for example" (d71/d171) and
   "for instance" (d147/d168) are both taught terms for 例如 and
   both appear in back-translations / quiz fill, but typing one
   where the other is stored graded wrong; the written
   abbreviation "e.g." (taught in the d137 example) likewise.
   Only the whole phrase folds: "an example" vs "an instance"
   and the plural "for examples" stay distinct/wrong. */
{
  const pairs = [
    ["for example many students cycle to school",
     "for instance many students cycle to school"],
    ["for instance", "for example"],
    ["For example, many students cycle to school.",
     "E.g. many students cycle to school."],
    ["for example", "e.g."],
    ["for instance staff save two hours a day",
     "e.g. staff save two hours a day"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "an example" }, "an instance"),
    "bare example/instance never fold");
  assert.ok(!L.gradeAnswer({ answer: "for example" }, "for examples"),
    "plural for examples stays wrong");
  assert.ok(!L.gradeAnswer({ answer: "for example" }, "for instancex"),
    "glued instancex stays wrong");
}
console.log("for-example-instance 1.3.88 regressions ok");
/* although-though 1.3.89: "although" is a taught term (d71/d143) and
   stored in back-translations (d71/d132/d140/d143/d161/d162), the
   d71 translate and the d143 fill ("______ it rained, the match
   continued"), but the equally standard conjunction "though" /
   "even though" in the same slot graded wrong and landed in the
   wrong book. Only conjunction-position though folds (followed by
   its clause, or the bare fill answer): sentence-final adverb
   though ("I did not like the old one, though.", dictation) and
   "as though" (= as if) never fold, so writing "although" there
   stays wrong. */
{
  const pairs = [
    ["Although he was tired, he finished the work.",
     "Though he was tired, he finished the work."],
    ["Although he was tired, he finished the work.",
     "Even though he was tired, he finished the work."],
    ["although the task was difficult the team finished it on time",
     "though the task was difficult the team finished it on time"],
    ["although", "though"],
    ["although", "even though"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "I did not like the old one, though." },
    "I did not like the old one, although."),
    "sentence-final though is not although");
  assert.ok(!L.gradeAnswer({ answer: "he acted as though he knew" },
    "he acted as although he knew"), "as though never folds");
  assert.ok(!L.gradeAnswer({ answer: "although it rained" },
    "because it rained"), "although is not because");
}
console.log("although-though 1.3.89 regressions ok");

/* in-by-contrast 1.3.90: "in contrast" is a taught term (d111/d134/
   d147/d168, 相比之下) stored in sentences/back-translations, and
   "by contrast" is taught with the same gloss (d171), but typing one
   where the other is stored graded wrong and landed in the wrong
   book. Only the adverbial folds: "in contrast to last year..."
   (stored back-translation) takes a complement "by contrast to"
   cannot take, so that stays wrong. */
{
  const pairs = [
    ["In contrast, rural areas have few buses.",
     "By contrast, rural areas have few buses."],
    ["By contrast, private provision remains uneven.",
     "In contrast, private provision remains uneven."],
    ["the north is wet in contrast the south is dry",
     "the north is wet by contrast the south is dry"],
    ["in contrast", "by contrast"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "in contrast to last year sales fell this year" },
    "by contrast to last year sales fell this year"),
    "by contrast to is not in contrast to");
  assert.ok(!L.gradeAnswer({ answer: "in contrast" }, "in addition"),
    "in contrast is not in addition");
}
console.log("in-by-contrast 1.3.90 regressions ok");

/* due-owing-to 1.3.91: "due to" (d110/d139, 由于) is stored in the
   d110 back-translation and the d110 pattern hint itself says
   换 owing to 同义， and "owing to" is taught with the same gloss
   (d113), but typing one where the other is stored graded wrong
   and landed in the wrong book. Only the prepositional use folds:
   "The delay was due to severe weather" (d139) is adjectival after
   the be-verb, where "was owing to" does not work, so that stays
   wrong, as does "is largely owing to". */
{
  const pairs = [
    ["the flight was delayed due to bad weather",
     "the flight was delayed owing to bad weather"],
    ["Owing to the storm, flights were cancelled.",
     "Due to the storm, flights were cancelled."],
    ["The match was cancelled due to rain.",
     "The match was cancelled owing to rain."],
    ["due to", "owing to"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "The delay was due to severe weather." },
    "The delay was owing to severe weather."),
    "was owing to is not was due to");
  assert.ok(!L.gradeAnswer(
    { answer: "this increase is largely due to cheaper technology" },
    "this increase is largely owing to cheaper technology"),
    "is largely owing to stays wrong");
  assert.ok(!L.gradeAnswer({ answer: "due to rain" }, "thanks to rain"),
    "due to is not thanks to");
}
console.log("due-owing-to 1.3.91 regressions ok");

/* result-connectors 1.3.92: "consequently" (d110/d141, 因此) is stored
   in the d110/d141 back-translations and the d110 pattern hint itself
   says 换 therefore, "therefore" is taught with the same gloss
   (d110/d171), and "as a result" (d71/d90/d113/d147, 结果；因此) is
   stored the same way with a d113 hint saying 换 consequently, but
   typing one where another is stored graded wrong and landed in the
   wrong book. Only the adverbial folds: "as a result of an ageing
   population" takes a complement "therefore of" cannot take, so that
   form never folds and stays wrong. "hence" is not folded: its only
   taught example is "hence the delay", where "therefore the delay"
   does not work. */
{
  const pairs = [
    ["prices rose consequently demand fell",
     "Prices rose; therefore, demand fell."],
    ["consequently demand fell sharply",
     "Therefore, demand fell sharply."],
    ["as a result fewer people would drive to work",
     "Consequently, fewer people would drive to work."],
    ["he practised daily as a result he improved fast",
     "He practised daily. Therefore, he improved fast."],
    ["she studied hard and therefore passed",
     "She studied hard and consequently passed."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "as a result of an ageing population" },
    "therefore of an ageing population"),
    "therefore of is not as a result of");
  assert.ok(!L.gradeAnswer(
    { answer: "the road is closed hence the delay" },
    "the road is closed therefore the delay"),
    "therefore the delay is not hence the delay");
}
console.log("result-connectors 1.3.92 regressions ok");

/* however-nevertheless 1.3.93: "however" (d71/d93/d147, 然而) and
   "nevertheless" (d111/d147/d171, 尽管如此；然而) are both taught
   contrast connectors, and the d111 pattern hint itself says
   换 however while d147 says 用 however 换一个转折句, but typing one
   where the other is stored (d147 translate, d71/d171 fills, the
   d71/d111/d116/d121/d147/d168/d171 back-translations) graded wrong
   and landed in the wrong book. "nevertheless" is only ever the
   connector, so it folds to "however"; the degree sense of however
   ("however hard") is neither taught nor stored anywhere. */
{
  const pairs = [
    ["the scheme is expensive nevertheless it benefits everyone",
     "The scheme is expensive; however, it benefits everyone."],
    ["however", "nevertheless"],
    ["the plan failed however we learned a lot",
     "The plan failed. Nevertheless, we learned a lot."],
    ["such reforms however require sustained support",
     "Such reforms, nevertheless, require sustained support."],
    ["however rising rents can put pressure on young families",
     "Nevertheless, rising rents can put pressure on young families."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "however" }, "moreover"),
    "however is not moreover");
  assert.ok(!L.gradeAnswer(
    { answer: "it was late nevertheless we kept working" },
    "it was late therefore we kept working"),
    "nevertheless is not therefore");
}
console.log("however-nevertheless 1.3.93 regressions ok");

/* moreover-furthermore 1.3.94: "furthermore" (d111/d134/d147, 此外；
   而且) and "moreover" (d147, 而且；此外) are taught in the same
   discourse-marker lesson, whose reading says "Furthermore and
   moreover add a second supporting point", but typing one where the
   other is stored (vocab recall — the reversed gloss order defeats
   synonymAccepts — and sentences like the d147 example) graded wrong
   and landed in the wrong book. "moreover" is only ever this
   connector, so it folds to "furthermore". "in addition" is NOT
   folded: "in addition to buses, the city has a metro" (d147 fill)
   takes a complement "moreover to buses" cannot take. */
{
  const pairs = [
    ["furthermore", "moreover"],
    ["the plan is cheap furthermore it is easy to start",
     "The plan is cheap; moreover, it is easy to start."],
    ["she is experienced moreover she speaks three languages",
     "She is experienced; furthermore, she speaks three languages."],
    ["furthermore the policy would reduce costs for families",
     "Moreover, the policy would reduce costs for families."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "in addition" }, "moreover"),
    "moreover is not in addition (in addition to buses)");
  assert.ok(!L.gradeAnswer({ answer: "furthermore" }, "however"),
    "furthermore is not however");
}
console.log("moreover-furthermore 1.3.94 regressions ok");

/* rarely-seldom 1.3.97: "rarely" (d39/d105/d145, 很少；难得) and
   "seldom" (d105/d145, same gloss) are taught as the same frequency
   adverb, and the d105 pattern hint itself says 换 seldom, but typing
   one where the other is stored (d39/d105 examples, the d145
   back-translation "Rarely do students question the data") graded
   wrong and landed in the wrong book. Both trigger the same inversion
   and take no complement, so "seldom" folds to "rarely". "never" and
   "often" are different frequencies and stay distinct. */
{
  const pairs = [
    ["rarely", "seldom"],
    ["they rarely eat out because it is expensive",
     "They seldom eat out because it is expensive."],
    ["rarely do students question the data",
     "Seldom do students question the data."],
    ["seldom do we see snow in this city",
     "Rarely do we see snow in this city."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "rarely" }, "never"),
    "rarely is not never");
  assert.ok(!L.gradeAnswer({ answer: "seldom" }, "often"),
    "seldom is not often");
}
console.log("rarely-seldom 1.3.97 regressions ok");
/* in-my-opinion 1.3.99: the 在我看来 openers are taught as the same
   phrase — "in my opinion" (d72/d96), "from my point of view" (d72),
   "from my viewpoint" (d111, whose zh adds "/ perspective" and whose
   hint says 换 In my view 同义）, "in my view" (d162/d164) — but typing
   one where another is stored (d111 back-translation/quiz translate,
   d96/d164 translates) graded wrong and landed in the wrong book.
   Only the exact "my" phrases fold to "in my opinion": "from her
   perspective", a bare "viewpoint"/"opinion" and "sea view" stay
   distinct. */
{
  const pairs = [
    ["from my viewpoint homework should be limited",
     "In my view, homework should be limited."],
    ["from my viewpoint homework should be limited",
     "In my opinion, homework should be limited."],
    ["from my viewpoint homework should be limited",
     "From my perspective, homework should be limited."],
    ["from my viewpoint homework should be limited",
     "From my point of view, homework should be limited."],
    ["in my opinion online learning is useful",
     "From my viewpoint, online learning is useful."],
    ["do the advantages outweigh the disadvantages in my view they do",
     "Do the advantages outweigh the disadvantages? In my opinion, they do."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "from her perspective safety comes first" },
    "in my opinion safety comes first"),
    "her perspective is not my opinion");
  assert.ok(!L.gradeAnswer({ answer: "viewpoint" }, "opinion"),
    "bare viewpoint is not opinion");
  assert.ok(!L.gradeAnswer(
    { answer: "our room has a beautiful sea view" },
    "our room has a beautiful sea opinion"),
    "sea view is not sea opinion");
}
console.log("in-my-opinion 1.3.99 regressions ok");

/* similarly-likewise 1.3.101: d114 teaches "similarly" and "likewise"
   side by side with the identical gloss 同样地, but typing one where
   the other is stored graded wrong and landed in the wrong book.
   "likewise" folds to "similarly"; "conversely" （相反地） and
   "on the other hand" from the same lesson stay distinct. */
{
  const pairs = [
    ["similarly online courses save travel time",
     "Likewise, online courses save travel time."],
    ["she enjoys reading likewise her sister does",
     "She enjoys reading; similarly, her sister does."],
    ["similarly", "likewise"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "conversely i would choose fresh air" },
    "similarly i would choose fresh air"),
    "conversely is not similarly");
  assert.ok(!L.gradeAnswer(
    { answer: "on the other hand classroom learning provides feedback" },
    "similarly classroom learning provides feedback"),
    "on the other hand is not similarly");
}
console.log("similarly-likewise 1.3.101 regressions ok");

/* hardly-scarcely 1.3.103: d105 and d145 teach "hardly" and
   "scarcely" together with the identical gloss 几乎不；刚……就
   (examples "Hardly had I sat down when the phone rang." /
   "Scarcely had we sat down when the phone rang."), but typing one
   where the other is stored graded wrong and landed in the wrong
   book. "scarcely" folds to "hardly"; "barely" （几乎不；勉强，
   d105) stays distinct: "barely passed" = just passed, the opposite
   of "hardly passed". "no sooner ... than" also stays distinct. */
{
  const pairs = [
    ["hardly had she finished when the audience applauded",
     "Scarcely had she finished when the audience applauded."],
    ["scarcely had we sat down when the phone rang",
     "Hardly had we sat down when the phone rang."],
    ["hardly anyone believed his story",
     "Scarcely anyone believed his story."],
    ["i hardly ever drink coffee at night",
     "I scarcely ever drink coffee at night."],
    ["hardly", "scarcely"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "i could barely hear her voice" },
    "I could hardly hear her voice."),
    "barely is not hardly");
  assert.ok(!L.gradeAnswer(
    { answer: "no sooner had we arrived than the show began" },
    "Hardly had we arrived than the show began."),
    "no sooner ... than is not hardly ... when");
  assert.ok(!L.gradeAnswer({ answer: "hardly" }, "never"),
    "never is not hardly");
}
console.log("hardly-scarcely 1.3.103 regressions ok");

/* overall-in-general 1.3.104: sentence-opening "overall"
   (d111/d147/d158/d164, 总的来说） and "in general" (d70/d168,
   same gloss) are the same summarising adverb, both stored
   sentence-initially, but typing one where the other is stored
   graded wrong and landed in the wrong book. Only the opening
   adverb folds; adjectival "the overall trend/layout" stays
   distinct from "in general trend/layout". */
{
  const pairs = [
    ["overall the results were positive",
     "In general, the results were positive."],
    ["in general people tend to shop online more than they used to mainly because it is convenient",
     "Overall, people tend to shop online more than they used to, mainly because it is convenient."],
    ["overall costs rose in every category",
     "In general, costs rose in every category."],
    ["overall", "in general"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "the overall trend is upward" },
    "The in general trend is upward."),
    "adjectival overall trend is not in general");
  assert.ok(!L.gradeAnswer(
    { answer: "overall trend is upward" },
    "In general trend is upward."),
    "in general trend does not match overall trend");
  assert.ok(!L.gradeAnswer(
    { answer: "overall the results were positive" },
    "In particular, the results were positive."),
    "in particular is not overall");
}
console.log("overall-in-general 1.3.104 regressions ok");

/* approximately-roughly 1.3.106: "approximately" (d109/d134/d175,
   大约） and "roughly" (d115, 大约；粗略地） are paired in the d115
   reading ("Words like roughly and approximately help when figures
   are not exact") and its quiz already accepts both, but example
   recall graded one wrong where the other is stored. Only the
   quantity use folds; "count roughly as you write" (d175) is the
   manner sense and stays distinct. */
{
  const pairs = [
    ["Approximately 200 people attended.",
     "Roughly 200 people attended."],
    ["Roughly half the students passed.",
     "Approximately half the students passed."],
    ["roughly thirty correct answers out of forty",
     "approximately thirty correct answers out of forty"],
    ["approximately one third chose public transport",
     "roughly one third chose public transport"],
    ["approximately", "roughly"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "count roughly as you write" },
    "count approximately as you write"),
    "manner roughly is not approximately");
  assert.ok(!L.gradeAnswer(
    { answer: "approximately 200 people attended" },
    "exactly 200 people attended"),
    "exactly is not approximately");
}
console.log("approximately-roughly 1.3.106 regressions ok");

/* recently-lately 1.3.108: "recently" and "lately" are taught side
   by side in d61 （最近/近来， both with the present perfect) and
   "lately" returns in d166 glossed 最近， but example/pattern
   recall graded one wrong where the other is stored. "late" （迟到）
   stays distinct. */
{
  const pairs = [
    ["I have been sleeping badly recently.",
     "I have been sleeping badly lately."],
    ["Lately, I have been learning to swim.",
     "Recently, I have been learning to swim."],
    ["i used to run but lately i have been swimming",
     "i used to run but recently i have been swimming"],
    ["Have you been working late lately?",
     "Have you been working late recently?"],
    ["recently", "lately"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "lately" }, "late"),
    "late is not lately");
  assert.ok(!L.gradeAnswer({ answer: "recently" }, "recent"),
    "recent is not recently");
  assert.ok(!L.gradeAnswer(
    { answer: "I have been sleeping badly recently" },
    "I have been sleeping badly yesterday"),
    "yesterday is not recently");
}
console.log("recently-lately 1.3.108 regressions ok");

/* chiefly-primarily 1.3.111: "chiefly" (d106) and "primarily"
   (d165) share the gloss 主要地 in parallel examples, and stored
   answers use "mainly because ...", but swapping them graded
   wrong. "primary"/"chief"/"mostly" stay distinct. */
{
  const pairs = [
    ["The delay was chiefly caused by traffic.",
     "The delay was primarily caused by traffic."],
    ["The change is primarily driven by urbanisation.",
     "The change is chiefly driven by urbanisation."],
    ["the text argues that prevention matters mainly because it is cheaper",
     "the text argues that prevention matters primarily because it is cheaper"],
    ["chiefly", "primarily"],
    ["mainly", "primarily"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "primarily" }, "primary"),
    "primary is not primarily");
  assert.ok(!L.gradeAnswer({ answer: "chiefly" }, "chief"),
    "chief is not chiefly");
  assert.ok(!L.gradeAnswer(
    { answer: "the march was mostly peaceful" },
    "the march was primarily peaceful"),
    "mostly is not primarily");
  assert.ok(!L.gradeAnswer(
    { answer: "the delay was chiefly caused by traffic" },
    "the delay was partly caused by traffic"),
    "partly is not chiefly");
}
console.log("chiefly-primarily 1.3.111 regressions ok");

/* in-addition-furthermore 1.3.113: adverbial "in addition,"
   (d71/d171, 此外） and "furthermore" (d111/d134/d147, same gloss,
   taught together in d147) are the same connector, but swapping
   them graded wrong. The prepositional "in addition to buses"
   (d147 example and fill) takes a complement "furthermore to"
   cannot take, and the bare fill answer "in addition" (the prompt
   supplies "to buses") must not accept "furthermore" either. */
{
  const pairs = [
    ["In addition, we need more time.",
     "Furthermore, we need more time."],
    ["In addition, the scheme creates local jobs.",
     "Furthermore, the scheme creates local jobs."],
    ["Furthermore, the policy would reduce costs for families.",
     "In addition, the policy would reduce costs for families."],
    ["The plan is cheap; furthermore, it is simple.",
     "The plan is cheap; in addition, it is simple."],
    ["We took sandwiches and fruit. In addition, Mum made a cake.",
     "We took sandwiches and fruit. Furthermore, Mum made a cake."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "In addition to buses, the city has a metro." },
    "Furthermore to buses, the city has a metro."),
    "furthermore to buses is wrong");
  assert.ok(!L.gradeAnswer({ answer: "in addition" }, "furthermore"),
    "bare fill answer in addition is not furthermore");
  assert.ok(!L.gradeAnswer(
    { answer: "Besides English, she speaks French." },
    "Furthermore English, she speaks French."),
    "besides English is not furthermore English");
}
console.log("in-addition-furthermore 1.3.113 regressions ok");

/* certainly-definitely 1.3.116: "certainly" (d68, 肯定) and
   "definitely" (d89, 肯定地) are the same certainty adverb in
   parallel stored examples, but swapping them graded wrong.
   Adjectival "certain" and weaker "probably" stay distinct. */
{
  const pairs = [
    ["He will certainly come.", "He will definitely come."],
    ["I will definitely help you.", "I will certainly help you."],
    ["We will definitely win the game.",
     "We will certainly win the game."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "He will certainly come." },
    "He will probably come."),
    "probably is weaker than certainly");
  assert.ok(!L.gradeAnswer(
    { answer: "I am certain." }, "I am definitely."),
    "adjectival certain is not definitely");
}
console.log("certainly-definitely 1.3.116 regressions ok");

/* put-off-postpone 1.3.120: "put off" (d98, 推迟) and "postpone"
   (d103, same gloss) are the same transitive verb in parallel
   stored examples, but swapping them graded wrong, including the
   passive and split-pronoun forms. "cancel" and the noun
   "postponement" stay distinct. */
{
  const pairs = [
    ["Do not put off your homework.", "Do not postpone your homework."],
    ["The meeting had to be postponed.",
     "The meeting had to be put off."],
    ["His meeting had been postponed", "His meeting had been put off"],
    ["The meeting was put off until Friday.",
     "The meeting was postponed until Friday."],
    ["Do not put it off.", "Do not postpone it."],
    ["She keeps putting off the decision.",
     "She keeps postponing the decision."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Do not put off your homework." },
    "Do not cancel your homework."),
    "cancel is not postpone");
  assert.ok(!L.gradeAnswer(
    { answer: "The postponement surprised us." },
    "The put off surprised us."),
    "noun postponement stays distinct");
}
console.log("put-off-postpone 1.3.120 regressions ok");

/* mock-exam-test 1.3.121: "mock exam" (d140) and "mock test" (d179)
   are taught with the identical gloss 模拟考试 in parallel stored
   examples, but swapping them graded wrong. A bare "test"/"exam"
   and "the real test" stay distinct. */
{
  const pairs = [
    ["A mock exam reveals timing problems before the real test.",
     "A mock test reveals timing problems before the real test."],
    ["Take two full mock tests under timed conditions.",
     "Take two full mock exams under timed conditions."],
    ["mock test", "mock exam"],
    ["Seven days before, take a full timed mock test.",
     "Seven days before, take a full timed mock exam."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "before the real test" }, "before the real exam"),
    "real test is not mock exam");
  assert.ok(!L.gradeAnswer({ answer: "mock test" }, "test"),
    "bare test is not mock test");
}
console.log("mock-exam-test 1.3.121 regressions ok");

/* journalist-reporter 1.3.124: "journalist" (d51) and "reporter" (d80) are
   taught with the identical gloss 记者 in parallel stored examples,
   but swapping them graded wrong. "editor" stays distinct. */
{
  const pairs = [
    ["The journalist asked the mayor some questions.",
     "The reporter asked the mayor some questions."],
    ["The reporter asked difficult questions.",
     "The journalist asked difficult questions."],
    ["journalist", "reporter"],
    ["Two journalists interviewed the mayor.",
     "Two reporters interviewed the mayor."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "journalist" }, "editor"),
    "editor is not journalist");
  assert.ok(!L.gradeAnswer(
    { answer: "The reporter asked difficult questions." },
    "The editor asked difficult questions."),
    "editor is not reporter");
}
console.log("journalist-reporter 1.3.124 regressions ok");

/* lucky-fortunate 1.3.126: "lucky" (d54) and "fortunate" (d101) are
   taught with the identical gloss 幸运的 in parallel stored examples,
   but swapping them graded wrong. "fortunately"/"unlucky" stay
   distinct. */
{
  const pairs = [
    ["Red is a lucky colour in China.",
     "Red is a fortunate colour in China."],
    ["We were fortunate to find a taxi so late.",
     "We were lucky to find a taxi so late."],
    ["lucky", "fortunate"],
    ["I am lucky to have such a friend in my life.",
     "I am fortunate to have such a friend in my life."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "lucky" }, "unlucky"),
    "unlucky is not lucky");
  assert.ok(!L.gradeAnswer(
    { answer: "Fortunately, his meeting had been postponed." },
    "Lucky, his meeting had been postponed."),
    "fortunately is not lucky");
}
console.log("lucky-fortunate 1.3.126 regressions ok");

/* goal-target 1.3.128: "goal" (d48/d100/d140) and "target" (d123)
   are taught with the identical gloss 目标 in parallel stored
   examples, but swapping them graded wrong. Verb "target" （针对）
   and the modifier in "target performance" stay distinct. */
{
  const pairs = [
    ["Set a clear goal for next month.",
     "Set a clear target for next month."],
    ["The city set a target to halve emissions by 2035.",
     "The city set a goal to halve emissions by 2035."],
    ["My goal is to speak English with confidence.",
     "My target is to speak English with confidence."],
    ["Unless enforcement improves, the target is unlikely to be met.",
     "Unless enforcement improves, the goal is unlikely to be met."],
    ["goal", "target"],
    ["Set two goals for next month.", "Set two targets for next month."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Policy should target unwanted sound, not sound itself." },
    "Policy should goal unwanted sound, not sound itself."),
    "verb target is not goal");
  assert.ok(!L.gradeAnswer(
    { answer: "Identify the gap between current and target performance." },
    "Identify the gap between current and goal performance."),
    "target performance modifier stays distinct");
}
console.log("goal-target 1.3.128 regressions ok");

/* result-outcome 1.3.130: "result" (d90) and "outcome" (d101) share
   the gloss 结果 in parallel examples, but swapping them graded
   wrong. The fixed phrase "as a result" must not accept
   "as an outcome". */
{
  const pairs = [
    ["The outcome could have been very different.",
     "The result could have been very different."],
    ["She felt unhappy about the result.",
     "She felt unhappy about the outcome."],
    ["The final result was clear.", "The final outcome was clear."],
    ["We need a good result.", "We need a good outcome."],
    ["The results will be announced tomorrow.",
     "The outcomes will be announced tomorrow."],
    ["result", "outcome"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "As a result, fewer people drive to work." },
    "As an outcome, fewer people drive to work."),
    "as an outcome is not as a result");
}
console.log("result-outcome 1.3.130 regressions ok");

/* perspective-point-of-view: "perspective" (d132), "point of view"
   (d133) and "viewpoint" (d127) share the gloss 视角 in parallel
   examples, but swapping them graded wrong. The "from my ..."
   opener still folds to "in my opinion"; bare view/opinion distinct. */
{
  const pairs = [
    ["A soldier and a farmer may describe a war from different perspectives.",
     "A soldier and a farmer may describe a war from different points of view."],
    ["A child's point of view makes adult cruelty harder to ignore.",
     "A child's perspective makes adult cruelty harder to ignore."],
    ["A good report includes more than one viewpoint.",
     "A good report includes more than one perspective."],
    ["From her perspective, safety comes first.",
     "From her point of view, safety comes first."],
    ["perspective", "point of view"],
    ["perspectives", "viewpoints"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(L.gradeAnswer(
    { answer: "From my point of view, it is fair." },
    "In my opinion, it is fair."),
    "from my point of view still folds to in my opinion");
  assert.ok(!L.gradeAnswer({ answer: "perspective" }, "opinion"),
    "bare opinion is not perspective");
  assert.ok(!L.gradeAnswer(
    { answer: "Our room has a beautiful sea view." },
    "Our room has a beautiful sea perspective."),
    "sea view is not sea perspective");
}
console.log("perspective-point-of-view regressions ok");

/* deal-with-handle: "deal with" (d90) and "handle" (d103) share the
   gloss 处理；应对 in parallel examples, but swapping them graded
   wrong. Verb forms fold; the noun "a deal with" （交易） and
   "handle with care" stay distinct. */
{
  const pairs = [
    ["How do you deal with stress?", "How do you handle stress?"],
    ["Complaints should be handled politely.",
     "Complaints should be dealt with politely."],
    ["This problem should be handled seriously.",
     "This problem should be dealt with seriously."],
    ["Robots handle the heaviest manual labour.",
     "Robots deal with the heaviest manual labour."],
    ["deal with", "handle"],
    ["She deals with complaints every day.",
     "She handles complaints every day."],
    ["They dealt with the problem quickly.",
     "They handled the problem quickly."],
    ["Dealing with stress takes practice.",
     "Handling stress takes practice."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "They made a deal with a local company." },
    "They made a handle with a local company."),
    "noun deal （交易） is not handle");
  assert.ok(!L.gradeAnswer(
    { answer: "Handle with care." }, "Deal with care."),
    "handle with care is not deal with care");
}
console.log("deal-with-handle regressions ok");

/* tackle-address: "tackle" and "address" are taught side by side in
   d113 and d163 with the identical gloss 处理；应对（问题） in parallel
   examples, but swapping them graded wrong. Only the verb with a
   problem-like object (or passive) folds; the noun "address" （地址）,
   speaking to an audience and addressing a letter stay distinct. */
{
  const pairs = [
    ["Governments must tackle air pollution.",
     "Governments must address air pollution."],
    ["We need to address the housing shortage.",
     "We need to tackle the housing shortage."],
    ["Cities must tackle air pollution at its source.",
     "Cities must address air pollution at its source."],
    ["Schools can address the shortage through vocational courses.",
     "Schools can tackle the shortage through vocational courses."],
    ["Policy must address poverty, not just crime.",
     "Policy must tackle poverty, not just crime."],
    ["How could cost be addressed?", "How could cost be tackled?"],
    ["Addressing a counterargument strengthens an essay.",
     "Tackling a counterargument strengthens an essay."],
    ["To address this, governments could act.",
     "To tackle this, governments could act."],
    ["She addresses the problem directly.",
     "She tackles the problem directly."],
    ["They addressed the issue last year.",
     "They tackled the issue last year."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Do not tell your address to a stranger." },
    "Do not tell your tackle to a stranger."),
    "noun address （地址） is not tackle");
  assert.ok(!L.gradeAnswer(
    { answer: "She addressed the audience warmly." },
    "She tackled the audience warmly."),
    "addressing an audience is not tackling it");
  assert.ok(!L.gradeAnswer(
    { answer: "He addressed a letter to his teacher." },
    "He tackled a letter to his teacher."),
    "addressing a letter is not tackling it");
}
console.log("tackle-address regressions ok");

/* transform-convert: "transform" (d135) and "convert" (d169) are
   taught with the identical gloss 转换 in parallel "X into Y"
   examples, but swapping them graded wrong. Only the "into"
   construction folds; transform = 改变 and convert = 换算 stay
   distinct. */
{
  const pairs = [
    ["You can transform an active sentence into a passive one.",
     "You can convert an active sentence into a passive one."],
    ["Convert the verb into a noun to change sentence structure.",
     "Transform the verb into a noun to change sentence structure."],
    ["The warehouse was converted into flats.",
     "The warehouse was transformed into flats."],
    ["She converts the data into a chart.",
     "She transforms the data into a chart."],
    ["Converting heat into electricity is useful.",
     "Transforming heat into electricity is useful."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Automation has transformed factories and warehouses." },
    "Automation has converted factories and warehouses."),
    "transform （改变） without into is not convert");
  assert.ok(!L.gradeAnswer(
    { answer: "I count correct answers and convert honestly." },
    "I count correct answers and transform honestly."),
    "convert （换算） without into is not transform");
}
console.log("transform-convert regressions ok");

/* be-against-oppose: "be against" (d72) and "oppose" (d111) share
   the gloss 反对 in parallel examples, but swapping them graded
   wrong. Be-against / be-opposed-to forms fold onto oppose;
   "weigh against", passive "opposed by", "against the law" and
   adjectival "opposing views" stay distinct. */
{
  const pairs = [
    ["He is against building the road.", "He opposes building the road."],
    ["Many residents oppose the new road.",
     "Many residents are against the new road."],
    ["Some people support the plan, whereas others oppose it.",
     "Some people support the plan, whereas others are against it."],
    ["I am against the plan.", "I oppose the plan."],
    ["be against", "oppose"],
    ["She was against the idea.", "She opposed the idea."],
    ["They are not against the plan.", "They do not oppose the plan."],
    ["He is not against the plan.", "He does not oppose the plan."],
    ["He is opposed to building the road.",
     "He is against building the road."],
    ["He is strongly against the plan.", "He strongly opposes the plan."],
    ["She has been against the plan for years.",
     "She has opposed the plan for years."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Doctors must weigh the benefits of treatment against its risks." },
    "Doctors must weigh the benefits of treatment oppose its risks."),
    "weigh against is not oppose");
  assert.ok(!L.gradeAnswer(
    { answer: "The plan was opposed by many residents." },
    "The plan was against by many residents."),
    "passive opposed by is not be against");
  assert.ok(!L.gradeAnswer(
    { answer: "It is against the law." }, "It opposes the law."),
    "against the law is not oppose the law");
  assert.ok(!L.gradeAnswer(
    { answer: "These are opposing views." }, "These oppose views."),
    "opposing views is not oppose views");
}
console.log("be-against-oppose regressions ok");

/* hypothesis-assumption 1.3.137: "hypothesis" (d108/d141) and
   "assumption" (d111/d138) are taught with the identical gloss 假设
   in parallel stored examples ("Our hypothesis is that sleep
   improves memory" / "Question the assumption that growth is
   always good"), but typing one where the other is stored graded
   wrong and landed in the wrong book. The noun folds, plural
   included; verb "assume" and adjective "hypothetical" stay
   distinct. */
{
  const pairs = [
    ["Our hypothesis is that sleep improves memory.",
     "Our assumption is that sleep improves memory."],
    ["The experiment tested a simple hypothesis about sleep.",
     "The experiment tested a simple assumption about sleep."],
    ["His assumption proved to be wrong.",
     "His hypothesis proved to be wrong."],
    ["Question the assumption that growth is always good.",
     "Question the hypothesis that growth is always good."],
    ["hypothesis", "assumption"],
    ["hypotheses", "assumptions"],
    ["It is a hypothesis.", "It is an assumption."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "We assume that sleep improves memory." },
    "We hypothesis that sleep improves memory."),
    "verb assume is not hypothesis");
  assert.ok(!L.gradeAnswer(
    { answer: "A hypothetical example helps." },
    "An assumption example helps."),
    "hypothetical is not assumption");
}
console.log("hypothesis-assumption regressions ok");

/* perhaps-possibly 1.3.138: "perhaps" (d68, 也许) and "possibly"
   (d68/d89, 可能) are taught in the same lesson as the same
   uncertainty adverb in parallel stored examples ("Perhaps we
   should wait" / "It could possibly rain later"), but typing one
   where the other is stored graded wrong and landed in the wrong
   book. Stronger "probably" and adjective "possible" stay distinct. */
{
  const pairs = [
    ["Perhaps we should wait.", "Possibly we should wait."],
    ["It could possibly rain later.", "It could perhaps rain later."],
    ["We might possibly move next year.",
     "We might perhaps move next year."],
    ["perhaps", "possibly"],
    ["Perhaps he is right.", "Possibly he is right."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Perhaps we should wait." },
    "Probably we should wait."),
    "probably is stronger than perhaps");
  assert.ok(!L.gradeAnswer(
    { answer: "It is possible." }, "It is perhaps."),
    "adjective possible is not perhaps");
}
console.log("perhaps-possibly regressions ok");

/* maybe-perhaps: "maybe" (d55 stored sentence "Maybe I will work
   in the city", 也许） is the same uncertainty adverb as "perhaps"
   (d68, 也许， "Perhaps we should wait"), but typing one where the
   other is stored graded wrong and landed in the wrong book.
   Noun "a definite maybe" and stronger "probably" stay distinct. */
{
  const pairs = [
    ["Perhaps we should wait.", "Maybe we should wait."],
    ["Maybe I will work in the city.",
     "Perhaps I will work in the city."],
    ["Perhaps it will rain tomorrow.",
     "Maybe it will rain tomorrow."],
    ["We should perhaps wait.", "We should maybe wait."],
    ["He is perhaps at home.", "He is maybe at home."],
    ["perhaps", "maybe"],
    ["Perhaps not.", "Maybe not."],
    ["Perhaps so.", "Maybe so."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "It is a definite maybe." },
    "It is a definite perhaps."),
    "noun maybe is not perhaps");
  assert.ok(!L.gradeAnswer(
    { answer: "Maybe we should wait." },
    "Probably we should wait."),
    "probably is stronger than maybe");
}
console.log("maybe-perhaps regressions ok");

/* section-segment: noun "section" (d153 部分；章节 "This section
   explains the causes of the problem") and noun "segment" (d157
   部分；扇区 "The largest segment represents food spending") are
   the same part-of-a-whole noun, but typing one where the other
   is stored graded wrong. IELTS "Section Three" (d173), verb
   "segment the market", "market segment" and bare terms stay
   distinct. */
{
  const pairs = [
    ["This section explains the causes of the problem.",
     "This segment explains the causes of the problem."],
    ["The largest segment represents food spending.",
     "The largest section represents food spending."],
    ["in this section", "in this segment"],
    ["the first section of the test",
     "the first segment of the test"],
    ["these sections", "these segments"],
    ["a large segment of the chart",
     "a large section of the chart"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Section Three is usually an academic discussion." },
    "Segment Three is usually an academic discussion."),
    "IELTS Section Three is not Segment Three");
  assert.ok(!L.gradeAnswer(
    { answer: "section" }, "segment"),
    "bare section is not segment");
  assert.ok(!L.gradeAnswer(
    { answer: "Segment the market by age." },
    "Section the market by age."),
    "verb segment is not section");
  assert.ok(!L.gradeAnswer(
    { answer: "the market segment" },
    "the market section"),
    "market segment is not market section");
}
console.log("section-segment regressions ok");

/* track-record-scores: "record" (d176 录音；记录, d180 listening
   "Record your four scores and the evidence behind each") and
   "track" (d177 追踪；记录 "Track scores by section to see real
   progress") are the same keep-a-written-account verb before
   scores/progress/results/spending, but typing one where the other
   is stored graded wrong. The audio sense, the sports noun,
   tracking a person/thing and bare terms stay distinct. */
{
  const pairs = [
    ["Track scores by section to see real progress.",
     "Record scores by section to see real progress."],
    ["Record your four scores and the evidence behind each.",
     "Track your four scores and the evidence behind each."],
    ["She tracks her progress every week.",
     "She records her progress every week."],
    ["Tracking your results helps you improve.",
     "Recording your results helps you improve."],
    ["He recorded his spending for a month.",
     "He tracked his spending for a month."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Record yourself and listen for repeated errors." },
    "Track yourself and listen for repeated errors."),
    "audio record yourself is not track yourself");
  assert.ok(!L.gradeAnswer(
    { answer: "The recording will not repeat in the test." },
    "The tracking will not repeat in the test."),
    "the recording (audio) is not tracking");
  assert.ok(!L.gradeAnswer(
    { answer: "She broke the school record for the 100 metres." },
    "She broke the school track for the 100 metres."),
    "sports record is not track");
  assert.ok(!L.gradeAnswer(
    { answer: "record" }, "track"),
    "bare record is not track");
}
console.log("track-record-scores regressions ok");

/* conclusion-summary 1.3.139: "in conclusion" (d147, 总之),
   "in summary" (d171, 总之), "to conclude" (d112) and
   "to summarise" (d116) are the same sentence-opening summariser
   in parallel stored examples, but typing one where another is
   stored graded wrong and landed in the wrong book. Verb
   "to conclude the meeting" and bare nouns stay distinct. */
{
  const pairs = [
    ["In conclusion, small habits create large change.",
     "In summary, small habits create large change."],
    ["In summary, the policy has been beneficial.",
     "To conclude, the policy has been beneficial."],
    ["To conclude, both sides have merit.",
     "In conclusion, both sides have merit."],
    ["To summarise, we support the motion.",
     "In summary, we support the motion."],
    ["in conclusion", "in summary"],
    ["in conclusion", "to summarise"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "We need to conclude the meeting." },
    "We need in conclusion the meeting."),
    "verb to conclude is not the summariser");
  assert.ok(!L.gradeAnswer(
    { answer: "Write a summary." }, "Write a conclusion."),
    "bare noun summary is not conclusion");
  assert.ok(!L.gradeAnswer(
    { answer: "The report is in summary form." },
    "The report is in conclusion form."),
    "in summary form does not fold");
}
console.log("conclusion-summary regressions ok");

/* impact-influence 1.3.140: "impact" and "influence" are taught
   side by side in d110 with the same gloss 影响 in parallel stored
   examples, but typing one where the other is stored graded wrong
   and landed in the wrong book. The idiom "under the influence"
   and adjective "influential" stay distinct. */
{
  const pairs = [
    ["Technology has had a huge impact on education.",
     "Technology has had a huge influence on education."],
    ["Parents strongly influence children's habits.",
     "Parents strongly impact children's habits."],
    ["Personality influences how we cope with stress.",
     "Personality impacts how we cope with stress."],
    ["Social media also has an impact.",
     "Social media also has an influence."],
    ["impact", "influence"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "He was under the influence." },
    "He was under the impact."),
    "under the influence idiom does not fold");
  assert.ok(!L.gradeAnswer(
    { answer: "She is influential." }, "She is impactful."),
    "adjective influential is not impact");
}
console.log("impact-influence regressions ok");

/* advice-recommendation 1.3.141: "advice" (d64) and "recommendation"
   (d144) are taught with the identical gloss 建议 in parallel stored
   examples ("take his advice" / "Her recommendation is that..."),
   but typing one where the other is stored graded wrong and landed
   in the wrong book. Only the noun folds (plural and the countable
   "a recommendation" -> uncountable "advice" included); the verbs
   "advise"/"recommend" stay distinct ("recommend a course" is not
   "advise a course"). */
{
  const pairs = [
    ["If I were you, I would take his advice.",
     "If I were you, I would take his recommendation."],
    ["Her recommendation is that the course be shortened.",
     "Her advice is that the course be shortened."],
    ["I will send the recommendation now.",
     "I will send the advice now."],
    ["advice", "recommendation"],
    ["advice", "a recommendation"],
    ["some advice", "some recommendations"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "I recommend this course." }, "I advise this course."),
    "verb recommend does not fold to advise");
  assert.ok(!L.gradeAnswer(
    { answer: "He advised me to wait." }, "He recommended me to wait."),
    "verb advise does not fold to recommend");
}
console.log("advice-recommendation regressions ok");

/* besides-hence-clause 1.3.142: adverbial "Besides, ..." (d71,
   gloss 此外；而且) is the same connector as "furthermore" /
   "in addition", and clausal "Hence, ..." (d113, 因此) is the
   same as "therefore" / "consequently", but typing one where
   another is stored graded wrong. Only the clause use folds:
   prepositional "Besides English, she speaks French" (d71
   example), "besides testing/illness" (d122/d124) and the noun
   fragment "hence the delay" (d113 example) keep their form, so
   "furthermore English" / "therefore the delay" stay wrong, and
   bare "besides"/"hence" do not fold either. */
{
  const pairs = [
    ["Furthermore, it is cheap.", "Besides, it is cheap."],
    ["In addition, we need more time.", "Besides, we need more time."],
    ["The plan is cheap; furthermore, it is simple.",
     "The plan is cheap; besides, it is simple."],
    ["Therefore, we should walk more often.",
     "Hence, we should walk more often."],
    ["Prices rose; consequently, demand fell.",
     "Prices rose; hence, demand fell."],
    ["Therefore, investment should target rural schools first.",
     "Hence, investment should target rural schools first."],
    ["The evidence is weak; therefore, more research is needed.",
     "The evidence is weak; hence, more research is needed."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Besides English, she speaks French." },
    "Furthermore English, she speaks French."),
    "prepositional besides does not fold");
  assert.ok(!L.gradeAnswer(
    { answer: "What do experts want besides testing?" },
    "What do experts want furthermore testing?"),
    "besides + gerund does not fold");
  assert.ok(!L.gradeAnswer(
    { answer: "The road is closed; hence the delay." },
    "The road is closed; therefore the delay."),
    "hence + noun fragment does not fold");
  assert.ok(!L.gradeAnswer({ answer: "besides" }, "furthermore"),
    "bare besides is not furthermore");
  assert.ok(!L.gradeAnswer({ answer: "hence" }, "therefore"),
    "bare hence is not therefore");
}
console.log("besides-hence-clause regressions ok");

/* besides-noun-subject: adverbial "Besides, ..." before a noun
   subject is the same connector as "in addition," / "furthermore,"
   (d171 "In addition, the scheme creates local jobs", d134
   "Furthermore, the policy would reduce costs"), and prepositional
   "besides English" (d71) is exactly "in addition to English"
   (d147 "In addition to buses, the city has a metro"), but both
   swaps graded wrong. Only those frames fold: "furthermore
   English", bare "besides" and "in addition to" typed for the
   adverbial connector stay wrong. */
{
  const pairs = [
    ["In addition, the scheme creates local jobs.",
     "Besides, the scheme creates local jobs."],
    ["Furthermore, the policy would reduce costs for families.",
     "Besides, the policy would reduce costs for families."],
    ["Furthermore, prices are rising fast.",
     "Besides, prices are rising fast."],
    ["Besides English, she speaks French.",
     "In addition to English, she speaks French."],
    ["In addition to buses, the city has a metro.",
     "Besides buses, the city has a metro."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Besides English, she speaks French." },
    "Furthermore English, she speaks French."),
    "prepositional besides is not furthermore");
  assert.ok(!L.gradeAnswer(
    { answer: "Furthermore, the scheme creates local jobs." },
    "In addition to the scheme creates local jobs."),
    "in addition to is not the adverbial connector");
  assert.ok(!L.gradeAnswer({ answer: "besides" }, "in addition to"),
    "bare besides is not in addition to");
}
console.log("besides-noun-subject regressions ok");

/* probably-likely 1.3.143: "probably" (d35/d68/d89, 很可能) and
   adverbial "likely" (d139, same gloss) are the same prediction
   adverb in the stored pattern "It will probably rain tomorrow"
   (d89 pattern + quiz + listening), but typing "It will likely
   rain tomorrow" graded wrong. Only the adverbial use folds:
   "Prices are likely to rise" (d89/d139), "more likely to" and
   bare "likely" keep their form, so "probably to rise" stays
   wrong, and "unlikely" stays distinct. */
{
  const pairs = [
    ["It will probably rain tomorrow.",
     "It will likely rain tomorrow."],
    ["People will probably work fewer hours each week.",
     "People will likely work fewer hours each week."],
    ["I will probably visit my grandparents.",
     "I will likely visit my grandparents."],
    ["She is probably at home now.",
     "She is likely at home now."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Prices are likely to rise." },
    "Prices are probably to rise."),
    "likely to does not fold to probably to");
  assert.ok(!L.gradeAnswer(
    { answer: "People are more likely to recycle." },
    "People are more probably to recycle."),
    "more likely to does not fold");
  assert.ok(!L.gradeAnswer(
    { answer: "Rain is likely tomorrow." },
    "Rain is probably tomorrow."),
    "adjectival likely does not fold");
  assert.ok(!L.gradeAnswer({ answer: "likely" }, "probably"),
    "bare likely is not probably");
  assert.ok(!L.gradeAnswer(
    { answer: "It will probably rain." },
    "It will unlikely rain."),
    "unlikely stays distinct");
}
console.log("probably-likely regressions ok");

/* essay-discuss-examine 1.3.145: the essay-opener pattern is taught
   as "This essay will discuss both sides..." (d112) and "This essay
   will examine the causes..." (d134), and d134's own back-translation
   accepts the discuss variant, but typing one verb where the other
   is stored (quiz, substitution skeleton) graded wrong. Only the
   "this essay will" opener folds; bare discuss/examine and other
   subjects keep their form. */
{
  const pairs = [
    ["This essay will discuss both sides of the argument.",
     "This essay will examine both sides of the argument."],
    ["This essay will examine the causes and possible solutions.",
     "This essay will discuss the causes and possible solutions."],
    ["this essay will discuss the advantages and disadvantages of remote work",
     "this essay will examine the advantages and disadvantages of remote work"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(L.skeletonSentenceOk(
    "This essay will discuss the causes of pollution.",
    ["this", "essay", "will", "examine"]),
    "discuss opener meets examine skeleton");
  assert.ok(L.skeletonSentenceOk(
    "This essay will examine both sides of the issue.",
    ["this essay will discuss"]),
    "examine opener meets discuss skeleton");
  assert.ok(!L.gradeAnswer({ answer: "examine" }, "discuss"),
    "bare examine is not discuss");
  assert.ok(!L.gradeAnswer(
    { answer: "We will examine the problem carefully." },
    "We will discuss the problem carefully."),
    "non-essay subject does not fold");
  assert.ok(!L.gradeAnswer(
    { answer: "This essay will discuss both sides." },
    "This essay will discuss about both sides."),
    "discuss about stays wrong");
}
console.log("essay-discuss-examine regressions ok");

/* native-rename 1.3.147: the 1.3.146 rename to 起步说 missed the
   native shells — iOS CFBundleDisplayName still said 说英语 and the
   Android launcher label still said 零基础冲雅思7.0, so installed
   packages would show the old name on the home screen. README too. */
{
  const readText = p => fs.readFileSync(path.join(root, p), "utf8");
  assert.ok(/CFBundleDisplayName<\/key>\s*<string>起步说<\/string>/.test(
    readText("ios/App/App/Info.plist")), "iOS display name is 起步说");
  const strings = readText("android/app/src/main/res/values/strings.xml");
  assert.ok(strings.includes('<string name="app_name">起步说</string>'),
    "Android app_name is 起步说");
  assert.ok(strings.includes('<string name="title_activity_main">起步说</string>'),
    "Android title is 起步说");
  assert.ok(!readText("README.md").includes("说英语"), "README renamed");
  assert.equal(JSON.parse(readText("capacitor.config.json")).appName, "起步说");
}
console.log("native-rename regressions ok");

/* rise-increase 1.3.149: "increase" is taught as 增加；上涨 (d74/d90)
   and stored answers use both verbs for the same 上升 sentences
   ("The number of visitors rose dramatically" d109, "sales increased
   steadily" d175, "a significant increase in applications" d139),
   but typing one where the other is stored graded wrong. Only the
   intransitive/noun rise folds onto increase; transitive misuse
   ("rise taxes"), the sun rising, and "rise early/to power" stay
   distinct. */
{
  const pairs = [
    ["The number of visitors rose dramatically.",
     "The number of visitors increased dramatically."],
    ["Overall, both figures rose over the period.",
     "Overall, both figures increased over the period."],
    ["sales increased steadily", "sales rose steadily"],
    ["demand is rising", "demand is increasing"],
    ["attendance would rise", "attendance would increase"],
    ["Prices rise every year.", "Prices increase every year."],
    ["There was a significant increase in applications.",
     "There was a significant rise in applications."],
    ["increase", "rise"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "The government increased taxes." },
    "The government rose taxes."),
    "transitive rise stays wrong");
  assert.ok(!L.gradeAnswer(
    { answer: "The sun increases in the east." },
    "The sun rises in the east."),
    "sun rising is not increasing");
  assert.ok(!L.gradeAnswer(
    { answer: "He increased early." }, "He rose early."),
    "rise early stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "She increased to power." }, "She rose to power."),
    "rise to power stays distinct");
}
console.log("rise-increase regressions ok");

/* decline-decrease-fall: "decrease" (d74 减少；下降), "decline"
   (d109 下降；衰退, d156 decline sharply) and trend "fall" (d115
   下降, "Prices fell by 10%") are taught for the same 下降 sentences,
   but typing one where another is stored graded wrong. Only the
   intransitive trend forms fold onto decrease; physical fall
   ("fell off the table" d33, "fall asleep", "in the fall",
   "fall in love"), refusing ("declined the invitation") and
   transitive misuse ("declined taxes") stay distinct. Bare "fall"
   does not fold: d33 teaches it as 落下；摔倒. */
{
  const pairs = [
    ["Sales declined sharply in winter.", "Sales decreased sharply in winter."],
    ["Sales declined sharply in winter.", "Sales fell sharply in winter."],
    ["Sales decreased last month.", "Sales declined last month."],
    ["Sales decreased last month.", "Sales fell last month."],
    ["Prices fell by 10% last year.", "Prices declined by 10% last year."],
    ["Prices fell by 10% last year.", "Prices decreased by 10% last year."],
    ["Prices rose; consequently, demand fell.",
     "Prices rose; consequently, demand declined."],
    ["Visitor numbers can decline sharply after a storm.",
     "Visitor numbers can fall sharply after a storm."],
    ["Sales peaked in June before falling sharply.",
     "Sales peaked in June before declining sharply."],
    ["Motivation falls when goals are unclear.",
     "Motivation declines when goals are unclear."],
    ["Evidence indicates a gradual decline in smoking.",
     "Evidence indicates a gradual decrease in smoking."],
    ["Evidence indicates a gradual decline in smoking.",
     "Evidence indicates a gradual fall in smoking."],
    ["The trend shows a steady decline.", "The trend shows a steady decrease."],
    ["decline sharply", "fall sharply"],
    ["decrease", "decline"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "The glass fell off the table and broke." },
    "The glass declined off the table and broke."),
    "physical fall stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "He declined the invitation." },
    "He decreased the invitation."),
    "decline = refuse stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "Do not fall asleep in class." },
    "Do not decline asleep in class."),
    "fall asleep stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "Leaves turn red in the fall." },
    "Leaves turn red in the decline."),
    "fall = autumn stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "They fall in love." }, "They decrease in love."),
    "fall in love stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "The government decreased taxes." },
    "The government declined taxes."),
    "transitive decline stays wrong");
  assert.ok(!L.gradeAnswer(
    { answer: "fall" }, "decrease"),
    "bare fall (d33 落下) does not fold");
}
console.log("decline-decrease-fall regressions ok");

/* 图库 removed (boss 2026-12-21 23:04): no home tile, no 我的 entry,
   no gallery/photo route, no gallery copy in privacy; stored photos
   are NOT deleted (IndexedDB code + weak-word review stay intact). */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(!app.includes('data-view="gallery"'), "no gallery entry anywhere");
  assert.ok(!app.includes("图库 · 拍照学英语") && !app.includes("学习工具"),
    "no gallery copy on home/mine");
  assert.ok(app.includes('view.name === "gallery" || view.name === "photo") {') &&
    app.includes('view = { name: "home" }; renderHome();'),
    "old gallery/photo history normalizes home, page unreachable, tab bar intact");
  assert.ok(!app.includes("renderGallery();") && !app.includes("renderPhoto();"),
    "gallery pages are not routed");
  assert.ok(app.includes("qibushuo-gallery") && app.includes("gallery-add-weak"),
    "stored photo data + weak review preserved, only hidden");
  const privacy = fs.readFileSync(path.join(root, "privacy.html"), "utf8");
  assert.ok(!privacy.includes("图库"), "privacy page has no gallery copy");
  assert.ok(!app.includes("图库照片"), "in-app privacy has no gallery copy");
}
console.log("gallery-removed regressions ok");

/* Gallery manual label outside the 80-class dict with no Chinese filled
   in (form says zh is optional/auto-filled) must not join weak review:
   meaning:"" made tomorrow's review prompt 「写出英文：「」」— impossible,
   graded wrong. Guard before creating the weak entry, heal a blank one
   when zh is later supplied, and never queue a blank-meaning weak. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const addWeak = app.slice(app.indexOf('case "gallery-add-weak"'),
    app.indexOf('case "gallery-label-edit"'));
  assert.ok(addWeak.includes("!info.zh") &&
    addWeak.indexOf("!info.zh") < addWeak.indexOf("S.weak[info.term] ="),
    "gallery-add-weak refuses empty meaning before creating weak entry");
  assert.ok(addWeak.includes("先点「改」补上中文"),
    "gallery-add-weak tells user how to supply the missing meaning");
  assert.ok(app.includes("w.meaning && w.nextDate"),
    "dueItems never queues a blank-meaning weak word");
}
console.log("gallery-weak-meaning regressions ok");

/* Gallery add-to-review on a RETIRED weak word (stage 5, "记住了，不用
   再测", nextDate null, dueItems excludes it forever): the button said
   已在复习中 and was disabled, so a word the user explicitly wanted to
   relearn from a photo could never come back. Retired must show
   重新加入复习 and the action must revive it (active, stage 0, due
   tomorrow). Scene sentence must not teach "a skis / a scissors". */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const addWeak = app.slice(app.indexOf('case "gallery-add-weak"'),
    app.indexOf('case "gallery-label-edit"'));
  assert.ok(app.includes('status !== "retired"') &&
    app.includes("重新加入复习"),
    "retired weak word is not shown as already-in-review in gallery");
  assert.ok(addWeak.includes('status === "retired"') &&
    addWeak.includes('status = "active"'),
    "gallery-add-weak revives a retired weak word");
  assert.ok(app.includes("GALLERY_NO_ARTICLE") &&
    app.includes('"skis"') && app.includes('"scissors"'),
    "scene sentence gives plural-only nouns no article");
}
console.log("gallery-retired-weak regressions ok");

/* "congestion" (d121, 交通拥堵) and "heavy traffic" (d172, same gloss)
   are the same noun phrase in parallel stored examples ("Traffic
   congestion wastes time..." / "Heavy traffic delays buses..."), but
   typing one where the other is stored graded wrong. The fixed
   compounds "congestion charge(s)/charging" and "heavy traffic jam"
   are not interchangeable and stay distinct. */
{
  assert.ok(L.gradeAnswer(
    { answer: "Traffic congestion wastes time and increases air pollution." },
    "Heavy traffic wastes time and increases air pollution."),
    "heavy traffic counts for traffic congestion");
  assert.ok(L.gradeAnswer(
    { answer: "Heavy traffic delays buses every morning." },
    "Traffic congestion delays buses every morning."),
    "traffic congestion counts for heavy traffic");
  assert.ok(L.gradeAnswer(
    { answer: "Reliable public transport can reduce congestion in growing cities." },
    "Reliable public transport can reduce heavy traffic in growing cities."),
    "heavy traffic counts for bare congestion");
  assert.ok(L.gradeAnswer({ answer: "congestion" }, "heavy traffic"),
    "bare heavy traffic counts for congestion");
  assert.ok(L.gradeAnswer({ answer: "heavy traffic" }, "congestion"),
    "bare congestion counts for heavy traffic");
  assert.ok(!L.gradeAnswer(
    { answer: "Governments should implement congestion charges gradually." },
    "Governments should implement heavy traffic charges gradually."),
    "congestion charges stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "congestion" }, "heavy traffic jam"),
    "heavy traffic jam stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "traffic" }, "congestion"),
    "bare traffic stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "heavy" }, "congestion"),
    "bare heavy stays distinct");
}
console.log("congestion-heavy-traffic regressions ok");
{
  assert.ok(L.gradeAnswer(
    { answer: "Prevention is generally cheaper than treatment." },
    "Prevention is usually cheaper than treatment."),
    "usually counts for generally");
  assert.ok(L.gradeAnswer(
    { answer: "People generally prefer shorter journeys." },
    "People usually prefer shorter journeys."),
    "usually counts for generally (prefer)");
  assert.ok(L.gradeAnswer(
    { answer: "We usually have dinner at seven." },
    "We generally have dinner at seven."),
    "generally counts for usually");
  assert.ok(L.gradeAnswer(
    { answer: "City hotels are usually more expensive." },
    "City hotels are generally more expensive."),
    "generally counts for usually (hotels)");
  assert.ok(L.gradeAnswer({ answer: "usually" }, "generally"),
    "bare generally counts for usually");
  assert.ok(L.gradeAnswer({ answer: "generally" }, "usually"),
    "bare usually counts for generally");
  assert.ok(!L.gradeAnswer(
    { answer: "Generally speaking, cities are warmer." },
    "Usually speaking, cities are warmer."),
    "generally speaking stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "usually" }, "sometimes"),
    "sometimes stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "generally" }, "always"),
    "always stays distinct");
}
console.log("usually-generally regressions ok");
{
  assert.ok(L.gradeAnswer(
    { answer: "The film was kind of boring." },
    "The film was sort of boring."),
    "sort of counts for kind of");
  assert.ok(L.gradeAnswer(
    { answer: "I sort of agree with you." },
    "I kind of agree with you."),
    "kind of counts for sort of");
  assert.ok(L.gradeAnswer(
    { answer: "What kind of books do you read?" },
    "What sort of books do you read?"),
    "what sort of counts for what kind of");
  assert.ok(L.gradeAnswer({ answer: "kind of" }, "sort of"),
    "bare sort of counts for kind of");
  assert.ok(L.gradeAnswer({ answer: "sort of" }, "kind of"),
    "bare kind of counts for sort of");
  assert.ok(L.gradeAnswer(
    { answer: "Different kinds of books help." },
    "Different sorts of books help."),
    "sorts of counts for kinds of");
  assert.ok(!L.gradeAnswer(
    { answer: "It was kind of you to help me." },
    "It was sort of you to help me."),
    "kind of you (kind-hearted) stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "kind" }, "sort"),
    "bare kind stays distinct from sort");
}
console.log("kind-of-sort-of regressions ok");
{
  assert.ok(L.gradeAnswer(
    { answer: "She admitted that she had made a mistake." },
    "She conceded that she had made a mistake."),
    "conceded that counts for admitted that");
  assert.ok(L.gradeAnswer(
    { answer: "I concede that costs are a problem." },
    "I admit that costs are a problem."),
    "admit that counts for concede that");
  assert.ok(L.gradeAnswer(
    { answer: "He admitted that he was late." },
    "He conceded that he was late."),
    "conceded that counts for admitted that (late)");
  assert.ok(L.gradeAnswer(
    { answer: "They concede that practice helps." },
    "They admit that practice helps."),
    "admit that counts for concede that (practice)");
  assert.ok(!L.gradeAnswer(
    { answer: "He was admitted to hospital." },
    "He was conceded to hospital."),
    "admitted to hospital stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "She admitted making a mistake." },
    "She conceded making a mistake."),
    "admit doing stays distinct from concede doing");
  assert.ok(!L.gradeAnswer({ answer: "admittedly" }, "concededly"),
    "admittedly stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "admit" }, "deny"),
    "deny stays distinct from admit");
}
console.log("admit-concede regressions ok");
{
  assert.ok(L.gradeAnswer(
    { answer: "The schedule shows buses every twenty minutes." },
    "The timetable shows buses every twenty minutes."),
    "timetable counts for schedule");
  assert.ok(L.gradeAnswer(
    { answer: "Check the timetable for room changes." },
    "Check the schedule for room changes."),
    "schedule counts for timetable");
  assert.ok(L.gradeAnswer(
    { answer: "Follow your schedule even under pressure." },
    "Follow your timetable even under pressure."),
    "your timetable counts for your schedule");
  assert.ok(L.gradeAnswer({ answer: "timetable" }, "schedule"),
    "bare schedule counts for timetable");
  assert.ok(L.gradeAnswer({ answer: "schedules" }, "timetables"),
    "timetables counts for schedules");
  assert.ok(L.gradeAnswer(
    { answer: "Check the timetable for room changes." },
    "Check the time table for room changes."),
    "time table counts for timetable");
  assert.ok(!L.gradeAnswer(
    { answer: "We scheduled the meeting for Friday." },
    "We timetabled the meeting for Friday."),
    "timetabled (verb) stays distinct from scheduled");
  assert.ok(!L.gradeAnswer(
    { answer: "Learn the times table." },
    "Learn the schedule."),
    "times table (maths) stays distinct from schedule");
}
console.log("schedule-timetable regressions ok");
{
  assert.ok(L.gradeAnswer(
    { answer: "The title tells you the topic." },
    "The heading tells you the topic."),
    "heading counts for title");
  assert.ok(L.gradeAnswer(
    { answer: "This heading covers the whole paragraph, not just one detail." },
    "This title covers the whole paragraph, not just one detail."),
    "title counts for heading");
  assert.ok(L.gradeAnswer(
    { answer: "The headline says it will rain." },
    "The title says it will rain."),
    "title counts for headline");
  assert.ok(L.gradeAnswer(
    { answer: "A dramatic headline may exaggerate a small event." },
    "A dramatic heading may exaggerate a small event."),
    "heading counts for headline");
  assert.ok(L.gradeAnswer({ answer: "headings" }, "titles"),
    "titles counts for headings");
  assert.ok(L.gradeAnswer({ answer: "title" }, "headline"),
    "bare headline counts for title");
  assert.ok(!L.gradeAnswer(
    { answer: "We are heading home." },
    "We are title home."),
    "heading (going) stays distinct from title");
  assert.ok(!L.gradeAnswer(
    { answer: "The book is titled Hope." },
    "The book is heading Hope."),
    "titled stays distinct from heading");
}
console.log("title-heading-headline regressions ok");

/* sw-privacy-offline 1.3.168: privacy.html/terms.html are real
   documents (privacy.html is the public store URL) inside the SW
   scope, but they were not precached and every navigation fell back
   to index.html offline — opening the privacy policy with no network
   showed the study home page instead of the policy. Both pages join
   CORE and the navigation fallback matches the requested page. */
{
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  assert.ok(sw.includes('"privacy.html", "terms.html"'),
    "privacy/terms pages are precached for offline");
  assert.ok(sw.includes('page === "privacy.html" || page === "terms.html"') &&
    sw.includes("caches.match(fallbackPage)"),
    "offline navigation falls back to the requested document page");
  assert.ok(!sw.includes('() => caches.match("index.html")'),
    "no unconditional shell fallback for document pages");
}
console.log("sw-privacy-offline regressions ok");

/* method-approach: "method" (d108 方法) and "approach" (d141
   方法；途径) are taught in parallel stored examples ("This method
   is cheaper and faster." / "A different approach may solve the
   problem faster."), but typing one where the other is stored
   graded wrong and landed in the wrong book. Only the noun folds,
   plural included; verb "approach the city / he approaches the
   problem", "approached/approaching" and the fixed "approach to
   learning" (method takes of/for) stay distinct. */
{
  assert.ok(L.gradeAnswer(
    { answer: "This method is cheaper and faster." },
    "This approach is cheaper and faster."),
    "approach counts for method");
  assert.ok(L.gradeAnswer(
    { answer: "A different approach may solve the problem faster." },
    "A different method may solve the problem faster."),
    "method counts for approach");
  assert.ok(L.gradeAnswer({ answer: "method" }, "approach"),
    "bare approach counts for method");
  assert.ok(L.gradeAnswer({ answer: "methods" }, "approaches"),
    "approaches counts for methods");
  assert.ok(L.gradeAnswer(
    { answer: "Different methods work for different learners." },
    "Different approaches work for different learners."),
    "approaches (plural noun) counts for methods");
  assert.ok(!L.gradeAnswer(
    { answer: "We method the city at noon." },
    "We approach the city at noon."),
    "approach (verb, go near) stays distinct from method");
  assert.ok(!L.gradeAnswer(
    { answer: "He methods the problem carefully." },
    "He approaches the problem carefully."),
    "approaches (verb) stays distinct from methods");
  assert.ok(!L.gradeAnswer(
    { answer: "A new method to learning helps." },
    "A new approach to learning helps."),
    "approach to (fixed phrase) stays distinct from method to");
  assert.ok(!L.gradeAnswer({ answer: "method" }, "way"),
    "way stays distinct from method");
}
console.log("method-approach regressions ok");

/* disadvantage-drawback: "disadvantage" (d72/d164 缺点；劣势) and
   "drawback" (d162 缺点；不利之处) are taught in parallel stored
   examples ("The main disadvantage is the noise." / "A major
   drawback is the cost of childcare."), plus stored quiz answers
   "benefits and drawbacks" / "the advantages outweigh the
   disadvantages", but typing one where the other is stored graded
   wrong and landed in the wrong book. */
{
  assert.ok(L.gradeAnswer(
    { answer: "The main disadvantage is the noise." },
    "The main drawback is the noise."),
    "drawback counts for disadvantage");
  assert.ok(L.gradeAnswer(
    { answer: "A major drawback is the cost of childcare." },
    "A major disadvantage is the cost of childcare."),
    "disadvantage counts for drawback");
  assert.ok(L.gradeAnswer(
    { answer: "Globalisation has both benefits and drawbacks." },
    "Globalisation has both benefits and disadvantages."),
    "disadvantages counts in benefits-and-drawbacks");
  assert.ok(L.gradeAnswer(
    { answer: "In conclusion, the advantages outweigh the disadvantages." },
    "In conclusion, the advantages outweigh the drawbacks."),
    "drawbacks counts in outweigh-the-disadvantages");
  assert.ok(L.gradeAnswer({ answer: "disadvantage" }, "drawback"),
    "bare drawback counts for disadvantage");
  assert.ok(!L.gradeAnswer({ answer: "disadvantage" }, "advantage"),
    "advantage stays distinct from disadvantage");
}
console.log("disadvantage-drawback regressions ok");

/* mask-inflections: a due term leaked through its inflected forms —
   214 stored examples use only an inflection (eye/eyes d6,
   get up/gets up d9, look for/looking for d42, cry/cries d25,
   spend/spent d52), and exact-token containsTerm/maskInline let
   those lines through bedtime listening and notes masking before
   the closed-book test. Inflections now match; short-word guards
   from bedtime-masking 1.2.15 still hold. */
{
  const pairs = [
    ["She has big brown eyes.", "eye"],
    ["She gets up early on school days.", "get up"],
    ["I am looking for my glasses.", "look for"],
    ["The baby cries at night.", "cry"],
    ["We spent too much on clothes.", "spend"],
    ["Cities offer more job opportunities.", "opportunity"],
    ["He rarely complains about work.", "complain"],
    ["Someone shouted my name.", "shout"],
    ["The doorbell rang while we were eating.", "ring"],
    ["Many workers build the new bridge.", "worker"],
    ["You are making progress.", "make progress"],
    ["Children learn fast.", "child"],
  ];
  for (const [text, term] of pairs) {
    assert.ok(L.containsTerm(text, term),
      `inflection of ${term} counts in: ${text}`);
    assert.ok(!L.maskInline(text, [term]).toLowerCase()
      .includes(term.split(" ")[0]),
      `maskInline hides inflection of ${term} in: ${text}`);
  }
  assert.ok(!L.containsTerm("This is my book. Thirteen, ship, white.", "hi"),
    "hi still does not match this/thirteen/ship/white");
  assert.ok(!L.containsTerm("Listen to the money.", "ten") &&
            !L.containsTerm("Listen to the money.", "one"),
    "ten/one still do not match listen/money");
  assert.ok(!L.containsTerm("His book is here.", "hi"),
    "hi does not match his");
  assert.equal(L.maskInline("sheepish cat", ["sheep"]), "sheepish cat",
    "sheepish still not masked for sheep");
  assert.ok(!L.containsTerm("Good night. Goodbye.", "good morning"),
    "different phrase still does not match");
}
console.log("mask-inflections regressions ok");

/* whereas-while: contrast "whereas" (d111/d143/d158/d170) and
   contrast "while" (d114/d161) are taught as interchangeable (d111
   hint 换 while 对比, d114 hint 换 whereas, d111 fill accepts both),
   but typing one where the other is stored graded wrong. Temporal
   while (d33 "While I was cooking") must stay distinct. */
{
  const ok = [
    ["Research shows that sleep matters whereas some students ignore it.",
     "Research shows that sleep matters while some students ignore it."],
    ["While cities offer jobs, villages offer peace.",
     "Whereas cities offer jobs, villages offer peace."],
    ["He likes tea, whereas she prefers coffee.",
     "He likes tea, while she prefers coffee."],
    ["Exports rose, whereas imports fell.",
     "Exports rose, while imports fell."],
    ["While it is true that X has some merit, I largely disagree.",
     "Whereas it is true that X has some merit, I largely disagree."],
    ["Cities are crowded, whereas villages are quiet.",
     "Cities are crowded, whilst villages are quiet."],
    ["A further 60 walked, while 40 cycled to college.",
     "A further 60 walked, whereas 40 cycled to college."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `whereas/while contrast counts: ${input}`);
  const bad = [
    ["While I was cooking, the phone rang.",
     "Whereas I was cooking, the phone rang."],
    ["The doorbell rang while we were eating.",
     "The doorbell rang whereas we were eating."],
    ["Build on a strength while you repair a weakness.",
     "Build on a strength whereas you repair a weakness."],
    ["While it charges, let's have a coffee.",
     "Whereas it charges, let's have a coffee."],
    ["While listening, they write short notes.",
     "Whereas listening, they write short notes."],
    ["Note what to adjust while memory is fresh.",
     "Note what to adjust whereas memory is fresh."],
    ["whereas", "while"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `temporal/bare whereas stays wrong: ${input}`);
}
console.log("whereas-while regressions ok");
{
  assert.ok(L.skeletonOk(
    "Some people support the plan whereas others oppose it.", ["whereas"]),
    "whereas skeleton matches its own sentence");
  assert.ok(L.skeletonOk(
    "Some people support the plan while others oppose it.", ["whereas"]),
    "while counts in a whereas skeleton");
}
console.log("whereas-skeleton regressions ok");

/* previously-formerly: both taught for 以前 (previously d102 以前；先前
   "He had previously lived near the sea", formerly d159 以前；原先
   "The site was formerly a factory"), and each swaps into the other's
   stored example, but typing one where the other is stored graded
   wrong. "former" (the former = 前者) is a different word. */
{
  const ok = [
    ["He had previously lived near the sea.",
     "He had formerly lived near the sea."],
    ["The site was formerly a factory.",
     "The site was previously a factory."],
    ["previously", "formerly"],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `previously/formerly counts: ${input}`);
  const bad = [
    ["The former is cheaper.", "The previously is cheaper."],
    ["previously", "previous"],
    ["formerly", "former"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `former/previous stays wrong: ${input}`);
}
console.log("previously-formerly regressions ok");

/* currently-nowadays: both taught for 现在 (nowadays d69 如今
   "Nowadays, people shop online", currently d102 目前；现在
   "Currently I can only order coffee"), and each swaps into the
   other's clause-edge position, but typing one where the other is
   stored graded wrong. Mid-clause "is currently working" cannot
   take "nowadays", and the bare words keep distinct glosses. */
{
  const ok = [
    ["Nowadays, people shop online.", "Currently, people shop online."],
    ["Currently I can only order coffee.", "Nowadays I can only order coffee."],
    ["What time does she get up nowadays?",
     "What time does she get up currently?"],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `currently/nowadays counts: ${input}`);
  const bad = [
    ["She is currently working in another city.",
     "She is nowadays working in another city."],
    ["currently", "nowadays"],
    ["nowadays", "currently"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `mid-clause/bare stays wrong: ${input}`);
}
console.log("currently-nowadays regressions ok");

/* finally-in-the-end: both taught for 最后 (finally d60/d71/d93/d160
   "Finally, they reached the top of the mountain", in the end
   d60/d167 "In the end, everything worked out well"), and each
   swaps into the other's clause-edge position, but typing one
   where the other is stored graded wrong. Bare terms keep their
   own gloss nuance （终于 vs 最终）, so bare stays distinct. */
{
  const ok = [
    ["Finally, they reached the top of the mountain.",
     "In the end, they reached the top of the mountain."],
    ["In the end, everything worked out well.",
     "Finally, everything worked out well."],
    ["They reached the top in the end.",
     "They reached the top finally."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `finally/in the end counts: ${input}`);
  const bad = [
    ["finally", "in the end"],
    ["in the end", "finally"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `bare stays wrong: ${input}`);
}
console.log("finally-in-the-end regressions ok");

/* need-require: both taught for 需要 (need d30 "Plants need water
   and sun", require d103/d134 "This course requires regular
   attendance", d134 fill answer "require"), and each swaps into
   the other's noun-object slot, but typing one where the other is
   stored graded wrong. The to-infinitive and obligation-passive
   uses are not interchangeable and stay wrong. */
{
  const ok = [
    ["This course requires regular attendance.",
     "This course needs regular attendance."],
    ["Plants need water and sun.", "Plants require water and sun."],
    ["How much rice do you need?", "How much rice do you require?"],
    ["require", "need"],
    ["More research is needed.", "More research is required."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `need/require counts: ${input}`);
  const bad = [
    ["All visitors are required to sign in.",
     "All visitors are needed to sign in."],
    ["We need to find a solution together.",
     "We require to find a solution together."],
    ["You do not need to understand every word.",
     "You do not require to understand every word."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `to-infinitive stays wrong: ${input}`);
}
console.log("need-require regressions ok");

/* finish-complete: both taught for 完成 (finish "Finish your homework
   first" / "I had finished my homework before dinner", complete
   d154 "Complete the summary using words from the passage" /
   "Please complete the questionnaire online"), and each swaps into
   the other's transitive slot, but typing one where the other is
   stored graded wrong. Intransitive/adjectival uses are not
   interchangeable and stay wrong: finish early / class finishes /
   before you finish / finished building / finish line, and
   brief but complete / complete assimilation. */
{
  const ok = [
    ["I had finished my homework before dinner.",
     "I had completed my homework before dinner."],
    ["Complete the summary using words from the passage.",
     "Finish the summary using words from the passage."],
    ["Please complete the questionnaire online.",
     "Please finish the questionnaire online."],
    ["Finish your homework first.", "Complete your homework first."],
    ["She has already finished her homework.",
     "She has already completed her homework."],
    ["finish", "complete"],
    ["complete", "finish"],
    ["The finished product is packaged for sale.",
     "The completed product is packaged for sale."],
    ["Yes, we have two meetings and a report to finish.",
     "Yes, we have two meetings and a report to complete."],
    ["She insisted that the report be finished on Friday.",
     "She insisted that the report be completed on Friday."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `finish/complete counts: ${input}`);
  const bad = [
    ["If we finish early, we can watch a film.",
     "If we complete early, we can watch a film."],
    ["Class finishes at three thirty.",
     "Class completes at three thirty."],
    ["Check the word count before you finish.",
     "Check the word count before you complete."],
    ["They have finished building the bridge.",
     "They have completed building the bridge."],
    ["Day 180 is a milestone, not the finish line.",
     "Day 180 is a milestone, not the complete line."],
    ["Keep the summary brief but complete.",
     "Keep the summary brief but finish."],
    ["Demanding complete assimilation wastes skills.",
     "Demanding finish assimilation wastes skills."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `intransitive/adjectival stays wrong: ${input}`);
}
console.log("finish-complete regressions ok");

/* problem-issue: both taught for 问题 (problem d90 "Traffic is a big
   problem in this city", issue d106 "Housing is a major issue in
   big cities"), and the d103 quiz already accepts the issue form
   beside the stored problem form, but typing one where the other
   is stored graded wrong. Only the problem sense folds: a maths
   problem, the polite "No problem", "What seems to be the
   problem?" and the bare terms stay distinct. */
{
  const ok = [
    ["Traffic is a big problem in this city.",
     "Traffic is a big issue in this city."],
    ["Housing is a major issue in big cities.",
     "Housing is a major problem in big cities."],
    ["This problem stems from a lack of investment.",
     "This issue stems from a lack of investment."],
    ["Air pollution is a serious problem.",
     "Air pollution is a serious issue."],
    ["Air pollution is a problem in big cities.",
     "Air pollution is an issue in big cities."],
    ["The growth of the population has caused housing problems.",
     "The growth of the population has caused housing issues."],
    ["What is the biggest social issue in our city?",
     "What is the biggest social problem in our city?"],
    ["Childcare is a separate policy issue.",
     "Childcare is a separate policy problem."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `problem/issue counts: ${input}`);
  const bad = [
    ["Can you solve this maths problem?",
     "Can you solve this maths issue?"],
    ["No problem. We can have dinner another day.",
     "No issue. We can have dinner another day."],
    ["What seems to be the problem?",
     "What seems to be the issue?"],
    ["problem", "issue"],
    ["issue", "problem"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `maths/no/bare stays wrong: ${input}`);
}
console.log("problem-issue regressions ok");

/* opportunity-chance: both taught for 机会 (opportunity d55/d101/d125
   "He missed a great opportunity to study abroad", chance d89
   机会；可能性, and the d97 listening "Everyone should have a chance
   to learn" = 学习的机会）, but typing one where the other is stored
   graded wrong. Only the 机会-to-do sense folds: "an opportunity to"
   (article included), determiner + opportunity + to, an adjective
   phrase ("a fair opportunity" = "a fair chance"), and plural
   "opportunities to". The 可能性 sense ("a chance of snow"), "by
   chance", "into an opportunity", "take the
   opportunity" (vs take the chance = risk it) and the bare terms
   stay distinct. */
{
  const ok = [
    ["He missed a great opportunity to study abroad.",
     "He missed a great chance to study abroad."],
    ["Everyone should have a chance to learn.",
     "Everyone should have an opportunity to learn."],
    ["Education should give every child a fair opportunity.",
     "Education should give every child a fair chance."],
    ["This is the opportunity to practise speaking.",
     "This is the chance to practise speaking."],
    ["An excellent opportunity to travel came up.",
     "An excellent chance to travel came up."],
    ["Cities offer more opportunities to work.",
     "Cities offer more chances to work."],
    ["Give me another opportunity to try.",
     "Give me another chance to try."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `opportunity/chance counts: ${input}`);
  const bad = [
    ["There is a chance of snow tonight.",
     "There is an opportunity of snow tonight."],
    ["We met by chance at the station.",
     "We met by opportunity at the station."],
    ["Retraining can turn automation into an opportunity.",
     "Retraining can turn automation into a chance."],
    ["Take the opportunity and speak first.",
     "Take the chance and speak first."],
    ["opportunity", "chance"],
    ["chance", "opportunity"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `possibility/idiom/bare stays wrong: ${input}`);
}
console.log("opportunity-chance regressions ok");

/* blank-review-items: whitespace-only weak/wrong entries from an
   imported backup or cloud row survived sanitizeState (truthy strings),
   came due, and could never be answered — blank prompt/meaning/answer,
   give-up reveals nothing, rescheduled tomorrow forever. Blank terms
   and blank wrong items are dropped; a blank meaning becomes "" so the
   existing dueItems guard keeps it out of review; padded real entries
   are trimmed so options still contain the answer. */
{
  const defaults = { lessonsProgress: {}, reviewSchedule: {}, wrong: [],
    weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], carryVocabDays: [], resume: null, profile: {} };
  const s = Sync.sanitizeState({
    weak: {
      "": { term: "", meaning: "你好", status: "active", nextDate: "2020-01-01" },
      "  ": { term: "  ", meaning: "谢谢", status: "active", nextDate: "2020-01-01" },
      hello: { term: " hello ", meaning: "   ", status: "active", nextDate: "2020-01-01" },
      thanks: { term: "thanks", meaning: " 谢谢 ", status: "active", nextDate: "2020-01-01" }
    },
    wrong: [
      { id: "w1", prompt: "   ", answer: "hello", status: "active", nextDate: "2020-01-01" },
      { id: "w2", prompt: "写出你好", answer: "  ", status: "active", nextDate: "2020-01-01" },
      { id: "w3", prompt: " 写出你好 ", answer: " hello ", options: ["hello", "thanks"],
        accept: ["  ", "hi"], status: "active", nextDate: "2020-01-01" }
    ]
  }, defaults);
  assert.deepEqual(Object.keys(s.weak).sort(), ["hello", "thanks"],
    "blank weak terms dropped, padded term re-keyed trimmed");
  assert.equal(s.weak.hello.meaning, "", "blank meaning cleared, never due");
  assert.equal(s.weak.thanks.meaning, "谢谢", "meaning trimmed");
  assert.deepEqual(s.wrong.map(w => w.id), ["w3"],
    "blank-prompt/blank-answer wrong items dropped");
  assert.equal(s.wrong[0].prompt, "写出你好", "prompt trimmed");
  assert.equal(s.wrong[0].answer, "hello", "answer trimmed");
  assert.deepEqual(s.wrong[0].options, ["hello", "thanks"],
    "options kept once answer is trimmed");
  assert.deepEqual(s.wrong[0].accept, ["hi"], "blank accept entries dropped");
}
console.log("blank-review-items regressions ok");

/* at-first-initially: "initially" (d160, 最初, stored back-translation
   "initially the raw material is crushed into powder") and "at first"
   (d167, 起初, "At first, I found it extremely difficult" + stored
   back-translation) are the same clause-edge sequence adverb, but
   typing one where the other is stored graded wrong. Only the
   clause-initial/final phrase folds; the idioms "at first sight /
   glance / hand", a bare "at first" and "at first, yes" stay distinct. */
{
  assert.ok(L.sameAnswer("Initially, the raw material is crushed into powder.",
    "At first, the raw material is crushed into powder."), "at first = initially (process)");
  assert.ok(L.sameAnswer("At first, I found it extremely difficult.",
    "Initially, I found it extremely difficult."), "initially = at first (narrative)");
  assert.ok(L.sameAnswer(
    "at first i feared the water but gradually i relaxed eventually i could swim a full lap",
    "initially i feared the water but gradually i relaxed eventually i could swim a full lap"),
    "d167 back-translation accepts initially");
  assert.ok(L.sameAnswer("The increase was gradual at first.",
    "The increase was gradual initially."), "clause-final at first = initially");
  assert.ok(!L.sameAnswer("At first sight, it looks easy.",
    "Initially sight, it looks easy."), "at first sight idiom stays distinct");
  assert.ok(!L.sameAnswer("at first", "initially"), "bare terms stay distinct");
  assert.ok(!L.sameAnswer("At first, yes, but most now bring reusable bags.",
    "Initially, yes, but most now bring reusable bags."), "at first, yes stays distinct");
}
console.log("at-first-initially regressions ok");

/* because-of-due-to: "because of" (d84 pattern "He stopped playing
   because of an injury", d44 "delayed because of fog") and "due to"
   (d110/d139, 由于) are the same causal preposition before a noun,
   but typing one where the other is stored graded wrong. Unlike
   "owing to", predicative "was because of severe weather" and
   "is largely because of cheaper technology" are grammatical, so
   those fold too. Bare "because" (+ clause) and "thanks to" never
   fold. */
{
  assert.ok(L.sameAnswer("he stopped playing because of an injury",
    "he stopped playing due to an injury"), "due to = because of (pattern)");
  assert.ok(L.sameAnswer("the flight was delayed due to bad weather",
    "the flight was delayed because of bad weather"), "because of = due to (d110)");
  assert.ok(L.sameAnswer("The match was cancelled due to rain.",
    "The match was cancelled because of rain."), "because of rain = due to rain");
  assert.ok(L.sameAnswer("The flight was delayed because of fog.",
    "The flight was delayed due to fog."), "due to fog = because of fog");
  assert.ok(L.sameAnswer("due to", "because of"), "bare because of = due to");
  assert.ok(L.sameAnswer("The delay was due to severe weather.",
    "The delay was because of severe weather."), "was because of is grammatical");
  assert.ok(L.sameAnswer("this increase is largely due to cheaper technology",
    "this increase is largely because of cheaper technology"),
    "is largely because of is grammatical");
  assert.ok(L.sameAnswer("he stopped playing because of an injury",
    "he stopped playing owing to an injury"), "owing to = because of too");
  assert.ok(!L.sameAnswer("he stopped playing because he was injured",
    "he stopped playing due to he was injured"), "bare because + clause stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "due to rain" }, "thanks to rain"),
    "because-of fold does not make thanks to correct");
}
console.log("because-of-due-to regressions ok");

/* despite-in-spite-of: "despite" (d71 "Despite the rain, the match
   continued", d71 fill answer, d156/d164 patterns) and "in spite of"
   are the same concessive preposition before a noun/gerund, but
   typing one where the other is stored graded wrong. The phrase is
   only ever this preposition, so it folds outright; bare "spite"
   and "in spite" without "of" stay distinct. */
{
  assert.ok(L.sameAnswer("Despite the rain, the match continued.",
    "In spite of the rain, the match continued."),
    "in spite of = despite (d71 example)");
  assert.ok(L.sameAnswer(
    "Overall, both figures rose over the period, despite some fluctuation.",
    "Overall, both figures rose over the period, in spite of some fluctuation."),
    "in spite of = despite (d156 pattern)");
  assert.ok(L.sameAnswer("despite", "in spite of"),
    "bare in spite of = despite (d71 fill)");
  assert.ok(L.sameAnswer("despite being tired", "in spite of being tired"),
    "in spite of + gerund = despite + gerund");
  assert.ok(L.skeletonOk(
    "overall in spite of loneliness the positive effects are more substantial in the long run",
    ["overall despite", "more substantial in the long run"]),
    "in spite of satisfies the d164 overall-despite skeleton");
  assert.ok(!L.sameAnswer("despite the rain", "spite the rain"),
    "bare spite stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "despite the rain" }, "in spite the rain"),
    "in spite without of stays wrong");
  assert.ok(!L.gradeAnswer({ answer: "despite the rain" }, "although the rain"),
    "despite fold does not make although + noun correct");
}
console.log("despite-in-spite-of regressions ok");

/* on-balance-overall: "on balance" (d162, 总的来说；权衡之后） and
   sentence-opening "overall" (d147/d158, 总的来说） are the same
   summarising adverb, but typing one where the other is stored
   graded wrong. Only the opening adverb / bare term folds; the
   noun "balance" （平衡） stays distinct. */
{
  assert.ok(L.sameAnswer(
    "Overall, the advantages outweigh the disadvantages.",
    "On balance, the advantages outweigh the disadvantages."),
    "on balance = overall (d147 pattern)");
  assert.ok(L.sameAnswer(
    "On balance, the benefits seem more convincing.",
    "Overall, the benefits seem more convincing."),
    "overall = on balance (d162 example)");
  assert.ok(L.sameAnswer(
    "On balance, I am in favour of hybrid working.",
    "Overall, I am in favour of hybrid working."),
    "overall = on balance (d162 in-favour example)");
  assert.ok(L.sameAnswer("overall", "on balance"),
    "bare on balance = overall");
  assert.ok(L.sameAnswer(
    "In general, people value convenience more than before.",
    "On balance, people value convenience more than before."),
    "on balance = in general (d168 example)");
  assert.ok(L.skeletonOk(
    "on balance the advantages outweigh the disadvantages",
    ["overall"]),
    "on balance satisfies the d147 overall skeleton");
  assert.ok(!L.sameAnswer("Work and rest need a good balance.",
    "Work and rest need a good overall."),
    "noun balance stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "on balance beam she stood still" },
    "overall beam she stood still"),
    "on balance beam is not overall");
  assert.ok(!L.gradeAnswer(
    { answer: "overall the results were positive" },
    "in particular the results were positive"),
    "in particular is not overall/on balance");
}
console.log("on-balance-overall regressions ok");

/* check-verify: "check" (d51, 核实；检查 "Always check the news
   before you share it") and "verify" (d117/d152, 核实 "We verified
   the figures twice" / "Verify each answer against the text") are
   the same confirm-it-is-true verb, but typing one where the other
   is stored graded wrong. Only that use folds: a verifiable object
   (news/source/facts/figures/answer...), a that/whether clause, or
   bare/imperative verify. "check in/out" (d44 hotel), the noun
   "security check", and look-at uses ("check your phone/messages/
   the timetable") cannot take "verify" and stay distinct. */
{
  assert.ok(L.sameAnswer(
    "Always check the news before you share it.",
    "Always verify the news before you share it."),
    "verify = check (d51 news example)");
  assert.ok(L.sameAnswer(
    "We verified the figures twice.",
    "We checked the figures twice."),
    "checked = verified (d117 figures example)");
  assert.ok(L.sameAnswer(
    "Verify each answer against the text.",
    "Check each answer against the text."),
    "check = verify (d152 answer example)");
  assert.ok(L.sameAnswer(
    "Always check the source before sharing a shocking story.",
    "Always verify the source before sharing a shocking story."),
    "verify = check (source example)");
  assert.ok(L.sameAnswer(
    "Writing for it teaches us to check facts carefully.",
    "Writing for it teaches us to verify facts carefully."),
    "verify = check (facts example)");
  assert.ok(L.sameAnswer(
    "Checking the source and viewpoint protects readers from misinformation.",
    "Verifying the source and viewpoint protects readers from misinformation."),
    "verifying = checking (source gerund)");
  assert.ok(L.sameAnswer(
    "At the end, check that every answer fits the grammar of its blank.",
    "At the end, verify that every answer fits the grammar of its blank."),
    "verify that = check that");
  assert.ok(L.sameAnswer("check", "verify"),
    "bare verify = check");
  assert.ok(!L.gradeAnswer(
    { answer: "We checked in at three in the afternoon" },
    "We verified in at three in the afternoon"),
    "check in is not verify in");
  assert.ok(!L.gradeAnswer(
    { answer: "Guests must check out before noon" },
    "Guests must verify out before noon"),
    "check out is not verify out");
  assert.ok(!L.gradeAnswer(
    { answer: "Go through the security check and turn right" },
    "Go through the security verify and turn right"),
    "noun security check stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "Check your phone" }, "Verify your phone"),
    "check your phone is not verify");
  assert.ok(!L.gradeAnswer(
    { answer: "In the morning I check messages and email" },
    "In the morning I verify messages and email"),
    "check messages is not verify");
  assert.ok(!L.gradeAnswer(
    { answer: "Check the timetable for room changes" },
    "Verify the timetable for room changes"),
    "check the timetable is not verify");
}
console.log("check-verify regressions ok");

/* review-revise: "review" (d60/d100, 复习；回顾 "Review old words
   every week", quiz fill answer review) and "revise" (d140
   复习；修订 "Revise a little every day", d179 复习 "Revise your
   error log rather than new materials", back-translation "revise my
   error log") are the same study verb, but typing one where the
   other is stored graded wrong and landed in the wrong book. Only
   the study sense folds: a study object (words/notes/error log/
   topics/chunks), an intransitive study adverbial (a little/more/
   longer/every day/for the test), or the bare term. Revising a
   document/text/plan (d103 修订 "The document is being revised
   now"), a revised version, and the noun "revision" stay distinct. */
{
  const ok = [
    ["Review old words every week.", "Revise old words every week."],
    ["Revise your error log rather than new materials.",
     "Review your error log rather than new materials."],
    ["in the final week i will taper new learning and revise my error log",
     "in the final week i will taper new learning and review my error log"],
    ["Revise a little every day rather than all at once.",
     "Review a little every day rather than all at once."],
    ["Let's review what we learned in A2.",
     "Let's revise what we learned in A2."],
    ["Students revise more when deadlines are near.",
     "Students review more when deadlines are near."],
    ["cutting sleep to revise longer may be a poor approach",
     "cutting sleep to review longer may be a poor approach"],
    ["Review your notes before the test.",
     "Revise your notes before the test."],
    ["review", "revise"],
    ["revise", "review"],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `review/revise study sense counts: ${input}`);
  const bad = [
    ["The document is being revised now.",
     "The document is being reviewed now."],
    ["Please revise the text before Friday.",
     "Please review the text before Friday."],
    ["They revised the plan after the meeting.",
     "They reviewed the plan after the meeting."],
    ["a revised version of the essay",
     "a reviewed version of the essay"],
    ["revision", "review"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `revise = edit stays distinct: ${input}`);
}
console.log("review-revise regressions ok");

/* eventually-finally: "eventually" (d167 最终；终于 "Eventually,
   after weeks of practice, I succeeded", back-translation
   "...eventually I could swim a full lap") and "finally" / "in
   the end" (d60/d71/d167 最后；终于/最终) are the same outcome
   adverb in a clause, but typing one where another is stored
   graded wrong. Only the in-clause adverb folds (initial, medial
   or final); the bare terms keep their own gloss nuance and stay
   distinct, like finally/in the end above. */
{
  const ok = [
    ["Eventually, after weeks of practice, I succeeded.",
     "Finally, after weeks of practice, I succeeded."],
    ["Eventually, after weeks of practice, I succeeded.",
     "In the end, after weeks of practice, I succeeded."],
    ["at first i feared the water but gradually i relaxed eventually i could swim a full lap",
     "At first I feared the water, but gradually I relaxed; finally I could swim a full lap."],
    ["Finally, they reached the top of the mountain.",
     "Eventually, they reached the top of the mountain."],
    ["In the end, everything worked out well.",
     "Eventually, everything worked out well."],
    ["A camera recording eventually persuaded the judge.",
     "A camera recording finally persuaded the judge."],
    ["Most prisoners are released eventually.",
     "Most prisoners are released finally."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `eventually/finally counts: ${input}`);
  const bad = [
    ["eventually", "finally"],
    ["finally", "eventually"],
    ["eventually", "in the end"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `bare stays wrong: ${input}`);
}
console.log("eventually-finally regressions ok");

/* in-fact-actually: "in fact" (d71 事实上 "In fact, the shop closes
   early") and "actually" (d96 其实；实际上 "Actually, I prefer tea
   to coffee") are the same truth adverb in a clause, but typing one
   where the other is stored graded wrong. Only the in-clause adverb
   folds; the bare terms keep their own gloss nuance and stay
   distinct, like eventually/finally above. */
{
  const ok = [
    ["In fact, the shop closes early.",
     "Actually, the shop closes early."],
    ["Actually, I prefer tea to coffee.",
     "In fact, I prefer tea to coffee."],
    ["In fact, it was the best picnic of the year.",
     "Actually, it was the best picnic of the year."],
    ["Well, actually I love reading, because it helps me relax.",
     "Well, in fact I love reading, because it helps me relax."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `in fact/actually counts: ${input}`);
  const bad = [
    ["in fact", "actually"],
    ["actually", "in fact"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `bare stays wrong: ${input}`);
}
console.log("in-fact-actually regressions ok");
/* frequently-often: "often" (d24/d39 经常 "He often visits his
   grandma") and "frequently" (d168 example "Young people tend to
   change jobs more frequently") are the same frequency adverb in a
   clause, but typing one where the other is stored graded wrong.
   Only the in-clause adverb folds (initial/medial/final, including
   "more frequently"); the bare target word stays distinct, like
   in-fact/actually above. */
{
  const ok = [
    ["He often visits his grandma.",
     "He frequently visits his grandma."],
    ["Young people tend to change jobs more frequently.",
     "Young people tend to change jobs more often."],
    ["Do you exercise often, Mike?",
     "Do you exercise frequently, Mike?"],
    ["Frequently, she listens to the radio.",
     "Often, she listens to the radio."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `frequently/often counts: ${input}`);
  const bad = [
    ["often", "frequently"],
    ["frequently", "often"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `bare stays wrong: ${input}`);
}
console.log("frequently-often regressions ok");
/* free-available: "free" (d26/d37, 有空的 "Are you free on Sunday?",
   "Call me if you are free tonight") and "available" (d58/d91, 有空的
   "Is Dr Lee available this afternoon?", "I am available on Monday
   morning", reading "I am available on Tuesday") are the same
   person-is-free predicate, but typing one where the other is stored
   graded wrong. Only that use folds: price "walking is free / free
   ticket / free lunches", "feel free", "free time/of charge" and
   thing-availability "tickets are available / alternatives are
   available" cannot swap and stay distinct; bare terms keep their
   own gloss nuance （免费的 vs 可用的）. */
{
  const ok = [
    ["Are you free on Sunday?", "Are you available on Sunday?"],
    ["Is Dr Lee available this afternoon?", "Is Dr Lee free this afternoon?"],
    ["I am available on Monday morning.", "I am free on Monday morning."],
    ["Call me if you are free tonight.", "Call me if you are available tonight."],
    ["I am available on Tuesday.", "I am free on Tuesday."],
    ["He is available.", "He is free."],
    ["I'm not available today.", "I'm not free today."],
    ["She isn't free tonight.", "She isn't available tonight."],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `free/available counts: ${input}`);
  const bad = [
    ["Firstly, walking is free.", "Firstly, walking is available."],
    ["free ticket", "available ticket"],
    ["feel free to ask", "feel available to ask"],
    ["free time", "available time"],
    ["Admission is free for everyone.", "Admission is available for everyone."],
    ["Tickets are available.", "Tickets are free."],
    ["when alternatives are available", "when alternatives are free"],
    ["free", "available"],
    ["available", "free"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `non-person free/available stays wrong: ${input}`);
}
console.log("free-available regressions ok");

/* answer-reply: "answer" (d13 答案；回答, d47 "We answer customers'
   questions every day", d104/d108 "refused to answer the question" /
   "answered ten questions") and "reply" (d58/d65/d91 回复/回答
   "She replied to my message quickly", "He replied that he agreed",
   "Please reply before Friday", back-translation "reply soon") are
   the same respond verb, but typing one where the other is stored
   graded wrong. Only the verb folds (reply to X = answer X, reply
   that/soon/before... = answer that/soon/before...): the noun
   "your answer / check your answer / waited for a reply", the bare
   terms, "answer for harmful decisions" （负责） and phone "didn't
   answer" cannot swap and stay distinct. */
{
  const ok = [
    ["Please reply before Friday.", "Please answer before Friday."],
    ["Please answer before Friday.", "Please reply before Friday."],
    ["She replied to my message quickly.", "She answered my message quickly."],
    ["He replied that he agreed.", "He answered that he agreed."],
    ["I would be grateful if you could reply soon.",
     "I would be grateful if you could answer soon."],
    ["We answer customers' questions every day.",
     "We reply to customers' questions every day."],
    ["He refused to answer the question.",
     "He refused to reply to the question."],
    ["Each participant answered ten questions.",
     "Each participant replied to ten questions."],
    ["What did you reply?", "What did you answer?"],
  ];
  for (const [answer, input] of ok)
    assert.ok(L.gradeAnswer({ answer }, input),
      `answer/reply counts: ${input}`);
  const bad = [
    ["reply", "answer"],
    ["answer", "reply"],
    ["Your answer is right.", "Your reply is right."],
    ["Check your answer at the end.", "Check your reply at the end."],
    ["People waited weeks for a reply.",
     "People waited weeks for an answer."],
    ["Someone must answer for harmful decisions.",
     "Someone must reply for harmful decisions."],
    ["I called you twice, but you didn't answer.",
     "I called you twice, but you didn't reply."],
    ["We answer customers' questions every day.",
     "We reply customers' questions every day."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/bare answer/reply stays wrong: ${input}`);
}
console.log("answer-reply regressions ok");

/* indicate-suggest: "suggest" (d138/d139 表明 "The data suggest a
   link", "Studies suggest that sleep improves memory", quiz d140/d141
   "The evidence suggests that...") and "indicate" (d141 表明；指示
   "The figures indicate a slow recovery", d139 "evidence indicates")
   are the same hedging verb after an evidence-like subject, but
   typing one where the other is stored graded wrong. Only that use
   folds: person "suggested leaving / suggested that we leave"
   （建议， d65/d104), "suggest solutions" (d137), bare terms and
   direction "the sign indicates the exit" （指示） stay distinct. */
{
  const ok = [
    ["The evidence suggests that feedback improves writing.",
     "The evidence indicates that feedback improves writing."],
    ["Evidence indicates a gradual decline in smoking.",
     "Evidence suggests a gradual decline in smoking."],
    ["The data suggest a link between income and health.",
     "The data indicate a link between income and health."],
    ["The figures indicate a slow recovery.",
     "The figures suggest a slow recovery."],
    ["Studies suggest that sleep improves memory.",
     "Studies indicate that sleep improves memory."],
    ["The results suggest that the treatment may be effective.",
     "The results indicate that the treatment may be effective."],
    ["Overall, the trend suggests a shift towards greener transport.",
     "Overall, the trend indicates a shift towards greener transport."],
    ["The word wasteful suggests a negative attitude.",
     "The word wasteful indicates a negative attitude."],
    ["That is a valid point; however, the evidence suggests otherwise.",
     "That is a valid point; however, the evidence indicates otherwise."],
    ["It indicates that sleep affects concentration.",
     "It suggests that sleep affects concentration."],
    ["What does the evidence indicate?",
     "What does the evidence suggest?"],
    ["The author uses rain to suggest sadness.",
     "The author uses rain to indicate sadness."],
    ["evidence indicates", "evidence suggests"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `indicate/suggest counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `suggest/indicate counts: ${answer}`);
  }
  const bad = [
    ["He suggested leaving earlier.", "He indicated leaving earlier."],
    ["She suggested that we leave early.",
     "She indicated that we leave early."],
    ["Then, I will suggest solutions.", "Then, I will indicate solutions."],
    ["suggest", "indicate"],
    ["indicate", "suggest"],
    ["The sign indicates the exit.", "The sign suggests the exit."],
    ["Did anyone suggest asking for more time?",
     "Did anyone indicate asking for more time?"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `建议/指示 indicate/suggest stays wrong: ${input}`);
}
console.log("indicate-suggest regressions ok");
/* demonstrate-show-suggest: "demonstrate" (d134 表明；证明 "The
   results demonstrate a clear link between sleep and memory") and
   evidence-subject "show" (d115 "The chart shows how spending
   changed", d117 "The survey showed bias", d135 stored answer
   "Research shows that sleep matters whereas...") are the same
   表明 verb as suggest/indicate after an evidence-like subject,
   but typing one where another is stored graded wrong. Only that
   use folds: physical show ("museum shows old things", "show your
   boarding pass", "channel shows the news"), person demonstrate /
   illustrate ("use examples to illustrate your points" d112),
   direction "sign indicates the exit" and the bare terms stay
   distinct. */
{
  const ok = [
    ["The results demonstrate a clear link between sleep and memory.",
     "The results suggest a clear link between sleep and memory."],
    ["The results demonstrate a clear link between sleep and memory.",
     "The results indicate a clear link between sleep and memory."],
    ["The results demonstrate a clear link between sleep and memory.",
     "The results show a clear link between sleep and memory."],
    ["Research shows that sleep matters whereas some students ignore it.",
     "Research suggests that sleep matters whereas some students ignore it."],
    ["Research shows that sleep matters whereas some students ignore it.",
     "Research demonstrates that sleep matters whereas some students ignore it."],
    ["The chart shows how spending changed between 2010 and 2020.",
     "The chart demonstrates how spending changed between 2010 and 2020."],
    ["The chart shows how spending changed between 2010 and 2020.",
     "The chart illustrates how spending changed between 2010 and 2020."],
    ["The survey showed bias towards young people.",
     "The survey indicated bias towards young people."],
    ["The line graph shows changes over twenty years.",
     "The line graph demonstrates changes over twenty years."],
    ["What does the chart show?", "What does the chart demonstrate?"],
    ["What does the evidence show?", "What does the evidence suggest?"],
    ["It shows that sleep affects concentration.",
     "It suggests that sleep affects concentration."],
    ["It demonstrates that practice helps.",
     "It indicates that practice helps."],
    ["The results have shown that sleep matters.",
     "The results have demonstrated that sleep matters."],
    ["The author uses rain to show sadness.",
     "The author uses rain to suggest sadness."],
    ["evidence demonstrates", "evidence suggests"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `demonstrate/show/suggest counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `suggest/demonstrate/show counts: ${answer}`);
  }
  const bad = [
    ["The museum shows old things.", "The museum suggests old things."],
    ["Please show your boarding pass at the gate.",
     "Please suggest your boarding pass at the gate."],
    ["Which channel shows the news?", "Which channel suggests the news?"],
    ["Our guide showed us the castle.", "Our guide suggested us the castle."],
    ["Use examples to illustrate your points.",
     "Use examples to suggest your points."],
    ["The teacher demonstrates how to use the machine.",
     "The teacher suggests how to use the machine."],
    ["demonstrate", "suggest"],
    ["show", "indicate"],
    ["The sign indicates the exit.", "The sign demonstrates the exit."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `实物展示/举例 demonstrate/show stays wrong: ${input}`);
}
console.log("demonstrate-show-suggest regressions ok");

/* fast-quickly: adverbial "fast" (d22 快地 "The horse runs fast",
   "Children learn fast", "Prices are rising fast") and "quickly"
   (d39/d95 快速地 "She finished her work quickly", "Read quickly
   the first time") are the same speed adverb, but typing one where
   the other is stored graded wrong. Only in-clause quickly folds:
   adjectival "fast food/progress", predicate "the subway is fast"
   and the bare terms stay distinct. */
{
  const ok = [
    ["Children learn fast.", "Children learn quickly."],
    ["The horse runs fast.", "The horse runs quickly."],
    ["She finished her work quickly and went home.",
     "She finished her work fast and went home."],
    ["Read quickly the first time.", "Read fast the first time."],
    ["We forget very fast at first.", "We forget very quickly at first."],
    ["Prices are rising fast", "Prices are rising quickly"],
    ["Typing fast", "Typing quickly"],
    ["It works too quickly", "It works too fast"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `fast/quickly counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `quickly/fast counts: ${answer}`);
  }
  const bad = [
    ["avoid fast food", "avoid quickly food"],
    ["making fast progress", "making quickly progress"],
    ["The subway is fast in the morning.",
     "The subway is quickly in the morning."],
    ["The subway is very fast.", "The subway is very quickly."],
    ["Life in a big city is fast and busy.",
     "Life in a big city is quickly and busy."],
    ["fast", "quickly"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `形容词 fast stays wrong: ${input}`);
}
console.log("fast-quickly regressions ok");

/* plenty-of-a-lot-of: "plenty of" (d40 充足的；很多 "We have plenty
   of time before the train") and "a lot of" (d28/d70 很多/许多
   "a lot of homework/people", quiz d101 "saved a lot of money")
   are the same quantifier before a noun, but typing one where the
   other is stored graded wrong. Only before a following word
   folds: bare terms stay distinct, adverbial "thanks a lot" /
   "a lot better" cannot take "plenty of". */
{
  const ok = [
    ["We have a lot of homework today.",
     "We have plenty of homework today."],
    ["We have plenty of time before the train.",
     "We have a lot of time before the train."],
    ["There are a lot of people here.",
     "There are plenty of people here."],
    ["If we had booked earlier, we would have saved a lot of money.",
     "If we had booked earlier, we would have saved plenty of money."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `plenty of/a lot of counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `a lot of/plenty of counts: ${answer}`);
  }
  const bad = [
    ["plenty of", "a lot of"],
    ["a lot of", "plenty of"],
    ["Thanks a lot.", "Thanks plenty of."],
    ["I feel a lot better today.", "I feel plenty of better today."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `裸词/副词 a lot stays wrong: ${input}`);
}
console.log("plenty-of-a-lot-of regressions ok");

/* meet-meet-up: "meet" (d30 见面 "Let us meet at the station") and
   "meet up" (d92 碰面；见面 "Shall we meet up after school?",
   back-translation "would you like to meet up this weekend") are
   the same intransitive get-together verb, but typing one where
   the other is stored graded wrong. Only the intransitive use
   folds: transitive "meet our clients / meet me at 5" cannot take
   "up", and the noun "meeting" （会议） stays distinct. */
{
  const ok = [
    ["Would you like to meet up this weekend?",
     "Would you like to meet this weekend?"],
    ["Shall we meet up after school?", "Shall we meet after school?"],
    ["Let us meet at the station.", "Let us meet up at the station."],
    ["meet up", "meet"],
    ["They meet up with friends on Fridays.",
     "They meet with friends on Fridays."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `meet up/meet counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `meet/meet up counts: ${answer}`);
  }
  const bad = [
    ["We meet our clients every Monday.",
     "We meet up our clients every Monday."],
    ["Meet me at 5 pm at the station.",
     "Meet up me at 5 pm at the station."],
    ["The meeting is at three on Monday.",
     "The meeting up is at three on Monday."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `及物 meet/名词 meeting stays wrong: ${input}`);
}
console.log("meet-meet-up regressions ok");

/* movie-film: "movie" is the taught term (d20 电影 "We watch a
   movie on Friday night") while "film" is the word stored across
   the course ("Did you see the film?" d32 back-translation,
   dictation "The film was about a doctor." d70, "makes short
   films" d66), but typing one where the other is stored graded
   wrong. Only the cinema noun folds: verb "film the concert /
   to film it", "filming/filmed" and science "thin film" stay
   distinct. */
{
  const ok = [
    ["Did you see the film?", "Did you see the movie?"],
    ["We watch a movie on Friday night.",
     "We watch a film on Friday night."],
    ["The film was about a doctor.", "The movie was about a doctor."],
    ["He makes short films.", "He makes short movies."],
    ["movie", "film"],
    ["Have you seen this film before?",
     "Have you seen this movie before?"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `film/movie counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `movie/film counts: ${answer}`);
  }
  const bad = [
    ["We film the concert tonight.", "We movie the concert tonight."],
    ["I want to film it.", "I want to movie it."],
    ["A thin film covers the glass.", "A thin movie covers the glass."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `verb/thin film stays wrong: ${input}`);
}
console.log("movie-film regressions ok");

/* difficult-hard: "difficult" (d29 难的 "Chinese characters are
   difficult for him", d140 "Mark difficult items") and adjectival
   "hard" (d89/d97 "It is hard to...", d98 "learning is hard",
   d140 "hard items", d178 "a hard question") are the same
   adjective, but typing one where the other is stored graded
   wrong. Only the adjective folds (more/most difficult ->
   harder/hardest); adverbial "hard" (study/work/rain hard) and
   the bare terms stay distinct. */
{
  const ok = [
    ["Chinese characters are difficult for him.",
     "Chinese characters are hard for him."],
    ["Do not give up when learning is hard.",
     "Do not give up when learning is difficult."],
    ["Mark difficult items and return to them later.",
     "Mark hard items and return to them later."],
    ["It is hard to predict the weather.",
     "It is difficult to predict the weather."],
    ["This book is more difficult.", "This book is harder."],
    ["Skip a hard question and return if time remains.",
     "Skip a difficult question and return if time remains."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `difficult/hard counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `hard/difficult counts: ${answer}`);
  }
  const bad = [
    ["You will pass if you study hard.",
     "You will pass if you study difficult."],
    ["They work hard during the busy season.",
     "They work difficult during the busy season."],
    ["difficult", "hard"],
    ["hard", "difficult"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `adverbial hard/bare term stays wrong: ${input}`);
}
console.log("difficult-hard regressions ok");

/* kind-friendly: "kind" (d53 善良的；友好的 "My English teacher is
   kind", "a kind driver found the bag") and "friendly" (d59 友好的
   "The young teacher is friendly", "My colleagues are friendly and
   helpful") are the same adjective, but typing one where the other
   is stored graded wrong. Only the adjective folds; the noun sense
   "what kind of house" mistyped as "what friendly of house" stays
   wrong, and "kinds of tea" never folds. */
{
  const ok = [
    ["My English teacher is kind.",
     "My English teacher is friendly."],
    ["The young teacher is friendly.",
     "The young teacher is kind."],
    ["a kind driver found the bag",
     "a friendly driver found the bag"],
    ["My colleagues are friendly and helpful.",
     "My colleagues are kind and helpful."],
    ["Is she friendly?", "Is she kind?"],
    ["The nurse is kind to the children.",
     "The nurse is friendly to the children."],
    ["It was kind of you to help me.",
     "It was friendly of you to help me."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `kind/friendly counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `friendly/kind counts: ${answer}`);
  }
  const bad = [
    ["What kind of house would he buy?",
     "What friendly of house would he buy?"],
    ["He has tried many kinds of tea.",
     "He has tried many friendly of tea."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun kind stays wrong: ${input}`);
}
console.log("kind-friendly regressions ok");

/* look-for-search-for: "look for" (d42/d61/d98 寻找 "I am looking
   for my glasses", "They have been looking for a flat since June")
   and "search for" (d95 搜索；寻找 "Search for the word in the
   text") are the same try-to-find verb, but typing one where the
   other is stored graded wrong. Only the verb phrase with "for"
   folds; the noun "a search for ..." and bare "search" stay
   distinct. */
{
  const ok = [
    ["I am looking for my glasses.",
     "I am searching for my glasses."],
    ["They have been looking for a flat since June.",
     "They have been searching for a flat since June."],
    ["Search for the word in the text.",
     "Look for the word in the text."],
    ["Many students look for part-time jobs during holidays.",
     "Many students search for part-time jobs during holidays."],
    ["She is looking for her keys.",
     "She is searching for her keys."],
    ["look for", "search for"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `look for/search for counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `search for/look for counts: ${answer}`);
  }
  const bad = [
    ["The search for the missing keys took an hour.",
     "The look for the missing keys took an hour."],
    ["Search the text for the answer.",
     "Look the text for the answer."],
    ["search", "look for"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/bare search stays wrong: ${input}`);
}
console.log("look-for-search-for regressions ok");

/* lead-to-result-in: "lead to" and "result in" are taught side by
   side in d110 with the same gloss 导致 ("Poor diet can lead to
   illness" / "The delay resulted in higher costs", pattern hint
   换 result in), but typing one where the other is stored graded
   wrong. Only the cause verb folds; the noun "the result in the
   table", physical "the road leads to the station" and the fixed
   phrase "as a result" stay distinct. */
{
  const ok = [
    ["Poor diet can lead to illness.",
     "Poor diet can result in illness."],
    ["The delay resulted in higher costs.",
     "The delay led to higher costs."],
    ["Lack of sleep can lead to poor concentration.",
     "Lack of sleep can result in poor concentration."],
    ["Failure to plan leads to problems.",
     "Failure to plan results in problems."],
    ["The introduction of bus lanes led to a reduction in journey times.",
     "The introduction of bus lanes resulted in a reduction in journey times."],
    ["which results in graduates failing to find suitable jobs",
     "which leads to graduates failing to find suitable jobs"],
    ["lead to", "result in"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `lead to/result in counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `result in/lead to counts: ${answer}`);
  }
  const bad = [
    ["The road leads to the station.",
     "The road results in the station."],
    ["She led the team to victory.",
     "She resulted in the team to victory."],
    ["The result in the table is clear.",
     "The lead to in the table is clear."],
    ["The results in the table are clear.",
     "The leads to in the table are clear."],
    ["as a result", "as a lead to"],
    ["result", "lead to"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/physical lead stays wrong: ${input}`);
}
console.log("lead-to-result-in regressions ok");

/* reduce-decrease: "reduce" (d77/d90 减少, "We should reduce plastic
   waste", pattern "We need to reduce costs") and "decrease" (d74
   减少；下降) share the gloss, but typing one where the other is
   stored graded wrong in both directions. Verb forms and
   "a reduction in" fold; "reduced to tears", "reduced form" and
   the compound "waste reduction" stay distinct. */
{
  const ok = [
    ["We should reduce plastic waste.",
     "We should decrease plastic waste."],
    ["Reduce sugar in your tea.", "Decrease sugar in your tea."],
    ["We need to reduce costs to make a profit.",
     "We need to decrease costs to make a profit."],
    ["Walking in nature reduces stress.",
     "Walking in nature decreases stress."],
    ["Strict measures reduced road accidents.",
     "Strict measures decreased road accidents."],
    ["Sales decreased last month.", "Sales reduced last month."],
    ["homework should be reduced", "homework should be decreased"],
    ["reduce", "decrease"],
    ["There has been a sharp reduction in prices.",
     "There has been a sharp decrease in prices."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `reduce/decrease counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `decrease/reduce counts: ${answer}`);
  }
  const bad = [
    ["She was reduced to tears.", "She was decreased to tears."],
    ["the reduced form", "the decreased form"],
    ["waste reduction", "waste decrease"],
    ["reduction", "reduces"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `idiom/compound reduce stays wrong: ${input}`);
}
console.log("reduce-decrease regressions ok");

/* protect-preserve: "protect" (d49/d76 保护, quiz "We must protect
   the environment", "It is essential to protect personal data") and
   "preserve" (d130 保护；保存, "Recordings help preserve songs") share
   the gloss 保护, but typing one where the other is stored graded
   wrong in both directions. Verb forms fold onto protect; the
   pickling sense ("preserved food") and the jam noun ("preserves on
   toast") stay distinct. */
{
  const ok = [
    ["We must protect the environment.",
     "We must preserve the environment."],
    ["It is essential to protect personal data.",
     "It is essential to preserve personal data."],
    ["Trees protect us from the sun.",
     "Trees preserve us from the sun."],
    ["Recordings help preserve songs that might otherwise be lost.",
     "Recordings help protect songs that might otherwise be lost."],
    ["She protects old buildings.", "She preserves old buildings."],
    ["The park was protected by law.", "The park was preserved by law."],
    ["protect", "preserve"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `protect/preserve counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `preserve/protect counts: ${answer}`);
  }
  const bad = [
    ["preserved food", "protected food"],
    ["strawberry preserves on toast", "strawberry protects on toast"],
    ["preserve", "protects"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `pickling/jam preserve stays wrong: ${input}`);
}
console.log("protect-preserve regressions ok");

// pass 65: welcome teardown — left-aligned brand row + headline,
// features as bare hairline rows, no centred onboarding template.
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(!app.includes('class="welcome-brand"'),
    "welcome interface deleted, straight into learning");
  assert.ok(css.includes("pass 65") &&
            css.includes(".welcome-features{background:none"),
    "welcome features de-carded to hairline rows");
}
console.log("pass 65 welcome teardown ok");

// pass 66: profile teardown — identity card, label-over-number
// stats, grouped edit rows, privacy menu row with value.
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = app.slice(app.indexOf("function renderProfile"),
    app.indexOf("function captureProfileInputs"));
  assert.ok(seg.includes('class="profile-id"') &&
            seg.includes('class="profile-stats"') &&
            seg.indexOf("${st.days}") < seg.indexOf("累计学习天数"),
    "profile identity card, pass 89 number over label");
  assert.ok(!seg.includes("stat-grid") && !seg.includes("btn-teal") &&
            seg.includes('class="big-start primary profile-save"'),
    "profile old stat grid / teal button gone, solid save");
  assert.ok(css.includes("pass 66") && css.includes(".profile-edit{"),
    "profile grouped edit rows");
}
console.log("pass 66 profile teardown ok");

// pass 67: lesson overview teardown — label-over-number stats,
// flat nine segments, done state indigo family not green.
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = app.slice(app.indexOf("function renderLessonOverview"),
    app.indexOf("function startFlow"));
  assert.ok(seg.includes('class="step-dots lesson-segs"') &&
            !seg.includes("hero-progress lesson-progress"),
    "lesson overview flat segments, old progress bar gone");
  assert.ok(seg.includes("lesson-meta") && !seg.includes("lesson-stats"),
    "lesson meta line, old stat columns gone (pass 87)");
  assert.ok(css.includes("pass 67") &&
            css.includes(".tl-item.done .tl-dot{background:#ECEBFF"),
    "done steps indigo family, not green");
}
console.log("pass 67 lesson overview teardown ok");

// pass 68: legal/about teardown — large title, lede, one grouped
// card per section, old single-card paragraph wall gone.
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = app.slice(app.indexOf("function renderLegal"),
    app.indexOf("function renderAccount"));
  assert.ok(seg.includes('class="page-title"') &&
            seg.includes('class="legal-lede"') &&
            seg.includes('class="legal-card"') &&
            !seg.includes("card legal-text legal-page"),
    "legal pages grouped sections, old single card gone");
  assert.ok(css.includes("pass 68") && css.includes(".legal-sec>h2{"),
    "legal section headings outside cards");
}
console.log("pass 68 legal teardown ok");

// pass 69: records teardown — grouped list rows, no table skeleton.
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = app.slice(app.indexOf("function renderRecords"),
    app.indexOf("function importNeedsConfirm"));
  assert.ok(seg.includes('class="rec-row"') &&
            seg.includes('class="rec-empty"') &&
            seg.includes('class="rec-action"') &&
            !seg.includes("<table") && !seg.includes("empty-cell"),
    "records grouped rows, table skeleton gone");
  assert.ok(css.includes("pass 69") && css.includes(".rec-row{"),
    "records list css present");
}
console.log("pass 69 records teardown ok");

// pass 70: privacy settings teardown — grouped lists, no paragraph wall.
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = app.slice(app.indexOf("function privacyCard"),
    app.indexOf("function renderProfile"));
  assert.ok(seg.includes('class="group-card privacy-group"') &&
            seg.includes("privacy-danger") &&
            !seg.includes("card privacy-page") &&
            seg.includes('data-act="delete-local"') &&
            !seg.includes('id="new-password"') &&
            seg.includes("只存在这台手机里"),
    "privacy grouped rows, old single card gone, actions kept");
  assert.ok(css.includes("pass 70") && css.includes(".privacy-row{"),
    "privacy list css present");
}
console.log("pass 70 privacy teardown ok");

// pass 71: bedtime teardown — now-playing row, time-only clock.
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = app.slice(app.indexOf("function renderBedtime"),
    app.indexOf("function bedtimeLoop"));
  assert.ok(seg.includes('id="bedtime-now"') &&
            seg.includes('class="bedtime-clock-row"') &&
            seg.includes('class="bedtime-idx"') &&
            !seg.includes("bedtime-kicker") &&
            seg.includes('data-act="bedtime-toggle"'),
    "bedtime now row + numbered playlist, centred kicker gone");
  assert.ok(css.includes("pass 71") && css.includes(".bedtime-now{"),
    "bedtime pass 71 css present");
}
console.log("pass 71 bedtime teardown ok");
// pass 72: mine teardown — sound value rows, no fold card.
{
  const seg = app.slice(app.indexOf("function renderMine()"),
    app.indexOf("function renderPrivacy()"));
  assert.ok(seg.includes('data-act="voice"') && seg.includes('class="menu-value"') &&
            seg.includes('data-act="test-sound"') && !seg.includes("声音与版本") &&
            !seg.includes('class="fold"'),
    "mine sound grouped value rows, fold gone");
  assert.ok(css.includes("pass 72") && css.includes(".menu-value{"),
    "mine pass 72 css present");
}
console.log("pass 72 mine teardown ok");

// pass 73: courses teardown — one summary card, grouped resources.
{
  const seg = app.slice(app.indexOf("function renderCourses()"),
    app.indexOf("const LEVELS"));
  assert.ok(seg.includes('course-all focus-panel') &&
            seg.includes('class="resource-list"') &&
            !seg.includes("course-continue") &&
            !seg.includes('class="opt resource-row"'),
    "courses summary card + grouped resource rows");
  assert.ok(css.includes("pass 73") && css.includes(".course-hero{"),
    "courses pass 73 css present");
}
console.log("pass 73 courses teardown ok");

/* stable-consistent: "stable" (d109 稳定的, "The number remained
   stable for five years", "Prices remain stable during the summer")
   and "consistent" (d180 一致的；稳定的, "Band 7 performance is
   consistent, not occasional", "Your stance must remain consistent
   from introduction to conclusion") share the gloss 稳定的, but
   typing one where the other is stored graded wrong in both
   directions. "consistent with ..." (与……一致) and the adverbs
   consistently/stably stay distinct. */
{
  const ok = [
    ["The number remained stable for five years.",
     "The number remained consistent for five years."],
    ["Prices remain stable during the summer.",
     "Prices remain consistent during the summer."],
    ["Band 7 performance is consistent, not occasional.",
     "Band 7 performance is stable, not occasional."],
    ["Your stance must remain consistent from introduction to conclusion.",
     "Your stance must remain stable from introduction to conclusion."],
    ["Prices were more stable this year.",
     "Prices were more consistent this year."],
    ["stable", "consistent"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `stable/consistent counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `consistent/stable counts: ${answer}`);
  }
  const bad = [
    ["The results are consistent with earlier findings.",
     "The results are stable with earlier findings."],
    ["consistent", "inconsistent"],
    ["consistent", "consistently"],
    ["stable", "stably"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `consistent-with/adverb stays wrong: ${input}`);
}
console.log("stable-consistent regressions ok");

/* customer-client: "customer" (d47 顾客；客户, "We answer customers'
   questions every day") and "client" (d74 客户, "We meet our clients
   every Monday") share the gloss 客户, but typing one where the other
   is stored graded wrong in both directions. "client-side" (technical)
   and "clientele" stay distinct. */
{
  const ok = [
    ["We answer customers' questions every day.",
     "We answer clients' questions every day."],
    ["We meet our clients every Monday.",
     "We meet our customers every Monday."],
    ["Good service brings customers back.",
     "Good service brings clients back."],
    ["customer", "client"],
    ["customers", "clients"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `customer/client counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `client/customer counts: ${answer}`);
  }
  const bad = [
    ["The client-side code runs in the browser.",
     "The customer-side code runs in the browser."],
    ["client", "clientele"],
    ["customer", "custom"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `client-side/clientele stays wrong: ${input}`);
}
console.log("customer-client regressions ok");

/* depart-leave: "depart" (d44 出发；离开, "Trains depart from this
   station every hour") and "leave" (d62 离开；落下, "He had left the
   office before six") are the same go-away verb, but typing one
   where the other is stored graded wrong. "leave me alone / leave
   a message", the bare terms and "departure/department" stay
   distinct. */
{
  const ok = [
    ["Trains depart from this station every hour.",
     "Trains leave from this station every hour."],
    ["The train departs at nine.", "The train leaves at nine."],
    ["He had left the office before six.",
     "He had departed the office before six."],
    ["We leave for London tomorrow.", "We depart for London tomorrow."],
    ["She is leaving early.", "She is departing early."],
    ["When does the bus leave", "When does the bus depart"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `depart/leave counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `leave/depart counts: ${answer}`);
  }
  const bad = [
    ["Leave me alone.", "Depart me alone."],
    ["Please leave a message.", "Please depart a message."],
    ["depart", "leave"],
    ["leave", "depart"],
    ["The departure board is over there.",
     "The leave board is over there."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `leave-alone/message/bare stays wrong: ${input}`);
}
console.log("depart-leave regressions ok");

/* topic-theme: "topic" (d93 主题；话题, "Choose a topic you know
   well") and "theme" (d133 主题, "A central theme of the novel is
   the cost of ambition") share the gloss 主题, but typing one where
   the other is stored graded wrong. Theme(s) folds onto topic(s) in
   a sentence; the fixed phrase "topic sentence" (主题句, d93/d171)
   and the bare terms stay distinct. */
{
  const ok = [
    ["Choose a topic you know well.",
     "Choose a theme you know well."],
    ["A central theme of the novel is the cost of ambition.",
     "A central topic of the novel is the cost of ambition."],
    ["The title tells you the topic.",
     "The title tells you the theme."],
    ["A good introduction states the topic clearly.",
     "A good introduction states the theme clearly."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `topic/theme counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `theme/topic counts: ${answer}`);
  }
  const bad = [
    ["Which is a good topic sentence?",
     "Which is a good theme sentence?"],
    ["topic", "theme"],
    ["theme", "topic"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `topic-sentence/bare stays wrong: ${input}`);
}
console.log("topic-theme regressions ok");

/* dramatic-significant: "dramatic" (d109 显著的；剧烈的, "There was a
   dramatic increase in costs") and "significant" (d117/d134/d164
   显著的；重要的, "There was a significant increase in online sales")
   share the gloss 显著的 for trend nouns, but typing one where the
   other is stored graded wrong, as did "rose significantly" for
   stored "rose dramatically". "dramatic headline" (戏剧性的),
   "significant role/factor" (重要的) and the bare terms stay
   distinct. */
{
  const ok = [
    ["There was a dramatic increase in costs.",
     "There was a significant increase in costs."],
    ["There was a significant increase in online sales.",
     "There was a dramatic increase in online sales."],
    ["After that, there was a dramatic decline.",
     "After that, there was a significant decline."],
    ["The number of visitors rose dramatically.",
     "The number of visitors rose significantly."],
    ["The difference was significant.",
     "The difference was dramatic."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `dramatic/significant counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `significant/dramatic counts: ${answer}`);
  }
  const bad = [
    ["A dramatic headline may exaggerate a small event.",
     "A significant headline may exaggerate a small event."],
    ["Education plays a significant role in reducing poverty.",
     "Education plays a dramatic role in reducing poverty."],
    ["A significant factor is the cost of housing.",
     "A dramatic factor is the cost of housing."],
    ["dramatic", "significant"],
    ["significant", "dramatic"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `headline/role/factor/bare stays wrong: ${input}`);
}
assert.ok(css.includes("pass 79") && css.includes(".tl-item.done .tl-dot.c0") && css.includes(".lesson-segs i.done"), "pass 79 indigo purge + glyph contrast");
assert.ok(css.includes("pass 83") && css.includes("body .menu-list button.menu-item:nth-child(n) span.ui-icon"), "pass 83 icon-tile specificity");
assert.ok(css.includes("pass 84") && css.includes(".rec-week") && css.includes("calc(var(--pct,0)*1%)") && app.includes("rec-summary"), "pass 84 records summary + mine identity + ring var fix");
assert.ok(css.includes("pass 82") && css.includes(".menu-list .menu-item:nth-child(n) .ui-icon") && css.includes("border-radius:20px"), "pass 82 monochrome specificity kill + iOS tokens");
assert.ok(css.includes("pass 81") && css.includes(".mine-hero .avatar-fallback") && css.includes("max-height:760px"), "pass 81 monochrome residuals + first-screen fit");
console.log("dramatic-significant regressions ok");

/* turn-down-refuse: "turn down" (d98 拒绝；调低, "She turned down
   the job offer", reading "turned down a place at a music school")
   and "refuse" (d104 拒绝） are the same reject verb before a noun
   object, but typing one where the other is stored graded wrong.
   "refuse to answer" (to-infinitive), "turn down the music"
   （调低）, "turn down the road" (literal) and the bare terms stay
   distinct. */
{
  const ok = [
    ["She turned down the job offer.",
     "She refused the job offer."],
    ["When Mei was eighteen, she turned down a place at a music school.",
     "When Mei was eighteen, she refused a place at a music school."],
    ["She turned the offer down.", "She refused the offer."],
    ["Do not turn down a good opportunity.",
     "Do not refuse a good opportunity."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `turn down/refuse counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `refuse/turn down counts: ${answer}`);
  }
  const bad = [
    ["He refused to answer the question.",
     "He turned down to answer the question."],
    ["Please turn down the music.",
     "Please refuse the music."],
    ["Turn down the road at the bank.",
     "Refuse the road at the bank."],
    ["turn down", "refuse"],
    ["refuse", "turn down"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `to-infinitive/volume/literal/bare stays wrong: ${input}`);
}
console.log("turn-down-refuse regressions ok");

/* gist-main-idea: "gist" (d153 大意, "Write the gist in three or
   four words") and "main idea" (d174 主旨；大意, "Match each
   paragraph with its main idea") are the same thing in
   reading/writing sentences, but typing one where the other is
   stored graded wrong. Bare terms and plain "idea" stay distinct. */
{
  const ok = [
    ["Write the gist in three or four words.",
     "Write the main idea in three or four words."],
    ["Match each paragraph with its main idea.",
     "Match each paragraph with its gist."],
    ["Skim the text first to get the main idea.",
     "Skim the text first to get the gist."],
    ["The main idea is stated in the first sentence.",
     "The gist is stated in the first sentence."],
    ["Each paragraph needs one main idea.",
     "Each paragraph needs one gist."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `gist/main idea counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `main idea/gist counts: ${answer}`);
  }
  const bad = [
    ["main idea", "gist"],
    ["gist", "main idea"],
    ["Write the gist in three or four words.",
     "Write the idea in three or four words."],
    ["He came up with a clever idea.",
     "He came up with a clever gist."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `bare term/plain idea stays wrong: ${input}`);
}
console.log("gist-main-idea regressions ok");

/* important-significant: "important" (d36 重要的, "Sleep is
   important for mental health", "You raise an important point") and
   "significant" in its 重要的 sense (d117/d134/d164, "Cost savings
   are significant for low-income families", "A significant factor
   is ...", "plays a significant role") graded wrong when swapped.
   Magnitude "significant increase" (显著增长), "significantly" and
   the bare terms stay distinct. */
{
  const ok = [
    ["Sleep is important for mental health.",
     "Sleep is significant for mental health."],
    ["Cost savings are significant for low-income families.",
     "Cost savings are important for low-income families."],
    ["A significant factor is the cost of housing.",
     "An important factor is the cost of housing."],
    ["Education plays a significant role in reducing poverty.",
     "Education plays an important role in reducing poverty."],
    ["You raise an important point.",
     "You raise a significant point."],
    ["The difference was significant.",
     "The difference was important."],
    ["Clarity is more important than complexity.",
     "Clarity is more significant than complexity."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `important/significant counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `significant/important counts: ${answer}`);
  }
  const bad = [
    ["significant", "important"],
    ["important", "significant"],
    ["There was a significant increase in online sales.",
     "There was an important increase in online sales."],
    ["A dramatic headline may exaggerate a small event.",
     "A significant headline may exaggerate a small event."],
    ["Education plays a significant role in reducing poverty.",
     "Education plays a dramatic role in reducing poverty."],
    ["The number of visitors rose significantly.",
     "The number of visitors rose importantly."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `magnitude/bare/adverb stays wrong: ${input}`);
}
console.log("important-significant regressions ok");

/* effect-impact: "effect" (d90/d110 影响；效果, "The new law had a
   good effect", "had little effect", "have a real effect on local
   climate") and "impact" (d110 影响, "has had a huge impact on
   education", "has an impact") graded wrong when swapped. "side
   effects" (d131), "special effects", idioms "in/take effect",
   "cause and effect", verb "effect change" and bare terms stay
   distinct. */
{
  const ok = [
    ["The new law had a good effect.",
     "The new law had a good impact."],
    ["The new law had little effect.",
     "The new law had little impact."],
    ["Technology has had a huge impact on education.",
     "Technology has had a huge effect on education."],
    ["Social media also has an impact.",
     "Social media also has an effect."],
    ["Planting trees can therefore have a real effect on local climate.",
     "Planting trees can therefore have a real impact on local climate."],
    ["Homework has no effect.", "Homework has no impact."],
    ["The effect was strongest among residents over sixty years old.",
     "The impact was strongest among residents over sixty years old."],
    ["The positive effects are more substantial in the long run.",
     "The positive impacts are more substantial in the long run."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `effect/impact counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `impact/effect counts: ${answer}`);
  }
  const bad = [
    ["Every new treatment carries some risk of side effects.",
     "Every new treatment carries some risk of side impacts."],
    ["effect", "impact"],
    ["impact", "effect"],
    ["effects", "impacts"],
    ["The new law is in effect now.",
     "The new law is in impact now."],
    ["The new law will take effect next month.",
     "The new law will take impact next month."],
    ["We discussed cause and effect.",
     "We discussed cause and impact."],
    ["The film uses special effects.",
     "The film uses special impacts."],
    ["They tried to effect change.",
     "They tried to impact change."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `side/idiom/bare stays wrong: ${input}`);
}
console.log("effect-impact regressions ok");

/* forecast-predict: verb "forecast" (d173 预测, "Forecast the answer
   type before the recording starts") and verb "predict" (d89/d168
   预测, "It is hard to predict the weather", d173 pattern "I predict
   answer types") graded wrong when swapped. Noun "weather forecast"
   / "the forecast says" (d35), "weather forecasting", plural noun
   "weather forecasts" and bare terms stay distinct. */
{
  const ok = [
    ["Before listening, I predict answer types and underline keywords.",
     "Before listening, I forecast answer types and underline keywords."],
    ["Forecast the answer type before the recording starts.",
     "Predict the answer type before the recording starts."],
    ["It is hard to predict the weather.",
     "It is hard to forecast the weather."],
    ["It is hard to predict exactly how work will change.",
     "It is hard to forecast exactly how work will change."],
    ["In the future, I predict that telemedicine will spread.",
     "In the future, I forecast that telemedicine will spread."],
    ["Predict the word type for each blank.",
     "Forecast the word type for each blank."],
    ["He predicts rain tomorrow.", "He forecasts rain tomorrow."],
    ["They predicted rain yesterday.", "They forecasted rain yesterday."],
    ["Forecasting the weather is hard.", "Predicting the weather is hard."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `forecast/predict counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `predict/forecast counts: ${answer}`);
  }
  const bad = [
    ["The weather forecast says it will be sunny.",
     "The weather predict says it will be sunny."],
    ["The forecast says it will be sunny on Saturday.",
     "The predict says it will be sunny on Saturday."],
    ["I hope the forecast is right.", "I hope the predict is right."],
    ["Weather forecasting is difficult.",
     "Weather predicting is difficult."],
    ["Weather forecasts are often wrong.",
     "Weather predicts are often wrong."],
    ["forecast", "predict"],
    ["predict", "forecast"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/bare stays wrong: ${input}`);
}
console.log("forecast-predict regressions ok");

// pass 85: courses catalog teardown + tab residual-blue fix.
{
  const seg = app.slice(app.indexOf("function renderCourses()"),
    app.indexOf("const LEVELS"));
  assert.ok(!seg.includes("今天的九步") && !seg.includes("steps-card"),
    "courses no longer repeats home nine steps");
  // pass 100 removed the catalog-head layer; overall progress lives
  // once in the continue card (course-overall + catalog-progress).
  assert.ok(app.includes("course-overall") && app.includes("catalog-progress") &&
            app.includes("catalog-main") && app.includes("个新词"),
    "catalog overall progress + two-line lesson rows");
  assert.ok(css.includes("pass 85") &&
            css.includes(".tabbar.tinting button.on"),
    "tab tinting beats .on residual blue");
}
console.log("pass 85 courses catalog + tab tint ok");
// pass 86: home teardown — no nine-step task list on home, segment
// progress inside hero, tab colour instant (no residual blue fade).
{
  const seg = app.slice(app.indexOf("function renderHome()"),
    app.indexOf("function renderCourses()"));
  assert.ok(seg.includes("这一课的九步") && seg.includes("step-done-check"),
            "pass 160 home nine-step icon rows restored");
  assert.ok(seg.includes("pass160-hero") && seg.includes("hero-next") &&
            seg.includes("big-start"), "hero ring+title+next+one button");
  assert.ok(css.includes("pass 86") && css.includes(".home-segs i.done") &&
            css.includes(".tabbar button{transition:transform"),
    "pass 86 segs + instant tab colour");
}
console.log("pass 86 home teardown ok");

/* flexible-adaptable: "flexible" (d166 灵活的, "My working hours are
   quite flexible", "flexible hours", "online learning is flexible",
   "a flexible vocabulary") and "adaptable" (d180 适应性强的；灵活的,
   "Adaptable language adjusts to topic and audience") graded wrong
   when swapped. Bare terms, flexibility/adaptability and adapt stay
   distinct. */
{
  const ok = [
    ["My working hours are quite flexible.",
     "My working hours are quite adaptable."],
    ["Adaptable language adjusts to topic and audience.",
     "Flexible language adjusts to topic and audience."],
    ["Flexible hours help parents balance work and childcare.",
     "Adaptable hours help parents balance work and childcare."],
    ["While online learning is flexible, classroom learning offers interaction.",
     "While online learning is adaptable, classroom learning offers interaction."],
    ["Paraphrasing requires a flexible vocabulary.",
     "Paraphrasing requires an adaptable vocabulary."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `flexible/adaptable counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `adaptable/flexible counts: ${answer}`);
  }
  const bad = [
    ["flexible", "adaptable"],
    ["adaptable", "flexible"],
    ["Flexibility allows parents to study after work.",
     "Adaptability allows parents to study after work."],
    ["Students adapt to new routines.",
     "Students flexible to new routines."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `bare/noun/verb stays wrong: ${input}`);
}
console.log("flexible-adaptable regressions ok");

/* claim-contend: "claim" (d104 声称, "He claimed that he had never
   seen the letter", "the witness claimed that he had seen the car
   at midnight") and "contend" (d161 主张；认为, "Some contend that
   homework should be abolished in primary schools") graded wrong
   when swapped before a that-clause. Noun claim/claims, claim it,
   contend with and the bare terms stay distinct. */
{
  const ok = [
    ["He claimed that he had never seen the letter.",
     "He contended that he had never seen the letter."],
    ["In court, the witness claimed that he had seen the car at midnight.",
     "In court, the witness contended that he had seen the car at midnight."],
    ["Some contend that homework should be abolished in primary schools.",
     "Some claim that homework should be abolished in primary schools."],
    ["The critic claims that the policy harms families.",
     "The critic contends that the policy harms families."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `claim/contend counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `contend/claim counts: ${answer}`);
  }
  const bad = [
    ["claim", "contend"],
    ["contend", "claim"],
    ["She rebutted his claim with evidence.",
     "She rebutted his contend with evidence."],
    ["An accurate paraphrase adds no new claims.",
     "An accurate paraphrase adds no new contends."],
    ["You can claim it at the desk.",
     "You can contend it at the desk."],
    ["Students contend with heavy workloads.",
     "Students claim with heavy workloads."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/bare/other-sense stays wrong: ${input}`);
}
console.log("claim-contend regressions ok");

/* highlight-emphasise: verb "highlight" (d106/d136 突出；强调,
   "The report highlights a serious problem", "Highlight only
   the evidence that supports the conclusion") and verb
   "emphasise" (d137 强调, "Speakers emphasise key points by
   repeating them") graded wrong when swapped before an object;
   American emphasizes/emphasizing too. Noun highlight/emphasis
   and the bare terms stay distinct. */
{
  const ok = [
    ["The report highlights a serious problem.",
     "The report emphasises a serious problem."],
    ["Speakers emphasise key points by repeating them.",
     "Speakers highlight key points by repeating them."],
    ["Highlight only the evidence that supports the conclusion.",
     "Emphasise only the evidence that supports the conclusion."],
    ["Proponents of remote work emphasise flexibility.",
     "Proponents of remote work highlight flexibility."],
    ["She emphasises it.", "She emphasizes it."],
    ["Emphasising key points helps.", "Highlighting key points helps."],
    ["The report highlighted a serious problem.",
     "The report emphasised a serious problem."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `highlight/emphasise counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `emphasise/highlight counts: ${answer}`);
  }
  const bad = [
    ["highlight", "emphasise"],
    ["emphasise", "highlight"],
    ["The highlight of the trip was the lake.",
     "The emphasise of the trip was the lake."],
    ["It was a real highlight.", "It was a real emphasise."],
    ["The course puts emphasis on speaking.",
     "The course puts highlight on speaking."],
    ["Watch the highlights of the match.",
     "Watch the emphasises of the match."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/bare stays wrong: ${input}`);
}
console.log("highlight-emphasise regressions ok");

// pass 87: lesson overview teardown — meta line, no stat columns.
{
  const seg = app.slice(app.indexOf("function renderLessonOverview"),
    app.indexOf("function startFlow"));
  assert.ok(seg.includes("lesson-hero") && seg.includes("lesson-state") &&
            seg.includes("lesson-steps") && !seg.includes("lesson-stats"),
    "lesson overview iOS detail skeleton");
  assert.ok(css.includes("pass 87") && css.includes(".lesson-meta{") &&
            css.includes(".lesson-hero .lesson-start{"),
    "pass 87 css present");
}
console.log("pass 87 lesson overview teardown ok");

// pass 88: done/rest teardown — summary card, no indigo tile.
{
  assert.ok(app.includes("done-v3") && app.includes("done-summary") &&
            app.includes("done-segs") && !app.includes('class="done-icon"'),
    "done/rest summary skeleton, old icon tile gone");
  assert.ok(css.includes("pass 88") && css.includes(".done-meta{"),
    "pass 88 css present");
}
console.log("pass 88 done/rest teardown ok");

// pass 89: profile teardown — identity card, stats under hairline.
{
  const seg = app.slice(app.indexOf("function renderProfile"),
    app.indexOf("function captureProfileInputs"));
  assert.ok(seg.includes("profile-v3") && seg.includes("本机资料") &&
            seg.includes("avatarHtml(84)"),
    "profile iOS identity skeleton");
  assert.ok(css.includes("pass 89") && css.includes(".profile-v2 .profile-stats{"),
    "pass 89 css present");
}
console.log("pass 89 profile teardown ok");

/* benefit-advantage 1.3.267: noun "benefit" (d131 益处, "The benefit
   of the vaccine...", d111/d120/d161 "the benefits are clear / both
   benefits and drawbacks / outweigh the benefits") and noun
   "advantage" (d72/d164 优点；优势, "One advantage is the low
   price", d112/d164 "the advantages outweigh the disadvantages")
   are the same noun in these stored sentences, but swapping them
   graded wrong. Only the noun folds: verb "benefit from / benefits
   everyone" and the bare terms stay distinct. */
{
  const ok = [
    ["One advantage is the low price.",
     "One benefit is the low price."],
    ["In conclusion, the advantages outweigh the disadvantages.",
     "In conclusion, the benefits outweigh the disadvantages."],
    ["Globalisation has both benefits and drawbacks.",
     "Globalisation has both advantages and drawbacks."],
    ["One significant benefit is low cost.",
     "One significant advantage is low cost."],
    ["The benefit of the vaccine far outweighs its small risk.",
     "The advantage of the vaccine far outweighs its small risk."],
    ["A clear advantage of online courses is flexibility.",
     "A clear benefit of online courses is flexibility."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `benefit/advantage counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `advantage/benefit counts: ${answer}`);
  }
  assert.ok(L.skeletonSentenceOk(
    "Globalisation has both advantages and drawbacks.",
    ["both benefits and drawbacks"]),
    "skeleton benefits accepts advantages");
  assert.ok(L.skeletonSentenceOk(
    "One benefit of public transport is that it reduces pollution.",
    ["advantage"]),
    "skeleton advantage accepts benefit");
  const bad = [
    ["benefit", "advantage"],
    ["advantage", "benefit"],
    ["Consumers benefit from lower prices.",
     "Consumers advantage from lower prices."],
    ["It benefits everyone.", "It advantages everyone."],
    ["Who benefits from this version of events?",
     "Who advantages from this version of events?"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `verb/bare stays wrong: ${input}`);
}
console.log("benefit-advantage regressions ok");

/* crime-offence 1.3.268: countable "offence" (d128 罪行；违法行为
   "Shoplifting is a relatively minor offence", pattern
   "proportionate to the offence") and countable "crime" (d81
   犯罪；罪行 "Stealing a car is a serious crime", "several crimes
   in our town") are the same noun, but swapping them graded wrong.
   Only the countable use folds: uncountable "Crime fell / reduce
   crime" cannot take "offence", and the bare terms stay distinct. */
{
  const ok = [
    ["Stealing a car is a serious crime.",
     "Stealing a car is a serious offence."],
    ["Shoplifting is a relatively minor offence.",
     "Shoplifting is a relatively minor crime."],
    ["Punishment should be proportionate to the offence.",
     "Punishment should be proportionate to the crime."],
    ["Last year, there were several crimes in our town.",
     "Last year, there were several offences in our town."],
    ["This does not mean serious crimes should receive light sentences.",
     "This does not mean serious offences should receive light sentences."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `crime/offence counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `offence/crime counts: ${answer}`);
  }
  assert.ok(L.skeletonSentenceOk(
    "Punishment should be proportionate to the crime.",
    ["proportionate to the offence"]),
    "skeleton offence accepts crime");
  const bad = [
    ["crime", "offence"],
    ["offence", "crime"],
    ["Crime fell after street lights improved.",
     "Offence fell after street lights improved."],
    ["Strong communities also reduce crime.",
     "Strong communities also reduce offence."],
    ["There is evidence that early support prevents crime.",
     "There is evidence that early support prevents offence."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `uncountable/bare stays wrong: ${input}`);
}
console.log("crime-offence regressions ok");


// pass 90: welcome teardown — solid blue brand, white grouped
// features, guest grouped row; indigo gradient gone from welcome.
{
  assert.ok(!app.includes("welcome-v2"),
    "welcome skeleton deleted");
  assert.ok(css.includes("pass 90: teardown — welcome page") &&
            css.includes(".welcome-v2 .welcome-features{background:var(--card)"),
    "welcome features white grouped card");
  assert.ok(css.includes(".welcome-v2 .welcome-guest{display:block") &&
            css.includes(".welcome-v2 .big-start.primary{width:100%;min-height:50px;border-radius:999px"),
    "welcome solid pill + guest grouped row");
}
console.log("pass 90 welcome teardown ok");

/* paraphrase-rephrase-reword 1.3.270: verb "paraphrase"
   (d135/d154/d169 改写；释义 "Paraphrase the question instead of
   copying it"), verb "rephrase" (d135/d169 重新措辞 "Please
   rephrase the question in simpler language", "Alone is rephrased
   as on their own") and verb "reword" (d176 换说法表达 "Reword
   when you forget an exact word") are the same verb, but swapping
   them graded wrong. Only the verb folds: noun "a paraphrase
   says..." cannot take "a rephrase", bare terms stay distinct. */
{
  const ok = [
    ["Please rephrase the question in simpler language.",
     "Please paraphrase the question in simpler language."],
    ["Paraphrase the question instead of copying it.",
     "Rephrase the question instead of copying it."],
    ["Rephrase the idea with a different sentence pattern.",
     "Paraphrase the idea with a different sentence pattern."],
    ["Alone is rephrased as on their own, keeping the same meaning.",
     "Alone is paraphrased as on their own, keeping the same meaning."],
    ["Paraphrasing requires a flexible vocabulary.",
     "Rephrasing requires a flexible vocabulary."],
    ["To paraphrase is to express the same idea in different words.",
     "To rephrase is to express the same idea in different words."],
    ["fluency i keep going and paraphrase instead of stopping",
     "fluency i keep going and rephrase instead of stopping"],
    ["Reword when you forget an exact word.",
     "Paraphrase when you forget an exact word."],
    ["Introduction paraphrases the claim and states the position.",
     "Introduction rephrases the claim and states the position."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `paraphrase/rephrase counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `rephrase/paraphrase counts: ${answer}`);
  }
  assert.ok(L.skeletonSentenceOk(
    "Please paraphrase the question in simpler language.",
    ["rephrase the question"]),
    "skeleton rephrase accepts paraphrase");
  const bad = [
    ["paraphrase", "rephrase"],
    ["rephrase", "paraphrase"],
    ["paraphrase", "reword"],
    ["A paraphrase says the same thing differently.",
     "A rephrase says the same thing differently."],
    ["An accurate paraphrase adds no new claims.",
     "An accurate rephrase adds no new claims."],
    ["The correct option is usually a paraphrase.",
     "The correct option is usually a rephrase."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/bare stays wrong: ${input}`);
}
console.log("paraphrase-rephrase-reword regressions ok");

// pass 91: resource detail teardown — grouped document sections.
{
  assert.ok(app.includes('class="res-sec"') && app.includes('class="res-sec-h"'),
    "resource grouped sections");
  assert.ok(css.includes("pass 91: teardown — resource detail") &&
            css.includes(".res-sec .res-speak button{min-height:44px"),
    "resource section cards + speak pills");
}
console.log("pass 91 resource teardown ok");

// pass 92: learning flow teardown — system blue, no indigo primaries.
{
  const tail = css.slice(css.indexOf("pass 92: teardown — learning flow"));
  assert.ok(tail.includes("button.vocab-next") && tail.includes("background:#007AFF") &&
            tail.includes("border-radius:999px") && !tail.includes("background:#4F46E5"),
    "flow primary solid system-blue pill, indigo gone");
}
console.log("pass 92 flow teardown ok");

/* tackle-address-handle-cross 1.3.273: deal with / handle (d90/d103)
   and tackle / address (d113/d163) share the gloss 处理；应对 but
   folded only in pairs, so cross swaps ("handle air pollution",
   "tackle stress", "complaints should be tackled") graded wrong.
   All four now meet on "handle" under the problem-object guard;
   noun address （地址）, addressing an audience/letter and bare
   "address" stay distinct. */
{
  const pairs = [
    ["Governments must tackle air pollution.",
     "Governments must handle air pollution."],
    ["Governments must tackle air pollution.",
     "Governments must deal with air pollution."],
    ["We need to address the housing shortage.",
     "We need to handle the housing shortage."],
    ["We need to address the housing shortage.",
     "We need to deal with the housing shortage."],
    ["How do you deal with stress?", "How do you tackle stress?"],
    ["How do you deal with stress?", "How do you address stress?"],
    ["Complaints should be handled politely.",
     "Complaints should be tackled politely."],
    ["Complaints should be handled politely.",
     "Complaints should be addressed politely."],
    ["She tackles the problem directly.",
     "She handles the problem directly."],
    ["They addressed the issue last year.",
     "They dealt with the issue last year."],
    ["Addressing a counterargument strengthens an essay.",
     "Handling a counterargument strengthens an essay."],
    ["tackle", "handle"],
    ["tackle", "deal with"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["Do not tell your address to a stranger.",
     "Do not tell your handle to a stranger."],
    ["She addressed the audience warmly.",
     "She handled the audience warmly."],
    ["She addressed the audience warmly.",
     "She tackled the audience warmly."],
    ["He addressed a letter to his teacher.",
     "He handled a letter to his teacher."],
    ["address", "handle"]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("tackle-address-handle-cross regressions ok");

/* opinion-viewpoint 1.3.274: "opinion" (d96) and "viewpoint" (d111)
   share the gloss 观点 and are stored in parallel possessive /
   qualified forms ("respect different opinions", "a reason for your
   opinion", "What is B's viewpoint?", "my own opinion", "official
   opinion", "personal opinion"), but swapping them there graded
   wrong. Guarded opinion(s) now folds to perspective(s), meeting the
   viewpoint fold; fact-from-opinion, without-opinion, bare forms
   and "in my viewpoint" stay distinct. */
{
  const pairs = [
    ["We should respect different opinions.",
     "We should respect different viewpoints."],
    ["Give a reason for your opinion.",
     "Give a reason for your viewpoint."],
    ["What is B's viewpoint?", "What is B's opinion?"],
    ["Your own opinion can appear in the introduction.",
     "Your own viewpoint can appear in the introduction."],
    ["I must not add my own opinion.",
     "I must not add my own viewpoint."],
    ["An editorial expresses the newspaper's official opinion.",
     "An editorial expresses the newspaper's official viewpoint."],
    ["Personal opinion has no place in a summary.",
     "Personal viewpoint has no place in a summary."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["It is hard to distinguish fact from opinion online.",
     "It is hard to distinguish fact from viewpoint online."],
    ["You can summarise without opinion.",
     "You can summarise without viewpoint."],
    ["opinion", "viewpoint"],
    ["In my opinion, reading is the best habit.",
     "In my viewpoint, reading is the best habit."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("opinion-viewpoint regressions ok");

/* pupil-student 1.3.276: "pupil" (d78 （中小学）学生 "The class has
   thirty pupils") and "student" (d1 学生 "There are thirty students
   in my class", "How many students are there?") are the same class
   headcount after a number / "many", but swapping them there graded
   wrong. Only the counted plural folds; bare terms and singular
   "I am a student" stay distinct. */
{
  const pairs = [
    ["The class has thirty pupils.", "The class has thirty students."],
    ["There are thirty students in my class.",
     "There are thirty pupils in my class."],
    ["How many students are there?", "How many pupils are there?"],
    ["The class has 30 pupils.", "The class has 30 students."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["pupil", "student"],
    ["student", "pupil"],
    ["I am a student.", "I am a pupil."],
    ["Students must follow the school rules.",
     "Pupils must follow the school rules."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("pupil-student regressions ok");

// pass 93: four-tab skeleton — no app-name bar at rest, catalog
// progress inside summary card, quiet empty rows.
{
  const tail = css.slice(css.indexOf("pass 93: teardown"));
  assert.ok(tail.includes("opacity:var(--scroll-p)") &&
    tail.includes(".catalog-summary") && tail.includes(".rec-empty{min-height:56px"),
    "pass 93 four-tab skeleton missing");
  // pass 100 superseded the catalog-summary head: overall progress
  // is reported once in the continue card, levels head the catalog.
  assert.ok(!app.includes('class="catalog-summary"'), "catalog summary head removed (pass 100)");
}
console.log("pass 93 four-tab skeleton ok");

// pass 94: mine teardown — no visibility pill, single-line rows,
// right-aligned values, level badge blue.
{
  const tail = css.slice(css.indexOf("pass 94: teardown"));
  const mine = app.slice(app.indexOf("function renderMine"), app.indexOf("function renderPrivacy"));
  assert.ok(tail.includes(".menu-value{margin-left:auto") &&
    tail.includes("details.catalog-level>summary .level-badge") &&
    !mine.includes("mine-vis") && mine.includes('class="menu-value">仅本机'),
    "pass 94 mine teardown missing");
}
console.log("pass 94 mine teardown ok");

// pass 95: records teardown — plain group titles, one inset
// grouped list for 成绩/学过/笔记/备份 with right values.
{
  const tail = css.slice(css.indexOf("pass 95: teardown"));
  const rec = app.slice(app.indexOf("function renderRecords"), app.indexOf("function importNeedsConfirm"));
  assert.ok(tail.includes(".rec-more-card{background:var(--card)") &&
    rec.includes('class="rec-more-card"') &&
    rec.includes('class="fold rec-fold"') &&
    !rec.includes('group-title">${uiIcon') &&
    rec.includes("更多记录"),
    "pass 95 records teardown missing");
}
console.log("pass 95 records teardown ok");

/* call-ring 1.3.279: "call" (d19 打电话 "Call me when you get
   home") and "ring" (d33 响铃；打电话） are the same phone verb with
   a person/place object ("Ring me...", "Mum rang me...", d58
   "call me back" / "ring me back"), but swapping them there graded
   wrong. Only the object use folds; bare terms, the sound sense
   ("the doorbell rang", "alarm clock ring", "ring the bell") and
   noun "video call" stay distinct. */
{
  const pairs = [
    ["Call me when you get home.", "Ring me when you get home."],
    ["Mum called me at nine o'clock.", "Mum rang me at nine o'clock."],
    ["I promise I will call you tonight.",
     "I promise I will ring you tonight."],
    ["Please ask her to call me back.",
     "Please ask her to ring me back."],
    ["Did Anna call you this morning?",
     "Did Anna ring you this morning?"],
    ["She called the bus company.", "She rang the bus company."],
    ["He called his son and asked for help.",
     "He rang his son and asked for help."],
    ["She calls me every Sunday.", "She rings me every Sunday."],
    ["Give me a call tonight.", "Give me a ring tonight."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["call", "ring"],
    ["The doorbell rang while we were eating.",
     "The doorbell called while we were eating."],
    ["When does the alarm clock ring?",
     "When does the alarm clock call?"],
    ["Ring the bell.", "Call the bell."],
    ["We have a video call with grandma every Sunday.",
     "We have a video ring with grandma every Sunday."],
    ["Call me when you get home.", "Ring you when you get home."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("call-ring regressions ok");

/* like-enjoy 1.3.281: "like" (d23 喜欢 "I like tea without sugar",
   "I like swimming") and "enjoy" (d23 享受；喜欢 "I enjoy dancing
   too", d67 "I enjoy learning English every day", d70 "I like my
   job" vs d166 "I quite enjoy my job") are the same verb with a
   noun/-ing object, but swapping them there graded wrong. Only
   the object use folds; bare terms, imperative "Enjoy your
   dinner!", reflexive "enjoy yourself", ungrammatical "enjoy to
   swim" and "I would like" (want) vs "I would enjoy" (pleasure)
   stay distinct. */
{
  const pairs = [
    ["I like tea without sugar.", "I enjoy tea without sugar."],
    ["I like swimming.", "I enjoy swimming."],
    ["I enjoy dancing too.", "I like dancing too."],
    ["We hope you will enjoy your trip.",
     "We hope you will like your trip."],
    ["I enjoy cooking for my family.",
     "I like cooking for my family."],
    ["I enjoy learning English every day.",
     "I like learning English every day."],
    ["In general, I like my job.", "In general, I enjoy my job."],
    ["She enjoys reading.", "She likes reading."],
    ["He doesn't like coffee.", "He doesn't enjoy coffee."],
    ["Do you enjoy running?", "Do you like running?"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["like", "enjoy"],
    ["Enjoy your dinner!", "Like your dinner!"],
    ["Did you enjoy yourself?", "Did you like yourself?"],
    ["I like to swim.", "I enjoy to swim."],
    ["I would like some rice, please.",
     "I would enjoy some rice, please."],
    ["What is the weather like today?",
     "What is the weather enjoy today?"]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("like-enjoy regressions ok");

// pass 96: courses teardown — one summary card (today + overall),
// plain level headers over inset lesson lists, no stacked cards.
{
  const tail = css.slice(css.indexOf("pass 96: teardown"));
  const courses = app.slice(app.indexOf("function renderCourses"),
    app.indexOf("function renderLessonOverview"));
  assert.ok(tail.includes(".courses-v2 .level-lessons{background:var(--card)") &&
    tail.includes(".course-overall{") &&
    courses.includes('class="courses-v2 four-v3 courses-v3 courses-v4 courses-v5 courses-v6 courses-v7 courses-v8 courses-v9 courses-v10 courses-v11 courses-v12 courses-v13 courses-v14 courses-v15 courses-v16 courses-v17 courses-v18 pass156"') &&
    courses.includes('class="course-overall"') &&
    courses.includes('class="level-lessons"') &&
    courses.includes('class="level-count"') &&
    !courses.includes("level-bar"),
    "pass 96 courses teardown missing");
}
console.log("pass 96 courses teardown ok");

// pass 97: home teardown — one summary card, no ring duplicating
// the nine segments, footnote inside, plain group title.
{
  const tail = css.slice(css.indexOf("pass 97: teardown"));
  const home = app.slice(app.indexOf("function renderHome"),
    app.indexOf("function renderCourses"));
  assert.ok(tail.includes(".home-v2 .home-hero-v2{") &&
    home.includes("home-hero home-hero-v2") &&
    home.includes("home-group-title") &&
    !home.includes("progress-ring") &&
    !home.includes("home-ring-row"),
    "pass 97 home teardown missing");
}
console.log("pass 97 home teardown ok");

/* now-currently: "now" (d10 现在 "I am busy now, call me later",
   "I am studying English now") and "currently" (d102 目前；现在
   "She is currently working in another city", "Currently I can
   only order coffee") are the same present-time adverb inside a
   clause, but swapping them there graded wrong. Only the
   in-clause adverb folds; bare terms, "right/just/from/until/by
   now", "now that" and "now and then" stay distinct;
   clause-edge "nowadays" joins the same canon form, mid-clause
   "nowadays" does not. */
{
  const pairs = [
    ["She is currently working in another city.",
     "She is now working in another city."],
    ["I am busy now, call me later.",
     "I am busy currently, call me later."],
    ["Currently I can only order coffee.",
     "Now I can only order coffee."],
    ["I am studying English now.",
     "I am studying English currently."],
    ["He can ride a bike now.", "He can ride a bike currently."],
    ["Is it open now?", "Is it open currently?"],
    ["Her hair is short now.", "Her hair is short currently."],
    ["Nowadays, people shop online.", "Now, people shop online."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["now", "currently"],
    ["currently", "now"],
    ["I need it right now.", "I need it right currently."],
    ["He left just now.", "He left just currently."],
    ["From now on, I will practise daily.",
     "From currently on, I will practise daily."],
    ["Nothing has changed until now.",
     "Nothing has changed until currently."],
    ["She should be home by now.",
     "She should be home by currently."],
    ["Now that I am older, I understand.",
     "Currently that I am older, I understand."],
    ["I play badminton now and then.",
     "I play badminton currently and then."],
    ["She is currently working in another city.",
     "She is nowadays working in another city."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("now-currently regressions ok");

// pass 98: records teardown — no lede/ring/icon-tile empty states,
// one summary card, 20px section headers.
{
  const tail = css.slice(css.indexOf("pass 98: teardown"));
  const rec = app.slice(app.indexOf("function renderRecords"), app.indexOf("function importNeedsConfirm"));
  assert.ok(tail.includes(".rec-summary-v2") && tail.includes(".rec-side-stats") &&
    rec.includes("rec-summary-v3") && rec.includes("rec-metrics") &&
    !rec.includes("rec-ring") && !rec.includes("错题、没记住的词和成绩") &&
    !rec.includes('rec-empty">${uiIcon'),
    "pass 98 records teardown missing");
}
console.log("pass 98 records teardown ok");

/* because-since: "because" (d60 因为) and causal "since" (d113
   因为；自从 "Since traffic is heavy, leave earlier") are the same
   causal conjunction before a present-tense clause, but swapping
   them there graded wrong. Only the causal present clause folds;
   temporal since + time point, past temporal clauses, ever since
   and the bare term stay distinct. */
{
  const pairs = [
    ["Since traffic is heavy, leave earlier.",
     "Because traffic is heavy, leave earlier."],
    ["I like the city because it is convenient.",
     "I like the city since it is convenient."],
    ["Since both measures cost money, which comes first?",
     "Because both measures cost money, which comes first?"],
    ["In general, people shop online mainly because it is convenient.",
     "In general, people shop online mainly since it is convenient."],
    ["We stayed home because the weather is bad.",
     "We stayed home since the weather is bad."],
    ["Since you are here, let us start.",
     "Because you are here, let us start."],
    ["Leave earlier since traffic is heavy.",
     "Leave earlier because traffic is heavy."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["I have lived here since 2020.", "I have lived here because 2020."],
    ["They have been looking for a flat since June.",
     "They have been looking for a flat because June."],
    ["Mei has been learning the piano since she was seven.",
     "Mei has been learning the piano because she was seven."],
    ["since", "because"],
    ["We have lived here since 2019.", "We have lived here because 2019."],
    ["I have been learning English since January.",
     "I have been learning English because January."],
    ["He stopped playing because of an injury.",
     "He stopped playing since of an injury."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("because-since regressions ok");

/* cope-with: "cope with" (d118 应对 "Exercise helps people cope
   with anxiety", pattern "cope with + 压力/问题") is the same
   处理；应对 verb set as deal with / handle / tackle / address
   (d90/d103/d113/d163), but swapping them before a problem object
   graded wrong. Only "cope with + problem object" (and the bare
   term, like bare tackle/deal with) folds onto "handle"; "cope"
   without "with" ("People who cope well") and the passive stay
   distinct. */
{
  const pairs = [
    ["Exercise helps people cope with anxiety.",
     "Exercise helps people deal with anxiety."],
    ["Exercise helps people cope with stress.",
     "Exercise helps people handle stress."],
    ["Personality influences how we cope with stress.",
     "Personality influences how we tackle stress."],
    ["How do you deal with stress?", "How do you cope with stress?"],
    ["She copes with pressure well.", "She handles pressure well."],
    ["They coped with the problem.", "They dealt with the problem."],
    ["Coping with anxiety takes time.", "Handling anxiety takes time."],
    ["cope", "handle"],
    ["cope with", "deal with"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["People who cope well design their surroundings to help them.",
     "People who handle well design their surroundings to help them."],
    ["Complaints should be handled politely.",
     "Complaints should be coped with politely."],
    ["Do not tell your address to a stranger.",
     "Do not tell your cope to a stranger."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("cope-with regressions ok");

/* imply-suggest: "imply" (d138 暗示 "The author may imply that the
   policy has failed", pattern "This implies that..., rather than...")
   and evidence-subject "suggest" (d138 表明；暗示 "The data suggest
   a link", d139 "Studies suggest that...") share the gloss 暗示 in
   the same lesson, but swapping them graded wrong. Only the
   evidence/text-subject use with a that-clause or noun object folds
   onto "suggest"; person-suggestion "suggested leaving / suggested
   that we leave", the bare terms and "implication" stay distinct. */
{
  const pairs = [
    ["This implies that she was angry rather than tired.",
     "This suggests that she was angry rather than tired."],
    ["The author may imply that the policy has failed.",
     "The author may suggest that the policy has failed."],
    ["The data suggest a link between income and health.",
     "The data imply a link between income and health."],
    ["Studies suggest that sleep improves memory.",
     "Studies imply that sleep improves memory."],
    ["The word wasteful suggests a negative attitude.",
     "The word wasteful implies a negative attitude."],
    ["The evidence suggests that regular exercise improves memory.",
     "The evidence implies that regular exercise improves memory."],
    ["Overall, the trend suggests a shift towards greener transport.",
     "Overall, the trend implies a shift towards greener transport."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(L.skeletonSentenceOk(
    "This suggests that she was angry rather than tired.",
    ["this", "implies", "that", "rather", "than"]));
  const bad = [
    ["He suggested leaving earlier.", "He implied leaving earlier."],
    ["She suggested that we leave early.",
     "She implied that we leave early."],
    ["imply", "suggest"],
    ["The policy has implications for small businesses.",
     "The policy has suggestions for small businesses."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("imply-suggest regressions ok");

// pass 99: mine teardown — one account card, no 账号 group title.
{
  const mine = app.slice(app.indexOf("function renderMine"),
    app.indexOf("function renderPrivacy"));
  assert.ok(!mine.includes('mine-group-title">账号'),
    "pass 99 mine teardown missing");
  assert.ok(css.includes("pass 99: teardown"), "pass 99 css missing");
}
console.log("pass 99 mine teardown ok");

// pass 100: courses teardown — compact continue card, overall
// progress once, bedtime + resources one grouped card.
{
  const courses = app.slice(app.indexOf("function renderCourses"),
    app.indexOf("function renderLessonOverview"));
  assert.ok(courses.includes("course-all") &&
    courses.includes("course-overall") &&
    courses.includes("courses-more") &&
    courses.includes("courses-footnote") &&
    !courses.includes('class="catalog-summary"') &&
    !courses.includes("catalog-total"),
    "pass 100 courses teardown missing");
  assert.ok(css.includes("pass 100: teardown"), "pass 100 css missing");
}
console.log("pass 100 courses teardown ok");

/* arrange-schedule 1.3.290: "arrange" (d92 安排, stored "Could we
   arrange a meeting next week?") and "schedule" (d149 时间表；安排)
   are the same verb before a meeting/time noun, but typing one where
   the other is stored graded wrong. Only the verb + noun-object use
   folds: noun "the schedule shows...", bare words, and
   "schedule to meet" (arrange to meet is the taught pattern) stay
   distinct. */
{
  const pairs = [
    ["Could we arrange a meeting next week?",
     "Could we schedule a meeting next week?"],
    ["Yes, let us arrange a time. How about Saturday evening?",
     "Yes, let us schedule a time. How about Saturday evening?"],
    ["We arranged an appointment for Monday.",
     "We scheduled an appointment for Monday."],
    ["She arranges interviews every Friday.",
     "She schedules interviews every Friday."],
    ["They are arranging a visit tomorrow.",
     "They are scheduling a visit tomorrow."],
    ["The meeting is arranged for Monday.",
     "The meeting is scheduled for Monday."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["The schedule shows buses every twenty minutes.",
     "The arrange shows buses every twenty minutes."],
    ["Follow your schedule even under pressure.",
     "Follow your arrange even under pressure."],
    ["Let us arrange to meet on Saturday.",
     "Let us schedule to meet on Saturday."],
    ["arrange", "schedule"]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("arrange-schedule regressions ok");

// pass 101: home teardown — progress reported once (segments +
// one quiet next-step line), meta on the kicker row, footnote
// under the card, tonight/tomorrow plain single-line rows.
{
  const tail = css.slice(css.indexOf("pass 101: teardown"));
  const home = app.slice(app.indexOf("function renderHome"),
    app.indexOf("function renderCourses"));
  assert.ok(tail.includes(".home-rows{") &&
    tail.includes(".home-row-label{") &&
    home.includes("home-rows") &&
    home.includes("home-row-text") &&
    !home.includes("home-steps-num") &&
    !home.includes("home-tiles") &&
    !home.includes("tile-icon"),
    "pass 101 home teardown missing");
}
console.log("pass 101 home teardown ok");

// pass 102: all four tabs, one new skeleton together.
{
  const tail = css.slice(css.indexOf("pass 102: FOUR tabs"));
  assert.ok(tail.includes(".four-v3 .page-title") &&
    tail.includes("linear-gradient(150deg,#0A84FF") &&
    tail.includes("min-height:64px") &&
    (app.match(/four-v3/g) || []).length >= 4,
    "pass 102 four-tab skeleton missing");
}
console.log("pass 102 four-tab skeleton ok");

// pass 103: records teardown — one 待复习 grouped card, band
// reports 本周学习 instead of duplicating accuracy, blue-band
// secondary text white, 更多 rows carry icon tiles.
{
  const tail = css.slice(css.indexOf("pass 103: teardown"));
  const rec = app.slice(app.indexOf("function renderRecords"),
    app.indexOf("function importNeedsConfirm"));
  assert.ok(tail.includes(".rec-review-card") &&
    tail.includes("body .four-v3 .home-next span") &&
    rec.includes("待复习") && rec.includes("rec-subhead") &&
    rec.includes("累计分钟") && rec.includes('uiIcon("chart")') &&
    !rec.includes("<span>做题答对</span>"),
    "pass 103 records teardown missing");
}
console.log("pass 103 records teardown ok");
assert.ok(css.includes("body .four-v3 span.ui-icon svg"), "pass 103 tile glyph fix missing");
assert.ok(css.includes("body .four-v3 details.fold:nth-of-type(n)>summary span.ui-icon svg"), "pass 103 tile specificity fix missing");

/* begin-start 1.3.292: "start" (d30 开始, stored "The lesson starts
   at nine") and "begin" (stored "Every study begins with a
   question" / "the show began") are the same verb, but typing one
   where the other is stored graded wrong. Only verb forms fold:
   noun "the beginning of...", "a good start" and bare terms stay
   distinct. */
{
  const pairs = [
    ["The lesson starts at nine.", "The lesson begins at nine."],
    ["No sooner had we arrived than the show began.",
     "No sooner had we arrived than the show started."],
    ["Every study begins with a question.",
     "Every study starts with a question."],
    ["We will start tomorrow.", "We will begin tomorrow."],
    ["They are starting now.", "They are beginning now."],
    ["It has started to rain.", "It has begun to rain."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["start", "begin"],
    ["The beginning of the story is sad.",
     "The starting of the story is sad."],
    ["It was a good start.", "It was a good begin."],
    ["Read from the start.", "Read from the begin."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("begin-start regressions ok");
/* speak-talk 1.3.294: "speak" (d22 说话, stored "Please speak
   slowly") and "talk" (d25 谈话, stored "They talk about football")
   are the same verb before to/about/with or a manner adverb, but
   typing one where the other is stored graded wrong. Only that use
   folds: language object "speak English", noun "a talk", and the
   bare terms stay distinct. */
{
  const pairs = [
    ["Please speak slowly.", "Please talk slowly."],
    ["They talk about football.", "They speak about football."],
    ["I need to talk to you.", "I need to speak to you."],
    ["She talks to her mother every day.", "She speaks to her mother every day."],
    ["We talked about the plan yesterday.", "We spoke about the plan yesterday."],
    ["He is talking with his teacher.", "He is speaking with his teacher."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["speak", "talk"],
    ["Can you speak English?", "Can you talk English?"],
    ["She gave a talk at school.", "She gave a speak at school."],
    ["I like the talk show.", "I like the speak show."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("speak-talk regressions ok");

// pass 104: mine teardown — standalone identity band, quiet
// 13px section heads, distinct legal glyphs.
{
  const tail = css.slice(css.indexOf("pass 104: teardown"));
  const mine = app.slice(app.indexOf("function renderMine"),
    app.indexOf("function renderPrivacy"));
  assert.ok(tail.includes(".mine-band") && tail.includes(".mine-quiet-head") &&
    mine.includes("mine-v4") && mine.includes("数据与隐私") &&
    mine.includes("legal-link") && !mine.includes("mine-account-card") &&
    !mine.includes("mine-group-title"),
    "pass 104 mine teardown missing");
}
console.log("pass 104 mine teardown ok");

// pass 105: courses teardown — band is today only, overall
// progress heads the catalog once, every level one white card,
// 更多 quiet head.
{
  const tail = css.slice(css.indexOf("pass 105: teardown"));
  const courses = app.slice(app.indexOf("function renderCourses"),
    app.indexOf("function renderLessonOverview"));
  assert.ok(tail.includes(".courses-v3 .course-overall") &&
    tail.includes(".courses-v3 details.catalog-level") &&
    tail.includes(".courses-quiet-head") &&
    courses.includes("courses-v3") &&
    courses.includes("courses-quiet-head") &&
    courses.includes("course-overall") &&
    !courses.includes("courses-group-title"),
    "pass 105 courses teardown missing");
}
console.log("pass 105 courses teardown ok");
// pass 105 fix: meta white on blue, last level card rounded.
{
  const tail = css.slice(css.indexOf("pass 105 fix"));
  assert.ok(tail.includes(".courses-v3 .course-hero-v2 .course-hero-meta") &&
    tail.includes("details.catalog-level:last-of-type"),
    "pass 105 fix missing");
}
console.log("pass 105 fix ok");
/* big-large: "big" (d18 大的, stored "They live in a big house")
   and "large" (stored "Africa is a large continent" / "A large
   proportion of students...") are the same size adjective, but
   typing one where the other is stored graded wrong. Only the
   attributive/predicative use folds: bare terms, idioms "at
   large / by and large", size label "medium and large" and
   "largely" stay distinct. */
{
  const pairs = [
    ["They live in a big house.", "They live in a large house."],
    ["Africa is a large continent.", "Africa is a big continent."],
    ["A large proportion of students work part-time.",
     "A big proportion of students work part-time."],
    ["It is worth waiting a day before making a large purchase.",
     "It is worth waiting a day before making a big purchase."],
    ["She works for a large bank.", "She works for a big bank."],
    ["Your kitchen is big.", "Your kitchen is large."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["big", "large"],
    ["The prisoner is still at large.", "The prisoner is still at big."],
    ["By and large, it works.", "By and big, it works."],
    ["We have medium and large.", "We have medium and big."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("big-large regressions ok");
/* buy-purchase: "buy" (d18 买, stored "I want to buy a new
   phone") and "purchase" are the same verb — the course itself
   teaches "'Purchase' is a formal synonym for 'buy'" (d135) and
   stores "making a large purchase" (d129) — but typing one where
   the other is stored graded wrong. Only the verb (and noun
   "a large purchase/buy") folds: the mention sentence,
   "purchase price", "the purchase of..." and the bare terms
   stay distinct. */
{
  const pairs = [
    ["I want to buy a new phone.", "I want to purchase a new phone."],
    ["It is worth waiting a day before making a large purchase.",
     "It is worth waiting a day before making a large buy."],
    ["She bought a ticket yesterday.", "She purchased a ticket yesterday."],
    ["They buy fresh food every week.", "They purchase fresh food every week."],
    ["He is buying a house.", "He is purchasing a house."],
    ["We have bought enough rice.", "We have purchased enough rice."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["buy", "purchase"],
    ["'Purchase' is a formal synonym for 'buy'.",
     "'Buy' is a formal synonym for 'purchase'."],
    ["The purchase price is high.", "The buy price is high."],
    ["The purchase of the house took a month.",
     "The buy of the house took a month."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("buy-purchase regressions ok");

// pass 106: home teardown — step pill, inset next-step row,
// footnote inside the band, quiet head, icon tiles below.
{
  const tail = css.slice(css.indexOf("pass 106: teardown"));
  const home = app.slice(app.indexOf("function renderHome"),
    app.indexOf("function renderCourses"));
  assert.ok(tail.includes(".home-step-pill") &&
    tail.includes(".home-quiet-head") &&
    home.includes("home-v3") && home.includes("home-step-pill") &&
    home.includes("home-quiet-head") &&
    home.includes('uiIcon("moon")') && home.includes("home-tomorrow") &&
    !home.includes("已完成 ${done}/${STEPS.length} 步</span>"),
    "pass 106 home teardown missing");
}
console.log("pass 106 home teardown ok");

/* choose-select: "choose" (d64 选择, stored "Choose a topic you
   know well" d93 / "Which subjects will you choose next year?"
   d78) and "select" (stored "Writers should select the main
   trends" d115, dictation "Then select key points" d156) are the
   same transitive verb, but typing one where the other is stored
   graded wrong. Only that use folds: "choose to stay",
   adjectival "a select few", the bare terms and nouns
   "choice" vs "selection" stay distinct. */
{
  const pairs = [
    ["Writers should select the main trends and compare categories.",
     "Writers should choose the main trends and compare categories."],
    ["Then select key points: start, peak and end.",
     "Then choose key points: start, peak and end."],
    ["Choose a topic you know well.", "Select a topic you know well."],
    ["Which subjects will you choose next year?",
     "Which subjects will you select next year?"],
    ["She chose the red dress.", "She selected the red dress."],
    ["He is choosing a gift for his mother.",
     "He is selecting a gift for his mother."],
    ["The winner was selected yesterday.",
     "The winner was chosen yesterday."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["choose", "select"],
    ["She chose to stay at home.", "She selected to stay at home."],
    ["Only a select few were invited.", "Only a choose few were invited."],
    ["Her choice was clear.", "Her selection was clear."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("choose-select regressions ok");

// pass 107: records teardown — kicker + 待复习 pill, streak owns
// the band, inset stats row, quiet heads like the other tabs.
{
  const tail = css.slice(css.indexOf("pass 107: teardown"));
  const rec = app.slice(app.indexOf("function renderRecords"),
    app.indexOf("function importNeedsConfirm"));
  assert.ok(tail.includes(".rec-review-pill") &&
    tail.includes(".rec-quiet-head") &&
    rec.includes("records-v4") && rec.includes("records-v6") &&
    rec.includes("rec-metrics") && rec.includes("rec-quiet-head") &&
    !rec.includes("rec-review-pill") &&
    !rec.includes('<h2 class="group-title">待复习') &&
    !rec.includes('<h2 class="group-title">更多记录'),
    "pass 107 records teardown missing");
}
console.log("pass 107 records teardown ok");

/* sick-ill: "sick" (d6 生病的, stored "Tom is sick today" /
   "The doctor helps sick people" d14) and "ill" (stored "If you
   feel ill" d36, "he was ill" d60, dictation "She said that she
   was ill" d65, "make you ill" d77) are the same adjective for
   being unwell, but typing one where the other is stored graded
   wrong. Only that use folds: "sick of", "sick leave",
   "ill health" and the bare terms stay distinct. */
{
  const pairs = [
    ["Tom is sick today, he is at home.",
     "Tom is ill today, he is at home."],
    ["If you feel ill, you should rest and tell a worker.",
     "If you feel sick, you should rest and tell a worker."],
    ["He stayed home because he was ill.",
     "He stayed home because he was sick."],
    ["She said that she was ill.", "She said that she was sick."],
    ["Too much stress can make you ill.",
     "Too much stress can make you sick."],
    ["The doctor helps sick people.", "The doctor helps ill people."],
    ["You look ill. You should see a doctor.",
     "You look sick. You should see a doctor."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["sick", "ill"],
    ["I am sick of waiting.", "I am ill of waiting."],
    ["She took sick leave yesterday.", "She took ill leave yesterday."],
    ["He retired because of ill health.",
     "He retired because of sick health."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("sick-ill regressions ok");
assert.ok(css.includes("pass 107 fix") &&
  css.slice(css.indexOf("pass 107 fix")).includes("flex-direction:row"),
  "pass 107 fix missing");
console.log("pass 107 fix ok");

// pass 108: mine teardown — centred Contacts profile band,
// account pill, white capsule action, value pills, brand footer.
{
  const tail = css.slice(css.indexOf("pass 108: teardown"));
  const mine = app.slice(app.indexOf("function renderMine"),
    app.indexOf("function renderPrivacy"));
  assert.ok(tail.includes(".mine-v5 .mine-band") &&
    tail.includes(".mine-account-pill") &&
    tail.includes(".mine-band-action") &&
    mine.includes("mine-v5") && mine.includes("avatarHtml(56)") &&
    mine.includes("mine-brand-mark") &&
    mine.includes("mine-band-chev"),
    "pass 108 mine teardown missing");
}
console.log("pass 108 mine teardown ok");

/* sad-unhappy: "sad" (d26 难过的, stored "She feels sad when it
   rains" / "She was sad because she had lost her phone") and
   "unhappy" (d99 不开心的, stored "She felt unhappy about the
   result") are the same predicative adjective, but typing one
   where the other is stored graded wrong. Only that use folds:
   "a sad movie", the d99 prefix lesson "you get unhappy" and
   the bare terms stay distinct. */
{
  const pairs = [
    ["She feels sad when it rains.",
     "She feels unhappy when it rains."],
    ["She felt unhappy about the result.",
     "She felt sad about the result."],
    ["She was sad because she had lost her phone.",
     "She was unhappy because she had lost her phone."],
    ["He felt alone and sad.", "He felt alone and unhappy."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["sad", "unhappy"],
    ["It is a sad movie.", "It is an unhappy movie."],
    ["Add un- to happy and you get unhappy, its opposite.",
     "Add un- to happy and you get sad, its opposite."],
    ["She told us the sad news.", "She told us the unhappy news."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("sad-unhappy regressions ok");

/* study-learn-language: "study" (d9 学习, stored "I study English
   for one hour a day" / "I am studying English now" d25 / "I
   studied English for an hour last night" d31) and "learn" (d30
   学习；学会, stored "She is going to learn English" / "Learning a
   language takes time" d48 / "interested in learning French" d67)
   are the same verb before a language object, but typing one
   where the other is stored graded wrong. Only that use folds:
   "study hard", "Children learn fast", "learn from...", the noun
   "the study", degree-subject "study engineering" and the bare
   terms stay distinct. */
{
  const pairs = [
    ["I study English for one hour a day.",
     "I learn English for one hour a day."],
    ["I am studying English now.", "I am learning English now."],
    ["She is going to learn English.",
     "She is going to study English."],
    ["I studied English for an hour last night.",
     "I learned English for an hour last night."],
    ["Learning a language takes time.",
     "Studying a language takes time."],
    ["She is interested in learning French.",
     "She is interested in studying French."],
    ["He studies English every day.", "He learns English every day."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["study", "learn"],
    ["If you study hard, you will pass the exam.",
     "If you learn hard, you will pass the exam."],
    ["Children learn fast.", "Children study fast."],
    ["Learn from every mistake you make.",
     "Study from every mistake you make."],
    ["The study was based on a sample of 500 students.",
     "The learn was based on a sample of 500 students."],
    ["I want to study engineering at university.",
     "I want to learn engineering at university."]
  ];
  for (const [a, b] of bad) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("study-learn-language regressions ok");

// pass 109: courses teardown — step pill + inset next row,
// overall white overview card with A1→C1 route, level tracks.
{
  const tail = css.slice(css.indexOf("pass 109: teardown"));
  const courses = app.slice(app.indexOf("function renderCourses"),
    app.indexOf("function renderLessonOverview"));
  assert.ok(tail.includes(".courses-v4 .course-overall-card") &&
    tail.includes(".courses-v4 .level-track") &&
    tail.includes(".courses-v4 .course-next-row") &&
    courses.includes("courses-v4") &&
    courses.includes("course-all") &&
    courses.includes("level-track"),
    "pass 109 courses teardown missing");
}
console.log("pass 109 courses teardown ok");

// friends （好友）: search only public profiles, request/accept/delete
// request shapes, no self-add, duplicate/private errors in Chinese,
// UI entry points present, schema has pair-unique + party RLS.
{
  const me = "11111111-1111-1111-1111-111111111111";
  const other = "22222222-2222-2222-2222-222222222222";
  const store = new Map([[Account.SESSION_KEY, JSON.stringify({
    access_token: "tok", refresh_token: "ref",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: me, email: "a@b.c" } })]]);
  const calls = [];
  let failMode = "";
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) },
      fetch: async (url, opts) => {
        calls.push({ url, method: (opts && opts.method) || "GET",
                     body: opts && opts.body ? JSON.parse(opts.body) : null });
        if (failMode === "dup")
          return { ok: false, status: 409, text: async () =>
            JSON.stringify({ message: "duplicate key value violates unique constraint friendships_pair_unique" }) };
        if (failMode === "rls")
          return { ok: false, status: 403, text: async () =>
            JSON.stringify({ message: "new row violates row-level security policy" }) };
        const body = url.includes("/rest/v1/profiles")
          ? [{ user_id: other, nickname: "小明", bio: "", avatar_data: "",
               visibility: "public", stats_summary: { days: 3 } }]
          : url.includes("/rest/v1/friendships") && (!opts || !opts.method || opts.method === "GET")
            ? [{ id: "f1", requester: other, addressee: me, status: "pending" }]
            : [{ id: "f1", requester: me, addressee: other, status: "pending" }];
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      } });
  const found = await acct.searchProfiles("小明");
  assert.equal(found.length, 1, "search finds public profile");
  assert.ok(calls.at(-1).url.includes("visibility=eq.public") &&
    calls.at(-1).url.includes("user_id=neq." + me) &&
    decodeURIComponent(calls.at(-1).url).includes("nickname=ilike.*小明*"),
    "search filters public + excludes self");
  assert.deepEqual(await acct.searchProfiles("  "), [], "empty search no-op");
  const rows = await acct.listFriendships();
  assert.equal(rows[0].status, "pending", "list friendships");
  assert.ok(decodeURIComponent(calls.at(-1).url).includes(
    "or=(requester.eq." + me + ",addressee.eq." + me + ")"),
    "list only own friendships");
  await acct.sendFriendRequest(other);
  assert.equal(calls.at(-1).method, "POST");
  assert.deepEqual(calls.at(-1).body,
    { requester: me, addressee: other, status: "pending" },
    "send request body");
  await assert.rejects(acct.sendFriendRequest(me), /不能加自己/,
    "self-add blocked client-side");
  failMode = "dup";
  await assert.rejects(acct.sendFriendRequest(other), /已经申请过/,
    "duplicate request Chinese message");
  failMode = "rls";
  await assert.rejects(acct.sendFriendRequest(other), /没有公开/,
    "private target Chinese message");
  failMode = "";
  await acct.acceptFriendRequest("f1");
  assert.equal(calls.at(-1).method, "PATCH");
  assert.ok(calls.at(-1).url.includes("addressee=eq." + me) &&
    calls.at(-1).url.includes("status=eq.pending"),
    "accept only own incoming pending");
  await acct.deleteFriendship("f1");
  assert.equal(calls.at(-1).method, "DELETE", "reject/withdraw/remove deletes row");
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  for (const needle of ['data-view="friends"', "friend-band-code",
      "friend-feature-card", "和朋友互相督促"])
    assert.ok(!appJs.includes(needle), "friends UI deleted: no " + needle);
  assert.ok(appJs.includes("renderFriends") && appJs.includes("never triggered"),
    "friends code retained dormant, no entry");
  const schema = fs.readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
  for (const needle of ["create table if not exists public.friendships",
      "friendships_pair_unique", "least(requester, addressee)",
      "friendship insert requester", "visibility = 'public'",
      "friendship accept addressee", "is_accepted_friend",
      // Accept must not rewrite requester/addressee: column-level
      // UPDATE(status) only, else addressee could PATCH requester to
      // a victim and forge an accepted friendship (private-profile read).
      "grant update (status) on public.friendships to authenticated"])
    assert.ok(schema.includes(needle), "schema has " + needle);
  const migration = fs.readFileSync(
    path.join(root, "supabase/friendships-migration.sql"), "utf8");
  assert.ok(migration.includes(
    "grant update (status) on public.friendships to authenticated"),
    "migration restricts friendship update to status column");
  // is_accepted_friend is security-definer and PostgREST-exposed with
  // default PUBLIC execute: without a caller check, anyone (even anon)
  // could RPC-probe whether any two user ids are accepted friends.
  // The profiles RLS policy calls it as is_accepted_friend(auth.uid(),
  // user_id), so requiring the caller to be one of the two parties
  // keeps the policy working and makes third-party probes false.
  for (const sql of [schema, migration]) {
    assert.ok(sql.includes("auth.uid() = a or auth.uid() = b"),
      "is_accepted_friend only answers for a party to the pair");
    assert.ok(sql.includes(
      "revoke all on function public.gen_friend_code() from public, anon"),
      "gen_friend_code not anon-callable");
  }
}
console.log("friends regressions ok");

// 起步说号: random fixed code, exact lookup, private minimal, copy UI.
{
  const store = new Map();
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) },
      fetch: async () => ({ ok: true, status: 200,
        text: async () => "[]" }) });
  const codes = new Set();
  for (let i = 0; i < 200; i++) {
    const c = acct.generateFriendCode();
    assert.match(c, /^[A-HJ-KM-NP-Z2-9]{8}$/, "code charset/length");
    codes.add(c);
  }
  assert.ok(codes.size > 190, "codes are random, not sequential");
  assert.equal(acct.formatFriendCode("7K3M9QX2"), "QS-7K3M-9QX2");
  assert.equal(acct.normalizeFriendCode("qs-7k3m-9qx2"), "7K3M9QX2");
  assert.equal(acct.normalizeFriendCode("7K3M 9QX2"), "7K3M9QX2");
  // Full-width IME input (same trap as email/password/notes): a code
  // typed ＱＳ－７Ｋ３Ｍ－９ＱＸ２ used to normalize to "" and fall
  // through to nickname search, which then blamed a private profile.
  assert.equal(acct.normalizeFriendCode("ＱＳ－７Ｋ３Ｍ－９ＱＸ２"), "7K3M9QX2",
    "full-width friend code folds to half-width");
  assert.equal(acct.normalizeFriendCode("ｑｓ　７ｋ３ｍ　９ｑｘ２"), "7K3M9QX2",
    "full-width lowercase + ideographic space friend code");
  assert.equal(acct.normalizeFriendCode("ＱＳ－００００－００００"), "",
    "full-width ambiguous chars still rejected");
  assert.equal(acct.normalizeFriendCode("小明"), "", "nickname is not a code");
  assert.equal(acct.normalizeFriendCode("QS-0000-0000"), "",
    "ambiguous chars rejected");
  assert.equal(Sync.normalizeProfile({ friendCode: "7K3M9QX2" }).friendCode,
    "7K3M9QX2", "valid code kept in profile");
  assert.equal(Sync.normalizeProfile({ friendCode: "junk!" }).friendCode,
    "", "junk code dropped");
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  for (const needle of ["myFriendCodeHtml", "我的起步说号"])
    assert.ok(!appJs.includes(needle), "friend code UI deleted: no " + needle);
  const schema = fs.readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
  for (const needle of ["friend_code", "profiles_friend_code_unique",
      "gen_friend_code", "lookup_friend_code",
      "send_friend_request_by_code",
      "where friend_code is null"])
    assert.ok(schema.includes(needle), "schema code has " + needle);
}
// pass 112: welcome joins blue-band system; tab inertia clamped.
{
  assert.ok(!app.includes('class="welcome-band"'),
    "welcome band deleted");
  assert.ok(app.includes("clamp(v * 0.07") &&
            app.includes("lastMoveT > 90"),
    "tab lens fast-drag overshoot clamped");
}
console.log("pass 112 welcome + tab inertia ok");
console.log("friend-code regressions ok");

// shell-version / fake-new-version regression (2026-12-22): VERSION is
// fetched network-first, so comparing remote to it never showed the
// update banner and stale shells displayed the new version number.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const shell = appJs.match(/const SHELL_VERSION = "([^"]+)"/);
  assert.ok(shell, "embedded SHELL_VERSION exists");
  assert.equal(shell[1], version.appVersion,
    "SHELL_VERSION matches version.json appVersion (bump together)");
  const idx = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.ok(idx.includes("assets/app.js?v=" + shell[1]),
    "index.html asset ?v= matches SHELL_VERSION");
  const swJs = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  assert.ok(swJs.includes('CACHE_VERSION = "shuo-yingyu-v' + shell[1] + '"'),
    "sw CACHE_VERSION matches SHELL_VERSION");
  assert.ok(swJs.includes("assets/app.js?v=" + shell[1]),
    "sw precache app.js ?v= matches SHELL_VERSION");
  const seg = appJs.slice(appJs.indexOf("async function checkUpdate"),
    appJs.indexOf("/* ---------- boot ---------- */"));
  assert.ok(seg.includes("L.compareVersion(remote.appVersion, SHELL_VERSION)"),
    "checkUpdate compares remote against embedded shell, not VERSION");
  assert.ok(!seg.includes("const local = VERSION"),
    "checkUpdate no longer compares server version to itself");
  assert.ok(seg.includes("ielts7-auto-update-"),
    "stale shell auto-updates once per session (loop-guarded)");
  assert.ok(seg.includes("if (isNativeShell())") &&
    seg.indexOf("if (isNativeShell())") < seg.indexOf("fetchTimeout(contentUrl"),
    "native shell skips web update banner/auto-reload it cannot deliver");
  assert.ok(appJs.includes('updateViaCache: "none"'),
    "SW registration bypasses HTTP cache for sw.js");
  assert.ok(!appJs.includes("VERSION ? esc(VERSION.appVersion)"),
    "displayed version is the running shell, not remote version.json");
  assert.ok(swJs.includes('cache: "reload"'),
    "precache bypasses HTTP cache (no stale index in new cache)");
  assert.ok(swJs.includes('cache: "no-cache"'),
    "navigation/content revalidate instead of max-age HTTP cache");
  assert.ok(swJs.includes("await self.skipWaiting()"),
    "new SW activates immediately so broken old shells heal");
}
console.log("shell-version regressions ok");

// friends-load-failure cooldown (1.3.315): a fast-failing friendships
// request looped render -> loadFriends -> fail -> render forever on
// mine/friends/profile. Error path must record a per-account cooldown.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(appJs.includes("friendsState.retryAfter = Date.now() + 60000"),
    "failed friends load records a cooldown");
  assert.ok(appJs.includes("friendsState.retryFor === me.id"),
    "friends load cooldown is per-account and checked before retry");
}
console.log("friends-load-cooldown regressions ok");

// pass 113 unreasonable-design audit: no duplicate heroes/heads/counts,
// empty states merged, tomorrow preview not button-shaped, friends
// search before the long privacy hint, duplicate friend stats gone.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(appJs.includes("courses-v5") && css.includes("pass 113"),
    "pass 113 audit fixes present");
  assert.ok(!appJs.includes('class="home-row static"'),
    "tomorrow preview is not a button-shaped row");
  assert.ok(appJs.includes("暂时没有要复习的"),
    "records merged empty state");
  assert.ok(!appJs.includes('<h2 class="mine-quiet-head">好友</h2>'),
    "mine page has no duplicate friends head");
  assert.ok(!appJs.includes("friend-band-stats"),
    "friend band stats duplicate removed");
  assert.ok(!appJs.includes("friend-search-card"),
    "friends search UI deleted");
}
console.log("pass-113 audit regressions ok");

// pass 114: home pills + tab-bar clarity (pass 110 fill was milky).
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(appJs.includes("home-v4") &&
            css.includes("pass 114: home teardown"),
    "pass 114 home pills present");
  const tail = css.slice(css.indexOf("pass 114: home teardown"));
  assert.ok(tail.includes("rgba(255,255,255,.20)") &&
            tail.includes("blur(12px) saturate(220%)"),
    "tab bar clear glass restored");
}
console.log("pass-114 home pills + tab clarity ok");

// pass 115: home first-screen fit (tab bar covered tonight rows).
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(appJs.includes("home-v5") &&
            css.includes("pass 115: home first-screen teardown"),
    "pass 115 home skeleton present");
  const homeFn = appJs.slice(appJs.indexOf("function renderHome"),
                             appJs.indexOf("function renderCourses"));
  assert.ok(homeFn.indexOf("home-date") <
            homeFn.indexOf("home-greeting"),
    "date eyebrow above large title (pass 136)");
  assert.ok(homeFn.includes("home-tomorrow") &&
            homeFn.includes("明日预览"),
    "tomorrow is a grouped row, not a loose paragraph");
}
console.log("pass-115 home first-screen ok");


// pass 116: mine teardown — iOS Settings profile row, plain values.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const mine = appJs.slice(appJs.indexOf("function renderMine"),
                           appJs.indexOf("function renderPrivacy"));
  assert.ok(mine.includes("mine-v6") && mine.includes("avatarHtml(56)") &&
            mine.includes("mine-band-chev") &&
            !mine.includes("查看我的主页"),
    "pass 116 mine settings skeleton present");
  const tail = css.slice(css.indexOf("pass 116: mine teardown"));
  assert.ok(tail.includes(".mine-v6 .menu-value") &&
            tail.includes("background:none"),
    "pass 116 plain grey values, no stretched pills");
}
console.log("pass-116 mine settings skeleton ok");

// friend-profile missing-profile cooldown (1.3.320): opening the
// profile of a pending/private friend returns no row (RLS), and the
// old code re-rendered unconditionally after the empty result, so
// render -> profilesByIds -> render looped forever hammering the
// backend. The fetch must be cooldown-guarded and an empty result
// must not re-render.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const fn = appJs.slice(appJs.indexOf("function renderFriendProfile"),
                         appJs.indexOf("async function friendAction"));
  assert.ok(fn.includes("renderMine()"),
    "friend-profile route deleted, lands on mine");
  assert.ok(!fn.includes("if (rows.length) friendsState.profiles[userId] = rows[0];\n        if (view.name"),
    "empty friend-profile result does not re-render (no loop)");
}
console.log("friend-profile-cooldown regressions ok");

// pass 117: records teardown — white three-metric summary card,
// no blue band, no duplicated 待复习 pill, plain grey values.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css2 = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const rec = appJs.slice(appJs.indexOf("function renderRecords"),
                          appJs.indexOf("function importNeedsConfirm"));
  assert.ok(rec.includes("records-v6") && rec.includes("rec-summary-v3") &&
            rec.includes("rec-metrics") && !rec.includes("rec-band-top") &&
            !rec.includes("rec-side-stats"),
    "pass 117 records white summary skeleton present");
  const tail = css2.slice(css2.indexOf("pass 117: records teardown"));
  assert.ok(tail.includes(".records-v6 .rec-summary-v3") &&
            tail.includes(".records-v6 .rec-more-card .menu-value") &&
            tail.includes("background:none"),
    "pass 117 plain grey values, white card");
}
console.log("pass-117 records settings skeleton ok");
// pass 118: courses teardown — white summary card, no blue band,
// pale tiles, plain grey counts.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css2 = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = appJs.slice(appJs.indexOf("function renderCourses"),
                          appJs.indexOf("function catalogHtml"));
  assert.ok(seg.includes("courses-v6"), "pass 118 courses-v6 present");
  const tail = css2.slice(css2.indexOf("pass 118: courses teardown"));
  assert.ok(tail.includes(".courses-v6 .course-hero-v2") &&
            tail.includes("background:var(--card,#fff)") &&
            tail.includes(".courses-v6 .level-count") &&
            tail.includes("background:none"),
    "pass 118 white card, plain grey counts");
}
console.log("pass-118 courses settings skeleton ok");

// so-therefore (1.3.322): causal "so" (d60 所以；因此) is the same
// connector as therefore/consequently/as a result, but typing one
// where the other is stored graded wrong. Only clause-joining so
// folds; degree so, purpose so that, agreement so do I, I think so
// and the bare term stay distinct.
{
  const eq = [
    ["It rained hard, so we stayed inside",
     "It rained hard, therefore we stayed inside"],
    ["He was ill, therefore he stayed home",
     "He was ill, so he stayed home"],
    ["Therefore, we should walk more often",
     "So we should walk more often"],
    ["She studied hard and therefore passed",
     "She studied hard and so passed"],
    ["Summer is hot, so we swim in the river",
     "Summer is hot, therefore we swim in the river"],
    ["The passage does not mention the price, so the answer is not given",
     "The passage does not mention the price, therefore the answer is not given"],
    ["People will work from home more often, so traffic may fall",
     "People will work from home more often, therefore traffic may fall"],
    ["Each type needs a different fix, so do not just do more tests",
     "Each type needs a different fix, therefore do not just do more tests"],
    ["He missed the bus; consequently, he was late",
     "He missed the bus; so he was late"],
  ];
  for (const [a, b] of eq)
    assert.ok(L.sameAnswer(a, b), `causal so = therefore: ${a} <> ${b}`);
  const ne = [
    ["I think so", "I think therefore"],
    ["It is so hot that we stayed inside",
     "It is therefore hot that we stayed inside"],
    ["so that", "therefore that"],
    ["So do I", "Therefore do I"],
    ["so", "therefore"],
    ["So much will change", "Therefore much will change"],
    ["There are so many people here", "There are therefore many people here"],
    ["He stayed home so that he could rest",
     "He stayed home therefore that he could rest"],
    ["so far", "therefore far"],
  ];
  for (const [a, b] of ne)
    assert.ok(!L.sameAnswer(a, b), `non-causal so stays distinct: ${a} <> ${b}`);
}
console.log("so-therefore regressions ok");

// help-support (1.3.324): help (d22 帮助) and support (d83 支持；帮助)
// are the same help-people verb, but swapping them graded wrong.
// Only person-object / noun-after-for-possessive / bare uses fold;
// the endorse sense (supports this view / my dreams / the plan)
// stays distinct.
{
  const eq = [
    ["Can you help me, please?", "Can you support me, please?"],
    ["Friends support each other in hard times",
     "Friends help each other in hard times"],
    ["We help each other and we are best friends",
     "We support each other and we are best friends"],
    ["My teacher helps us with every question",
     "My teacher supports us with every question"],
    ["She helped him yesterday", "She supported him yesterday"],
    ["I like helping people", "I like supporting people"],
    ["Ask the police officer for help",
     "Ask the police officer for support"],
    ["Thank you for your help", "Thank you for your support"],
    ["help", "support"],
  ];
  for (const [a, b] of eq)
    assert.ok(L.sameAnswer(a, b), `help = support: ${a} <> ${b}`);
  const ne = [
    ["Evidence supports this view", "Evidence helps this view"],
    ["My family always supports my dreams",
     "My family always helps my dreams"],
    /* "are in favour of the plan" = "support the plan" since the
       in-favour-of-support fold below; it is no longer a ne pair. */
    ["She supports her dreams", "She helps her dreams"],
    ["support", "supporter"],
    ["Tom helped his neighbour carry the boxes",
     "Tom supported his neighbour carry the boxes"],
  ];
  for (const [a, b] of ne)
    assert.ok(!L.sameAnswer(a, b), `endorse support stays distinct: ${a} <> ${b}`);
}
console.log("help-support regressions ok");

// punish-penalise (1.3.327): punish (d81 惩罚) and penalise
// (d163 惩罚；使受不利) are the same verb in the same slot, but
// swapping them graded wrong. Nouns stay distinct.
{
  const eq = [
    ["The law can punish people who break it",
     "The law can penalise people who break it"],
    ["Policy should not penalise low-income commuters",
     "Policy should not punish low-income commuters"],
    ["punish", "penalise"],
    ["punish", "penalize"],
    ["She was punished for cheating", "She was penalised for cheating"],
    ["The school punishes late students",
     "The school penalises late students"],
    ["Punishing children rarely teaches them",
     "Penalising children rarely teaches them"],
  ];
  for (const [a, b] of eq)
    assert.ok(L.sameAnswer(a, b), `punish = penalise: ${a} <> ${b}`);
  const ne = [
    ["punish", "punishment"],
    ["penalise", "penalty"],
    ["Punishment alone rarely teaches new skills",
     "Penalise alone rarely teaches new skills"],
  ];
  for (const [a, b] of ne)
    assert.ok(!L.sameAnswer(a, b), `punish noun stays distinct: ${a} <> ${b}`);
}
console.log("punish-penalise regressions ok");

// pass 119: home teardown — white summary card, no blue band,
// pale tile, plain grey values.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css2 = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const seg = appJs.slice(appJs.indexOf("function renderHome"),
                          appJs.indexOf("function renderCourses"));
  assert.ok(seg.includes("home-v6"), "pass 119 home-v6 present");
  const tail = css2.slice(css2.indexOf("pass 119: home teardown"));
  assert.ok(tail.includes(".home-v6 .home-hero-v2") &&
            tail.includes("background:var(--card,#fff)") &&
            tail.includes(".home-v6 .home-row-value") &&
            tail.includes("background:#007AFF"),
    "pass 119 white card, solid blue button");
}
console.log("pass-119 home settings skeleton ok");

// article-text-passage (1.3.329): article (d51/d80 文章), text
// (d95 文章；文本) and passage (d152 文章；段落) are the same noun
// in the same slot, but swapping them graded wrong. The verb
// text (d58 发短信), definite article, text message and passage
// of time stay distinct.
{
  const eq = [
    ["The article is about new schools in the city",
     "The text is about new schools in the city"],
    ["The article is about new schools in the city",
     "The passage is about new schools in the city"],
    ["I read an article about space travel",
     "I read a text about space travel"],
    ["I read an article about space travel",
     "I read a passage about space travel"],
    ["This text is about saving water",
     "This article is about saving water"],
    ["This text is about saving water",
     "This passage is about saving water"],
    ["Read the passage before judging the statements",
     "Read the text before judging the statements"],
    ["Read the passage before judging the statements",
     "Read the article before judging the statements"],
    ["article", "text"],
    ["article", "passage"],
    ["text", "passage"],
    ["Read both passages", "Read both articles"],
    ["The texts are short", "The articles are short"],
    ["a short text", "a short article"],
    ["the following passage", "the following text"],
  ];
  for (const [a, b] of eq)
    assert.ok(L.sameAnswer(a, b), `article = text/passage: ${a} <> ${b}`);
  const ne = [
    ["Text me when you arrive", "Article me when you arrive"],
    ["She texts me every day", "She articles me every day"],
    ["definite article", "definite passage"],
    ["definite article", "definite text"],
    ["a text message", "an article message"],
    ["the passage of time", "the article of time"],
    ["a article", "an article"],
  ];
  for (const [a, b] of ne)
    assert.ok(!L.sameAnswer(a, b), `article noun stays distinct: ${a} <> ${b}`);
}
console.log("article-text-passage regressions ok");

// pass 120: welcome teardown — white summary card, no blue band.
{
  const seg = app.slice(app.indexOf("function renderWelcome"),
                        app.indexOf("let noSound"));
  assert.ok(seg.includes("renderHome()") && !seg.includes("welcome-v4"), "welcome route goes home");
  const tail = css.slice(css.indexOf("pass 120: welcome teardown"), css.indexOf("pass 121:"));
  assert.ok(tail.includes(".welcome-v4 .welcome-band{background:var(--card") &&
            tail.includes(".welcome-v4 .big-start.primary{background:#007AFF") &&
            !tail.includes("linear-gradient"),
    "pass 120 white card, solid blue button, no gradient band");
}
console.log("pass 120 welcome teardown ok");

// opinion-viewpoint determiners: the guarded opinion fold missed the
// determiner slots — stored "more than one viewpoint" (d127), "who
// holds which opinion" and "the opinion is clear" rejected the other
// word. one/another/each/which/same/this/the and "an opinion" now
// fold; fact-from-opinion, in-my/in-the-opinion-of, opinion essay
// and "a opinion" stay distinct.
{
  const eq = [
    ["A good report includes more than one viewpoint",
     "A good report includes more than one opinion"],
    ["The key skill is tracking who holds which opinion",
     "The key skill is tracking who holds which viewpoint"],
    ["What matters is that the opinion is clear and supported",
     "What matters is that the viewpoint is clear and supported"],
    ["Please share another opinion", "Please share another viewpoint"],
    ["Each opinion needs evidence", "Each viewpoint needs evidence"],
    ["This opinion is widely shared", "This viewpoint is widely shared"],
    ["We heard an opinion from the mayor",
     "We heard a viewpoint from the mayor"],
    ["The same opinion appears twice", "The same viewpoint appears twice"]
  ];
  for (const [a, b] of eq) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["It is hard to distinguish fact from opinion online",
     "It is hard to distinguish fact from viewpoint online"],
    ["You can summarise without opinion",
     "You can summarise without viewpoint"],
    ["opinion", "viewpoint"],
    ["In my opinion, reading is the best habit",
     "In my viewpoint, reading is the best habit"],
    ["In the opinion of experts, sleep matters",
     "In the viewpoint of experts, sleep matters"],
    ["Today we examine opinion essays",
     "Today we examine viewpoint essays"],
    ["We heard a viewpoint from the mayor",
     "We heard a opinion from the mayor"],
    ["A good report includes more than one viewpoint",
     "A good report includes more than one point"]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("opinion-viewpoint-determiners regressions ok");

// pass 121: lesson overview teardown — white summary card.
{
  const seg = app.slice(app.indexOf("function renderLessonOverview"),
                        app.indexOf("/* ---------- flow shell"));
  assert.ok(seg.includes("lesson-v2"), "pass 121 lesson-v2 present");
  const tail = css.slice(css.indexOf("pass 121: lesson overview teardown"), css.indexOf("pass 122:"));
  assert.ok(tail.includes(".lesson-v2 .lesson-hero{background:var(--card") &&
            tail.includes(".lesson-v2 .lesson-start{background:#007AFF") &&
            !tail.includes("linear-gradient"),
    "pass 121 white card, solid blue button, no gradient");
}
console.log("pass 121 lesson overview teardown ok");
// pass 122: friends teardown — white summary card, no blue band,
// no orphan stats markup from pass 113.
{
  assert.ok(!app.includes("friends-v3"), "friends page deleted");
  assert.ok(!app.includes("待处理申请</span></div>"),
    "pass 122 orphan stats markup gone");
  const tail = css.slice(css.indexOf("pass 122: friends teardown"), css.indexOf("pass 123:"));
  assert.ok(tail.includes(".friends-v3 .friend-band") &&
    tail.includes("background:var(--card,#fff)") &&
    !tail.includes("linear-gradient"),
    "pass 122 white card, no gradient");
}
console.log("pass 122 friends teardown ok");
// pass 123: bedtime teardown — white summary card, centred timer.
{
  const seg = app.slice(app.indexOf("function renderBedtime"),
                        app.indexOf("function bedtimeLoop"));
  assert.ok(seg.includes("bedtime-v2"), "pass 123 bedtime-v2 present");
  const tail = css.slice(css.indexOf("pass 123: bedtime teardown"), css.indexOf("pass 124:"));
  assert.ok(tail.includes(".bedtime-v2 .bedtime-card") &&
    tail.includes("background:var(--card,#fff)") &&
    tail.includes("text-align:center;font-size:64px") &&
    !tail.includes("linear-gradient"),
    "pass 123 white card, centred timer, no gradient");
}
console.log("pass 123 bedtime teardown ok");

// chart-diagram: chart (d115 图表) and diagram (d160 图表；示意图)
// are the same noun in the same slot, but swapping them graded
// wrong. Typed kinds (bar/pie chart, process diagram) and verb
// use ("diagram the data") stay distinct.
{
  const eq = [
    ["The chart shows changes over ten years.",
     "The diagram shows changes over ten years."],
    ["The diagram illustrates how paper is recycled.",
     "The chart illustrates how paper is recycled."],
    ["The chart shows how spending changed between 2010 and 2020.",
     "The diagram shows how spending changed between 2010 and 2020."],
    ["Students must interpret the chart, not merely copy it.",
     "Students must interpret the diagram, not merely copy it."],
    ["She converts the data into a chart.",
     "She converts the data into a diagram."],
    ["Two charts often explain each other.",
     "Two diagrams often explain each other."],
    ["chart", "diagram"]
  ];
  for (const [a, b] of eq) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["The bar chart compares four cities.",
     "The bar diagram compares four cities."],
    ["The pie chart shows how money is spent.",
     "The pie diagram shows how money is spent."],
    ["A process diagram needs the passive voice.",
     "A process chart needs the passive voice."],
    ["Chart the data before you write.",
     "Diagram the data before you write."],
    ["The chart shows changes over ten years.",
     "The table shows changes over ten years."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("chart-diagram regressions ok");

// often-regularly: often (d24/d39 经常) and regularly (d69
// 定期地；经常, example 她经常锻炼) are the same frequency adverb
// in a clause, but swapping them graded wrong. Bare terms,
// "how often" and "regularly scheduled" stay distinct.
{
  const eq = [
    ["She exercises regularly.", "She exercises often."],
    ["He often visits his grandma.", "He regularly visits his grandma."],
    ["He often rides his bike to work.",
     "He regularly rides his bike to work."],
    ["You should exercise regularly.", "You should exercise often."],
    ["Learners who practise speaking regularly tend to be more confident.",
     "Learners who practise speaking often tend to be more confident."],
    ["Our neighbours often share food with us.",
     "Our neighbours regularly share food with us."],
    ["My neighbour often waters my plants.",
     "My neighbour regularly waters my plants."]
  ];
  for (const [a, b] of eq) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["often", "regularly"],
    ["How often do you exercise?", "How regularly do you exercise?"],
    ["The regularly scheduled bus leaves at nine.",
     "The often scheduled bus leaves at nine."],
    ["She exercises regularly.", "She exercises sometimes."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("often-regularly regressions ok");

// ultimately-finally: ultimately (d161 归根结底；最终) is the same
// outcome adverb as finally/eventually/in the end in a clause, but
// swapping them graded wrong. Bare terms stay distinct.
{
  const eq = [
    ["Ultimately, balance matters more than abolition.",
     "Finally, balance matters more than abolition."],
    ["Ultimately, balance matters more than abolition.",
     "In the end, balance matters more than abolition."],
    ["Ultimately, balance matters more than abolition.",
     "Eventually, balance matters more than abolition."],
    ["Eventually, after weeks of practice, I succeeded.",
     "Ultimately, after weeks of practice, I succeeded."],
    ["In the end, the effort was worthwhile.",
     "Ultimately, the effort was worthwhile."],
    ["Finally, they reached the top of the mountain.",
     "Ultimately, they reached the top of the mountain."],
    ["The decision will ultimately rest with voters.",
     "The decision will finally rest with voters."]
  ];
  for (const [a, b] of eq) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["ultimately", "finally"],
    ["finally", "ultimately"],
    ["ultimately", "in the end"],
    ["Ultimately, balance matters more than abolition.",
     "Firstly, balance matters more than abolition."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("ultimately-finally regressions ok");

// difference-contrast: difference (d114 差异) and contrast
// (d114/d158 对比；差异) in the "X between A and B" frame graded
// wrong when swapped. Only that frame folds.
{
  const eq = [
    ["The contrast between rich and poor is stark.",
     "The difference between rich and poor is stark."],
    ["The contrast between the two years is striking.",
     "The difference between the two years is striking."],
    ["There are clear differences between the two cities.",
     "There are clear contrasts between the two cities."],
    ["What is the difference between a bus and a train?",
     "What is the contrast between a bus and a train?"]
  ];
  for (const [a, b] of eq) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["difference", "contrast"],
    ["contrast", "difference"],
    ["The main difference is the cost.",
     "The main contrast is the cost."],
    ["In contrast, prices rose.", "In difference, prices rose."],
    ["The contrast between rich and poor is stark.",
     "The similarity between rich and poor is stark."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("difference-contrast regressions ok");

// pass 124: flow teardown — white header summary card.
{
  const seg = app.slice(app.indexOf("function flowShell"),
    app.indexOf("function flowShell") + 2600);
  assert.ok(seg.includes("flow-v2") && seg.includes("flow-head"),
    "pass 124 flow-v2 header present");
  const tail = css.slice(css.indexOf("pass 124: learning-flow teardown"), css.indexOf("pass 125:"));
  assert.ok(tail.includes(".flow-v2 .flow-head") &&
    tail.includes("border-radius:24px") && !tail.includes("linear-gradient"),
    "pass 124 white header card, no gradient");
}
console.log("pass 124 flow teardown ok");

// pass 125: account/login teardown — white header summary card.
{
  const seg = app.slice(app.indexOf("function renderAccount"),
    app.indexOf("function renderAccount") + 1400);
  assert.ok(seg.includes("renderMine()") && !seg.includes("acct-v2"),
    "account/login page deleted");
  const tail = css.slice(css.indexOf("pass 125: account/login teardown"), css.indexOf("pass 126:"));
  assert.ok(tail.includes(".acct-v2 .acct-head") &&
    tail.includes("border-radius:24px") && !tail.includes("linear-gradient"),
    "pass 125 white header card, no gradient");
}
console.log("pass 125 account teardown ok");

// figure-number: figure (d115/d158 数字；数据) and number (d94
// 数字；号码) in statistical frames graded wrong when swapped.
// Only the statistical use folds; phone/wrong number, a number of
// factors, the number of visitors, figure out and bare terms stay.
{
  const eq = [
    ["The figure rose to 2 million.",
     "The number rose to 2 million."],
    ["Overall, the figure rose steadily over the period.",
     "Overall, the number rose steadily over the period."],
    ["The figure peaked at 70,000 in 2012.",
     "The number peaked at 70,000 in 2012."],
    ["The figure for 2020 is the highest in the table.",
     "The number for 2020 is the highest in the table."],
    ["Overall, both figures rose over the period.",
     "Overall, both numbers rose over the period."],
    ["The figures were 10 and 20 respectively.",
     "The numbers were 10 and 20 respectively."],
    ["Exact figures support points.",
     "Exact numbers support points."],
    ["Words like roughly help when figures are not exact.",
     "Words like roughly help when numbers are not exact."],
    ["We verified the figures twice.",
     "We verified the numbers twice."],
    ["The table gives figures for each age group.",
     "The table gives numbers for each age group."],
    ["find the highest and lowest figures first",
     "find the highest and lowest numbers first"],
    ["The number remained stable for five years.",
     "The figure remained stable for five years."]
  ];
  for (const [a, b] of eq) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["number", "figure"],
    ["figure", "number"],
    ["Sorry, you have the wrong number.",
     "Sorry, you have the wrong figure."],
    ["Could you repeat your number, please?",
     "Could you repeat your figure, please?"],
    ["A number of factors contribute to this problem.",
     "A figure of factors contribute to this problem."],
    ["The number of visitors rose dramatically.",
     "The figure of visitors rose dramatically."],
    ["Write the number you hear.", "Write the figure you hear."],
    ["The figure is tall.", "The number is tall."],
    ["Figure out the answer.", "Number out the answer."],
    ["Scan for names, dates and numbers.",
     "Scan for names, dates and figures."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("figure-number regressions ok");

// proportion-percentage: proportion (比例 "A large proportion of
// students work part-time", "The proportion was only 40% last
// year") and percentage (百分比 "The percentage of women rose to
// 45%", "A high percentage of students own laptops") in share
// frames graded wrong when swapped. Only share frames fold; bare
// terms and percentage point(s) stay distinct.
{
  const eq = [
    ["The percentage of women rose to 45%.",
     "The proportion of women rose to 45%."],
    ["The proportion was only 40% last year.",
     "The percentage was only 40% last year."],
    ["A large proportion of students work part-time.",
     "A large percentage of students work part-time."],
    ["A high percentage of students own laptops.",
     "A high proportion of students own laptops."],
    ["Housing accounted for the largest proportion, at 40%.",
     "Housing accounted for the largest percentage, at 40%."],
    ["What proportion of orders are online now?",
     "What percentage of orders are online now?"],
    ["The proportion of older workers is growing.",
     "The percentage of older workers is growing."],
    ["A large proportion of income may go on housing.",
     "A large percentage of income may go on housing."],
    ["Should everyone save the same percentage?",
     "Should everyone save the same proportion?"],
    ["The proportion of elderly residents doubled.",
     "The percentage of elderly residents doubled."]
  ];
  for (const [a, b] of eq) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["proportion", "percentage"],
    ["percentage", "proportion"],
    ["It rose by five percentage points.",
     "It rose by five proportion points."],
    ["A percentage point is not a percent.",
     "A proportion point is not a percent."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("proportion-percentage regressions ok");

// pass 126: privacy + legal teardown — white header summary card.
{
  const priv = app.slice(app.indexOf("function renderPrivacy"),
    app.indexOf("function privacyCard"));
  assert.ok(priv.includes("privacy-v2") && priv.includes("sub-head"),
    "pass 126 privacy-v2 header present");
  const legal = app.slice(app.indexOf("function renderLegal"),
    app.indexOf("function renderAccount"));
  assert.ok(legal.includes("legal-v2") && legal.includes("sub-head"),
    "pass 126 legal-v2 header present");
  const tail = css.slice(css.indexOf("pass 126: privacy + legal teardown"), css.indexOf("pass 127:"));
  assert.ok(tail.includes(".privacy-v2 .sub-head") &&
    tail.includes(".legal-v2 .legal-card") &&
    tail.includes("white-space:nowrap") &&
    !tail.includes("linear-gradient"),
    "pass 126 white header cards, no gradient, label no squeeze");
}
console.log("pass 126 privacy/legal teardown ok");

// pass 127: profile teardown — title in identity card, 2x2 stats.
{
  const prof = app.slice(app.indexOf("function renderProfile"),
    app.indexOf("function ensureFriendCode"));
  assert.ok(prof.includes("profile-v3") && prof.includes("sub-head-row"),
    "pass 127 profile-v3 header present");
  const tail = css.slice(css.indexOf("pass 127: profile teardown"), css.indexOf("pass 128:"));
  assert.ok(tail.includes("grid-template-columns:1fr 1fr") &&
    tail.includes(".profile-v3 .profile-save") &&
    !tail.includes("linear-gradient"),
    "pass 127 2x2 stats, solid save, no gradient");
}
console.log("pass 127 profile teardown ok");

// pass 128: resource detail teardown — white header card, radius 24.
{
  const res = app.slice(app.indexOf("function renderResource"),
    app.indexOf("function profile()"));
  assert.ok(res.includes("res-v2") && res.includes("sub-head") &&
    res.includes('uiIcon("book")') && !res.includes("lesson-kicker"),
    "pass 128 res-v2 white header card present, bare kicker gone");
  const tail = css.slice(css.indexOf("pass 128: resource detail teardown"), css.indexOf("pass 129:"));
  assert.ok(tail.includes(".res-v2 .sub-head") &&
    tail.includes("border-radius:24px") &&
    tail.includes("min-height:48px") &&
    !tail.includes("linear-gradient"),
    "pass 128 radius-24 cards, 48px speak pills, no gradient");
}
console.log("pass 128 resource teardown ok");

// author-writer: author (d95 作者 "What does the author want to
// say?", d136 "According to the author...") and writer (d14 作家
// "She is a writer of children's books", d138 "The writer's
// attitude...") in sentences graded wrong when swapped. Only the
// in-clause noun folds (with a/an flip); bare terms and compounds
// stay distinct.
{
  const pairs = [
    ["What does the author want to say?",
     "What does the writer want to say?"],
    ["The writer's attitude to the plan is cautiously positive.",
     "The author's attitude to the plan is cautiously positive."],
    ["According to the author, bias leads to unfair decisions.",
     "According to the writer, bias leads to unfair decisions."],
    ["She is a writer of children's books.",
     "She is an author of children's books."],
    ["The book was written by a young author.",
     "The book was written by a young writer."],
    ["Good writers balance clarity with formality.",
     "Good authors balance clarity with formality."],
    ["Distinguish facts from the writer's view.",
     "Distinguish facts from the author's view."],
    ["Overall, the author supports gradual reform.",
     "Overall, the writer supports gradual reform."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["author", "writer"],
    ["writer", "author"],
    ["writers", "authors"],
    ["She is a screenwriter.", "She is an author."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("author-writer regressions ok");

// motive-motivation: motive (d106 动机 "His motive for leaving
// remains unclear") and motivation (d118 动机；动力) in motive
// frames graded wrong when swapped. Only motive for/behind/to and
// possessive/the/adjective motive frames fold; the 动力 sense
// (falls/tends to fall/alone/reduce motivation) and bare terms
// stay distinct.
{
  const pairs = [
    ["His motive for leaving remains unclear.",
     "His motivation for leaving remains unclear."],
    ["Her motivation for studying English is clear.",
     "Her motive for studying English is clear."],
    ["The main motive behind the policy is saving money.",
     "The main motivation behind the policy is saving money."],
    ["What is your motive for learning English?",
     "What is your motivation for learning English?"],
    ["His motive is unclear.",
     "His motivation is unclear."],
    ["What was the motive?",
     "What was the motivation?"],
    ["Their motives for joining were different.",
     "Their motivations for joining were different."],
    ["She has a strong motivation to learn.",
     "She has a strong motive to learn."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  const bad = [
    ["motive", "motivation"],
    ["motivation", "motive"],
    ["Motivation falls when goals are unclear.",
     "Motive falls when goals are unclear."],
    ["Motivation tends to fall when goals are unclear.",
     "Motive tends to fall when goals are unclear."],
    ["Motivation alone is unreliable.",
     "Motive alone is unreliable."],
    ["Isolation can reduce motivation over time.",
     "Isolation can reduce motive over time."]
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("motive-motivation regressions ok");

// pass 129: done/rest teardown — one white hero card, radius 24.
{
  assert.ok((app.match(/done-page done-v3/g) || []).length === 2 &&
    app.includes("done-hero") && app.includes('uiIcon("check")'),
    "pass 129 done-v3 hero card on both done and rest screens");
  const tail = css.slice(css.indexOf("pass 129: done/rest teardown"), css.indexOf("pass 130:"));
  assert.ok(tail.includes(".done-v3 .done-hero") &&
    tail.includes("border-radius:24px") &&
    tail.includes("min-height:54px") &&
    !tail.includes("linear-gradient"),
    "pass 129 radius-24 hero, solid 54 capsule, no gradient");
}
console.log("pass 129 done/rest teardown ok");

// community-neighbourhood: community (d83 社区 "Our community helps
// old people") and neighbourhood (d166 街区；社区 "My neighbourhood
// is quiet but convenient") in determiner frames graded wrong when
// swapped. Only possessive/the/every/whole/local and a+adjective
// frames fold; community service/gardens, wider community,
// from the community and bare terms stay distinct.
{
  const ok = [
    ["Our community helps old people.",
     "Our neighbourhood helps old people."],
    ["My neighbourhood is quiet but convenient.",
     "My community is quiet but convenient."],
    ["Welcome to our community.", "Welcome to our neighbourhood."],
    ["Small parks in every neighbourhood.",
     "Small parks in every community."],
    ["Every neighbourhood needs green space.",
     "Every community needs green space."],
    ["I moved to a new neighbourhood last month.",
     "I moved to a new community last month."],
    ["The event makes the whole community feel alive.",
     "The event makes the whole neighbourhood feel alive."],
    ["Let us protect our neighbourhood together.",
     "Let us protect our community together."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `community/neighbourhood counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `neighbourhood/community counts: ${answer}`);
  }
  const bad = [
    ["community", "neighbourhood"],
    ["neighbourhood", "community"],
    ["Community service may include cleaning parks.",
     "Neighbourhood service may include cleaning parks."],
    ["Offenders work in community gardens.",
     "Offenders work in neighbourhood gardens."],
    ["Prison removes dangerous people from the community.",
     "Prison removes dangerous people from the neighbourhood."],
    ["Vaccination protects the wider community.",
     "Vaccination protects the wider neighbourhood."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("community-neighbourhood regressions ok");
// pass 130: flow-body teardown — white lede/head cards, radius 24.
{
  const tail = css.slice(css.indexOf("pass 130: flow-body teardown"), css.indexOf("pass 131:"));
  assert.ok(tail.includes(".flow-v2 .vocab-lede") &&
    tail.includes(".flow-v2 .notes-card") &&
    tail.includes(".flow-v2 .step-letters") &&
    tail.includes("border-radius:24px") &&
    tail.includes("min-height:54px") &&
    !tail.includes("linear-gradient"),
    "pass 130 flow-body white cards, solid 54 capsule, no gradient");
}
console.log("pass 130 flow-body teardown ok");

// advantage-merit: advantage (d72/d164 优点 "One advantage is the
// low price", "A clear advantage of online courses...") and merit
// (d162 优点；价值 "Each side of the debate has some merit",
// "both sides have merit") in noun frames graded wrong when
// swapped. Only determiner/adjective, have/has+(some) and
// weigh-against frames fold; take advantage of, advantage over,
// verb merits, on merit, merit badge and bare terms stay distinct.
{
  const ok = [
    ["One advantage is the low price.",
     "One merit is the low price."],
    ["Each side of the debate has some merit.",
     "Each side of the debate has some advantage."],
    ["A clear advantage of online courses is flexibility.",
     "A clear merit of online courses is flexibility."],
    ["To conclude, both sides have merit.",
     "To conclude, both sides have advantage."],
    ["Overall, the advantages outweigh the disadvantages.",
     "Overall, the merits outweigh the disadvantages."],
    ["One advantage of dense cities is that services are closer.",
     "One merit of dense cities is that services are closer."],
    ["While it is true that X has some merit, I largely disagree.",
     "While it is true that X has some advantage, I largely disagree."],
    ["Overall, the advantages appear stronger.",
     "Overall, the merits appear stronger."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `advantage/merit counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `merit/advantage counts: ${answer}`);
  }
  const bad = [
    ["advantage", "merit"],
    ["merit", "advantage"],
    ["Do not take advantage of free time.",
     "Do not take merit of free time."],
    ["She has an advantage over her rivals.",
     "She has a merit over her rivals."],
    ["This idea merits attention.",
     "This idea advantages attention."],
    ["Judged on merit alone, she won.",
     "Judged on advantage alone, she won."],
    ["He earned a merit badge.",
     "He earned an advantage badge."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("advantage-merit regressions ok");

// pass 131: feedback sheet + options teardown — iOS sheet, radius 24/28.
{
  const tail = css.slice(css.indexOf("pass 131: feedback sheet"), css.indexOf("pass 132:"));
  assert.ok(tail.includes(".feedback-sheet .fb-answer") &&
    tail.includes(".flow-v2 .vocab-opts") &&
    tail.includes("border-radius:28px") &&
    tail.includes("min-height:54px") &&
    !tail.includes("linear-gradient"),
    "pass 131 feedback sheet white, solid 54 capsule, no gradient");
}
console.log("pass 131 feedback sheet teardown ok");

// consequence-implication: consequence (d101 后果 "Every decision
// has consequences") and implication (d142/d165 影响；后果 "The
// policy has implications for small businesses", "One implication
// is greater pressure on pensions") in result frames graded wrong
// when swapped. Only determiner/adjective, have/has, there-be and
// implications-for frames fold; by implication, in consequence,
// face the consequences and bare terms stay distinct.
{
  const ok = [
    ["Every decision has consequences.",
     "Every decision has implications."],
    ["One implication is greater pressure on pensions.",
     "One consequence is greater pressure on pensions."],
    ["The policy has implications for small businesses.",
     "The policy has consequences for small businesses."],
    ["The consequences could be serious.",
     "The implications could be serious."],
    ["There will be consequences if you break the rules.",
     "There will be implications if you break the rules."],
    ["The main consequence was higher prices.",
     "The main implication was higher prices."],
    ["This change has serious implications for farmers.",
     "This change has serious consequences for farmers."],
    ["An implication is that prices may rise.",
     "A consequence is that prices may rise."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `consequence/implication counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `implication/consequence counts: ${answer}`);
  }
  const bad = [
    ["consequence", "implication"],
    ["implication", "consequence"],
    ["In consequence, prices rose.",
     "In implication, prices rose."],
    ["By implication, he agreed.",
     "By consequence, he agreed."],
    ["He faced the consequences of his actions.",
     "He faced the implications of his actions."],
    ["The policy has implications for small businesses.",
     "The policy has suggestions for small businesses."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("consequence-implication regressions ok");

// pass 132: update banner + top bar teardown — iOS glass capsule.
{
  const tail = css.slice(css.indexOf("pass 132: update banner"), css.indexOf("pass 133:"));
  assert.ok(tail.includes(".update-banner") &&
    tail.includes("border-radius:999px") &&
    tail.includes("backdrop-filter:saturate(1.8) blur(20px)") &&
    tail.includes("background:#007AFF") &&
    !tail.includes("linear-gradient"),
    "pass 132 update banner glass capsule, solid blue, no gradient");
}
console.log("pass 132 update banner teardown ok");

// cause-reason: cause (d90/d110 原因 "Smoking is a major cause of
// disease") and reason (d93 原因) in explanation frames graded
// wrong when swapped with of/for. Only determiner/adjective +
// reason for (not death) folds onto cause of; give a reason for,
// reason why, for this reason, reason for death, verb cause and
// bare terms stay distinct.
{
  const ok = [
    ["Smoking is a major cause of disease.",
     "Smoking is a major reason for disease."],
    ["The main cause of traffic is too many cars.",
     "The main reason for traffic is too many cars."],
    ["One cause of stress is lack of sleep.",
     "One reason for stress is lack of sleep."],
    ["There are several causes of air pollution.",
     "There are several reasons for air pollution."],
    ["What is the cause of the delay?",
     "What is the reason for the delay?"],
    ["Stress is a common cause of headaches.",
     "Stress is a common reason for headaches."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `cause/reason counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `reason/cause counts: ${answer}`);
  }
  const bad = [
    ["cause", "reason"],
    ["Give a reason for your opinion.",
     "Give a cause for your opinion."],
    ["The reason why he left is unclear.",
     "The cause why he left is unclear."],
    ["For this reason, we should act now.",
     "For this cause, we should act now."],
    ["The cause of death was heart disease.",
     "The reason for death was heart disease."],
    ["Smoking can cause serious illness.",
     "Smoking can reason serious illness."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("cause-reason regressions ok");

// pass 133: friend-profile teardown + system message/segmented.
{
  const tail = css.slice(css.indexOf("pass 133: friend-profile"), css.indexOf("pass 134:"));
  assert.ok(tail.includes(".friends-v4 .sub-head") &&
    tail.includes("border-radius:24px") &&
    tail.includes(".choice-row button.on") &&
    tail.includes("background:#fff") &&
    !tail.includes("linear-gradient"),
    "pass 133 friend profile white cards, segmented thumb, no gradient");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(!app.includes("friends-v4"),
    "friend profile page deleted");
}
console.log("pass 133 friend-profile teardown ok");

// subject-topic: subject (d78 主题) and topic (d93 主题 "Choose a
// topic you know well") in theme frames graded wrong when swapped.
// Only choose/pick/change/discuss + determiner + subject,
// determiner + subject of, main/central subject of/is/was and
// on the subject of fold onto topic; favourite/school subject,
// subject to change, subject matter and bare terms stay distinct.
{
  const ok = [
    ["Choose a topic you know well.",
     "Choose a subject you know well."],
    ["The topic of the essay is education.",
     "The subject of the essay is education."],
    ["The main topic of the passage is pollution.",
     "The main subject of the passage is pollution."],
    ["Let's change the topic.",
     "Let's change the subject."],
    ["We discussed the topic in class.",
     "We discussed the subject in class."],
    ["On the topic of money, he said nothing.",
     "On the subject of money, he said nothing."],
    ["Pick a topic for your essay.",
     "Pick a subject for your essay."],
    ["The central topic is climate change.",
     "The central subject is climate change."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `topic/subject counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `subject/topic counts: ${answer}`);
  }
  const bad = [
    ["topic", "subject"],
    ["Maths is my favourite subject.",
     "Maths is my favourite topic."],
    ["English is a school subject.",
     "English is a school topic."],
    ["Prices are subject to change.",
     "Prices are topic to change."],
    ["Subject matter is difficult to teach.",
     "Topic matter is difficult to teach."],
    ["He is subject to the rules.",
     "He is topic to the rules."],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `stays distinct: ${input}`);
}
console.log("subject-topic regressions ok");

// pass 134: whole-app iOS system palette teardown.
{
  const tail = css.slice(css.indexOf("pass 134: whole-app"), css.indexOf("pass 135:"));
  assert.ok(tail.includes("--accent:#007AFF") &&
    tail.includes("--bg:#F2F2F7") &&
    tail.includes("--bg:#000000") &&
    tail.includes("--accent:#0A84FF") &&
    !tail.includes("#4F46E5") && !tail.includes("#7C6CF0"),
    "pass 134 iOS system palette, no indigo left in root vars");
}
console.log("pass 134 iOS palette teardown ok");

// pass 135: ground + chrome teardown, iOS Settings skeleton.
{
  const tail = css.slice(css.indexOf("pass 135: ground"), css.indexOf("pass 136:"));
  assert.ok(tail.includes("body::before{display:none}") &&
    tail.includes("html,body{background:#F2F2F7}") &&
    tail.includes("html,body{background:#000000}") &&
    tail.includes("rgba(0,122,255,.20)") &&
    !tail.includes("#4F46E5") && !tail.includes("#D9EAFF"),
    "pass 135 plain grouped ground, no ambient wash, lens state");
}
console.log("pass 135 ground chrome teardown ok");

// pass 136: home teardown home-v7.
{
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = appJs.slice(appJs.indexOf("function renderHome"),
                          appJs.indexOf("function renderCourses"));
  assert.ok(seg.includes("home-v7") && seg.includes("hero-metrics") &&
            seg.includes('uiIcon("sun")') && !seg.includes("home-pills"),
    "pass 136 home-v7 meta line, aligned tomorrow row, no pills");
  const tail = css.slice(css.indexOf("pass 136: home teardown"), css.indexOf("pass 137:"));
  assert.ok(tail.includes(".home-v7 .home-greeting{font-size:34px") &&
            tail.includes("box-shadow:inset 0 0 0 2px #007AFF") &&
            tail.includes("border-radius:999px") &&
            !tail.includes("#4F46E5"),
    "pass 136 large title, ring now-segment, capsule button");
}
console.log("pass 136 home teardown ok");

/* advantage-strength: advantage (d164 优点；优势 "A clear advantage
   of online courses is flexibility") and strength (d140 优势 "Build
   on a strength while you repair a weakness") in the plus-point
   sense graded wrong when swapped. Only that sense folds onto
   advantage; physical strength, "take advantage of" and the bare
   terms stay distinct. */
{
  const ok = [
    ["A clear advantage of online courses is flexibility.",
     "A clear strength of online courses is flexibility."],
    ["The main advantage is flexibility.",
     "The main strength is flexibility."],
    ["One advantage of studying online is flexibility.",
     "One strength of studying online is flexibility."],
    ["Build on a strength while you repair a weakness.",
     "Build on an advantage while you repair a weakness."],
    ["The strengths of the plan are clear.",
     "The advantages of the plan are clear."],
    ["Flexibility is a key advantage.",
     "Flexibility is a key strength."],
    ["List the advantages and disadvantages.",
     "List the strengths and weaknesses."],
    ["Another advantage is the low cost.",
     "Another strength is the low cost."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `advantage/strength counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `strength/advantage counts: ${answer}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "advantage" }, "strength"),
    "bare advantage is not strength");
  assert.ok(!L.gradeAnswer(
    { answer: "He has great physical strength." },
    "He has great physical advantage."),
    "physical strength is not advantage");
  assert.ok(!L.gradeAnswer(
    { answer: "Take advantage of the offer." },
    "Take strength of the offer."),
    "take advantage of is not strength");
  assert.ok(!L.gradeAnswer(
    { answer: "Strength training builds muscle." },
    "Advantage training builds muscle."),
    "strength training is not advantage");
}
console.log("advantage-strength regressions ok");

/* hence-dropped-subject: hence (d113 因此) already folded to
   therefore before a clause, but not when a dropped subject after
   "and" left a single verb ("She studied hard and hence passed",
   d110 stored with therefore; consequently/as a result folded
   there). The noun fragment "hence the delay" and bare "hence"
   stay distinct. */
{
  const ok = [
    ["She studied hard and therefore passed.",
     "She studied hard and hence passed."],
    ["He trained daily and consequently won.",
     "He trained daily and hence won."],
    ["She practised daily and therefore succeeded.",
     "She practised daily and hence succeeded."],
    ["He was ill, therefore he stayed home.",
     "He was ill, hence he stayed home."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `therefore/hence counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `hence/therefore counts: ${answer}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "The road is closed; hence the delay." },
    "The road is closed; therefore the delay."),
    "hence + noun fragment does not fold");
  assert.ok(!L.gradeAnswer({ answer: "hence" }, "therefore"),
    "bare hence is not therefore");
}
console.log("hence-dropped-subject regressions ok");

/* demand-require: demand the verb (d144 要求 "Workers demand that
   the company improve safety", "Online study demands considerable
   self-discipline") and require (d103/d134 要求；需要 "online
   learning requires self-discipline", "This problem requires
   urgent action") are the same 要求 verb, but typing one where
   the other is stored graded wrong. Only the transitive verb
   folds: noun demand 需求 (demand for/fell, meet demand), passive
   "are demanded to sign in", adjectival "a demanding job" /
   "required attendance" and the bare term stay distinct. */
{
  const ok = [
    ["Online study demands considerable self-discipline.",
     "Online study requires considerable self-discipline."],
    ["Although online learning is flexible, it requires self-discipline.",
     "Although online learning is flexible, it demands self-discipline."],
    ["This course requires regular attendance.",
     "This course demands regular attendance."],
    ["This problem requires urgent action.",
     "This problem demands urgent action."],
    ["Workers demand that the company improve safety.",
     "Workers require that the company improve safety."],
    ["Residents demand safer streets.",
     "Residents require safer streets."],
    ["The course demanded regular attendance.",
     "The course required regular attendance."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `demand/require counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `require/demand counts: ${answer}`);
  }
  const bad = [
    ["Demand for bicycles rose during the strike.",
     "Require for bicycles rose during the strike."],
    ["Prices rose; consequently, demand fell.",
     "Prices rose; consequently, require fell."],
    ["Supply cannot meet demand for affordable housing.",
     "Supply cannot meet require for affordable housing."],
    ["All visitors are required to sign in.",
     "All visitors are demanded to sign in."],
    ["Check the verb form required by the subject.",
     "Check the verb form demanded by the subject."],
    ["Required attendance is checked daily.",
     "Demanded attendance is checked daily."],
    ["It is a demanding job.", "It is a needing job."],
    ["demand", "require"],
  ];
  for (const [answer, input] of bad)
    assert.ok(!L.gradeAnswer({ answer }, input),
      `noun/passive demand stays wrong: ${input}`);
}
console.log("demand-require regressions ok");

/* because-since-past: the because/since fold only covered the
   present-tense causal clause, so the past causal sentences the
   lessons themselves store with because ("He stayed home because
   he was ill", "We missed the bus because it had left early",
   "She was sad because she had lost her phone", "the manager was
   ill", "pollution was rising", "the prints were small") graded
   wrong with causal since swapped in, and vice versa. Temporal
   since (time point, age/life-stage clause, ever since, bare
   term) must stay distinct. */
{
  const ok = [
    ["He stayed home because he was ill.",
     "He stayed home since he was ill."],
    ["We missed the bus because it had left early.",
     "We missed the bus since it had left early."],
    ["She was sad because she had lost her phone.",
     "She was sad since she had lost her phone."],
    ["The meeting was put off because the manager was ill.",
     "The meeting was put off since the manager was ill."],
    ["The city banned cars because pollution was rising.",
     "The city banned cars since pollution was rising."],
    ["It might have been the dog, because the prints were small.",
     "It might have been the dog, since the prints were small."],
    ["Since it was raining, we stayed at home.",
     "Because it was raining, we stayed at home."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `past causal since counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `past causal because counts: ${answer}`);
  }
  const bad = [
    ["Mei has been learning the piano since she was seven.",
     "Mei has been learning the piano because she was seven."],
    ["I have lived here since 2020.",
     "I have lived here because 2020."],
    ["They have been looking for a flat since June.",
     "They have been looking for a flat because June."],
    ["We have known each other since we were children.",
     "We have known each other because we were children."],
    ["He has lived here since he was young.",
     "He has lived here because he was young."],
    ["She has sung since she was a child.",
     "She has sung because she was a child."],
    ["I have loved music since I was born.",
     "I have loved music because I was born."],
    ["Ever since he was ill, he has rested more.",
     "Ever because he was ill, he has rested more."],
    ["since", "because"],
  ];
  for (const [answer, input] of bad) {
    assert.ok(!L.gradeAnswer({ answer }, input),
      `temporal since stays wrong: ${input}`);
    assert.ok(!L.gradeAnswer({ answer: input }, answer),
      `temporal because stays wrong: ${answer}`);
  }
}
console.log("because-since-past regressions ok");

// pass 137: courses teardown courses-v7.
{
  const seg = app.slice(app.indexOf("function renderCourses"),
                        app.indexOf("function renderLessonOverview"));
  assert.ok(seg.includes("courses-v7") && seg.includes("courses-eyebrow") &&
            seg.includes("course-all") && !seg.includes("course-overall-card"),
    "pass 137 courses-v7 head, segments, one summary card");
  const tail = css.slice(css.indexOf("pass 137: courses teardown"));
  assert.ok(tail.includes(".courses-v7 .courses-title{font-size:34px") &&
            tail.includes("box-shadow:inset 0 0 0 2.5px #007AFF") &&
            tail.includes("border-radius:999px") && !tail.includes("#4F46E5"),
    "pass 137 large title, ring now-segment, capsule button");
}
console.log("pass 137 courses teardown ok");

// pass 138: four-tab teardown — black focus panel + split hero +
// two-column tiles on ALL four tabs (boss 2026-12-23 08:09).
{
  const home = app.slice(app.indexOf("function renderHome"),
                        app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                        app.indexOf("function renderLessonOverview"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                        app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                        app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v8") && home.includes("hero-split") &&
            courses.includes("courses-v8") && courses.includes("course-all") &&
            rec.includes("records-v7") && rec.includes("focus-panel") &&
            mine.includes("mine-v7") && mine.includes("focus-panel"),
    "pass 138 all four tabs carry the new skeleton");
  const tail = css.slice(css.indexOf("pass 138: FOUR-TAB"));
  assert.ok(tail.includes(".focus-panel{background:#000") &&
            tail.includes("grid-template-columns:1fr 1fr") &&
            tail.includes(".rec-metric:first-child b{font-size:72px") &&
            !tail.includes("#FF8"),
    "pass 138 black panel, tiles, giant streak, no orange");
}
console.log("pass 138 four-tab teardown ok");

/* figure-evidence-verb: the figure->number fold (line ~1052) ran
   before the evidence-verb fold, so "The figures indicate..."
   (d141 stored) became "numbers suggest" while "figures
   demonstrate/illustrate" stayed "figures suggest" and graded
   wrong; singular "figure indicates/shows" became "number
   indicates/shows" (number was not an evidence subject) and also
   graded wrong, as did past/perfect/question forms. Bare terms,
   phone number, person figure, figure out and "number of"
   must stay distinct. */
{
  const ok = [
    ["The figures indicate a slow recovery.",
     "The figures demonstrate a slow recovery."],
    ["The figures indicate a slow recovery.",
     "The figures illustrate a slow recovery."],
    ["The figures indicate a slow recovery.",
     "The numbers demonstrate a slow recovery."],
    ["The figure indicates a slow recovery.",
     "The figure shows a slow recovery."],
    ["The figure indicates a slow recovery.",
     "The number suggests a slow recovery."],
    ["The figures indicated a slow recovery.",
     "The numbers demonstrated a slow recovery."],
    ["The figures have shown a slow recovery.",
     "The numbers have shown a slow recovery."],
    ["The figure has shown a slow recovery.",
     "The number has demonstrated a slow recovery."],
    ["What do the figures indicate?",
     "What do the figures demonstrate?"],
    ["What does the figure indicate?",
     "What does the figure show?"],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `figure evidence verb counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `figure evidence verb reverse counts: ${answer}`);
  }
  const bad = [
    ["figure", "number"],
    ["What is your phone number?", "What is your phone figure?"],
    ["The figure is tall.", "The number is tall."],
    ["Figure out the answer.", "Number out the answer."],
    ["The number of visitors rose last year.",
     "The figure of visitors rose last year."],
    ["A number of factors affect health.",
     "A figure of factors affect health."],
    ["The sign indicates the exit.", "The sign demonstrates the exit."],
  ];
  for (const [answer, input] of bad) {
    assert.ok(!L.gradeAnswer({ answer }, input),
      `figure/number stays distinct: ${input}`);
    assert.ok(!L.gradeAnswer({ answer: input }, answer),
      `figure/number reverse stays distinct: ${answer}`);
  }
}
console.log("figure-evidence-verb regressions ok");

// pass 138 fix: panel background specificity beats white-card rules.
{
  const tail = css.slice(css.indexOf("pass 138 fix"));
  assert.ok(tail.includes(".home-v8 .home-hero-v2.focus-panel") &&
            tail.includes(".records-v7 .rec-summary-v3.focus-panel") &&
            tail.includes("background:#000"),
    "pass 138 fix black panel specificity");
}
console.log("pass 138 fix ok");

/* tradition-custom: "tradition" (d54/d79/d130 传统 "Making
   dumplings is a family tradition", "The festival is a tradition
   that brings neighbours together") and "custom" (d79 风俗；习惯
   "It is a custom to give gifts at weddings", d130 习俗 "It is a
   custom to remove shoes before entering the house") name the
   same handed-down practice in these frames, but swapping them
   graded wrong. Only the tradition frames fold custom(s) onto
   tradition(s); the bare terms, customs as border control
   (customs officer/duty), custom-made goods, and a personal
   good/healthy habit must stay distinct. */
{
  const ok = [
    ["Making dumplings is a family tradition.",
     "Making dumplings is a family custom."],
    ["Eating together is a family tradition.",
     "Eating together is a family custom."],
    ["It is a custom to give gifts at weddings.",
     "It is a tradition to give gifts at weddings."],
    ["It is a custom to remove shoes before entering the house.",
     "It is a tradition to remove shoes before entering the house."],
    ["The festival is a tradition that brings neighbours together.",
     "The festival is a custom that brings neighbours together."],
    ["Local traditions differ from town to town.",
     "Local customs differ from town to town."],
    ["The custom of removing shoes is common here.",
     "The tradition of removing shoes is common here."],
    ["Old traditions should be protected.",
     "Old customs should be protected."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `tradition/custom counts: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `tradition/custom reverse counts: ${answer}`);
  }
  const bad = [
    ["tradition", "custom"],
    ["The customs officer checked our bags.",
     "The traditions officer checked our bags."],
    ["They paid customs duty on the car.",
     "They paid traditions duty on the car."],
    ["This is a custom-made suit.",
     "This is a tradition-made suit."],
    ["Reading before bed is a good habit.",
     "Reading before bed is a good custom."],
    ["Drinking water in the morning is a healthy habit.",
     "Drinking water in the morning is a healthy custom."],
  ];
  for (const [answer, input] of bad) {
    assert.ok(!L.gradeAnswer({ answer }, input),
      `tradition/custom stays distinct: ${input}`);
    assert.ok(!L.gradeAnswer({ answer: input }, answer),
      `tradition/custom reverse stays distinct: ${answer}`);
  }
}
console.log("tradition-custom regressions ok");

// pass 139: four-tab teardown 2 — white editorial skeleton on ALL
// four tabs (boss 2026-12-23 08:09: visibly different every round).
{
  const home = app.slice(app.indexOf("function renderHome"),
                        app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                        app.indexOf("function renderLessonOverview"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                        app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                        app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v9") && courses.includes("courses-v9") &&
            rec.includes("records-v8") && mine.includes("mine-v8"),
    "pass 139 all four tabs carry the editorial skeleton");
  const tail = css.slice(css.indexOf("pass 139: FOUR-TAB"));
  assert.ok(tail.includes("border-top:6px solid #007AFF") &&
            tail.includes("font-size:44px") &&
            tail.includes(".home-rows{display:block") &&
            tail.includes(".menu-list{display:block") &&
            tail.includes("grid-template-columns:1fr 1fr 1fr") &&
            !tail.includes("#FF8") && !tail.includes("focus-panel{background:#000"),
    "pass 139 white editorial, blue rule, hairline lists, no black panel");
}
console.log("pass 139 four-tab editorial teardown ok");

/* journey-trip: "journey" (d44/d79 旅程 "Have a safe journey
   home", "The journey took three days by train", d102 "after the
   long journey") and "trip" (d31 "We planned a short trip for
   May", d32 "How was your trip?", d79 "How was your trip to the
   old town?") name the same travel in noun frames, but swapping
   them graded wrong. Only those frames fold trip(s) onto
   journey(s); the bare terms, fixed field/day/school/round
   trips, the verb trip over, and journey times stay distinct. */
{
  const ok = [
    ["The journey took three days by train.",
     "The trip took three days by train."],
    ["We planned a short trip for May.",
     "We planned a short journey for May."],
    ["How was your trip?", "How was your journey?"],
    ["I am exhausted after the long journey.",
     "I am exhausted after the long trip."],
    ["Have a safe journey home!", "Have a safe trip home!"],
    ["How was your trip to the old town?",
     "How was your journey to the old town?"],
    ["For short trips, the bus is usually the cheapest choice.",
     "For short journeys, the bus is usually the cheapest choice."],
    ["It was a memorable trip for several reasons.",
     "It was a memorable journey for several reasons."],
    ["People generally prefer shorter journeys.",
     "People generally prefer shorter trips."],
    ["We hope you will enjoy your trip.",
     "We hope you will enjoy your journey."],
  ];
  for (const [answer, input] of ok) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `journey/trip accepted: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `journey/trip reverse accepted: ${answer}`);
  }
  const bad = [
    ["journey", "trip"],
    ["a field trip", "a field journey"],
    ["a day trip", "a day journey"],
    ["the school trip", "the school journey"],
    ["a round trip ticket", "a round journey ticket"],
    ["Do not trip over the step.", "Do not journey over the step."],
    ["a reduction in journey times", "a reduction in trip times"],
  ];
  for (const [answer, input] of bad) {
    assert.ok(!L.gradeAnswer({ answer }, input),
      `journey/trip stays distinct: ${input}`);
    assert.ok(!L.gradeAnswer({ answer: input }, answer),
      `journey/trip reverse stays distinct: ${answer}`);
  }
}
console.log("journey-trip regressions ok");

// pass 140: four-tab teardown 3 — grouped grey ground, compact
// header, solid-blue focus card, white inset grouped lists on ALL
// four tabs (boss 2026-12-23 08:09: every update visibly
// different, all four interfaces together).
{
  const home = app.slice(app.indexOf("function renderHome"),
                        app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                            app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                        app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                         app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v10") && courses.includes("courses-v10") &&
            rec.includes("records-v9") && mine.includes("mine-v9"),
    "pass 140 all four tabs carry the grouped skeleton");
  const tail = css.slice(css.indexOf("pass 140: FOUR-TAB"));
  assert.ok(tail.includes("background:#F2F2F7") &&
            tail.includes("background:#007AFF;color:#fff") &&
            tail.includes("border-radius:28px") &&
            tail.includes("border-radius:20px") &&
            !tail.includes("#FF8A3D"),
    "pass 140 grouped grey, blue focus card, inset lists, no orange");
}
console.log("pass 140 four-tab grouped teardown ok");

/* solve-tackle: "solve" (d90 解决) and "tackle" (d163 应对；解决
   （问题）) share the 解决 gloss in problem frames; swaps graded
   wrong before the fold. "solve for x" / "problem-solving" stay
   distinct. */
{
  const good = [
    ["Can you solve this maths problem?", "Can you tackle this maths problem?"],
    ["Cities must tackle air pollution at its source", "Cities must solve air pollution at its source"],
    ["Governments must tackle air pollution", "Governments must solve air pollution"],
    ["We need to solve the problem", "We need to tackle the problem"],
    ["She solved the problem quickly", "She tackled the problem quickly"],
    ["How can we solve this issue", "How can we tackle this issue"],
    ["Everyone should try harder to solve it", "Everyone should try harder to tackle it"],
    ["A different approach may solve the problem faster", "A different approach may tackle the problem faster"],
    ["solve", "tackle"],
    ["The problem should be solved seriously", "The problem should be tackled seriously"],
    ["Solving problems takes time", "Tackling problems takes time"],
  ];
  for (const [answer, input] of good) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `solve/tackle swap accepted: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `solve/tackle reverse swap accepted: ${answer}`);
  }
  const bad = [
    ["Solve for x in this equation", "Tackle for x in this equation"],
    ["Problem-solving skills remain useful", "Problem-tackling skills remain useful"],
  ];
  for (const [answer, input] of bad) {
    assert.ok(!L.gradeAnswer({ answer }, input),
      `solve/tackle stays distinct: ${input}`);
    assert.ok(!L.gradeAnswer({ answer: input }, answer),
      `solve/tackle reverse stays distinct: ${answer}`);
  }
}
console.log("solve-tackle regressions ok");

// pass 140 fix: courses white capsule + home white glyph specificity.
{
  const tail = css.slice(css.indexOf("pass 140 fix"));
  assert.ok(tail.includes(".courses-v10 .course-hero-v2 .big-start.primary") &&
            tail.includes(".home-v10 .home-row span.ui-icon svg") &&
            tail.includes("stroke:#fff"),
    "pass 140 fix specificity");
}
console.log("pass 140 fix ok");

// pass 141: four-tab teardown 4 — white mosaic skeleton on ALL
// four tabs (boss 2026-12-23 08:09).
{
  const home = app.slice(app.indexOf("function renderHome"),
                        app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                            app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                        app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                         app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v11") && courses.includes("courses-v11") &&
            rec.includes("records-v10") && mine.includes("mine-v10"),
    "pass 141 all four tabs carry the mosaic skeleton");
  const tail = css.slice(css.indexOf("pass 141: FOUR-TAB"));
  assert.ok(tail.includes("background:#fff") &&
            tail.includes("border-radius:50%") &&
            tail.includes("grid-template-columns:1fr 1fr") &&
            tail.includes("background:#F2F2F7") &&
            !tail.includes("#FF8A3D"),
    "pass 141 white mosaic, medallion, tile grid, no orange");
}
console.log("pass 141 four-tab mosaic teardown ok");

// crucial-role: "play a crucial role" (= very important) and
// significant/important role are one frame; vital/key/major/central/
// essential role swaps graded wrong before the fold. Predicative
// crucial/essential and bare terms stay distinct.
{
  const good = [
    ["Education plays a significant role in reducing poverty",
     "Education plays a crucial role in reducing poverty"],
    ["Teachers play a crucial role in fostering curiosity",
     "Teachers play a vital role in fostering curiosity"],
    ["Teachers play a crucial role in fostering curiosity",
     "Teachers play a key role in fostering curiosity"],
    ["Teachers play a crucial role in fostering curiosity",
     "Teachers play a major role in fostering curiosity"],
    ["Teachers play a crucial role in fostering curiosity",
     "Teachers play an essential role in fostering curiosity"],
    ["Education plays an important role in reducing poverty",
     "Education plays a central role in reducing poverty"],
  ];
  for (const [answer, input] of good) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `crucial-role swap accepted: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `crucial-role reverse swap accepted: ${answer}`);
  }
  const bad = [
    ["It is essential to protect personal data",
     "It is important to protect personal data"],
    ["essential bills", "important bills"],
    ["crucial", "important"],
    ["a key factor", "an important factor"],
  ];
  for (const [answer, input] of bad) {
    assert.ok(!L.gradeAnswer({ answer }, input),
      `crucial-role stays distinct: ${input}`);
  }
}
console.log("crucial-role regressions ok");

// pass 141 fix: friends label white, no stray separators, week dots.
{
  const tail = css.slice(css.indexOf("pass 141 fix"));
  assert.ok(tail.includes(".mine-friends-list .menu-item>span{color:#fff}") &&
            tail.includes("::before") && tail.includes("display:none") &&
            tail.includes(".week-day i{background:#E5E5EA"),
    "pass 141 fix specificity");
}
console.log("pass 141 fix ok");

// pass 141 fix2: friends label specificity mirror.
{
  const tail = css.slice(css.indexOf("pass 141 fix2"));
  assert.ok(tail.includes(".mine-friends-list .menu-item>span:not(.ui-icon):not(.menu-arrow):not(.menu-value){color:#fff}"),
    "pass 141 fix2 specificity");
}
console.log("pass 141 fix2 ok");


// pass 142: four-tab teardown 5 — iOS Settings index skeleton on
// ALL four tabs (grouped grey, stacked large title, blue banner
// strip, single-column grouped rows), replacing pass 141 mosaic.
{
  const home = app.slice(app.indexOf("function renderHome"),
                           app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                              app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                          app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                           app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v12") && courses.includes("courses-v12") &&
            rec.includes("records-v11") && mine.includes("mine-v11"),
    "pass 142 all four tabs carry the Settings index skeleton");
  const tail = css.slice(css.indexOf("pass 142: FOUR-TAB"));
  assert.ok(tail.includes("background:#F2F2F7") &&
            tail.includes("font-size:34px") &&
            tail.includes("border-radius:10px") &&
            tail.includes(".hero-day") && tail.includes("width:100%;height:56px") &&
            tail.includes("grid-template-columns:1fr 1fr 1fr") &&
            !tail.includes("#FF8A3D"),
    "pass 142 grouped grey, banner strip, grouped rows, no orange");
}
console.log("pass 142 four-tab Settings index teardown ok");


// pass 143: four-tab teardown 6 — centred Fitness-ring skeleton on
// ALL four tabs (white ground, centred ring, dot steps, icon dock),
// replacing pass 142 Settings index.
{
  const home = app.slice(app.indexOf("function renderHome"),
                           app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                              app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                          app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                           app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v13") && courses.includes("courses-v13") &&
            rec.includes("records-v12") && mine.includes("mine-v12"),
    "pass 143 all four tabs carry the centred ring skeleton");
  const tail = css.slice(css.indexOf("pass 143: FOUR-TAB"));
  assert.ok(tail.includes("background:#fff") &&
            tail.includes("width:172px;height:172px") &&
            tail.includes("border:13px solid #007AFF") &&
            tail.includes("grid-template-columns:1fr 1fr") &&
            !tail.includes("#FF8A3D"),
    "pass 143 white ground, centred ring, icon dock, no orange");
}
console.log("pass 143 four-tab centred ring teardown ok");

// many-much-a-lot-of: many/much/a lot of are taught in d28/d70 for
// the same gloss; swapping them before a plural/uncountable noun
// graded wrong before the fold. Degree frames, bare terms and
// adverbial a lot stay distinct.
{
  const good = [
    ["Many people like football", "A lot of people like football"],
    ["There are many people here", "There are a lot of people here"],
    ["We have much homework today", "We have a lot of homework today"],
    ["I drink much water", "I drink a lot of water"],
    ["She saved much money", "She saved a lot of money"],
    ["Many young people came", "A lot of young people came"],
    ["We had much fun at the party", "We had a lot of fun at the party"],
    ["Many of the students passed", "A lot of the students passed"],
    ["Much of the water is clean", "A lot of the water is clean"],
    ["Many workers lost their jobs", "A lot of workers lost their jobs"],
  ];
  for (const [answer, input] of good) {
    assert.ok(L.gradeAnswer({ answer }, input),
      `many-much-a-lot-of swap accepted: ${input}`);
    assert.ok(L.gradeAnswer({ answer: input }, answer),
      `many-much-a-lot-of reverse swap accepted: ${answer}`);
  }
  const bad = [
    ["How many people came", "How a lot of people came"],
    ["so many people", "so a lot of people"],
    ["a lot of", "many"],
    ["thanks a lot", "thanks many"],
    ["much better", "a lot of better"],
    ["many a time", "a lot of a time"],
  ];
  for (const [answer, input] of bad) {
    assert.ok(!L.gradeAnswer({ answer }, input),
      `many-much-a-lot-of stays distinct: ${input}`);
  }
}
console.log("many-much-a-lot-of regressions ok");


// pass 143 fix: courses hero-top centred group specificity.
{
  const tail = css.slice(css.indexOf("pass 143 fix"));
  assert.ok(tail.includes(".courses-v13.courses-v13 .course-hero-top") &&
            tail.includes("margin-left:0;margin-right:0"),
    "pass 143 fix specificity");
}
console.log("pass 143 fix ok");

// pass 144: four-tab teardown 7 — black masthead + overlapping
// white sheet + left timeline on ALL four tabs, replacing pass
// 143 centred ring.
{
  const home = app.slice(app.indexOf("function renderHome"),
                           app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                              app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                          app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                           app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v14") && courses.includes("courses-v14") &&
            rec.includes("records-v13") && mine.includes("mine-v13"),
    "pass 144 all four tabs carry the masthead sheet skeleton");
  const tail = css.slice(css.indexOf("pass 144: FOUR-TAB"));
  assert.ok(tail.includes("linear-gradient(#000 0,#000 252px,#F2F2F7 252px)") &&
            tail.includes("font-size:40px") &&
            tail.includes("margin-top:-34px") &&
            tail.includes("padding-left:28px") &&
            !tail.includes("#FF8A3D"),
    "pass 144 black masthead, overlapping sheet, timeline, no orange");
}
console.log("pass 144 four-tab masthead sheet teardown ok");

// pass 145: four-tab teardown 8 — pale blue-grey ground, chart
// card with outlined numeral + vertical bars, black capsule,
// two-column square tiles on ALL four tabs, replacing pass 144
// black masthead + sheet + timeline.
{
  const home = app.slice(app.indexOf("function renderHome"),
                           app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"),
                              app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"),
                          app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"),
                           app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v15") && courses.includes("courses-v15") &&
            rec.includes("records-v14") && mine.includes("mine-v14"),
    "pass 145 all four tabs carry the chart-card tile skeleton");
  const tail = css.slice(css.indexOf("pass 145: FOUR-TAB"));
  assert.ok(tail.includes("background:#E9EFF8") &&
            tail.includes("-webkit-text-stroke:2.5px #007AFF") &&
            tail.includes("grid-template-columns:1fr 1fr") &&
            tail.includes("background:#000;color:#fff;border-radius:999px") &&
            !tail.includes("#FF8A3D"),
    "pass 145 pale ground, outlined numeral, tiles, black capsule, no orange");
}
console.log("pass 145 four-tab chart tile teardown ok");

// pass 146: four-tab teardown 9 — blue spine ledger.
{
  const home = app.slice(app.indexOf("function renderHome"), app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"), app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"), app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"), app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v16") && courses.includes("courses-v16") &&
            rec.includes("records-v15") && mine.includes("mine-v15"),
    "pass 146 all four tabs carry the blue-spine ledger skeleton");
  const tail = css.slice(css.indexOf("pass 146: FOUR-TAB"));
  assert.ok(tail.includes("linear-gradient(to right,#007AFF 0 12px,#fff 12px)") &&
            tail.includes("border-bottom:3px solid #000") &&
            tail.includes("flex-direction:row-reverse") &&
            !tail.includes("#FF8A3D"),
    "pass 146 blue spine, ledger rules, reversed hero, no orange");
}
console.log("pass 146 four-tab blue-spine ledger teardown ok");

// pass 147: four-tab teardown 10 — dark stage + white sheet.
{
  const home = app.slice(app.indexOf("function renderHome"), app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"), app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"), app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"), app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v17") && courses.includes("courses-v17") &&
            rec.includes("records-v16") && mine.includes("mine-v16"),
    "pass 147 all four tabs carry the dark-stage sheet skeleton");
  const tail = css.slice(css.indexOf("pass 147: FOUR-TAB"));
  assert.ok(tail.includes("background:#101014") &&
            tail.includes("border-radius:32px") &&
            tail.includes("background:#1C1C1E") &&
            !tail.includes("#FF8A3D"),
    "pass 147 dark ground, white sheet, dark rows, no orange");
}
console.log("pass 147 four-tab dark-stage sheet teardown ok");

// pass 148: four-tab teardown 11 — white calendar planner + icon dock.
{
  const home = app.slice(app.indexOf("function renderHome"), app.indexOf("function renderCourses"));
  const courses = app.slice(app.indexOf("function renderCourses"), app.indexOf("function renderLessonDetail"));
  const rec = app.slice(app.indexOf("function renderRecords"), app.indexOf("function importNeedsConfirm"));
  const mine = app.slice(app.indexOf("function renderMine"), app.indexOf("function renderPrivacy"));
  assert.ok(home.includes("home-v18") && courses.includes("courses-v18") &&
            rec.includes("records-v17") && mine.includes("mine-v17"),
    "pass 148 all four tabs carry the calendar planner skeleton");
  const tail = css.slice(css.indexOf("pass 148: FOUR-TAB"));
  assert.ok(tail.includes("font-size:48px") &&
            tail.includes("-webkit-text-stroke:2.5px #007AFF") &&
            tail.includes("grid-template-columns:1fr 1fr 1fr") &&
            !tail.includes("#FF8A3D"),
    "pass 148 white planner, outlined numeral, icon dock, no orange");
}
console.log("pass 148 four-tab calendar planner teardown ok");

// pass 149: white default + 夜晚护眼 toggle (boss 2026-12-23 11:56-11:58).
{
  const mine = app.slice(app.indexOf("function renderMine"), app.indexOf("function renderPrivacy"));
  assert.ok(mine.includes("夜晚护眼") && mine.includes('data-act="night-toggle"') &&
            mine.includes('role="switch"') && mine.includes("ios-switch"),
    "pass 149 mine carries the night eye-care switch");
  assert.ok(app.includes('LS_NIGHT = "ielts7-night-v1"') &&
            app.includes('case "night-toggle"') && app.includes("applyNight()"),
    "pass 149 night choice persisted and applied");
  const tail = css.slice(css.indexOf("pass 149:"));
  assert.ok(tail.includes('html[data-night="1"]') && tail.includes("#211D19") &&
            tail.includes("#F0E7DA") && !tail.includes("#FF8A3D"),
    "pass 149 warm eye-care dark, cream text, no orange");
}
console.log("pass 149 white default + night eye-care ok");

// pass 150: 夜晚护眼漏染修复 — night rules must outrank pass-148
// white skeleton (four-class selectors), switch row full width,
// and index must not document.write a permanent dark ground
// (toggling off left outer background/tabbar dark until refresh).
{
  const tail = css.slice(css.indexOf("pass 150:"));
  assert.ok(tail.includes('html[data-night="1"] body .home-hero-v2') &&
            tail.includes('html[data-night="1"] body .menu-item') &&
            tail.includes("background:#2C2721!important") &&
            tail.includes("color:#F0E7DA!important") &&
            tail.includes(".menu-list:has(.night-row)") &&
            tail.includes("white-space:nowrap"),
    "pass 150 night surfaces/titles flip, switch label never wraps");
  const idx = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(!idx.includes("document.write") &&
            idx.includes('html[data-night="1"] body{background:#211D19}'),
    "pass 150 night ground follows dataset, toggle off restores white");
}
console.log("pass 150 night eye-care leak fix ok");

// pass 151: iOS system native four tabs (boss 2026-12-23 12:08).
{
  const tail = css.slice(css.indexOf("pass 151: iOS system native"));
  assert.ok(tail.includes("#F2F2F7") && tail.includes("border-radius:10px") &&
            tail.includes("font-size:34px") && tail.includes("width:29px") &&
            tail.includes("height:50px") && tail.includes(".hero-day{display:none") &&
            tail.includes("rgba(255,255,255,.72)") && !tail.includes("orange"),
    "pass 151 iOS grouped skeleton, no planner/dock/blue-bar");
}
console.log("pass 151 iOS system native four tabs ok");

// pass 152: vertical grouped rows, no grid tiles (screenshot residuals).
{
  const tail = css.slice(css.indexOf("pass 152: fix pass-151 residuals"));
  assert.ok(tail.includes("display:block!important") && tail.includes("flex-direction:column!important") &&
            tail.includes("white-space:nowrap!important") && tail.includes("height:64px"),
    "pass 152 vertical iOS rows, metrics number-over-label, tab label unclipped");
}
console.log("pass 152 vertical grouped rows ok");
// pass 153: iOS 26/27 Liquid Glass — glass only on nav layer.
{
  const tail = css.slice(css.indexOf("pass 153: iOS 26/27 Liquid Glass"));
  assert.ok(tail.includes("left:21px") && tail.includes("height:62px") &&
            tail.includes("border-radius:31px") && tail.includes("blur(28px)") &&
            tail.includes("border-radius:26px") && tail.includes("home-step-row") &&
            tail.includes("left:57px") && !tail.includes("orange"),
    "pass 153 liquid glass capsule tab bar, grouped content, inset hairlines");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("这一课的九步") && app.includes("home-step-row"),
    "pass 153 home nine-step grouped rows");
}
console.log("pass 153 liquid glass ok");

/* must-have-to: d36 teaches must （必须，说话人强调 "We must be
   quiet in the library") and have to （不得不；必须 "I have to get
   up early for work", pattern "I have to work on Sunday", he/she
   has to) in the same lesson, but swapping them in a sentence
   graded wrong both ways. Only the affirmative present obligation
   frame folds: bare terms stay distinct (the d36 choice question
   contrasts them), mustn't/must not （禁止） never meets don't have
   to （不必）, and will/did/never have to keep their tense/polarity. */
{
  const pairs = [
    ["We must be quiet in the library.",
     "We have to be quiet in the library."],
    ["I have to get up early for work.",
     "I must get up early for work."],
    ["I have to work on Sunday.", "I must work on Sunday."],
    ["She has to work on Sunday.", "She must work on Sunday."],
    ["We must protect the environment.",
     "We have to protect the environment."],
    ["Everyone must follow the law.",
     "Everyone has to follow the law."],
    ["The report must be submitted by Friday.",
     "The report has to be submitted by Friday."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "must" }, "have to"),
    "bare must/have to stay distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "You mustn't park here." },
    "You don't have to park here."),
    "mustn't （禁止） is not don't have to （不必）");
  assert.ok(!L.gradeAnswer(
    { answer: "You must not break the law." },
    "You do not have to break the law."),
    "must not （禁止） is not do not have to （不必）");
  assert.ok(!L.gradeAnswer(
    { answer: "I will have to work on Sunday." },
    "I will must work on Sunday."),
    "will have to keeps its future form");
  assert.ok(!L.gradeAnswer(
    { answer: "It has to do with money." },
    "It must do with money."),
    "have to do with （与…有关） is not obligation");
}
console.log("must-have-to regressions ok");

// a-few-some: "some" (d28 一些 "I have some apples for you") and
// "a few" (d28/d40/d70 几个；一些 "I have a few friends/questions")
// before a plural countable noun graded each other wrong. Bare
// terms, any （疑问/否定 contrast), only a few, uncountable nouns
// and negative few stay distinct.
{
  const pairs = [
    ["I have some apples for you.", "I have a few apples for you."],
    ["I have a few questions.", "I have some questions."],
    ["I have a few friends in the city.",
     "I have some friends in the city."],
    ["I have a few questions about the lesson.",
     "I have some questions about the lesson."],
    ["She has some good friends here.",
     "She has a few good friends here."],
    ["We stayed some days and met some people.",
     "We stayed a few days and met a few people."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "a few" }, "some"),
    "bare a few/some stay distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "Do you have any questions?" },
    "Do you have a few questions?"),
    "any （疑问句） is not a few");
  assert.ok(!L.gradeAnswer(
    { answer: "Only a few people came." }, "Only some people came."),
    "only a few keeps its scarcity emphasis");
  assert.ok(!L.gradeAnswer(
    { answer: "I have some water." }, "I have a few water."),
    "a few + uncountable stays wrong");
  assert.ok(!L.gradeAnswer(
    { answer: "He has few friends here." }, "He has some friends here."),
    "negative few is not some");
}
console.log("a-few-some regressions ok");

// friend-code-qs-prefix: a stored code can itself start with QS
// (Q and S are both in the charset). Typing it bare ("QS7K3M9Q",
// no QS- prefix) used to strip the code's own first two letters,
// normalize to "", and fall through to nickname search blaming a
// private profile. Only a 10-char QS+code form loses the prefix.
{
  const store = new Map();
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) },
      fetch: async () => ({ ok: true, status: 200,
        text: async () => "[]" }) });
  assert.equal(acct.normalizeFriendCode("QS7K3M9Q"), "QS7K3M9Q",
    "bare code starting with QS keeps its own letters");
  assert.equal(acct.normalizeFriendCode("qs7k 3m9q"), "QS7K3M9Q",
    "bare QS-starting code, lowercase + space");
  assert.equal(acct.normalizeFriendCode("QS-QS7K-3M9Q"), "QS7K3M9Q",
    "prefixed QS-starting code still strips only the prefix");
  assert.equal(acct.normalizeFriendCode("QS-7K3M-9QX2"), "7K3M9QX2",
    "ordinary prefixed code unchanged");
  assert.equal(acct.normalizeFriendCode("qs7k3m9qx2"), "7K3M9QX2",
    "prefix without hyphen unchanged");
  assert.equal(acct.normalizeFriendCode("QS7K3M9"), "",
    "7-char fragment is not a code");
  assert.equal(acct.normalizeFriendCode("QS-QS7K3M9Q2"), "",
    "overlong code rejected");
}
console.log("friend-code-qs-prefix regressions ok");

/* barely-inversion: d105 teaches "barely" （几乎不；勉强） beside
   hardly/scarcely, and d145 stores "Hardly had I sat down when the
   phone rang." In the inversion frame "Barely had I sat down when
   ..." means exactly the same （刚坐下就...), but typing barely
   there graded wrong. Only "barely had ... when" folds to hardly;
   "could barely hear" (only just able), "barely passed" (just
   passed) and "barely anyone" stay distinct from hardly. */
{
  const pairs = [
    ["Hardly had I sat down when the phone rang.",
     "Barely had I sat down when the phone rang."],
    ["Scarcely had the film begun when the lights failed.",
     "Barely had the film begun when the lights failed."],
    ["Hardly had she finished when the audience applauded.",
     "Barely had she finished when the audience applauded."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "I could barely hear her voice." },
    "I could hardly hear her voice."),
    "could barely hear is not could hardly hear");
  assert.ok(!L.gradeAnswer(
    { answer: "He barely passed the exam." },
    "He hardly passed the exam."),
    "barely passed (just passed) is not hardly passed");
  assert.ok(!L.gradeAnswer(
    { answer: "Hardly anyone believed his story." },
    "Barely anyone believed his story."),
    "barely anyone stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "We barely had time to eat." },
    "We hardly had time to eat."),
    "barely had time (no when-clause) stays distinct");
}
console.log("barely-inversion regressions ok");

/* cause-lead-to: d110 teaches verb "cause" （导致， "Smoking can
   cause serious illness") beside "lead to" （导致， "Poor diet can
   lead to illness"), but swapping them in a sentence graded wrong.
   Only the verb with an object folds; the noun ("a major cause of
   disease", "two main causes"), passive "caused by", place objects
   ("the road leads to the station") and the bare term stay distinct. */
{
  const pairs = [
    ["Poor diet can lead to illness.",
     "Poor diet can cause illness."],
    ["Smoking can cause serious illness.",
     "Smoking can lead to serious illness."],
    ["Failure to plan leads to problems.",
     "Failure to plan causes problems."],
    ["His refusal to cooperate caused delays.",
     "His refusal to cooperate led to delays."],
    ["The introduction of bus lanes led to a reduction in journey times.",
     "The introduction of bus lanes caused a reduction in journey times."],
    ["Public speaking causes anxiety for many.",
     "Public speaking leads to anxiety for many."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Smoking is a major cause of disease." },
    "Smoking is a major lead to of disease."),
    "noun cause of stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "The delay was caused by traffic." },
    "The delay was led to by traffic."),
    "caused by stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "This road leads to the station." },
    "This road causes the station."),
    "place object lead to stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "This essay will examine the causes and possible solutions." },
    "This essay will examine the leads to and possible solutions."),
    "noun causes and stays distinct");
  assert.ok(!L.gradeAnswer({ answer: "lead to" }, "cause"),
    "bare cause is not lead to");
}
console.log("cause-lead-to regressions ok");
/* optional-that: complementizer "that" after reporting/cognition
   verbs is optional in standard English ("Studies suggest that
   sleep improves memory" d139, "She said that she was tired",
   "Teachers argue that phones..."), but dropping it graded wrong.
   Only that use folds: demonstrative "that book", purpose
   "so that", "provided that" and noun "evidence that" stay. */
{
  const pairs = [
    ["Studies suggest that sleep improves memory.",
     "Studies suggest sleep improves memory."],
    ["The evidence suggests that sleep matters.",
     "The evidence suggests sleep matters."],
    ["Research shows that sleep matters.",
     "Research shows sleep matters."],
    ["She said that she was tired.",
     "She said she was tired."],
    ["I think that prices will rise next year.",
     "I think prices will rise next year."],
    ["Teachers argue that phones make students lose focus.",
     "Teachers argue phones make students lose focus."],
    ["He told me that he was busy.",
     "He told me he was busy."],
    ["She admitted that she had made a mistake.",
     "She admitted she had made a mistake."],
    ["Some contend that homework should be abolished.",
     "Some contend homework should be abolished."],
    ["It indicates that sleep affects concentration.",
     "It indicates sleep affects concentration."],
    ["I hope that you are well.",
     "I hope you are well."],
    ["We know that the earth is round.",
     "We know the earth is round."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "I think that book is good." }, "I think book is good."),
    "demonstrative that book stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "I like that book." }, "I like book."),
    "demonstrative that stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "Speak slowly so that everyone can follow." },
    "Speak slowly so everyone can follow."),
    "purpose so that stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "Provided that training is available, automation can help." },
    "Provided training is available, automation can help."),
    "provided that stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "There is evidence that education reduces reoffending." },
    "There is evidence education reduces reoffending."),
    "noun evidence that stays distinct");
}
console.log("optional-that regressions ok");

// pass 154: Claude page-by-page critique applied.
{
  const tail = css.slice(css.indexOf("pass 154: Claude"));
  assert.ok(tail.includes("max-width:400px") && tail.includes("blur(30px) saturate(180%)") &&
    tail.includes("rgba(120,120,128,.16)") && tail.includes(".step-circle") &&
    tail.includes("font-size:34px") && tail.includes("min-height:44px") &&
    app.includes("course-all") && !app.includes("home-next") &&
    app.includes("累计分钟") && app.includes("test-sound-row"),
    "pass 154 Claude critique missing");
}
console.log("pass 154 Claude critique ok");
/* object-relative: an object relative pronoun can be that / which /
   who(m) or dropped entirely ("The novel which I read last week was
   great", "This is the book which I bought yesterday", "The cake
   that she made was delicious", stored omitted "a skill I learned
   recently" / "the way we work"), but swapping or dropping it graded
   wrong. Only the object frame folds (antecedent + pronoun subject +
   verb): subject relatives ("the people who live here"), complement
   that ("she said that she was tired"), temporal adjuncts ("this
   week I will...") and verb + object "you" ("helps you improve")
   stay distinct. */
{
  const pairs = [
    ["The novel which I read last week was great.",
     "The novel I read last week was great."],
    ["The novel which I read last week was great.",
     "The novel that I read last week was great."],
    ["This is the book which I bought yesterday.",
     "This is the book I bought yesterday."],
    ["The cake that she made was delicious.",
     "The cake she made was delicious."],
    ["The cake that she made was delicious.",
     "The cake which she made was delicious."],
    ["She cooks meals which she gives to old people.",
     "She cooks meals she gives to old people."],
    ["She is the kindest person that they know.",
     "She is the kindest person they know."],
    ["She is the kindest person that they know.",
     "She is the kindest person who they know."],
    ["I would like to describe a skill that I learned recently.",
     "I would like to describe a skill I learned recently."],
    ["Technology will change the way that we work.",
     "Technology will change the way we work."],
    ["The man who I met yesterday was kind.",
     "The man I met yesterday was kind."],
    ["Everything that he said was true.",
     "Everything he said was true."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "The people who live here are friendly." },
    "The people live here are friendly."),
    "subject relative who stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "The book that is on the table is mine." },
    "The book is on the table is mine."),
    "subject relative that stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "This week I will describe a skill." },
    "This week that I will describe a skill."),
    "temporal adjunct this week stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "Reviewing helps you improve faster." },
    "Reviewing helps that you improve faster."),
    "verb + object you stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "She said that she was tired." },
    "She said which she was tired."),
    "complement that is not which");
}
console.log("object-relative regressions ok");

// pass 155: v1.3.408 screenshot residuals fixed.
{
  const tail = css.slice(css.indexOf("pass 155:"));
  assert.ok(tail.includes("grid-template-columns:repeat(3,minmax(0,1fr))") &&
    tail.includes("padding-left:57px") && tail.includes("rgba(240,231,218,.55)") &&
    tail.includes("#8FC1F2") && tail.includes(".home-tomorrow{min-height:60px") &&
    tail.includes(".catalog-progress{margin:12px 0 0") &&
    tail.includes("height:.5px") && tail.includes("font-weight:400"),
    "pass 155 screenshot residuals missing");
}
console.log("pass 155 screenshot residuals ok");
/* indefinite -one/-body pronouns are exact synonyms: stored
   "Everyone must follow the law" / "Someone stole my bike" /
   "Nobody ever uses cash" rejected everybody / somebody / no one.
   "every one" (each one) stays distinct from everyone. */
{
  const pairs = [
    ["Everyone must follow the law.", "Everybody must follow the law."],
    ["Someone stole my bike last night.", "Somebody stole my bike last night."],
    ["Nobody ever uses cash.", "No one ever uses cash."],
    ["Do not tell anyone your password.", "Do not tell anybody your password."],
    ["It is everyone's duty.", "It is everybody's duty."],
    ["Someone else's bag is here.", "Somebody else's bag is here."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "Everyone came." }, "Every one came."),
    "every one (each) stays distinct from everyone");
  assert.ok(!L.gradeAnswer({ answer: "Nobody came." }, "Somebody came."),
    "nobody is not somebody");
}
console.log("indefinite-pronoun regressions ok");

/* pass 156: all four tabs rebuilt (boss 2026-12-23 14:40). */
{
  const app156 = fs.readFileSync("assets/app.js", "utf8");
  const css156 = fs.readFileSync("assets/app.css", "utf8");
  const tail156 = css156.slice(css156.indexOf("pass 156"));
  assert.ok(app156.includes("progressRing") && app156.includes("library-now") &&
    app156.includes("health-summary") && app156.includes("health-week-card") &&
    app156.includes("week-bar") && app156.includes("menu-text") &&
    (app156.match(/pass156/g) || []).length >= 4,
    "pass 156 four-tab markup missing");
  assert.ok(tail156.includes(".big-ring") && tail156.includes(".library-art") &&
    tail156.includes(".catalog-day{width:48px") && tail156.includes(".week-day.on .week-bar i") &&
    tail156.includes('html[data-night="1"] body .pass156'),
    "pass 156 four-tab css/night missing");
}
console.log("pass 156 four-tab rebuild ok");

/* additionally-furthermore: "additionally" is the same adverbial
   connector as furthermore/moreover/"in addition," (d71/d111/d134/
   d147/d171, 此外；而且), but swapping it in graded wrong. It takes
   no complement, so "additionally to buses" stays wrong and the bare
   d147 fill answer "in addition" (prompt supplies "to buses") must
   not accept bare "additionally" either. */
{
  const pairs = [
    ["In addition, Mum made a cake.", "Additionally, Mum made a cake."],
    ["Furthermore, the policy would reduce costs.",
     "Additionally, the policy would reduce costs."],
    ["Moreover, it saves time.", "Additionally, it saves time."],
    ["The plan is cheap; in addition, it is simple.",
     "The plan is cheap; additionally, it is simple."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "In addition to buses, the city has a metro." },
    "Additionally to buses, the city has a metro."),
    "additionally to buses is wrong");
  assert.ok(!L.gradeAnswer({ answer: "in addition" }, "additionally"),
    "bare fill answer in addition is not additionally");
}
console.log("additionally-furthermore regressions ok");

/* in-general-generally: sentence-initial "In general," (d70/d168,
   总的来说） is the same hedging adverbial as "generally" /
   "generally speaking", but swapping them graded wrong. Bare
   "in general" / "generally" stay distinct, "in general terms"
   keeps its complement, post-noun "society in general" is not
   rewritten. */
{
  const pairs = [
    ["In general, I like my job.", "Generally, I like my job."],
    ["In general, people value convenience more than before.",
     "Generally speaking, people value convenience more than before."],
    ["In general, life in our town is quiet and slow.",
     "Generally, life in our town is quiet and slow."],
    ["Generally speaking, I enjoy my job.", "In general, I enjoy my job."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "in general" }, "generally"),
    "bare in general is not generally");
  assert.ok(!L.gradeAnswer({ answer: "generally" }, "in general"),
    "bare generally is not in general");
  assert.ok(!L.gradeAnswer(
    { answer: "In general terms, it works." },
    "Generally terms, it works."),
    "in general terms keeps its complement");
  assert.ok(!L.gradeAnswer(
    { answer: "society in general" }, "society generally"),
    "post-noun society in general is not rewritten");
}
console.log("in-general-generally regressions ok");

/* in-favour-of-support: "be in favour of" (d72 赞成 "Most people are
   in favour of the plan", d162 支持；赞成 "I am in favour of hybrid
   working") and "support" (d53/d83/d111 支持 "Evidence supports this
   view", pattern "Some people support the plan") are the same
   endorse verb, but swapping them graded wrong. The be-in-favour-of
   forms fold onto the agreeing support verb form, negatives
   included; "do me a favour", "in favour of" with no be-verb in a
   noun phrase ("a vote in favour of the plan") and bare "favour"
   stay distinct. */
{
  const pairs = [
    ["Most people are in favour of the plan.",
     "Most people support the plan."],
    ["On balance, I am in favour of hybrid working.",
     "On balance, I support hybrid working."],
    ["She is in favour of the new road.",
     "She supports the new road."],
    ["He was in favour of building the road.",
     "He supported building the road."],
    ["They are not in favour of the plan.",
     "They do not support the plan."],
    ["He is not in favour of the plan.",
     "He does not support the plan."],
    ["I am strongly in favour of the plan.",
     "I strongly support the plan."],
    ["She has been in favour of the plan for years.",
     "She has supported the plan for years."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "Can you do me a favour?" },
    "Can you do me a support?"),
    "do me a favour is not support");
  assert.ok(!L.gradeAnswer(
    { answer: "The vote in favour of the plan was clear." },
    "The vote support the plan was clear."),
    "noun-phrase in favour of is not rewritten");
  assert.ok(!L.gradeAnswer({ answer: "favour" }, "support"),
    "bare favour is not support");
}
console.log("in-favour-of-support regressions ok");

/* in-particular-especially: "in particular" (d147/d167 尤其；特别
   "I enjoy team sports, in particular football") and
   "especially"/"particularly" are the same focusing adverb in the
   stored sentences ("especially with large classes", "New
   employees, in particular, may struggle"), but swapping them
   graded wrong. Especially/particularly fold to "in particular"
   only in focusing slots (bare, sentence-initial, before a
   preposition/when-clause, parenthetical before a modal, before a
   noun phrase); before an adjective ("especially important")
   particularly folds to especially instead, so ungrammatical
   "in particular important" and "in particular invited" stay
   wrong, and bare "particular" stays distinct. */
{
  const pairs = [
    ["I enjoy team sports, in particular football.",
     "I enjoy team sports, especially football."],
    ["I enjoy team sports, in particular football.",
     "I enjoy team sports, particularly football."],
    ["It saves teachers time, especially with large classes.",
     "It saves teachers time, in particular with large classes."],
    ["New employees, in particular, may struggle.",
     "New employees, especially, may struggle."],
    ["In particular, I remember a small village.",
     "Especially, I remember a small village."],
    ["This can create tension, especially when parents disagree.",
     "This can create tension, in particular when parents disagree."],
    ["This is particularly important.",
     "This is especially important."],
    ["in particular", "especially"],
    ["in particular", "particularly"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "This is especially important." },
    "This is in particular important."),
    "in particular before an adjective stays wrong");
  assert.ok(!L.gradeAnswer(
    { answer: "Who is especially invited?" },
    "Who is in particular invited?"),
    "in particular before a participle stays wrong");
  assert.ok(!L.gradeAnswer({ answer: "in particular" }, "particular"),
    "bare particular is not in particular");
}
console.log("in-particular-especially regressions ok");

/* majority-most: "the majority of" (d115/d157 大多数) and "most"
   (d50) are the same quantifier in the stored sentences, but
   swapping them graded wrong. Only the "of" frame folds; bare
   "majority", "the majority" without "of", "majority vote" and
   "a majority of one" stay distinct. */
{
  const pairs = [
    ["The majority of people travel by bus.",
     "Most people travel by bus."],
    ["The majority of residents support the plan.",
     "Most residents support the plan."],
    ["Most people use a smartphone every day.",
     "The majority of people use a smartphone every day."],
    ["The majority of the people agreed.",
     "Most of the people agreed."],
    ["A majority of students passed.", "Most students passed."],
    ["The majority of them agreed.", "Most of them agreed."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "majority" }, "most"),
    "bare majority is not most");
  assert.ok(!L.gradeAnswer(
    { answer: "The majority voted yes." }, "Most voted yes."),
    "the majority without of stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "It was a majority vote." }, "It was a most vote."),
    "majority vote stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "He won by a majority of one." },
    "He won by most one."),
    "a majority of one stays distinct");
}
console.log("majority-most regressions ok");

/* a-number-of-many: "a number of" (d134 许多 "A number of factors
   contribute to this problem / traffic congestion") and "many"
   (d28 许多（可数） "Many people like football") are the same
   quantifier before a plural noun, but swapping them graded wrong.
   Only that frame folds (incl. a large/great number of, and
   "many of the/them"); "the number of" （数量， singular verb),
   "a small number of" （少数）, bare "a number of" and a singular
   noun stay distinct. The d134 skeleton must also accept the
   many-form substitution sentence. */
{
  const pairs = [
    ["A number of factors contribute to this problem.",
     "Many factors contribute to this problem."],
    ["A number of factors contribute to traffic congestion.",
     "Many factors contribute to traffic congestion."],
    ["Many people like football.",
     "A number of people like football."],
    ["A large number of students passed.", "Many students passed."],
    ["A number of the students passed.", "Many of the students passed."],
    ["A number of them agreed.", "Many of them agreed."],
    ["A number of young people agree.", "Many young people agree."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "The number of visitors rose." },
    "Many visitors rose."),
    "the number of stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "A small number of students passed." },
    "Many students passed."),
    "a small number of is not many");
  assert.ok(!L.gradeAnswer({ answer: "a number of" }, "many"),
    "bare a number of is not many");
  assert.ok(!L.gradeAnswer(
    { answer: "A number of one is enough." }, "Many one is enough."),
    "a number of one stays distinct");
  assert.ok(L.skeletonOk(
    "Many factors contribute to traffic congestion.",
    ["a", "number", "of", "contribute", "to"]),
    "d134 skeleton accepts many-form");
  assert.ok(L.skeletonSentenceOk(
    "Many factors contribute to it.",
    ["a", "number", "of", "contribute", "to"]),
    "d134 many-form is a finished sentence, not a fragment");
}
console.log("a-number-of-many regressions ok");

/* long-run-long-term: "in the long run" (vocab 从长远看) and
   "in the long term" (pattern "Y is preferable in the long term",
   长期看) are the same adverbial, but swapping them graded wrong,
   bare phrase included. "in the short term" (opposite), adjective
   "long-term" and noun "a long term" (school term) stay distinct. */
{
  const pairs = [
    ["in the long run", "in the long term"],
    ["Training is preferable in the long term.",
     "Training is preferable in the long run."],
    ["In the long run, this saves money.",
     "In the long term, this saves money."],
    ["The positive effects are more substantial in the long run.",
     "The positive effects are more substantial in the long term."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "In the short term, costs will rise." },
    "In the long run, costs will rise."),
    "in the short term is the opposite, not a synonym");
  assert.ok(!L.gradeAnswer(
    { answer: "We need a long-term plan." },
    "We need a long run plan."),
    "adjective long-term stays distinct");
  assert.ok(!L.gradeAnswer(
    { answer: "It was a long term at school." },
    "It was a long run at school."),
    "noun a long term stays distinct");
  assert.ok(L.skeletonOk(
    "Training is preferable in the long run.",
    ["training", "is", "preferable", "in", "the", "long", "term"]),
    "long-term skeleton accepts long-run form");
}
console.log("long-run-long-term regressions ok");

/* british-inflection-leftovers: base -ise/-gement forms folded but
   practises (d37 reading), organises (d141 reading), subsidising
   (d163), acknowledgement (d135) and judgements (d127 reading)
   still rejected their American spellings. */
{
  const pairs = [
    ["If he practises speaking every day, he will feel more confident.",
     "If he practices speaking every day, he will feel more confident."],
    ["The brain organises new information at night.",
     "The brain organizes new information at night."],
    ["One effective measure is subsidising bus fares.",
     "One effective measure is subsidizing bus fares."],
    ["Copying without acknowledgement is plagiarism.",
     "Copying without acknowledgment is plagiarism."],
    ["Different judgements about the same group.",
     "Different judgments about the same group."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer(
    { answer: "If he practises speaking every day." },
    "If he practised speaking every day."),
    "practises is not practised");
  assert.ok(!L.gradeAnswer(
    { answer: "Copying without acknowledgement is plagiarism." },
    "Copying with acknowledgment is plagiarism."),
    "acknowledgement fold does not drop without");
}
console.log("british-inflection-leftovers regressions ok");

/* give-up-quit: "give up smoking" (d77, "He gave up smoking last
   year") and "quit" before an -ing object graded each other wrong.
   Only the -ing object folds; quit tense is read off the preceding
   word so give/gave do not collapse. */
{
  const pairs = [
    ["He gave up smoking last year.", "He quit smoking last year."],
    ["Do not give up trying.", "Do not quit trying."],
    ["She wants to give up drinking coffee.",
     "She wants to quit drinking coffee."],
    ["He is giving up smoking.", "He is quitting smoking."],
    ["He gives up smoking every January.",
     "He quits smoking every January."],
    ["He has given up smoking.", "He has quit smoking."],
    ["Give up smoking now.", "Quit smoking now."],
    ["They gave up trying.", "They quit trying."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["He gave up smoking last year.", "He gives up smoking last year."],
    ["Do not give up trying.", "Do not gave up trying."],
    ["He gave up his seat.", "He quit his seat."],
    ["Do not give up hope.", "Do not quit hope."],
    ["give up", "quit"],
    ["She gives up easily.", "She quits easily."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("give-up-quit regressions ok");

/* remained-stable-stayed-same: chart sentences stored as "remained
   stable" (d109, "The number remained stable for five years") and
   "stayed the same" graded each other wrong, as did unchanged /
   constant. Only remain/stay + stable/unchanged/constant/the same
   folds, tense agreeing; stayed home and a bare same/stable do not. */
{
  const pairs = [
    ["The number remained stable for five years.",
     "The number stayed the same for five years."],
    ["Prices remain stable during the summer.",
     "Prices stay the same during the summer."],
    ["Car ownership remained stable throughout the period.",
     "Car ownership stayed stable throughout the period."],
    ["After 2015, visits remained stable at around 52,000.",
     "After 2015, visits remained unchanged at around 52,000."],
    ["The figure remains stable.", "The figure stays constant."],
    ["Then I describe what stayed the same.",
     "Then I describe what remained stable."],
    ["The rate is remaining stable.", "The rate is staying the same."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["The number remained stable.", "The number remains stable."],
    ["He stayed home because he was ill.",
     "He remained home because he was ill."],
    ["It is the same book.", "It is the stable book."],
    ["She has a stable job.", "She has the same job."],
    ["The number remained stable.", "The number remained silent."],
    ["stable", "the same"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("remained-stable-stayed-same regressions ok");

/* in-short-conclusion: "in short" is taught as a conclusion signal
   ("The lecturer signals conclusions with phrases like 'in short'"),
   the same summariser as "in conclusion" / "in summary", but typing
   one where another is stored graded wrong. Only the adverbial
   before a clause subject (determiner/pronoun) and the bare term
   fold; "in short answers" and "in short supply" stay distinct. */
{
  const pairs = [
    ["In short, the policy has been beneficial.",
     "In conclusion, the policy has been beneficial."],
    ["In short, it was a successful experiment.",
     "In summary, it was a successful experiment."],
    ["In short, both sides have merit.",
     "To conclude, both sides have merit."],
    ["in short", "in conclusion"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["In short answers, keep the auxiliary and drop the rest.",
     "In conclusion answers, keep the auxiliary and drop the rest."],
    ["Food was in short supply during the war.",
     "Food was in conclusion supply during the war."],
    ["He gave a short answer.", "He gave a conclusion answer."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("in-short-conclusion regressions ok");

/* free-spare-time: "free time" (d64 空闲时间) and "in my spare
   time" (d166 在空闲时间) name the same leisure time, but typing
   one where the other is stored graded wrong. Only the "spare
   time" phrase folds; "spare part/room" and "free ticket" stay
   distinct. */
{
  const pairs = [
    ["In my spare time, I read history books.",
     "In my free time, I read history books."],
    ["If I had more free time, I would read more.",
     "If I had more spare time, I would read more."],
    ["free time", "spare time"],
    ["in my spare time", "in my free time"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["We need a spare part.", "We need a free part."],
    ["The spare room is small.", "The free room is small."],
    ["A free ticket helps.", "A spare ticket helps."],
    ["free time", "available time"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("free-spare-time regressions ok");

/* every-day-daily: "every day" / "each day" / adverbial "daily"
   are all taught as 每天 (d71 "He practised daily", d77 "walking
   daily", "a little each day"), but swapping them graded wrong.
   Adjectival "daily life/effort/practice/schedule", "the daily
   newspaper" and one-word "everyday" stay distinct. */
{
  const pairs = [
    ["He practised daily. As a result, he improved fast.",
     "He practised every day. As a result, he improved fast."],
    ["He lost weight by walking daily.",
     "He lost weight by walking every day."],
    ["You make progress when you practise daily.",
     "You make progress when you practise every day."],
    ["Listen, speak, read and write a little each day.",
     "Listen, speak, read and write a little every day."],
    ["Walking daily helps you stay fit.",
     "Walking every day helps you stay fit."],
    ["He reads daily and writes weekly.",
     "He reads every day and writes weekly."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["Technology has changed our daily lives.",
     "Technology has changed our every day lives."],
    ["Success comes from daily effort.",
     "Success comes from every day effort."],
    ["Daily practice can reinforce new vocabulary.",
     "Every day practice can reinforce new vocabulary."],
    ["Keep a regular daily schedule before the test.",
     "Keep a regular every day schedule before the test."],
    ["The daily newspaper is cheap.",
     "The every day newspaper is cheap."],
    ["Everyday clothes cost more.", "Every day clothes cost more."],
    ["He reads weekly.", "He reads every day."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("every-day-daily regressions ok");

/* at-the-moment-now: "at the moment" (d103 "The bridge is being
   repaired at the moment", substitution hint itself swaps in
   "now"; d176 "Where do you live at the moment?" 目前） is the
   same present-time adverb as "now" (d10) / "currently" (d102),
   but swapping them graded wrong. Bare term, noun "at the moment
   of/when ..." and "in a moment" stay distinct. */
{
  const pairs = [
    ["The bridge is being repaired at the moment.",
     "The bridge is being repaired now."],
    ["The bridge is being repaired at the moment.",
     "The bridge is being repaired currently."],
    ["Where do you live at the moment?",
     "Where do you live now?"],
    ["At the moment, I live in a small flat near my work.",
     "Now, I live in a small flat near my work."],
    ["At the moment, I live in a small flat near my work.",
     "Currently, I live in a small flat near my work."],
    ["I am busy at the moment, call me later.",
     "I am busy now, call me later."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["at the moment", "now"],
    ["He left at the moment of the explosion.",
     "He left now of the explosion."],
    ["She smiled at the moment when the bell rang.",
     "She smiled now when the bell rang."],
    ["I will come in a moment.", "I will come now."],
    ["Wait a moment.", "Wait now."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("at-the-moment-now regressions ok");

/* these-days-nowadays: "these days" (d110 listening "Why are so
   many students stressed these days?", zh 现在） and "nowadays"
   (d69 如今 "Nowadays, people shop online") are the same
   present-time adverb, but swapping them graded wrong. Only the
   adverbial use folds; "one of these days" （总有一天）, "in these
   days", subject "these days are..." and the bare phrase stay
   distinct. */
{
  const pairs = [
    ["Why are so many students stressed these days?",
     "Why are so many students stressed nowadays?"],
    ["Nowadays, people shop online.",
     "These days, people shop online."],
    ["People shop online nowadays.",
     "People shop online these days."],
    ["Students nowadays are stressed.",
     "Students these days are stressed."],
    ["These days I work from home.",
     "Nowadays I work from home."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["these days", "nowadays"],
    ["I will visit you one of these days.",
     "I will visit you one of nowadays."],
    ["In these days, people wrote letters.",
     "In nowadays, people wrote letters."],
    ["These days are hard to forget.",
     "Nowadays are hard to forget."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("these-days-nowadays regressions ok");

/* personally-in-my-opinion: "personally" (d72 就个人而言
   "Personally, I prefer tea", pattern "Personally, I am in favour
   of the plan") and "in my opinion" (same d72 lesson, 在我看来
   "In my opinion, this plan is better") are the same clause-initial
   opinion opener, but swapping them graded wrong. Only the
   clause-initial opener folds; the bare term, "personally
   speaking", medial "I personally think" and "take it personally"
   stay distinct. */
{
  const pairs = [
    ["Personally, I am in favour of the plan.",
     "In my opinion, I am in favour of the plan."],
    ["Personally, I prefer tea.",
     "In my opinion, I prefer tea."],
    ["In my opinion, this plan is better.",
     "Personally, this plan is better."],
    ["In my opinion, online learning is useful.",
     "Personally, online learning is useful."],
    ["Personally, I am in favour of uniforms.",
     "In my view, I am in favour of uniforms."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["personally", "in my opinion"],
    ["Personally speaking, I prefer tea.",
     "In my opinion speaking, I prefer tea."],
    ["Do not take it personally.",
     "Do not take it in my opinion."],
    ["I personally think it is better.",
     "I in my opinion think it is better."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("personally-in-my-opinion regressions ok");

/* at-last-finally: "at last" (d67 reading "Last year he decided
   to learn at last", zh 终于； d133 "...and, at last, pressed
   send") is the same outcome adverb as finally/eventually, but
   swapping them graded wrong. Only the in-clause adverb folds;
   the bare phrase, "at last count", "at last week's meeting"
   and the firstly/secondly sequence frame stay distinct. */
{
  const pairs = [
    ["Last year he decided to learn at last.",
     "Last year he decided to learn finally."],
    ["At last, the bus arrived.", "Finally, the bus arrived."],
    ["She finally passed the exam.", "She at last passed the exam."],
    ["She bought a ticket and, at last, pressed send.",
     "She bought a ticket and, finally, pressed send."],
    ["Finally, they reached the top of the mountain.",
     "At last, they reached the top of the mountain."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["at last", "finally"],
    ["At last count, 200 people came.",
     "Finally count, 200 people came."],
    ["At last week's meeting, she spoke.",
     "Finally week's meeting, she spoke."],
    ["Firstly, we waited. Secondly, we ate. Finally, we left.",
     "Firstly, we waited. Secondly, we ate. At last, we left."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("at-last-finally regressions ok");

/* now-and-then-occasionally: "now and then" (d166, 偶尔 "I play
   badminton now and then with colleagues") and "occasionally"
   (d176 example "It is fine to self-correct occasionally", 偶尔)
   are the same frequency adverb, but swapping them graded wrong.
   Only the in-clause adverb folds (initial/medial/final, incl.
   "every now and then"); the bare terms stay distinct. */
{
  const pairs = [
    ["I play badminton now and then with colleagues.",
     "I play badminton occasionally with colleagues."],
    ["It is fine to self-correct occasionally.",
     "It is fine to self-correct now and then."],
    ["Occasionally, we eat out.", "Now and then, we eat out."],
    ["We eat out every now and then.", "We eat out occasionally."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["now and then", "occasionally"],
    ["every now and then", "occasionally"],
    ["I play badminton now and then with colleagues.",
     "I play badminton sometimes with colleagues."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("now-and-then-occasionally regressions ok");
{
  const pairs = [
    ["Cities offer more job opportunities.", "Cities offer more job chances."],
    ["There are many opportunities for young people.",
     "There are many chances for young people."],
    ["equal opportunities", "equal chances"],
    ["missed opportunities", "missed chances"],
    ["new career opportunities", "new career chances"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["opportunities", "chances"],
    ["There is a chance of snow tonight.", "There is an opportunity of snow tonight."],
    ["By chance, I met an old friend.", "By opportunity, I met an old friend."],
    ["Take a chance and try.", "Take an opportunity and try."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("opportunities-chances regressions ok");

/* essential-vital-necessary: "essential" (d144, 必不可少的, "It is
   essential that every student submit the form", d164 "digital
   skills become essential") written as vital/necessary/crucial in
   the same predicative frame graded wrong. Only predicative
   be/become/remain + (not/absolutely) essential/vital/necessary/
   crucial before that/to/for or at clause end folds; attributive
   "essential bills" and the bare terms stay distinct. */
{
  const pairs = [
    ["It is essential that every student submit the form.",
     "It is vital that every student submit the form."],
    ["It is essential that every student submit the form.",
     "It is necessary that every student submit the form."],
    ["In the long run, digital skills become essential.",
     "In the long run, digital skills become vital."],
    ["Digital skills are essential for most jobs.",
     "Digital skills are necessary for most jobs."],
    ["Sleep is essential for health.", "Sleep is crucial for health."],
    ["It is not essential to book in advance.",
     "It is not necessary to book in advance."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["essential", "vital"],
    ["essential", "necessary"],
    ["Disposable income is what remains after tax and essential bills.",
     "Disposable income is what remains after tax and vital bills."],
    ["Sleep is essential for health.", "Sleep is important for health."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("essential-vital-necessary regressions ok");

/* so-noun-subject: causal "so" before a noun-phrase subject was not
   folded ("As a result, older people may feel excluded" d168 /
   "Consequently, demand for elder care is rising" d165 written with
   sentence-initial "So, ..." graded wrong; "Prices rose, so demand
   fell" likewise). Only so + noun phrase + finite verb folds, and
   never after a be/seem/feel verb (degree "is so hot ..."); degree
   quantifiers (so many/much/few), purpose so that, agreement so do I
   and the bare term stay distinct. */
{
  const pairs = [
    ["As a result, older people may feel excluded.",
     "So, older people may feel excluded."],
    ["Consequently, demand for elder care is rising.",
     "So, demand for elder care is rising."],
    ["Prices rose, therefore demand fell.",
     "Prices rose, so demand fell."],
    ["Prices rose, therefore demand for housing fell.",
     "Prices rose, so demand for housing fell."],
    ["Therefore, older people may feel excluded.",
     "So older people may feel excluded."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["so", "therefore"],
    ["The soup is so hot that I cannot eat it.",
     "The soup is therefore hot that I cannot eat it."],
    ["There are so many people here.",
     "There are therefore many people here."],
    ["So much will change.", "Therefore much will change."],
    ["I think so.", "I think therefore."],
    ["He stayed home so that he could rest.",
     "He stayed home therefore that he could rest."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("so-noun-subject regressions ok");

/* meanwhile-at-the-same-time: "meanwhile" (d71, 与此同时, "Mum
   cooked. Meanwhile, Dad set the table", d164 "Companies, meanwhile,
   can cut office costs") written as "at the same time" in the same
   clause-initial / parenthetical slot graded wrong. Only that
   adverbial frame folds (a following clause is required); the
   clause-final simultaneity use ("arrived at the same time",
   "at the same time as them", "at the same time of day") and the
   bare terms stay distinct. */
{
  const pairs = [
    ["Mum cooked. Meanwhile, Dad set the table.",
     "Mum cooked. At the same time, Dad set the table."],
    ["We ran to a small hut. Meanwhile, Dad saved the cake.",
     "We ran to a small hut. At the same time, Dad saved the cake."],
    ["Companies, meanwhile, can cut office costs and hire across regions.",
     "Companies, at the same time, can cut office costs and hire across regions."],
    ["Meanwhile, prices kept rising.",
     "At the same time, prices kept rising."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["meanwhile", "at the same time"],
    ["We arrived at the same time.", "We arrived meanwhile."],
    ["We arrived at the same time as them.", "We arrived meanwhile as them."],
    ["Classes start at the same time of day.", "Classes start meanwhile of day."],
    ["A person may hold more than one identity at the same time.",
     "A person may hold more than one identity meanwhile."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("meanwhile-at-the-same-time regressions ok");
/* Verb "affect" (d76 "Climate change affects farmers everywhere",
   d134 "sleep affects learning") vs "influence"/"impact" (d110,
   same gloss 影响): verb interchange graded wrong. Verb forms fold;
   bare terms and noun-slot misuse ("a huge affect on", "a flat
   affect") stay distinct. */
{
  const pairs = [
    ["Climate change affects farmers everywhere.",
     "Climate change influences farmers everywhere."],
    ["It is widely recognised that sleep affects learning.",
     "It is widely recognised that sleep impacts learning."],
    ["Parents strongly influence children's habits.",
     "Parents strongly affect children's habits."],
    ["Stress can affect your health.",
     "Stress can influence your health."],
    ["The law affected small businesses.",
     "The law influenced small businesses."],
    ["Students are affected by noise.",
     "Students are influenced by noise."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["affect", "influence"],
    ["He showed a flat affect.", "He showed a flat influence."],
    ["Technology has had a huge impact on education.",
     "Technology has had a huge affect on education."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("affect-influence regressions ok");
/* Verb "advocate" (d162 "Those who advocate a four-day week") vs
   verb "support" (patterns "support the plan" / "strongly supports
   the motion"): policy-verb interchange graded wrong. Verb forms
   fold; bare terms, noun person ("a strong advocate for...",
   "advocates of reform") and noun-slot misuse ("extra advocate")
   stay distinct. */
{
  const pairs = [
    ["Those who advocate a four-day week cite productivity studies.",
     "Those who support a four-day week cite productivity studies."],
    ["Some people support the plan, whereas others oppose it.",
     "Some people advocate the plan, whereas others oppose it."],
    ["Our team strongly supports the motion.",
     "Our team strongly advocates the motion."],
    ["The group advocated free school meals.",
     "The group supported free school meals."],
    ["They are advocating a ban on cars in the centre.",
     "They are supporting a ban on cars in the centre."],
    ["Governments should advocate equal access to education.",
     "Governments should support equal access to education."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["advocate", "support"],
    ["She is a strong advocate for children.",
     "She is a strong support for children."],
    ["Advocates of reform welcomed the plan.",
     "Supports of reform welcomed the plan."],
    ["Vulnerable groups need extra support.",
     "Vulnerable groups need extra advocate."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("advocate-support regressions ok");
/* "precisely" (d106 正是；确切地 "That is precisely what I meant",
   d169 精确地 "match precisely in meaning") and "exactly" (d140
   "tells you exactly what to improve", d154 "Copy the spelling
   exactly", d169 "names exactly as they are") are the same adverb
   in parallel stored examples, but typing one where the other is
   stored graded wrong. Only the adverb in a sentence folds; the
   bare terms and adjective "precise" stay distinct. */
{
  const pairs = [
    ["That is precisely what I meant.",
     "That is exactly what I meant."],
    ["Choose words that match precisely in meaning and tone.",
     "Choose words that match exactly in meaning and tone."],
    ["Specific feedback tells you exactly what to improve.",
     "Specific feedback tells you precisely what to improve."],
    ["Copy the spelling exactly from the passage.",
     "Copy the spelling precisely from the passage."],
    ["It is hard to predict exactly how work will change.",
     "It is hard to predict precisely how work will change."],
    ["Keep technical terms and names exactly as they are.",
     "Keep technical terms and names precisely as they are."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["precisely", "exactly"],
    ["Give a precise answer.", "Give a precisely answer."],
    ["Give a precise answer.", "Give a exactly answer."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("precisely-exactly regressions ok");
/* "entirely" (d138 "misses the joke entirely") and "completely"
   (d72 "agree with you completely", d127 "completely objective",
   d132 "rejecting a source completely") are the same adverb （完全）
   in parallel stored examples, but typing one where the other is
   stored graded wrong. Only the adverb in a sentence folds; the
   bare terms and adjective "complete" stay distinct. */
{
  const pairs = [
    ["A literal reading misses the joke entirely.",
     "A literal reading misses the joke completely."],
    ["I agree with you completely.",
     "I agree with you entirely."],
    ["No journalist can be completely objective.",
     "No journalist can be entirely objective."],
    ["Recognising bias does not mean rejecting a source completely.",
     "Recognising bias does not mean rejecting a source entirely."],
    ["The plan is entirely different.",
     "The plan is completely different."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["entirely", "completely"],
    ["Give a complete answer.", "Give a entirely answer."],
    ["Give a complete answer.", "Give a completely answer."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("entirely-completely regressions ok");
/* pass 157: privacy subpage overflow containment + liquid glass */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(css.includes("pass 157"), "pass157 present");
  assert.ok(css.includes("overflow-x:clip"), "page cannot stretch wider than viewport");
  assert.ok(css.includes("body .privacy-row{display:flex!important;flex-direction:column!important"),
    "privacy rows stack, long text wraps full width");
  assert.ok(css.includes("rgba(255,255,255,.52)"), "tab bar clearer glass");
  assert.ok(css.includes("saturate(190%)"), "glass saturate");
}
console.log("pass157 glass/privacy regressions ok");
/* "contribute to" (d139 促成；导致, quiz fill "Stress can ____ poor
   sleep", d134 "A number of factors contribute to traffic
   congestion") and "lead to" / "result in" (d110 导致) fill the same
   cause slot, but typing one where the other is stored graded wrong.
   Only the cause sense folds: donating to a charity/project, counting
   toward a score, and contributing to well-being stay distinct. */
{
  const pairs = [
    ["Stress can contribute to poor sleep.",
     "Stress can lead to poor sleep."],
    ["Stress can contribute to poor sleep.",
     "Stress can result in poor sleep."],
    ["A number of factors contribute to traffic congestion.",
     "A number of factors lead to traffic congestion."],
    ["Poor sleep contributes to the problem as well.",
     "Poor sleep leads to the problem as well."],
    ["A lack of trees also contributes to higher temperatures.",
     "A lack of trees also leads to higher temperatures."],
    ["contribute to", "lead to"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["She contributed to the charity.", "She led to the charity."],
    ["Each criterion contributes to the section score.",
     "Each criterion leads to the section score."],
    ["Sleep and exercise contribute to well-being.",
     "Sleep and exercise lead to well-being."],
    ["He contributed money to the project.",
     "He led money to the project."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("contribute-to-lead-to regressions ok");
/* transform (d135 转换) / convert (d169 转换): same into-slot. */
{
  for (const [a, b] of [
    ["transform", "convert"],
    ["You can transform an active sentence into a passive one.",
     "You can convert an active sentence into a passive one."],
    ["Transform the verb into a noun.", "Convert the verb into a noun."],
    ["The warehouse was transformed into flats.",
     "The warehouse was converted into flats."],
    ["She transforms data into charts.", "She converts data into charts."]
  ]) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["Count correct answers and convert honestly.",
     "Count correct answers and transform honestly."],
    ["He converted to a new religion.", "He transformed to a new religion."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("transform-convert regressions ok");
/* 1.3.441: email-code login (signInWithOtp/verifyOtp equivalents)
   + guest account gate. OTP mail only contains the 6-digit code if
   the Supabase Magic Link template includes {{ .Token }}. */
{
  const calls = [];
  const store = new Map();
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon",
      CONTENT_BASE_URL: "https://unsent-game.github.io/ielts-colearning/" },
    { storage: { getItem: k => store.get(k) ?? null,
                 setItem: (k, v) => store.set(k, v),
                 removeItem: k => store.delete(k) },
      fetch: async (url, opts) => {
        calls.push([url, JSON.parse(opts.body || "{}")]);
        const body = url.includes("/auth/v1/verify")
          ? (calls[calls.length - 1][1].token === "123456"
              ? { access_token: "at", refresh_token: "rt", expires_in: 3600,
                  user: { id: "u1", email: "a@b.c" } }
              : null)
          : {};
        if (url.includes("/auth/v1/verify") && !body)
          return { ok: false, status: 403, text: async () => JSON.stringify(
            { code: "otp_expired", msg: "Token has expired or is invalid" }) };
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      } });
  await acct.sendEmailOtp("a@b.c");
  assert.ok(calls[0][0].endsWith("/auth/v1/otp"), "otp send endpoint");
  assert.equal(calls[0][1].email, "a@b.c");
  assert.equal(calls[0][1].create_user, true, "first-time email registers via code");
  await assert.rejects(acct.verifyEmailOtp("a@b.c", "000000"), /验证码已过期/,
    "expired/invalid code message in Chinese");
  const sess = await acct.verifyEmailOtp("a@b.c", "123456");
  assert.equal(sess.user.email, "a@b.c", "otp verify stores session");
  const verifyCall = calls[calls.length - 1];
  assert.ok(verifyCall[0].endsWith("/auth/v1/verify"), "otp verify endpoint");
  assert.deepEqual(
    { type: verifyCall[1].type, email: verifyCall[1].email, token: verifyCall[1].token },
    { type: "email", email: "a@b.c", token: "123456" },
    "verifyOtp type email payload");
  const appJs = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const acctJs = fs.readFileSync(path.join(root, "assets/account.js"), "utf8");
  assert.ok(acctJs.includes("{{ .Token }}"), "template requirement documented in code");
  assert.ok(!appJs.includes("用密码登录") && !appJs.includes("发送验证码"),
    "no login form left in UI");
  assert.ok(appJs.includes("本机学习者") && appJs.includes("保存本机资料"),
    "local profile editable without login");
  assert.ok(appJs.includes("/^(auth-|sync-|friend-)/"),
    "stale login/sync/friend actions never fire");
}
console.log("email-otp + guest-gate regressions ok");
/* besides-noun-past: adverbial "Besides, ..." before a noun subject
   with a past-tense or base-form verb ("Besides, prices rose /
   rise", "Besides, the policy reduced costs") graded the
   furthermore form wrong; only pronoun subjects and
   determiner+noun+auxiliary/third-person shapes folded.
   Prepositional "Besides English, she speaks French" and bare
   "besides" stay distinct. */
{
  const pairs = [
    ["Besides, prices rose sharply.", "Furthermore, prices rose sharply."],
    ["Besides, demand fell.", "Furthermore, demand fell."],
    ["Besides, the policy reduced costs.", "Furthermore, the policy reduced costs."],
    ["Besides, costs increased.", "Furthermore, costs increased."],
    ["Besides, prices rise every year.", "Furthermore, prices rise every year."],
    ["Besides, students improved.", "Furthermore, students improved."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["Besides English, she speaks French.", "Furthermore English, she speaks French."],
    ["Besides testing, it saves time.", "Furthermore testing, it saves time."],
    ["Besides the cost, it is slow.", "Furthermore the cost, it is slow."],
    ["besides", "furthermore"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("besides-noun-past regressions ok");
/* since-lexical-verb: causal "since" before a lexical-verb clause
   ("since they enjoy the habit", "since it helps me relax",
   "since I loved books", "since the main road felt dangerous")
   graded the stored because form wrong; only be/modal/had
   clauses folded. Temporal since (time point, present-perfect
   main clause, age clause) and bare "since" stay distinct. */
{
  const pairs = [
    ["Some people still write letters because they enjoy the habit.",
     "Some people still write letters since they enjoy the habit."],
    ["I love reading, because it helps me relax.",
     "I love reading, since it helps me relax."],
    ["I support school uniforms because they reduce pressure to buy brands.",
     "I support school uniforms since they reduce pressure to buy brands."],
    ["Transport costs more in villages because you need a car.",
     "Transport costs more in villages since you need a car."],
    ["I studied hard because I loved books.",
     "I studied hard since I loved books."],
    ["Nobody cycled because the main road felt dangerous.",
     "Nobody cycled since the main road felt dangerous."],
    ["Since prices rose, demand fell.", "Because prices rose, demand fell."],
    ["Since pollution harms health, cities act.",
     "Because pollution harms health, cities act."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["I have lived here since 2020.", "I have lived here because 2020."],
    ["They have been looking for a flat since June.",
     "They have been looking for a flat because June."],
    ["I have lived here since I moved.", "I have lived here because I moved."],
    ["She has worked here since she graduated.",
     "She has worked here because she graduated."],
    ["Mei has been learning the piano since she was seven.",
     "Mei has been learning the piano because she was seven."],
    ["since", "because"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("since-lexical-verb regressions ok");
/* proto-keys: an imported/cloud backup naming a stats category
   "__proto__" (or a weak term "toString"/"constructor") used to merge
   into Object.prototype / inherited functions instead of a fresh row:
   attempts/correct landed on Object.prototype for the whole session
   and the real entry vanished. Junk keys must stay inert, real rows
   beside them must survive. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const cleaned = Sync.sanitizeState(JSON.parse(JSON.stringify({
    stats: { quizAttempts: 4, quizCorrect: 3, byCategory: [
      { category: "__proto__", attempts: 3, correct: 2 },
      { category: "词汇", attempts: 1, correct: 1 }] },
    weak: { a: { term: "toString", meaning: "x", status: "active", wrongCount: 1 },
            b: { term: "constructor", meaning: "y", status: "active", wrongCount: 2 },
            c: { term: "__proto__", meaning: "z", status: "active" },
            d: { term: "hello", meaning: "你好", status: "active" } },
    lessonsProgress: { 1: { doneSteps: ["review"] } },
    notes: { 1: { hardWords: ["hello"], pattern: "p", cause: "c" } }
  })), defaults);
  assert.equal({}.attempts, undefined, "Object.prototype not polluted (attempts)");
  assert.equal({}.correct, undefined, "Object.prototype not polluted (correct)");
  assert.ok(cleaned.stats.byCategory.some(c => c.category === "词汇" && c.attempts === 1),
    "real category row survives");
  assert.equal(cleaned.weak.toString.wrongCount, 1, "weak toString kept as own entry");
  assert.equal(cleaned.weak.constructor.wrongCount, 2, "weak constructor kept as own entry");
  assert.ok(cleaned.weak.hello, "ordinary weak entry survives");
  assert.ok(!Object.prototype.hasOwnProperty.call(cleaned.weak, "__proto__"),
    "weak __proto__ dropped, not a prototype");
  assert.deepEqual(cleaned.lessonsProgress[1].doneSteps, ["review"]);
  assert.deepEqual(cleaned.notes[1].hardWords, ["hello"]);
}
console.log("proto-keys regressions ok");
/* take-part-participate: "take part in" (d97 参加, "Many students
   take part in the race") and "participate in" are the same verb
   frame, but swapping them graded wrong in every tense. Only the
   in-frame / clause-final form folds, tense preserved; "take part
   of ..." (take some) and the noun "part" stay distinct. */
{
  const pairs = [
    ["Many students take part in the race.",
     "Many students participate in the race."],
    ["She takes part in the meeting every week.",
     "She participates in the meeting every week."],
    ["They took part in the game yesterday.",
     "They participated in the game yesterday."],
    ["He is taking part in the contest.",
     "He is participating in the contest."],
    ["We have taken part in the activity.",
     "We have participated in the activity."],
    ["Everyone can take part.", "Everyone can participate."],
    ["Take part in the discussion.", "Participate in the discussion."],
    ["take part", "participate"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["Take part of the cake.", "Participate of the cake."],
    ["This part is hard.", "This participate is hard."],
    ["He took part in the play.", "He joined the play."],
    ["She takes part in the race.", "She participates the race."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("take-part-participate regressions ok");
/* suggest-recommend: "suggest" (d65/d104 建议, "She suggested that
   we leave early", "He suggested leaving earlier") and "recommend"
   (d45 推荐, "What do you recommend today?") take the same frames
   (noun / gerund / that-clause), but swapping them graded wrong.
   Only the propose sense folds: the indicate sense (d138/d139
   "The data suggest a link", "Studies suggest that...") and the
   bare terms stay distinct. */
{
  const pairs = [
    ["She suggested that we leave early.",
     "She recommended that we leave early."],
    ["He suggested leaving earlier.",
     "He recommended leaving earlier."],
    ["What do you recommend today?",
     "What do you suggest today?"],
    ["I suggest a short break.", "I recommend a short break."],
    ["She suggests taking the bus.", "She recommends taking the bus."],
    ["I am suggesting a new plan.", "I am recommending a new plan."],
    ["What do you recommend?", "What do you suggest?"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["The data suggest a link between income and health.",
     "The data recommend a link between income and health."],
    ["Studies suggest that sleep improves memory.",
     "Studies recommend that sleep improves memory."],
    ["The evidence suggests that feedback improves writing.",
     "The evidence recommends that feedback improves writing."],
    ["suggest", "recommend"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("suggest-recommend regressions ok");
/* discipline-self-discipline: "discipline" (d125 纪律；自律, "Good
   discipline creates a calm environment for learning", "both methods
   require discipline and regular practice") and "self-discipline"
   (d164 自律, "Online study demands considerable self-discipline",
   "it requires self-discipline") are the same self-control noun in
   those frames, but swapping them graded wrong. Only the
   self-control frames fold; the imposed sense ("strict discipline",
   "balance discipline with student freedom"), the subject sense,
   the verb and the bare terms stay distinct. */
{
  const pairs = [
    ["Good discipline creates a calm environment for learning.",
     "Good self-discipline creates a calm environment for learning."],
    ["Online study demands considerable self-discipline.",
     "Online study demands considerable discipline."],
    ["Although online learning is flexible, it requires self-discipline.",
     "Although online learning is flexible, it requires discipline."],
    ["Similarly, both methods require discipline and regular practice.",
     "Similarly, both methods require self-discipline and regular practice."],
    ["Students need self-discipline to study alone.",
     "Students need discipline to study alone."],
    ["Considerable self-discipline helps learners keep going.",
     "Considerable discipline helps learners keep going."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["Strict discipline keeps the school calm.",
     "Strict self-discipline keeps the school calm."],
    ["Schools must balance discipline with student freedom.",
     "Schools must balance self-discipline with student freedom."],
    ["discipline", "self-discipline"],
    ["History is an academic discipline.",
     "History is an academic self-discipline."]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("discipline-self-discipline regressions ok");
/* argument-thesis: "argument" (d111 论点；争论, "His argument was
   clear and logical", "That is a strong argument") and "thesis"
   (d112 论点；论文, "Your thesis should appear in the first
   paragraph", "your thesis must be clear in one sentence") are the
   same claim noun in those frames, but swapping them graded wrong.
   Only the claim frames fold; the quarrel sense ("a loud
   argument", "both sides of the argument"), the dissertation sense
   ("submitted her thesis") and the bare terms stay distinct. */
{
  const pairs = [
    ["His argument was clear and logical.",
     "His thesis was clear and logical."],
    ["Your thesis should appear in the first paragraph.",
     "Your argument should appear in the first paragraph."],
    ["That is a strong argument.",
     "That is a strong thesis."],
    ["A clear thesis helps the writer decide what to leave out.",
     "A clear argument helps the writer decide what to leave out."],
    ["Your thesis must be clear in one sentence.",
     "Your argument must be clear in one sentence."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["They had a loud argument last night.",
     "They had a loud thesis last night."],
    ["This essay will discuss both sides of the argument.",
     "This essay will discuss both sides of the thesis."],
    ["She submitted her thesis yesterday.",
     "She submitted her argument yesterday."],
    ["argument", "thesis"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("argument-thesis regressions ok");
/* pause-hesitation: "pause" (d96 停顿, "A short pause is better than
   silence", "speaking without long pauses") and "hesitation" (d176
   犹豫；停顿, "Long hesitation breaks fluency") are the same
   speaking-stop noun in those frames, but swapping them graded
   wrong. Only the noun frames fold; the verb "pause the recording /
   she paused", "showed no hesitation" and the bare terms stay
   distinct. */
{
  const pairs = [
    ["A short pause is better than silence.",
     "A short hesitation is better than silence."],
    ["Long hesitation breaks fluency.",
     "Long pause breaks fluency."],
    ["Fluency means speaking without long pauses.",
     "Fluency means speaking without long hesitations."],
    ["He answered without hesitation.",
     "He answered without pause."],
    ["There was a pause in her voice.",
     "There was a hesitation in her voice."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["Pause the recording.", "Hesitation the recording."],
    ["She paused before answering.", "She hesitated before answering."],
    ["She showed no hesitation.", "She showed no pause."],
    ["pause", "hesitation"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("pause-hesitation regressions ok");
/* outline-plan: "outline" (d112 提纲, "Write an outline before you
   start") and "plan" (d175 计划；提纲, "A five-minute plan saves
   rewriting time") are the same essay-planning noun in those frames,
   but swapping them graded wrong. Only the writing frames fold; the
   general sense, the verb and the bare terms stay distinct. */
{
  const pairs = [
    ["Write an outline before you start.",
     "Write a plan before you start."],
    ["A five-minute plan saves rewriting time.",
     "A five-minute outline saves rewriting time."],
    ["Make an essay outline first.",
     "Make an essay plan first."],
    ["Draft your outline before writing.",
     "Draft your plan before writing."],
    ["Your plan saves rewriting time.",
     "Your outline saves rewriting time."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["We have a plan for the weekend.", "We have an outline for the weekend."],
    ["Write a plan for the weekend.", "Write an outline for the weekend."],
    ["We plan to travel in July.", "We outline to travel in July."],
    ["plan", "outline"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("outline-plan regressions ok");
/* progress-improvement: "progress" (d60/d88/d100 进步, "You have
   made great progress in English") and "improvement" (d107
   改善；进步, "We need an improvement in public transport") are
   the same getting-better noun in those frames, but swapping
   them graded wrong. Only the progress frames fold; "a progress",
   "home improvements", "improvement plan" and the bare terms
   stay distinct. */
{
  const pairs = [
    ["You have made great progress in English.",
     "You have made great improvement in English."],
    ["We have made great progress in medicine.",
     "We have made great improvement in medicine."],
    ["She showed great progress.", "She showed great improvement."],
    ["We need an improvement in public transport.",
     "We need progress in public transport."],
    ["There has been a big improvement in his writing.",
     "There has been big progress in his writing."],
    ["Progress is easier to see when you record it.",
     "Improvement is easier to see when you record it."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["We need an improvement in public transport.",
     "We need a progress in public transport."],
    ["They paid for home improvements.", "They paid for home progress."],
    ["Read the improvement plan first.", "Read the progress plan first."],
    ["progress", "improvement"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("progress-improvement regressions ok");
/* check-review: "check" (d51 核实；检查, "Always check the news
   before you share it") and "review" (d178 检查；回顾, "Review
   flagged questions in the final minutes") are the same look-over
   verb before an object, but swapping them graded wrong. Only
   verb + object (and the passive) folds; noun "review" (peer /
   light / final review), "review at intervals", "review for verb
   forms", "check in" and the bare terms stay distinct. */
{
  const pairs = [
    ["Always check the news before you share it.",
     "Always review the news before you share it."],
    ["Review flagged questions in the final minutes.",
     "Check flagged questions in the final minutes."],
    ["Review old words every week.", "Check old words every week."],
    ["I reviewed my notes and practised listening.",
     "I checked my notes and practised listening."],
    ["Teachers should review borderline cases and explain final grades.",
     "Teachers should check borderline cases and explain final grades."],
    ["Check your answer at the end.", "Review your answer at the end."],
    ["Review chunks in sentences, never as isolated translations.",
     "Check chunks in sentences, never as isolated translations."],
    ["The answers were reviewed by two teachers.",
     "The answers were checked by two teachers."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["The paper passed peer review.", "The paper passed peer check."],
    ["The day before, do only light review.",
     "The day before, do only light check."],
    ["Welcome to the final review session of this course.",
     "Welcome to the final check session of this course."],
    ["Review at increasing intervals: one, three, seven days.",
     "Check at increasing intervals: one, three, seven days."],
    ["Proofread for verb forms and articles.",
     "Review for verb forms and articles."],
    ["We checked in at three in the afternoon.",
     "We reviewed in at three in the afternoon."],
    ["check", "review"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("check-review regressions ok");

/* import-duplicate-wrong-scale: a corrupt backup carrying tens of
   thousands of wrong items with the SAME id froze import — suffix
   assignment rescanned from -2 for every duplicate (quadratic; 100k
   duplicates never finished). Suffixes must stay unique and linear. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: {}, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], resume: null, seeded: false, started: false, profile: {}, _meta: {} };
  const many = Array.from({ length: 30000 }, (_, i) =>
    ({ id: "q1", prompt: "Q" + i, answer: "a" }));
  many.push({ id: "q1-2", prompt: "real suffixed id", answer: "b" });
  const t0 = Date.now();
  const cleaned = Sync.sanitizeState({ wrong: many }, defaults);
  assert.ok(Date.now() - t0 < 5000,
    "30k duplicate wrong ids sanitize fast, took " + (Date.now() - t0) + "ms");
  /* import-size-caps: rows beyond 10000 are dropped (far above any
     real wrong book), the kept prefix still gets unique suffixes. */
  assert.equal(cleaned.wrong.length, 10000, "duplicate wrong items capped");
  assert.equal(new Set(cleaned.wrong.map(w => w.id)).size, 10000,
    "wrong ids unique at scale");
  assert.equal(cleaned.wrong[0].id, "q1");
  assert.equal(cleaned.wrong[1].id, "q1-2");
}
console.log("import-duplicate-wrong-scale regressions ok");

/* speech-stop-on-leave: a long listening text kept reading over the
   next step/tab after 下一步/返回/切页签 (recording and bedtime already
   stopped on leave, TTS did not) and no stop button could silence it.
   navigate/goBack/completeStep must stopSpeech(), and stopSpeech must
   bump speakSeq so the cancelled utterance raises no false banner. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  const helper = seg("function stopSpeech()", "function speak(text, slow, onDone)");
  assert.ok(helper.includes("speakSeq++") && helper.includes("speechSynthesis.cancel()"),
    "stopSpeech invalidates the utterance and cancels TTS");
  assert.ok(seg("function navigate(next, opts)", "function goBack()").includes("stopSpeech();"),
    "navigate (tab switch / open page) stops narration");
  assert.ok(seg("function goBack()", "function backHeader(title)").includes("stopSpeech();"),
    "goBack stops narration");
  assert.ok(seg("function completeStep()", "function renderRestPoint(lesson)").includes("stopSpeech();"),
    "completeStep (下一步) stops this step's narration");
}
console.log("speech-stop-on-leave regressions ok");

/* vocab-example-term: day161 concede shipped with an example about
   "consolidate" that never uses concede, so the word card taught the
   wrong sentence. Every vocab example must contain the term (or its
   root); irregular inflections are allowlisted explicitly. */
{
  const stop = new Set(["be", "doing", "someone", "something", "an", "a",
    "the", "to", "of", "in", "on", "for", "with", "at", "or", "and"]);
  const irregular = new Set(["25:cry", "33:ring", "33:fall", "52:lend",
    "62:leave", "65:tell someone", "104:deny", "115:fall"]);
  for (const l of lessons.lessons) for (const w of l.vocab) {
    if (irregular.has(l.day + ":" + w.term)) continue;
    const words = w.term.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/)
      .filter(x => x && !stop.has(x));
    if (!words.length) continue;
    const ex = (w.example || "").toLowerCase();
    assert.ok(words.some(x => ex.includes(x.slice(0, Math.min(4, x.length)))),
      `day${l.day} ${w.term} example must use the term: ${w.example}`);
  }
}
console.log("vocab-example-term regressions ok");

/* page-swipe + 负一屏 drawer widgets (boss 2026-12-24): four tabs
   swipe, 更多 is a half-screen drawer with real-data widgets, entry
   button + one-time hint, no login/friends/gallery revival. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const idxHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.ok(app.includes('const SWIPE_PAGES = ["home", "courses", "records", "mine"]'),
    "swipe order is the four tabs, more is a drawer not a page");
  assert.ok(app.includes("function initPageSwipe()") && app.includes("drawerDrag"),
    "home right-swipe pulls the drawer");
  assert.ok(css.includes("main#app{touch-action:pan-y}"),
    "vertical scroll stays native under page swipe");
  assert.ok(idxHtml.includes('id="more-drawer"') && idxHtml.includes('id="more-overlay"'),
    "drawer + overlay in shell");
  assert.ok(css.includes("width:min(84vw,430px)"), "drawer is half-screen ~84vw");
  const moreFn = app.slice(app.indexOf("function moreDrawerHtml()"),
    app.indexOf("function renderReviewList()"));
  for (const v of ["reviewlist", "spotcheck", "bedtime", "records", "privacy"])
    assert.ok(moreFn.includes('data-view="' + v + '"'), "drawer entry: " + v);
  for (const a of ["export", "night-toggle", "voice", "test-sound",
                   "widget-flip", "widget-speak", "widget-bedtime", "start"])
    assert.ok(moreFn.includes('data-act="' + a + '"'), "drawer action: " + a);
  for (const w of ["今日单词", "今日复习", "连续学习", "睡前听力", "随机句型", "错题提醒"])
    assert.ok(moreFn.includes(w), "widget: " + w);
  assert.ok(moreFn.includes('id="import-input-more"'), "drawer: backup import input");
  assert.ok(!/friends|登录|gallery|图库/.test(moreFn),
    "drawer: no login/friends/gallery revival");
  assert.ok(app.includes('class="more-entry" data-act="open-more"'),
    "home top-left more entry button");
  assert.ok(app.includes("ielts7-more-hint-v1") && app.includes("右滑或点左上角"),
    "one-time swipe hint bubble");
  assert.ok(app.includes("pass160-hero"), "home hero restored to liked skeleton");
  const poolFn = app.slice(app.indexOf("function spotPool()"),
    app.indexOf("function spotNext()"));
  assert.ok(poolFn.includes("learnedLedgerItems()") && poolFn.includes("dueMaskTerms()"),
    "spotcheck/widget pool is learned-only and excludes due words");
  assert.ok(app.includes('case "spot-opt"') && app.includes("S.weak[w.term]"),
    "spotcheck misses join weak queue");
  /* spotcheck-result: renderSpotcheck must not reset a finished round —
     `if (!spot || spot.done) spotNext()` wiped the score and silently
     started a new round, so the 自测结果 page was unreachable. */
  const spotFn = app.slice(app.indexOf("function renderSpotcheck()"),
    app.indexOf("function renderLegal("));
  assert.ok(spotFn.includes("if (!spot) spotNext();") &&
    !spotFn.includes("spot.done) spotNext"),
    "finished spotcheck shows its result instead of restarting");
}
console.log("page-swipe-minus1-widgets regressions ok");

/* drawer-bugfix-user (boss 2026-12-24 "有一些bug"): full walk of the
   负一屏 found — drag-close click-through onto the button under the
   finger, drawer scroll jumping to top on every widget/night/voice
   tap, 一键播放 doing nothing with an empty bedtime list, 换一个
   re-picking the same word/pattern, widget-started bedtime keeping
   playing over the flow/other tabs and stalling when 听发音 was
   tapped, duplicate import-input id (drawer label activated the
   records-page input), stale drawer widgets after import/bedtime
   end, and back-gesture navigating under an open drawer. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  const drawerInit = seg("function initDrawer()", "boot();");
  assert.ok(drawerInit.includes("suppressClick") &&
    drawerInit.includes('addEventListener("click"'),
    "drawer drag suppresses the click-through on release");
  const refresh = seg("function refreshDrawer()", "function setDrawer(");
  assert.ok(refresh.includes("scrollTop"),
    "refreshDrawer preserves drawer scroll position");
  const moreFn = seg("function moreDrawerHtml()", "function renderReviewList()");
  assert.ok(moreFn.includes('id="import-input-more"') &&
    moreFn.includes('for="import-input-more"'),
    "drawer import input has its own id");
  assert.ok(!moreFn.includes('id="import-input"'),
    "no duplicate import-input id in drawer");
  assert.ok(moreFn.includes("bedN ?") || moreFn.includes("bedN === 0") ||
    moreFn.includes("!bedN"),
    "empty bedtime widget gives feedback instead of dead 一键播放");
  const wordPick = seg("function widgetWordPick(next)", "function widgetPatternPick(next)");
  assert.ok(wordPick.includes("w.term !== widgetWord.term") ||
    wordPick.includes("x.term !== widgetWord.term"),
    "widget 换一个 never re-picks the same word");
  const patPick = seg("function widgetPatternPick(next)", "function moreDrawerHtml()");
  assert.ok(patPick.includes("p.id !== widgetPattern.id") ||
    patPick.includes("x.id !== widgetPattern.id"),
    "widget 换一句 never re-picks the same pattern");
  const nav = seg("function navigate(next, opts)", "function goBack()");
  assert.ok(nav.includes('next.name !== "bedtime") stopBedtime()') &&
    !nav.includes('view.name === "bedtime" && next.name !== "bedtime"'),
    "navigate stops widget-started bedtime too");
  assert.ok(nav.includes("closeDrawer()"), "navigate closes an open drawer");
  const back = seg("function goBack()", "function backHeader(title)");
  assert.ok(back.includes("drawerOpen") && back.includes("closeDrawer()"),
    "goBack closes the drawer first");
  const actFn = seg("function act(name, b, e)", "const PRESERVE_INPUTS");
  assert.ok(actFn.slice(actFn.indexOf("TAP_LOCKED"),
    actFn.indexOf("if (e && TAP_LOCKED")).includes("widget-bedtime"),
    "widget-bedtime double-tap locked (start+stop in one tap)");
  const speakCase = actFn.slice(actFn.indexOf('case "widget-speak"'),
    actFn.indexOf('case "widget-bedtime"'));
  assert.ok(speakCase.includes("stopBedtime()"),
    "听发音 stops bedtime instead of stalling its loop");
  const applyImp = seg("function applyImportedBackup(restored)", "let importSeq");
  assert.ok(applyImp.includes("closeDrawer()"),
    "import closes drawer so restored page + fresh widgets show");
  const renderFn = seg("function render() {", "function insertCrossDayReview()");
  assert.ok(renderFn.includes("drawerOpen") && renderFn.includes("refreshDrawer()"),
    "render refreshes open drawer widgets (bedtime end/fail, import)");
  const bindImp = seg("function bindImportInput()", "function renderResource(id)");
  assert.ok(bindImp.includes("import-input-more"),
    "both import inputs are bound");
}
console.log("drawer-bugfix-user regressions ok");

/* widget-word-due-example: 今日单词翻卡 shows meaning + example, but
   the pool only excluded the due term itself — hello's example
   "Hello! Good morning." leaked a due good morning, good night's
   leaked goodbye, student's "I am a student." leaked the due
   grammar. The pattern widget already guards its example; the word
   widget must too. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  const wordPick = seg("function widgetWordPick(next)", "function widgetPatternPick(next)");
  assert.ok(wordPick.includes("dueMaskTerms()") &&
    wordPick.includes("containsTerm") && wordPick.includes("example"),
    "widget word pool excludes cards whose example leaks a due term");
  const lessons = JSON.parse(fs.readFileSync(
    path.join(root, "content/lessons.json"), "utf8"));
  const byTerm = Object.fromEntries(lessons.ledger.map(x => [x.term, x]));
  assert.ok(L.containsTerm(byTerm.hello.example, "good morning"),
    "fixture: hello example really contains good morning");
  assert.ok(L.containsTerm(byTerm.student.example, "i am"),
    "fixture: student example really contains the i am pattern");
}
console.log("widget-word-due-example regressions ok");

/* due-zh-answer-leak: a due wrong item whose answer is Chinese
   (学生) bypassed both guards — the pattern widget only checked its
   English example, so "I am a student. / 我是学生。" paired the
   answer before the retest, and spotPool only excluded the exact
   English term, so 随机抽词自测 could ask student with 学生 as the
   correct option. Both pools must check the Chinese side too. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  const patPick = seg("function widgetPatternPick(next)", "function moreDrawerHtml()");
  assert.ok(patPick.includes("exampleZh") && patPick.includes("containsTerm"),
    "widget pattern pool excludes cards whose Chinese side leaks a due term");
  const poolFn = seg("function spotPool()", "function spotNext()");
  assert.ok(poolFn.includes("containsTerm") && poolFn.includes("meaning"),
    "spot pool excludes words whose meaning leaks a due term");
  assert.ok(L.containsTerm("我是学生。", "学生"),
    "fixture: pattern Chinese really contains the due answer");
  assert.ok(!L.containsTerm("I am a student.", "学生"),
    "fixture: English-only check really missed it");
}
console.log("due-zh-answer-leak regressions ok");

/* bedtime-end-drawer-refresh: bedtime started from the 负一屏 widget
   ends (timer up or no-sound failure) while the drawer is still open.
   bedtimeLoop only called render(), which rebuilds the page under the
   drawer — the widget button kept showing 停止播放 after playback had
   already stopped, and tapping it restarted instead of stopping. The
   end/failure paths must refresh the drawer when it is open. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function bedtimeLoop"),
    app.indexOf("/* ---------- records", app.indexOf("function bedtimeLoop")));
  assert.ok(seg.includes("drawerOpen") && seg.includes("refreshDrawer"),
    "bedtime end/failure refreshes the open 负一屏 drawer");
  assert.ok(!/bedtimeState\.playing = false; render\(\); return;/.test(seg) &&
            !/noSound = true; render\(\); return;/.test(seg),
    "bedtime end/failure no longer renders only the page under the drawer");
}
console.log("bedtime-end-drawer-refresh regressions ok");

/* accountability-responsibility: "accountability" (d122 问责；责任,
   "Accountability means someone must answer for harmful decisions")
   and "responsibility" (d165 责任, "Responsibility should be shared
   by families and the state") are the same shared-duty noun in those
   frames, but swapping them graded wrong. Only the definition and
   shared-duty frames fold; "take responsibility", "a sense of
   responsibility" and the bare terms stay distinct. */
{
  const pairs = [
    ["Accountability means someone must answer for harmful decisions.",
     "Responsibility means someone must answer for harmful decisions."],
    ["Responsibility should be shared by families and the state.",
     "Accountability should be shared by families and the state."],
    ["Shared responsibility works better than blame.",
     "Shared accountability works better than blame."]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  for (const [a, b] of [
    ["Parents take responsibility for their children.",
     "Parents take accountability for their children."],
    ["She has a strong sense of responsibility.",
     "She has a strong sense of accountability."],
    ["responsibility", "accountability"]
  ]) {
    assert.ok(!L.gradeAnswer({ answer: a }, b), `${b} rejected for ${a}`);
    assert.ok(!L.gradeAnswer({ answer: b }, a), `${a} rejected for ${b}`);
  }
}
console.log("accountability-responsibility regressions ok");

/* popstate-stop-speech: the phone/browser back gesture only stopped
   recording (and bedtime, which cancels speech only while bedtime is
   playing), so a plain listening-line/word narration kept reading over
   the page the gesture landed on, with no stop button there. navigate
   and goBack both stopSpeech; popstate must too — except landing back
   on the bedtime page while bedtime is playing, where cancelling
   would wedge the loop silent with playing still true. The no-state
   branch must stop speech and bedtime as well. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf('addEventListener("popstate"'),
    app.indexOf('addEventListener("visibilitychange"'));
  assert.ok(seg.includes("stopRecording()"), "popstate still stops recording");
  assert.ok(seg.includes(
    'if (view.name !== "bedtime" || !bedtimeState.playing) stopSpeech();'),
    "popstate stops plain narration, keeps playing bedtime on its page");
  assert.ok(seg.includes("stopSpeech(); stopBedtime();"),
    "popstate no-state branch stops speech and bedtime");
}
console.log("popstate-stop-speech regressions ok");

/* cross-day-overshoot-cap: an imported/cloud review breakpoint can carry
   idx=999 with a short queue stamped yesterday. The cross-day merge ran
   before the overshoot guard, so room = cap - (queue.length - 999) was
   huge and it appended a full 15 fresh items; only then did idx reset
   to 0, leaving more than the 15-item review cap to test at once.
   Normalize the overshoot before merging so the cap still holds. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const start = app.indexOf("function renderReview()");
  const merge = app.indexOf("Queue built on an earlier day", start);
  const beforeMerge = app.slice(start, merge);
  assert.ok(beforeMerge.includes("s.idx > s.queue.length"),
    "review overshoot idx normalized before cross-day merge");
}
console.log("cross-day-overshoot-cap regressions ok");

/* carry-blank-duplicate: an imported/cloud carry queue can carry blank
   or padded duplicate terms (["  ", "hi", "hi", " hello "]). Blanks
   counted as real progress and, after the last lesson, made home claim
   queued words remained and start an empty vocab catch-up; duplicates
   inflated the queue. Sanitize trims, drops blanks, dedupes, and keeps
   each surviving term's source day aligned. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const cleaned = Sync.sanitizeState({ ...defaults,
    carryVocab: ["  ", "hi", "hi", " hello "],
    carryVocabDays: [9, 1, 1, 3] }, defaults);
  assert.deepEqual(cleaned.carryVocab, ["hi", "hello"],
    "carry queue drops blanks/padding and dedupes same term+day");
  assert.deepEqual(cleaned.carryVocabDays, [1, 3],
    "carry source days stay aligned with surviving terms");
  const blankOnly = Sync.sanitizeState({ ...defaults,
    carryVocab: ["  "], carryVocabDays: [9] }, defaults);
  assert.deepEqual(blankOnly.carryVocab, [], "blank-only carry queue is empty");
  assert.equal(Sync.hasProgress(blankOnly), false,
    "blank-only carry queue is not progress");
}
console.log("carry-blank-duplicate regressions ok");

/* resume-blank-duplicate: the same blank/padded/duplicate terms inside a
   saved breakpoint (vocab words / game queue) survived sanitize: padded
   terms were pruned as unknown on render, duplicates were taught and
   retested twice, and a blank-only final-lesson breakpoint made home
   claim queued words remained. Sanitize trims, drops blanks, dedupes,
   keeps wordDays aligned, and remaps idx/pos past dropped entries. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const vocab = Sync.sanitizeState({ ...defaults, resume: { day: 180,
    stepIdx: 2, sub: { words: ["  ", " hi ", "hi", "hello"],
      wordDays: [9, 1, 1, 3], idx: 3, missed: [" ", "hi", "hi"] } } },
    defaults);
  assert.deepEqual(vocab.resume.sub.words, ["hi", "hello"],
    "vocab breakpoint drops blanks/padding and dedupes same term+day");
  assert.deepEqual(vocab.resume.sub.wordDays, [1, 3],
    "vocab source days stay aligned with surviving terms");
  assert.equal(vocab.resume.sub.idx, 1,
    "vocab idx remaps onto the same surviving word");
  assert.deepEqual(vocab.resume.sub.missed, ["hi"],
    "missed list drops blanks and dedupes");
  const blankOnly = Sync.sanitizeState({ ...defaults, resume: { day: 180,
    stepIdx: 2, sub: { words: ["  "], wordDays: [9], idx: 0 } } }, defaults);
  assert.deepEqual(blankOnly.resume.sub.words, [],
    "blank-only vocab breakpoint is empty");
  const game = Sync.sanitizeState({ ...defaults, resume: { day: 1,
    stepIdx: 7, sub: { queue: [" ", " hi ", "hi", "hello"], pos: 3,
      mode: "listen" } } }, defaults);
  assert.deepEqual(game.resume.sub.queue, ["hi", "hello"],
    "game queue drops blanks/padding and dedupes");
  assert.equal(game.resume.sub.pos, 1,
    "game pos remaps onto the same surviving word");
  const retest = Sync.sanitizeState({ ...defaults, resume: { day: 1,
    stepIdx: 2, sub: { words: ["hi", "hi", "hello"], wordDays: [1, 1, 1],
      idx: 3, retest: { order: [0, 1, 2], pos: 1, wrong: [] } } } },
    defaults);
  assert.equal(retest.resume.sub.retest, null,
    "retest indexing a deduped word list is rebuilt, not kept");
  assert.equal(retest.resume.sub.idx, 2,
    "retest point moves to the cleaned word count");
}
console.log("resume-blank-duplicate regressions ok");

/* game-letters-duplicate-i: two spell tiles sharing one i passed the
   render multiset check, but picking either disabled both and the built
   word could never reach full length — stuck forever. Sanitize keeps
   one tile per i so the shortened list is rebuilt on render. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const dup = Sync.sanitizeState({ ...defaults, resume: { day: 1,
    stepIdx: 7, sub: { pos: 0, lettersFor: 0, picked: [0],
      letters: [{ c: "a", i: 0 }, { c: "b", i: 0 }] } } }, defaults);
  assert.deepEqual(dup.resume.sub.letters, [{ c: "a", i: 0 }],
    "duplicate tile index drops the second tile");
  const okTiles = Sync.sanitizeState({ ...defaults, resume: { day: 1,
    stepIdx: 7, sub: { pos: 0, lettersFor: 0, picked: [1],
      letters: [{ c: "b", i: 1 }, { c: "a", i: 0 }] } } }, defaults);
  assert.deepEqual(okTiles.resume.sub.letters,
    [{ c: "b", i: 1 }, { c: "a", i: 0 }], "unique tiles are kept as-is");
}
console.log("game-letters-duplicate-i regressions ok");

/* instead-of-rather-than: both taught as the same alternative frame
   before a gerund, swapping graded wrong; bare-verb frame stays. */
{
  const pairs = [
    ["Instead of banning cars completely, the city charged for parking",
     "Rather than banning cars completely, the city charged for parking"],
    ["Rather than fearing change, workers need support to adapt",
     "Instead of fearing change, workers need support to adapt"],
    ["Paraphrase the question instead of copying it",
     "Paraphrase the question rather than copying it"],
    ["Many learners now combine the two rather than choosing one",
     "Many learners now combine the two instead of choosing one"],
    ["I prefer living in a small town rather than a big city",
     "I prefer living in a small town instead of a big city"]
  ];
  for (const [a, b] of pairs) {
    assert.ok(L.gradeAnswer({ answer: a }, b), `${b} accepted for ${a}`);
    assert.ok(L.gradeAnswer({ answer: b }, a), `${a} accepted for ${b}`);
  }
  assert.ok(!L.gradeAnswer({ answer: "She walks rather than drives" },
    "She walks instead of drives"), "instead of + bare verb stays wrong");
  assert.ok(!L.gradeAnswer({ answer: "Guess rather than leave blanks" },
    "Guess instead of leave blanks"), "instead of + bare verb stays wrong 2");
  assert.ok(!L.gradeAnswer({ answer: "I will have tea instead" },
    "I will have tea rather than"), "trailing instead stays distinct");
}
console.log("instead-of-rather-than regressions ok");

/* bedtime-empty-toggle: the bedtime page can sit open past midnight,
   when every learned item becomes due and tonight's list empties;
   tapping 开始循环播放 then crashed on items[NaN].label. The drawer
   entry already guarded empty; the page toggle and loop must too. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("if (!items || !items.length) { ended(); return; }"),
    "bedtimeLoop ends cleanly on an empty list");
  const toggle = app.slice(app.indexOf('case "bedtime-toggle"'));
  assert.ok(toggle.slice(0, 400).includes("else if (items.length)"),
    "bedtime toggle does not start playback on an empty list");
}
console.log("bedtime-empty-toggle regressions ok");

/* proto-word-dedupe: dedupe maps were plain {}, so a valid word named
   "constructor"/"toString" looked already-seen and was silently
   dropped from the new-word queue, the closed-book mask list and
   synonym accepts (reachable via an imported weak term / future
   lesson vocab). Null-prototype maps keep them. */
{
  assert.deepEqual(L.planVocab(["constructor", "apple"], ["toString"], 5),
    { words: ["toString", "constructor", "apple"], carry: [] },
    "planVocab keeps prototype-named words");
  const masked = L.maskTermsForDue([
    { kind: "weak", data: { term: "constructor" } },
    { kind: "weak", data: { term: "toString" } }]);
  assert.ok(masked.includes("constructor") && masked.includes("tostring"),
    "maskTermsForDue keeps prototype-named due terms");
  assert.ok(L.synonymAccepts(
    [{ term: "constructor", meaning: "建造者" }, { term: "builder", meaning: "建造者" }],
    "建造者", "builder").includes("constructor"),
    "synonymAccepts keeps prototype-named synonym");
}
console.log("proto-word-dedupe regressions ok");

/* import-junk-fields: sanitizeState rebuilt every map from a field
   whitelist except weak entries and _meta, which rode along verbatim.
   Unknown (possibly huge) fields in an imported/cloud weak entry or
   _meta then persisted forever in localStorage, every backup export
   and every sync upload, until saves started failing. Only the fields
   the app itself writes may survive. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const restored = Sync.parseBackup({ state: { ...defaults, started: true,
    weak: { hello: { term: "hello", meaning: "你好", phonetic: "/həˈləʊ/",
      status: "active", streak: 1, stage: 2, nextDate: "2026-12-28",
      wrongCount: 3, correctCount: 4, junk: "x".repeat(100000),
      nested: { deep: [1, 2, 3] } } },
    _meta: { updatedAt: "2026-12-25T00:00:00.000Z",
      junk: "y".repeat(100000) } } }, defaults);
  assert.deepEqual(Object.keys(restored.weak.hello).sort(),
    ["correctCount", "meaning", "nextDate", "phonetic", "stage",
     "status", "streak", "term", "wrongCount"],
    "weak entry keeps only app-written fields");
  assert.equal(restored.weak.hello.meaning, "你好",
    "weak entry real fields survive");
  assert.equal(restored.weak.hello.wrongCount, 3,
    "weak entry counts survive");
  assert.deepEqual(restored._meta,
    { updatedAt: "2026-12-25T00:00:00.000Z" },
    "_meta keeps only updatedAt");
  const badStamp = Sync.sanitizeState(
    { ...defaults, _meta: { updatedAt: "not-a-date", junk: 1 } }, defaults);
  assert.deepEqual(badStamp._meta, { updatedAt: null },
    "unparseable _meta.updatedAt becomes null");
}
console.log("import-junk-fields regressions ok");

/* import-count-caps: byCategory attempts were capped at 1e6, but the
   top-level stats / weak / wrong counts were not — a corrupt backup
   with 1e308 showed 「做题答对 1e+308/1e+308」 on records, increments
   stopped moving the number, and merging two same-term weak entries
   overflowed to Infinity (JSON null on the next save). Cap every
   count at the same 1e6, merge included; real counts survive. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const restored = Sync.parseBackup({ state: { ...defaults, started: true,
    stats: { quizAttempts: 1e308, quizCorrect: 1e308,
      gameAttempts: 42, gameCorrect: 7, byCategory: [] },
    quizDone: { 1: { score: 1e308, total: 1e308, date: "2026-12-20" } },
    weak: { a: { term: "hello", meaning: "你好", status: "active",
        streak: 1e308, wrongCount: 1e308, correctCount: 1e308,
        nextDate: "2026-12-28" },
      b: { term: "hello", meaning: "你好", status: "active",
        wrongCount: 1e308, correctCount: 1e308, nextDate: "2026-12-28" } },
    wrong: [{ id: "w1", prompt: "p", answer: "a", wrongCount: 1e308 }] } },
    defaults);
  assert.equal(restored.stats.quizAttempts, 1000000, "quizAttempts capped");
  assert.equal(restored.stats.quizCorrect, 1000000, "quizCorrect capped");
  assert.equal(restored.stats.gameAttempts, 42, "real gameAttempts survive");
  assert.equal(restored.stats.gameCorrect, 7, "real gameCorrect survive");
  assert.equal(restored.quizDone[1].total, 1000000, "quiz total capped");
  assert.equal(restored.quizDone[1].score, 1000000, "quiz score capped");
  assert.equal(restored.weak.hello.streak, 1000000, "weak streak capped");
  assert.equal(restored.weak.hello.wrongCount, 1000000,
    "merged weak wrongCount capped, not Infinity");
  assert.equal(restored.weak.hello.correctCount, 1000000,
    "merged weak correctCount capped, not Infinity");
  assert.equal(restored.wrong[0].wrongCount, 1000000, "wrong count capped");
  assert.ok(!JSON.stringify(restored).includes("null,\"correctCount\""),
    "no Infinity-to-null counts in saved state");
}
console.log("import-count-caps regressions ok");

/* proto-word-mask: tokenForms used a plain {} form map, so the word
   "constructor" matched EVERY due term through the inherited
   Object.prototype.constructor — any note/example/bedtime line
   containing it was locked/masked whenever anything was due, and
   IRREGULAR_BASE["constructor"] added the Object function itself as
   a "form". Null-prototype map + own-property lookup keep it a
   normal word (reachable via imported weak terms / user notes). */
{
  assert.equal(L.containsTerm("the constructor pattern", "hello"), false,
    "constructor does not match an unrelated due term");
  assert.equal(L.containsTerm("the constructor pattern", "constructor"), true,
    "constructor still matches itself");
  assert.equal(L.maskInline("the constructor pattern", ["hello"]),
    "the constructor pattern",
    "constructor is not masked for an unrelated due term");
  assert.equal(L.maskInline("the constructor pattern", ["constructor"]),
    "the 🔒 pattern",
    "constructor is masked when it is the due term");
  assert.equal(L.containsTerm("hello world", "constructor"), false,
    "due constructor does not match unrelated text");
}
console.log("proto-word-mask regressions ok");

/* interpret-explain-chart: "interpret" (d141 解释；理解, "Students
   must interpret the chart, not merely copy it") and "explain"
   (d65 解释) share the gloss 解释, but typing explain before a
   chart/graph/table/data object graded wrong. Only that object
   frame folds; "explain why/how", "interpret why" and the bare
   terms stay distinct. */
{
  const pairs = [
    ["Students must interpret the chart, not merely copy it.",
     "Students must explain the chart, not merely copy it."],
    ["Interpret the graph before you write.",
     "Explain the graph before you write."],
    ["She interpreted the data carefully.",
     "She explained the data carefully."],
    ["He interprets the table for the class.",
     "He explains the table for the class."],
    ["Interpreting the results takes practice.",
     "Explaining the results takes practice."]];
  for (const [a, b] of pairs) {
    assert.ok(L.sameAnswer(a, b), `interpret = explain: ${b}`);
    assert.ok(L.sameAnswer(b, a), `explain = interpret: ${a}`);
  }
  assert.ok(!L.sameAnswer("He explained why he was late.",
    "He interpreted why he was late."), "explain why is not interpret why");
  assert.ok(!L.sameAnswer("Explain how the process works.",
    "Interpret how the process works."), "explain how stays distinct");
  assert.ok(!L.sameAnswer("interpret", "explain"), "bare terms stay distinct");
}
console.log("interpret-explain-chart regressions ok");

/* substantiate-establish-link: "establish" (d141 确立；证实, "The
   study established a link between diet and mood") and
   "substantiate" (d161 证实；为…提供证据) share the gloss 证实,
   but typing substantiate before a link/connection object graded
   wrong. Only that object frame folds (tense preserved);
   "substantiate claims", "establish a school" and the bare terms
   stay distinct. */
{
  const pairs = [
    ["The study established a link between diet and mood.",
     "The study substantiated a link between diet and mood."],
    ["Researchers establish a connection between sleep and memory.",
     "Researchers substantiate a connection between sleep and memory."],
    ["The report establishes a relationship between income and health.",
     "The report substantiates a relationship between income and health."],
    ["Establishing the association took years of data.",
     "Substantiating the association took years of data."]];
  for (const [a, b] of pairs) {
    assert.ok(L.sameAnswer(a, b), `establish = substantiate: ${b}`);
    assert.ok(L.sameAnswer(b, a), `substantiate = establish: ${a}`);
  }
  assert.ok(!L.sameAnswer(
    "Writers must substantiate claims with specific examples.",
    "Writers must establish claims with specific examples."),
    "substantiate claims is not establish claims");
  assert.ok(!L.sameAnswer("They established a school in 1990.",
    "They substantiated a school in 1990."),
    "establish a school stays distinct");
  assert.ok(!L.sameAnswer("substantiate", "establish"),
    "bare terms stay distinct");
}
console.log("substantiate-establish-link regressions ok");

/* drawer-touch-targets: 负一屏 small buttons (widget-mini 30px,
   drawer-close 36px, widget-speak 38px, widget-cta/more-entry 40px)
   were below the 44px iOS touch target and easy to miss-tap.
   Invisible ::after hit-area expansion keeps the visual size. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  assert.ok(css.includes("drawer-touch-targets"),
    "drawer touch-target hit-area rules present");
  for (const sel of [".widget-mini::after", ".drawer-close::after",
                     ".widget-speak::after", ".widget-cta::after",
                     ".more-entry::after"])
    assert.ok(css.includes(sel), sel + " hit area expanded");
}
console.log("drawer-touch-targets regressions ok");

/* profile-invisible-initial: a nickname made only of combining marks,
   variation selectors or ZWJ (typed via some IME, or imported) survived
   normalizeProfile and rendered as an invisible fallback-avatar initial
   and a blank-looking name; truncation at the 30-char limit could also
   split a flag (lone regional indicator) or a ZWJ emoji sequence
   (trailing ZWJ), leaving a broken glyph at the end. */
{
  assert.equal(Sync.normalizeProfile({ nickname: "\u0301\u0302" }).nickname, "",
    "combining-only nickname becomes empty");
  assert.equal(Sync.normalizeProfile({ nickname: "\uFE0F" }).nickname, "",
    "variation-selector-only nickname becomes empty");
  assert.equal(Sync.normalizeProfile({ nickname: "\u200D" }).nickname, "",
    "ZWJ-only nickname becomes empty");
  assert.equal(Sync.normalizeProfile({ nickname: "\u0301Alice" }).nickname,
    "Alice", "leading combining mark dropped, name kept");
  assert.equal(Sync.normalizeProfile({ nickname: "e\u0301tude" }).nickname,
    "e\u0301tude", "combining mark after a base letter kept");
  assert.equal(Sync.normalizeProfile({ nickname: "1\uFE0F\u20E3小明" }).nickname,
    "1\uFE0F\u20E3小明", "keycap sequence kept");
  assert.equal(
    Sync.normalizeProfile({ nickname: "a".repeat(29) + "\u{1F1E8}\u{1F1F3}" }).nickname,
    "a".repeat(29), "truncation does not leave half a flag");
  assert.equal(
    Sync.normalizeProfile({ nickname: "a".repeat(28) + "👨\u200D👩\u200D👧" }).nickname,
    "a".repeat(28) + "👨", "truncation does not leave a trailing ZWJ");
  assert.equal(Sync.normalizeProfile({ nickname: "👨\u200D👩\u200D👧" }).nickname,
    "👨\u200D👩\u200D👧", "whole ZWJ family kept");
}
console.log("profile-invisible-initial regressions ok");

/* drawer-widget-ring: the 负一屏 drawer is outside the .pass156 tab
   sections; without unscoped ring rules its progress SVG rendered as
   a solid black disc over the 今日步 text (seen live 2026-12-25). */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  for (const sel of [".widget-ring .big-ring{position:relative",
                     ".widget-ring .ring-track{fill:none",
                     ".widget-ring .ring-arc{fill:none",
                     ".widget-ring .ring-center{position:absolute"])
    assert.ok(css.includes(sel), sel + " unscoped drawer ring rule present");
}
console.log("drawer-widget-ring regressions ok");

/* drawer-quiet-head + night-legal-title: drawer group titles must
   stay small quiet heads (not default h2), and legal pages
   （关于/隐私政策/用户协议） must not keep black title/lede at night. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  for (const sel of [".drawer-groups .mine-quiet-head{font-size:13px",
                     'html[data-night="1"] .drawer-groups .mine-quiet-head{color:#CFC2AE}',
                     'html[data-night="1"] body .legal-v2 .sub-head .page-title{color:#F0E7DA!important}',
                     'html[data-night="1"] body .legal-v2 .legal-lede,'])
    assert.ok(css.includes(sel), sel + " present");
}
console.log("drawer-quiet-head + night-legal-title regressions ok");

/* rest-point-next-step: imported/cloud progress can hold non-prefix
   doneSteps (e.g. notes done, quiz not); the rest page derived the
   next step and segment states from the done COUNT, naming the game
   step while 继续学下一步 actually opens the quiz. It must use the
   real next step (view.stepIdx, set by completeStep) and per-key
   done membership, like the lesson overview already does. */
{
  const seg = app.slice(app.indexOf("function renderRestPoint(lesson)"),
    app.indexOf("function flowShell"));
  assert.ok(seg.includes("STEPS[view.stepIdx][1]"),
    "rest page names the actual next step");
  assert.ok(seg.includes("doneSteps.includes(k)"),
    "rest segments use per-key done membership");
  assert.ok(!seg.includes("i < doneCount"),
    "rest segments no longer assume prefix progress");
}
console.log("rest-point-next-step regressions ok");

/* night-drawer-cta: the global night button rule
   (html[data-night] body button{background:#2C2721!important})
   flattened the drawer widget CTAs to nearly the card colour —
   live check 2026-12-25: 一键开始/去学习 capsules differed from
   the card by ~8/255 per channel, button outline barely visible.
   Night drawer buttons must keep a distinct fill. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  for (const sel of ['html[data-night="1"] body .widget-cta{background:#2F6FAD!important;color:#fff!important}',
                     'html[data-night="1"] body .widget-cta.ghost{background:#453D34!important;color:#9CC3E8!important}',
                     'html[data-night="1"] body .widget-speak,html[data-night="1"] body .widget-mini,',
                     'html[data-night="1"] body .more-entry{background:#3A332B!important;color:#9CC3E8!important',
                     'html[data-night="1"] .widget-ring .ring-track{stroke:rgba(240,231,218,.34)}'])
    assert.ok(css.includes(sel), sel + " present");
}
console.log("night-drawer-cta regressions ok");

/* import-size-caps: collections/strings in an imported backup were
   unbounded — a <20MB file could carry 200k wrong rows or a 10MB
   note, after which every localStorage save failed and the records
   page rendered a huge DOM. Caps sit far above app-written data. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const big = Sync.parseBackup({ state: { ...defaults, started: true,
    wrong: Array.from({ length: 20000 }, (_, i) =>
      ({ id: "w" + i, prompt: "p".repeat(5000), answer: "a".repeat(5000),
         explanation: "e".repeat(5000) })),
    notes: { 1: { hardWords: Array(50).fill("x".repeat(500)),
                  pattern: "y".repeat(5000), cause: "z".repeat(5000) } },
    weak: { hello: { term: "hello", meaning: "m".repeat(5000),
                     phonetic: "p".repeat(5000), status: "active",
                     nextDate: "2026-12-28" } },
    carryVocab: ["c".repeat(5000)] } }, defaults);
  /* Aggregate budget (import-aggregate-budget) trims further than the
     10000-row cap when every row carries max-size fields. */
  assert.ok(big.wrong.length <= 10000, "wrong rows capped");
  assert.ok(JSON.stringify(big).length <= 3800000,
    "big backup fits aggregate budget");
  assert.equal(big.wrong[0].prompt.length, 2000, "wrong prompt capped");
  assert.equal(big.wrong[0].answer.length, 1000, "wrong answer capped");
  assert.equal(big.notes[1].hardWords.length, 10, "note hardWords capped");
  assert.equal(big.notes[1].hardWords[0].length, 200, "note word capped");
  assert.equal(big.notes[1].pattern.length, 1000, "note pattern capped");
  assert.equal(big.notes[1].cause.length, 2000, "note cause capped");
  assert.equal(big.weak.hello.meaning.length, 500, "weak meaning capped");
  assert.equal(big.carryVocab[0].length, 200, "carry term capped");
  const real = Sync.parseBackup({ state: { ...defaults, started: true,
    wrong: [{ id: "w1", prompt: "姐妹？", answer: "sister" }],
    notes: { 1: { hardWords: ["goodbye"], pattern: "My name is Tom",
                  cause: "重音记错了" } } } }, defaults);
  assert.equal(real.wrong[0].answer, "sister", "real wrong row untouched");
  assert.equal(real.notes[1].pattern, "My name is Tom", "real note untouched");
}
console.log("import-size-caps regressions ok");
/* import-key-note-caps: quizDone.note and map keys missed the size caps —
   a <20MB backup with a 5MB note / 5MB lessonsProgress key restored to a
   15MB state that no localStorage save could hold. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const big = "x".repeat(5000000);
  const r = Sync.parseBackup({ state: { ...defaults, started: true,
    quizDone: { 1: { score: 1, total: 2, date: "2026-12-20", note: big },
                2: { score: 2, total: 2, date: "2026-12-20",
                     note: "没声音跳过 1 道听音题，已记补听" } },
    lessonsProgress: { [big]: { doneSteps: ["review"] },
                       1: { doneSteps: ["review"] } },
    notes: { [big]: { hardWords: [], pattern: "", cause: "" } } } },
    defaults);
  assert.equal(r.quizDone[1].note.length, 200, "quizDone note capped");
  assert.equal(r.quizDone[2].note, "没声音跳过 1 道听音题，已记补听",
    "real quizDone note untouched");
  assert.deepEqual(Object.keys(r.lessonsProgress), ["1"],
    "oversized map key dropped, real day kept");
  assert.deepEqual(Object.keys(r.notes), [], "oversized notes key dropped");
  assert.ok(JSON.stringify(r).length < 10000, "restored state stays small");
}
console.log("import-key-note-caps regressions ok");

/* avatar-grapheme: flag/ZWJ/skin-tone/keycap/combining-first nicknames
   showed half a glyph (single regional indicator = boxed letter) in
   the fallback avatar, which took only the first code point. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function avatarInitial"),
    app.indexOf("function avatarHtml"));
  const avatarInitial = new Function(seg + "; return avatarInitial;")();
  assert.equal(avatarInitial("🇨🇳小明"), "🇨🇳", "flag pair kept whole");
  assert.equal(avatarInitial("👨‍👩‍👧家"), "👨‍👩‍👧", "ZWJ family kept whole");
  assert.equal(avatarInitial("👍🏽好"), "👍🏽", "skin tone kept with base");
  assert.equal(avatarInitial("1️⃣号"), "1️⃣", "keycap kept whole");
  assert.equal(avatarInitial("e\u0301clair"), "e\u0301", "combining mark kept");
  assert.equal(avatarInitial("🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}x"),
    "🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}", "tag flag kept whole");
  assert.equal(avatarInitial("小明"), "小", "plain nickname unchanged");
  assert.equal(avatarInitial(""), "学", "empty nickname fallback");
}
console.log("avatar-grapheme regressions ok");

/* import-sub-caps: resume sub collections (percept/played/shadowed maps,
   ids/picked/retest int arrays, letters, wordDays) and activityDates /
   merged byCategory totals were uncapped — a <20MB backup sanitized to
   >12MB of state, over the localStorage quota, so every later save
   failed and progress was lost on close. Caps sit far above anything
   the app writes (a phoneme batch, one lesson's words/quiz ids). */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const percept = {};
  for (let i = 0; i < 20000; i++) percept["k" + i] = true;
  percept["x".repeat(5000)] = true;
  const dates = [];
  for (let y = 1990; y < 2026; y++)
    for (let m = 1; m <= 12; m++)
      for (let d = 1; d <= 28; d++)
        dates.push(y + "-" + String(m).padStart(2, "0") + "-" +
          String(d).padStart(2, "0"));
  const r = Sync.parseBackup({ state: { ...defaults, started: true,
    activityDates: dates,
    stats: { quizAttempts: 5, quizCorrect: 3, gameAttempts: 0,
      gameCorrect: 0,
      byCategory: Array.from({ length: 50 }, () =>
        ({ category: "听力", attempts: 1000000, correct: 1000000 })) },
    resume: { day: 1, stepIdx: 1, sub: { percept,
      ids: Array(50000).fill(1), picked: Array(50000).fill(2),
      letters: Array.from({ length: 50000 }, (_, i) => ({ c: "a", i })),
      wordDays: Array(50000).fill(3),
      retest: { order: Array(50000).fill(0),
        wrong: Array(50000).fill(1) } } } } }, defaults);
  const sub = r.resume.sub;
  assert.ok(Object.keys(sub.percept).length <= 10000, "percept map capped");
  assert.ok(Object.keys(sub.percept).every(k => k.length <= 200),
    "percept oversized key dropped");
  assert.ok(sub.ids.length <= 10000, "ids capped");
  assert.ok(sub.picked.length <= 10000, "picked capped");
  assert.ok(sub.letters.length <= 10000, "letters capped");
  assert.ok(sub.wordDays.length <= 10000, "wordDays capped");
  assert.ok(sub.retest.order.length <= 10000, "retest order capped");
  assert.ok(sub.retest.wrong.length <= 10000, "retest wrong capped");
  assert.ok(r.activityDates.length <= 10000, "activityDates capped");
  assert.equal(r.activityDates[r.activityDates.length - 1], "2025-12-28",
    "most recent activity dates kept");
  assert.ok(r.stats.byCategory[0].attempts <= 1000000,
    "merged category attempts capped");
  assert.ok(r.stats.byCategory[0].correct <=
    r.stats.byCategory[0].attempts, "category correct <= attempts");
  const real = Sync.parseBackup({ state: { ...defaults, started: true,
    activityDates: ["2026-12-25"],
    resume: { day: 3, stepIdx: 2, sub: { percept: { 0: true, 1: true },
      ids: [11, 12], wordDays: [3, 3],
      letters: [{ c: "h", i: 0 }, { c: "i", i: 1 }] } } } }, defaults);
  assert.deepEqual(real.resume.sub.percept, { 0: true, 1: true },
    "real percept untouched");
  assert.deepEqual(real.resume.sub.ids, [11, 12], "real ids untouched");
  assert.deepEqual(real.resume.sub.wordDays, [3, 3],
    "real wordDays untouched");
  assert.equal(real.resume.sub.letters.length, 2, "real letters untouched");
  assert.deepEqual(real.activityDates, ["2026-12-25"],
    "real activityDates untouched");
}
console.log("import-sub-caps regressions ok");

/* import-aggregate-budget: per-field/per-collection caps multiply —
   9000 wrong rows with 1900-char prompts are each under their caps and
   the file is under the 20MB import limit, yet sanitized state was
   ~18MB, far over the localStorage quota: import alerted 恢复好了,
   save() threw, and closing the app silently reverted to the old
   progress. Sanitized state must fit a total budget (halving the
   largest bulk collection, newest kept) while real progress and core
   fields (lessons/profile) survive untouched. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {},
    stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, phonemeOffset: null,
    hidePhonetic: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const big = Sync.parseBackup({ state: { ...defaults, started: true,
    lessonsProgress: { 1: { doneSteps: ["review", "vocab"] } },
    profile: { nickname: "小明", bio: "", avatar: "",
      visibility: "private", friendCode: "" },
    wrong: Array.from({ length: 9000 }, (_, i) =>
      ({ id: "w" + i, prompt: "p".repeat(1900), answer: "a" })) } },
    defaults);
  assert.ok(JSON.stringify(big).length <= 3800000,
    "sanitized state fits aggregate budget, got " +
      JSON.stringify(big).length);
  assert.ok(big.wrong.length > 0 && big.wrong.length < 9000,
    "bulk wrong rows trimmed, not wiped");
  assert.equal(big.wrong[big.wrong.length - 1].id, "w8999",
    "newest wrong rows kept");
  assert.deepEqual(big.lessonsProgress[1].doneSteps, ["review", "vocab"],
    "core lesson progress untouched by budget trim");
  assert.equal(big.profile.nickname, "小明", "profile untouched");
  const notes = {};
  for (let i = 0; i < 1000; i++)
    notes[i] = { hardWords: Array(10).fill("x".repeat(200)),
      pattern: "y".repeat(1000), cause: "z".repeat(2000) };
  const bigNotes = Sync.parseBackup({ state: { ...defaults,
    started: true, notes } }, defaults);
  assert.ok(JSON.stringify(bigNotes).length <= 3800000,
    "notes-only overflow also fits budget");
  assert.ok(bigNotes.notes[999], "newest notes kept");
  const real = Sync.parseBackup({ state: { ...defaults, started: true,
    wrong: [{ id: "w1", prompt: "hi?", answer: "hi" }],
    notes: { 1: { hardWords: ["hi"], pattern: "I am", cause: "x" } } } },
    defaults);
  assert.equal(real.wrong.length, 1, "real wrong row untouched");
  assert.equal(real.notes[1].pattern, "I am", "real note untouched");
}
console.log("import-aggregate-budget regressions ok");

// --- review no-sound skip covers listening-comprehension wrong items ---
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(!app.includes("/听/.test(q.prompt)"),
    "review audio skip not gated on 听 in prompt");
  const lessons = JSON.parse(fs.readFileSync(path.join(root,"content/lessons.json"),"utf8"));
  const noTing = lessons.lessons.flatMap(l=>l.listening.questions||[])
    .filter(q=>!/听/.test(q.prompt));
  assert.ok(noTing.length > 0, "listening prompts without 听 exist and need the skip");
}
console.log("review-audio-skip-prompt regressions ok");

// --- profile dangling ZWJ after half-flag / non-string junk ---
{
  assert.equal(Sync.normalizeProfile({ nickname: "e\u200D\u{1F1E8}" }).nickname, "e",
    "half-flag drop must not leave trailing ZWJ");
  assert.equal(Sync.normalizeProfile({ nickname: "a\u200D \u{1F1E8}" }).nickname, "a",
    "space+half-flag drop must not leave trailing ZWJ");
  assert.equal(Sync.normalizeProfile({ nickname: "\u{1F1E8}\u{1F1F3}" }).nickname,
    "\u{1F1E8}\u{1F1F3}", "whole flag kept");
  assert.equal(Sync.normalizeProfile({ nickname: {}, bio: ["x"] }).nickname, "",
    "non-string nickname junk dropped, not [object Object]");
  assert.equal(Sync.normalizeProfile({ nickname: {}, bio: ["x"] }).bio, "",
    "non-string bio junk dropped");
  const once = Sync.normalizeProfile({ nickname: "👩e\u200D\u{1F1E8}" });
  assert.deepEqual(Sync.normalizeProfile(once), once, "normalize idempotent");
}
console.log("profile-dangling-zwj regressions ok");

// --- pattern TTS must not read Chinese annotations ---
{
  assert.equal(L.patternSpeakText("Nice to meet you.（回应加 too）"),
    "Nice to meet you.", "Chinese parenthetical dropped from pattern speech");
  assert.equal(L.patternSpeakText(
    "【自查清单】For True/False/Not Given, I find evidence or confirm silence."),
    "For True. False. Not Given, I find evidence or confirm silence.",
    "checklist label dropped, slash alternatives become pauses");
  assert.equal(L.patternSpeakText("I am ... / You are ... / He-She is ..."),
    "I am. You are. He-She is", "ellipsis blanks and slashes not spoken");
  const lessons = JSON.parse(fs.readFileSync(
    path.join(root, "content/lessons.json"), "utf8"));
  for (const l of lessons.lessons) for (const p of l.patterns || []) {
    const t = L.patternSpeakText(p.pattern);
    assert.ok(t && !/[一-鿿【】（）]/.test(t),
      "pattern speech is English-only, day " + l.day + ": " + t);
  }
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("playBtns(L.patternSpeakText(p.pattern))"),
    "pattern play buttons use the cleaned speech text");
}
console.log("pattern-speak-text regressions ok");

// --- no-sound banner on every page with a play/test-sound button ---
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const bodyOf = name => {
    const start = app.indexOf("function " + name);
    assert.ok(start >= 0, name + " exists");
    const next = app.indexOf("\nfunction ", start + 10);
    return app.slice(start, next < 0 ? undefined : next);
  };
  for (const fn of ["renderMine", "renderResource", "renderSpotcheck",
      "moreDrawerHtml"]) {
    const body = bodyOf(fn);
    assert.ok(body.includes("test-sound") || body.includes('data-act="speak"') ||
      body.includes("widget-speak"), fn + " has a sound button");
    assert.ok(body.includes("soundBanner()"),
      fn + " shows the no-sound banner (试声音 must not fail silently)");
  }
  assert.ok(app.includes("render(); if (drawerOpen) refreshDrawer();"),
    "speak state change refreshes the open drawer banner");
}
console.log("no-sound-banner-pages regressions ok");

// --- SW cache-match failure must not kill network paths ---
{
  const vm = require("node:vm");
  const swSrc = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  function loadSwBrokenCache(fetchImpl, instantTimer) {
    const listeners = {};
    const cacheObj = { addAll: async () => {}, add: async () => {},
      put: async () => {} };
    const self = {
      location: { origin: "https://unsent-game.github.io" },
      addEventListener: (t, fn) => { listeners[t] = fn; },
      skipWaiting: () => {}, clients: { claim: async () => {} }
    };
    const ctx = vm.createContext({
      self, console, URL, Response, Promise, Error,
      setTimeout: instantTimer ? (fn) => { fn(); return 0; } : setTimeout,
      clearTimeout, fetch: fetchImpl,
      caches: {
        open: async () => cacheObj,
        keys: async () => [], delete: async () => true,
        match: async () => { throw new Error("cache denied"); }
      }
    });
    vm.runInContext(swSrc, ctx);
    return listeners;
  }
  const dispatch = (listeners, request) => {
    let out;
    listeners.fetch({ request, respondWith: p => { out = p; } });
    return out;
  };
  const lessonsUrl =
    "https://unsent-game.github.io/ielts-colearning/content/lessons.json";
  const req = url => ({ url, method: "GET", mode: "cors" });

  // Offline + cache lookup throws -> still the 503 retry-card response.
  let listeners = loadSwBrokenCache(async () => { throw new Error("offline"); });
  let res = await dispatch(listeners, req(lessonsUrl));
  assert.equal(res.status, 503,
    "content offline + broken cache still yields 503, not a rejection");

  // Host 5xx + cache lookup throws -> the 5xx itself, not a rejection.
  listeners = loadSwBrokenCache(
    async () => new Response("err", { status: 500 }));
  res = await dispatch(listeners, req(lessonsUrl));
  assert.equal(res.status, 500,
    "content 5xx + broken cache returns the response");

  // Slow network + cache lookup throws -> wait for the network.
  listeners = loadSwBrokenCache(
    () => new Promise(r => setTimeout(
      () => r(new Response('{"fresh":1}', { status: 200 })), 20)), true);
  res = await dispatch(listeners, req(lessonsUrl));
  assert.equal(await res.text(), '{"fresh":1}',
    "slow network + broken cache still serves the network response");

  // Versioned asset + cache lookup throws -> fetch from network.
  listeners = loadSwBrokenCache(
    async () => new Response("js", { status: 200 }));
  res = await dispatch(listeners, req(
    "https://unsent-game.github.io/ielts-colearning/assets/app.js?v=9.9.9"));
  assert.equal(res.status, 200,
    "versioned asset + broken cache falls through to network");
  assert.equal(await res.text(), "js");
}
console.log("sw-cache-match-failure regressions ok");

/* cross-day-render-marker: any render after Shanghai midnight (tap,
   speech finishing, countdown) used to stamp renderedOnDate with the
   new date, erasing the stale marker before the minute tick/foreground
   refresh ran — cross-day review insertion and the yesterday-bedtime
   stop then never happened. The first render of a new day must route
   through refreshIfNewDay, and bedtime started today must survive it. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const renderFn = app.slice(app.indexOf("function render() {"),
    app.indexOf("function render() {") + 1600);
  assert.ok(renderFn.includes("renderedOnDate !== L.todayStr()") &&
            renderFn.includes("refreshIfNewDay(); return;"),
    "first render of a new day delegates to the cross-day refresh");
  const refresh = app.slice(app.indexOf("function refreshIfNewDay"),
    app.indexOf("function refreshIfNewDay") + 700);
  assert.ok(refresh.includes("bedtimeState.startedOn !== L.todayStr()"),
    "only yesterday's bedtime list stops on the new day");
  assert.equal(app.split("bedtimeState.startedOn = L.todayStr();").length - 1, 2,
    "both bedtime start paths stamp the start date");
}
console.log("cross-day-render-marker regressions ok");

/* profile-invisible-format: format characters a paste/import can carry
   (invisible operators, Arabic letter mark, leading ZWNJ, Hangul
   fillers, braille blank, non-Latin combining marks) survived
   normalizeProfile, so a nickname of nothing else showed a blank
   fallback avatar and blank-looking name instead of 本机学习者.
   Attached marks and interior ZWNJ/ZWJ sequences stay. */
{
  assert.equal(Sync.normalizeProfile({ nickname: "\u2064" }).nickname, "");
  assert.equal(Sync.normalizeProfile({ nickname: "\u061C小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u200C小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u3164小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u2800小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u05B0小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u180E小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "می\u200Cخواهم" }).nickname,
    "می\u200Cخواهم", "interior ZWNJ kept");
  assert.equal(Sync.normalizeProfile({ nickname: "e\u0301" }).nickname, "e\u0301",
    "attached combining mark kept");
}
console.log("profile-invisible-format regressions ok");

/* profile-invisible-format-supplementary: the BMP format characters
   above were covered, but default-ignorable supplementary format
   controls (language tag U+E0001, shorthand/musical/Egyptian format
   controls) and the U+FFF0–FFF8 specials survived normalizeProfile,
   so a nickname of nothing else still showed a blank fallback avatar
   and blank-looking name instead of 本机学习者. Attached tag
   sequences (subdivision flags) stay. */
{
  assert.equal(Sync.normalizeProfile({ nickname: "\u{E0001}" }).nickname, "");
  assert.equal(Sync.normalizeProfile({ nickname: "\u{E0001}小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u{1BCA0}小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u{1D173}小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "\u{13430}小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "￰小明" }).nickname, "小明");
  assert.equal(Sync.normalizeProfile({ nickname: "小 ￰明" }).nickname, "小 明");
  const flag = "🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
  assert.equal(Sync.normalizeProfile({ nickname: flag + "家" }).nickname,
    flag + "家", "attached subdivision-flag tags kept");
}
console.log("profile-invisible-format-supplementary regressions ok");

/* import-cap-surrogate: length caps slice by UTF-16 units, so an emoji
   straddling a cap (long note pattern, carried term, category name)
   was cut in half and the lone surrogate rendered as � after import
   or the next boot's sanitize. Caps must drop the orphaned half;
   an emoji fully inside the cap stays. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {}, reviewSchedule: {},
    wrong: [], weak: {}, stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {}, activityDates: [],
    carryVocab: [], carryVocabDays: [], resume: null, seeded: false, started: false,
    profile: Sync.defaultProfile(), _meta: { updatedAt: null } };
  const lone = s => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
  const restored = Sync.parseBackup({ state: { ...defaults,
    notes: { 1: { hardWords: [], pattern: "x".repeat(999) + "\u{1F600}" + "y".repeat(50),
      cause: "ok \u{1F600}" } },
    carryVocab: ["a".repeat(199) + "\u{1F600}"],
    stats: { quizAttempts: 1, quizCorrect: 1, gameAttempts: 0, gameCorrect: 0,
      byCategory: [{ category: "c".repeat(29) + "\u{1F600}", attempts: 1, correct: 1 }] },
  } }, defaults);
  assert.equal(restored.notes[1].pattern, "x".repeat(999),
    "emoji straddling the note cap is dropped whole, not halved");
  assert.equal(restored.notes[1].cause, "ok \u{1F600}", "emoji inside the cap stays");
  assert.equal(restored.carryVocab[0], "a".repeat(199));
  assert.equal(restored.stats.byCategory[0].category, "c".repeat(29));
  assert.ok(!lone(JSON.stringify(restored)), "no lone surrogate survives sanitize");
}
console.log("import-cap-surrogate regressions ok");

/* carry-same-spelling-new-sense: under a review backlog (>=10 due) the
   carry queue lags many lessons, so it can still hold an old sense of
   a spelling a later lesson reteaches with a new sense (left 左边
   day16 -> 离开了 day32, book 书 day13 -> 预订 day43). Planning and
   sanitize deduped by spelling alone, so the new sense was neither
   taught nor queued — silently lost, while that lesson's quiz could
   test it. Identity is term + source lesson everywhere. */
{
  const plan = L.planVocab(
    [{ term: "left", day: 32 }, { term: "went", day: 32 }],
    [{ term: "left", day: 16 }], 2);
  assert.deepEqual(plan.words,
    [{ term: "left", day: 16 }, { term: "left", day: 32 }],
    "both senses of one spelling are taught");
  assert.deepEqual(plan.carry, [{ term: "went", day: 32 }],
    "overflow stays queued with its source day");
  assert.deepEqual(L.planVocab(
    [{ term: "left", day: 32 }], [{ term: "left", day: 32 }], 5),
    { words: [{ term: "left", day: 32 }], carry: [] },
    "same term + same day still dedupes");
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const cleaned = Sync.sanitizeState({ ...defaults,
    carryVocab: ["left", "left", "left"],
    carryVocabDays: [16, 32, 32],
    resume: { day: 32, stepIdx: 2, sub: { words: ["left", "left", "went"],
      wordDays: [16, 32, 32], idx: 1 } } }, defaults);
  assert.deepEqual(cleaned.carryVocab, ["left", "left"],
    "carry keeps one spelling in two senses across sanitize");
  assert.deepEqual(cleaned.carryVocabDays, [16, 32]);
  assert.deepEqual(cleaned.resume.sub.words, ["left", "left", "went"],
    "breakpoint keeps one spelling in two senses across sanitize");
  assert.deepEqual(cleaned.resume.sub.wordDays, [16, 32, 32]);
  assert.equal(cleaned.resume.sub.idx, 1,
    "breakpoint idx still points at the second sense");
  /* Whole-course chain at heavy backlog: every lesson vocab entry
     (term + day) is eventually taught, none swallowed by a lagging
     carry queue holding an older sense of the same spelling. */
  let carry = [];
  const taughtKeys = new Set();
  for (const l of lessons.lessons) {
    const isLast = l.day === lessons.lessons.length;
    const count = isLast ? carry.length + l.vocab.length
      : L.vocabCountFor(l, 30);
    const p = L.planVocab(
      l.vocab.map(w => ({ term: w.term, day: l.day })), carry, count);
    for (const e of p.words) taughtKeys.add(e.term + "\0" + e.day);
    carry = p.carry;
  }
  assert.equal(carry.length, 0, "final lesson drains the carry queue");
  for (const l of lessons.lessons)
    for (const w of l.vocab)
      assert.ok(taughtKeys.has(w.term + "\0" + l.day),
        `day${l.day} ${w.term} taught even at backlog 30`);
}
console.log("carry-same-spelling-new-sense regressions ok");

/* avatar-magic-bytes: isValidAvatar checked base64 structure only, so
   an imported/cloud avatar like "data:image/png;base64,AAAA" (valid
   base64, not an image — or a JPEG payload mislabelled as png) passed
   and rendered as a broken <img> instead of the fallback initial, and
   hasProgress counted it as a real avatar. The decoded head must carry
   the declared format's magic bytes. */
{
  for (const bad of ["data:image/png;base64,AAAA",
                     "data:image/jpeg;base64,AAAA",
                     "data:image/gif;base64,AAAA",
                     "data:image/webp;base64,AAAA",
                     "data:image/png;base64,/9j/4AAQSkZJRg==",
                     "data:image/jpeg;base64,iVBORw0KGgo=",
                     "data:image/webp;base64,UklGRiQAAABXQVZF",
                     "data:image/gif;base64,R0lGODlj"])
    assert.equal(Sync.normalizeProfile({ avatar: bad }).avatar, "",
      "non-image / mislabelled avatar rejected: " + bad);
  for (const ok of ["data:image/jpeg;base64,/9j/4AAQSkZJRg==",
                    "data:image/png;base64,iVBORw0KGgo=",
                    "data:image/gif;base64,R0lGODlh",
                    "data:image/gif;base64,R0lGODdh",
                    "data:image/webp;base64,UklGRiQAAABXRUJQ"])
    assert.equal(Sync.normalizeProfile({ avatar: ok }).avatar, ok,
      "real-format avatar kept: " + ok);
  assert.equal(Sync.hasProgress(
    { profile: { avatar: "data:image/png;base64,AAAA" } }), false,
    "junk avatar alone is not progress");
}
console.log("avatar-magic-bytes regressions ok");

/* bedtime-import-stale-list: bedtime started from the 负一屏 widget,
   then a backup restored from the same drawer (or newer progress
   adopted from another window) replaced S while the loop kept
   speaking its pre-replacement item list — words the new progress
   has unlearned or due today, read aloud before their test. Both
   state replacements must stop bedtime/speech/recording first. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const imp = app.slice(app.indexOf("function applyImportedBackup"),
    app.indexOf("let importSeq"));
  assert.ok(imp.indexOf("stopBedtime(); stopSpeech(); stopRecording();") >= 0 &&
    imp.indexOf("stopBedtime(); stopSpeech(); stopRecording();") <
      imp.indexOf("S = restored;"),
    "import stops bedtime/speech/recording before replacing state");
  const adopt = app.slice(app.indexOf("function adoptExternalState"),
    app.indexOf("function touchActivity"));
  assert.ok(adopt.indexOf("stopBedtime(); stopSpeech(); stopRecording();") >= 0 &&
    adopt.indexOf("stopBedtime(); stopSpeech(); stopRecording();") <
      adopt.indexOf("S = incoming;"),
    "external-state adoption stops audio before replacing state");
  assert.ok(adopt.includes("if (drawerOpen) refreshDrawer();"),
    "adoption refreshes an open drawer (stale 停止播放 widget)");
}
console.log("bedtime-import-stale-list regressions ok");

/* backlog-final-vocab-breakpoint: under a heavy review backlog the
   carry queue lags so far that the last lesson teaches 1600+ queued
   words in one vocab step, split across days via the breakpoint.
   sanitizeSub clamped idx/retest.pos/vocabIndex at 999 while the word
   list itself kept all 1630 entries, so closing the app past word 999
   sent the learner back to word 999 on every reopen. Position caps
   now match the 10000 term-list cap. */
{
  let carry = [], finalWords = null;
  for (const l of lessons.lessons) {
    const isLast = l.day === lessons.lessons.length;
    const count = isLast ? carry.length + l.vocab.length
      : L.vocabCountFor(l, 30);
    const p = L.planVocab(
      l.vocab.map(w => ({ term: w.term, day: l.day })), carry, count);
    if (isLast) finalWords = p.words;
    carry = p.carry;
  }
  assert.ok(finalWords.length > 1000,
    "heavy-backlog final vocab list exceeds the old 999 cap");
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const cleaned = Sync.sanitizeState({ ...defaults,
    lessonsProgress: { 180: { doneSteps: ["review", "phoneme"],
      resume: { step: "vocab", vocabIndex: 1500 } } },
    resume: { day: 180, stepIdx: 2, sub: {
      words: finalWords.map(e => e.term),
      wordDays: finalWords.map(e => e.day),
      idx: 1500, quizFor: 1500,
      retest: { order: finalWords.map((_, i) => i), wrong: [],
        pos: 1200, optsFor: 1200 } } } }, defaults);
  assert.equal(cleaned.resume.sub.words.length, finalWords.length,
    "final vocab word list survives sanitize whole");
  assert.equal(cleaned.resume.sub.idx, 1500,
    "vocab idx past 999 survives reopen");
  assert.equal(cleaned.resume.sub.quizFor, 1500,
    "cached-options marker past 999 survives reopen");
  assert.equal(cleaned.resume.sub.retest.pos, 1200,
    "retest pos past 999 survives reopen");
  assert.equal(cleaned.resume.sub.retest.optsFor, 1200,
    "retest options marker past 999 survives reopen");
  assert.equal(cleaned.lessonsProgress[180].resume.vocabIndex, 1500,
    "lesson vocabIndex past 999 survives reopen");
}
console.log("backlog-final-vocab-breakpoint regressions ok");

/* import-utf16-backup: a backup re-saved by a Windows editor as
   "Unicode" is UTF-16LE/BE (BOM or not); file.text() decoded it as
   UTF-8 full of NULs and import reported a good backup as
   "不是备份". Import now reads bytes and decodeBackupText sniffs
   the encoding; parseBackup still validates the content. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const json = JSON.stringify({ exportedAt: "2026-12-28T00:00:00Z",
    state: { ...defaults, started: true,
      notes: { 1: { pattern: "笔记😀" } } } });
  const enc16 = (be, bom, text) => {
    const s = text || json;
    const b = bom ? (be ? [0xFE, 0xFF] : [0xFF, 0xFE]) : [];
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (be) b.push(c >> 8, c & 255); else b.push(c & 255, c >> 8);
    }
    return new Uint8Array(b);
  };
  const cases = [
    ["utf8", new TextEncoder().encode(json)],
    ["utf8-bom", new Uint8Array([0xEF, 0xBB, 0xBF,
      ...new TextEncoder().encode(json)])],
    ["utf16le-bom", enc16(false, true)],
    ["utf16le-nobom", enc16(false, false)],
    ["utf16be-bom", enc16(true, true)],
    ["utf16be-nobom", enc16(true, false)],
    ["arraybuffer", enc16(false, true).buffer],
    /* Leading blank line/spaces before the brace (JSON allows it)
       with no BOM used to defeat the brace-at-unit-0 sniff. */
    ["utf16le-nobom-leading-ws", enc16(false, false, " \r\n\t" + json),
      " \r\n\t" + json],
    ["utf16be-nobom-leading-ws", enc16(true, false, "\n\n" + json),
      "\n\n" + json],
    /* More leading blank lines than the old 16-unit sniff cap
       (20 CRLF = 40 units) must still sniff as UTF-16. */
    ["utf16le-nobom-many-blank-lines",
      enc16(false, false, "\r\n".repeat(20) + json),
      "\r\n".repeat(20) + json],
    ["utf16be-nobom-many-spaces",
      enc16(true, false, " ".repeat(64) + json),
      " ".repeat(64) + json]
  ];
  for (const [name, bytes, expected] of cases) {
    assert.equal(Sync.decodeBackupText(bytes), expected || json,
      name + " backup decodes to the original JSON");
    const restored = Sync.parseBackup(
      JSON.parse(Sync.decodeBackupText(bytes)), defaults);
    assert.ok(restored && restored.notes[1].pattern === "笔记😀",
      name + " backup restores with notes intact");
  }
  assert.equal(Sync.decodeBackupText(new Uint8Array(0)), "");
  assert.equal(Sync.decodeBackupText(null), "");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(app.includes("Sync.decodeBackupText(await file.arrayBuffer())") &&
    app.includes("readAsArrayBuffer"),
    "import reads backup bytes and decodes by sniffed encoding");
}
console.log("import-utf16-backup regressions ok");

/* import-gbk-backup: a backup re-saved by a Chinese Windows editor
   as "ANSI" is GBK. Lossy UTF-8 decoding kept the ASCII JSON shape,
   so import reported success while nickname/notes came back garbled
   with U+FFFD. decodeBackupText now tries strict UTF-8, then strict
   GB18030, then the old lossy UTF-8. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const json = '{"state":{"tier":"60","voice":"en-GB",' +
    '"lessonsProgress":{},"reviewSchedule":{},"wrong":[],"weak":{},' +
    '"started":true,"profile":{"nickname":"小武"},' +
    '"notes":{"1":{"pattern":"我今天学了打招呼"}}}}';
  const gbk = new Uint8Array([123,34,115,116,97,116,101,34,58,123,34,
    116,105,101,114,34,58,34,54,48,34,44,34,118,111,105,99,101,34,58,
    34,101,110,45,71,66,34,44,34,108,101,115,115,111,110,115,80,114,
    111,103,114,101,115,115,34,58,123,125,44,34,114,101,118,105,101,
    119,83,99,104,101,100,117,108,101,34,58,123,125,44,34,119,114,
    111,110,103,34,58,91,93,44,34,119,101,97,107,34,58,123,125,44,34,
    115,116,97,114,116,101,100,34,58,116,114,117,101,44,34,112,114,
    111,102,105,108,101,34,58,123,34,110,105,99,107,110,97,109,101,
    34,58,34,208,161,206,228,34,125,44,34,110,111,116,101,115,34,58,
    123,34,49,34,58,123,34,112,97,116,116,101,114,110,34,58,34,206,
    210,189,241,204,236,209,167,193,203,180,242,213,208,186,244,34,
    125,125,125,125]);
  assert.equal(Sync.decodeBackupText(gbk), json,
    "GBK (ANSI) backup decodes to the original JSON");
  const restored = Sync.parseBackup(
    JSON.parse(Sync.decodeBackupText(gbk)), defaults);
  assert.ok(restored && restored.profile.nickname === "小武" &&
    restored.notes[1].pattern === "我今天学了打招呼",
    "GBK backup restores nickname and notes intact, not garbled");
  /* A genuine UTF-8 backup that merely contains a literal U+FFFD
     must stay UTF-8 (strict decode succeeds), and a UTF-8 backup
     with a corrupted byte must not be reinterpreted as GBK. */
  const withFffd = json.replace("小武", "小�武");
  assert.equal(
    Sync.decodeBackupText(new TextEncoder().encode(withFffd)), withFffd,
    "UTF-8 backup containing a literal replacement char stays UTF-8");
  const corrupt = new Uint8Array(
    [0x7B, 0xFF, ...new TextEncoder().encode(json.slice(1))]);
  const corruptText = Sync.decodeBackupText(corrupt);
  assert.ok(corruptText.includes("小武") &&
    corruptText.includes("我今天学了打招呼"),
    "corrupted UTF-8 backup keeps its Chinese, not GBK mojibake");
}
console.log("import-gbk-backup regressions ok");

/* delete-local-session-purge: login UI deleted (boss 2026-12-24), so
   there is no logout entry; 删除本机数据 used to wipe progress and the
   saved email but leave the stale session (refresh token) in
   localStorage forever. It must purge the session, stored or
   memory-only, with no server call. */
{
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  store.set("ielts7-session-v1", JSON.stringify({
    access_token: "a", refresh_token: "r",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "u1", email: "a@b.c" } }));
  let fetches = 0;
  const acct = Account.createAccount(
    { SUPABASE_URL: "https://abcd1234.supabase.co", SUPABASE_ANON_KEY: "anon" },
    { storage, fetch: async () => { fetches++; throw new Error("offline"); } });
  assert.equal(acct.currentUser().id, "u1", "stale session present before purge");
  acct.clearLocalSession();
  assert.equal(acct.currentUser(), null, "purge clears current user");
  assert.equal(store.has("ielts7-session-v1"), false,
    "purge removes stored session token");
  assert.equal(fetches, 0, "purge makes no server call");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function deleteLocalNow"),
    app.indexOf("function syncNow"));
  assert.ok(seg.includes("account.clearLocalSession()") &&
    seg.includes('"ielts7-session-v1"'),
    "delete-local purges the stale session");
}
console.log("delete-local-session-purge regressions ok");

/* sw-navigate-fetch-init: older browsers throw synchronously when
   fetch() copies a navigate-mode request with a non-empty init
   ({cache:"no-cache"}). networkFirst created that fetch before its
   try block, so the throw rejected respondWith and the navigation
   landed on the browser error page instead of the cached shell.
   It must fall back to a plain fetch(request). */
{
  const vm = require("node:vm");
  const swSrc = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const listeners = {};
  const self = {
    location: { origin: "https://unsent-game.github.io" },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: () => {}, clients: { claim: async () => {} }
  };
  let plainFetches = 0;
  const ctx = vm.createContext({
    self, console, URL, Response, Promise, Error, setTimeout, clearTimeout,
    fetch: (request, init) => {
      if (init && request.mode === "navigate")
        throw new TypeError("Cannot construct a Request with a Request " +
          "whose mode is 'navigate' and a non-empty RequestInit");
      plainFetches++;
      return Promise.resolve(new Response("<html>fresh shell", { status: 200 }));
    },
    caches: {
      open: async () => ({ addAll: async () => {}, add: async () => {},
        put: async () => {} }),
      keys: async () => [], delete: async () => true,
      match: async k => k === "index.html"
        ? new Response("<html>cached shell", { status: 200 }) : undefined
    }
  });
  vm.runInContext(swSrc, ctx);
  let out;
  listeners.fetch({
    request: { url: "https://unsent-game.github.io/ielts-colearning/",
      method: "GET", mode: "navigate" },
    respondWith: p => { out = p; }
  });
  const res = await out;
  assert.equal(res.status, 200,
    "navigate fetch-init throw does not reject respondWith");
  assert.equal(await res.text(), "<html>fresh shell",
    "navigate falls back to plain fetch(request)");
  assert.equal(plainFetches, 1, "exactly one plain fallback fetch");
}
console.log("sw-navigate-fetch-init regressions ok");

/* feedback-speak-chinese-answer: wrong-book review answers are often
   Chinese meanings (729/1830 quiz answers have no Latin letters).
   The feedback speaker fed them to the English voice: silence/garble
   plus a false 没听到声音 banner, and the note told the learner to
   shadow-read a Chinese answer. The speaker must speak only the
   English part and disappear when there is none; speak() itself
   must not raise the no-sound banner for unspeakable text. */
{
  const vm = require("node:vm");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const start = app.indexOf("function feedbackSheet");
  const end = app.indexOf("\nfunction renderReview", start);
  assert.ok(start >= 0 && end > start, "feedbackSheet extractable");
  const ctx = vm.createContext({
    L, console,
    esc: s => String(s == null ? "" : s).replace(/[&<>"']/g,
      c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
        "'": "&#39;" }[c])),
    feedbackTitle: () => "正确答案是",
    givenMeaning: () => "",
    speakerIcon: () => "<svg></svg>"
  });
  vm.runInContext(app.slice(start, end), ctx);
  const sheet = (answer, ok) =>
    ctx.feedbackSheet({ ok: !!ok, answer, given: "" },
      "review-next", "下一项 →");
  const zh = sheet("你好");
  assert.ok(!zh.includes("fb-speak"),
    "Chinese-only answer hides the speaker");
  assert.ok(!zh.includes("点喇叭"),
    "Chinese-only answer note does not mention the speaker");
  assert.ok(zh.includes("你好"), "Chinese answer still shown");
  const mixed = sheet("sheep（羊）");
  assert.ok(mixed.includes('data-text="sheep"'),
    "mixed answer speaks only the English part");
  const salvaged = sheet("拜访了（visit 的过去式）");
  assert.ok(salvaged.includes('data-text="visit"'),
    "English word inside Chinese annotation is salvaged");
  const en = sheet("My name is...");
  assert.ok(en.includes('data-text="My name is"'),
    "English pattern answer still speakable, ellipsis dropped");
  const digit = sheet("7");
  assert.ok(digit.includes('data-text="7"'),
    "digit answer stays speakable");
  const speakSeg = app.slice(app.indexOf("function speak("),
    app.indexOf("function playBtns"));
  assert.ok(speakSeg.includes("if (!/[A-Za-z0-9]/.test(String(text || \"\")))"),
    "speak() guards unspeakable text before touching TTS/banner");
}
console.log("feedback-speak-chinese-answer regressions ok");

/* backup-date-label: the restore confirm shows the backup's export
   date so the user can tell which copy is newer. Non-string
   exportedAt coerced through Date (true -> 1970, epoch number ->
   2009) and far-future stamps showed as real dates; only a
   plausible ISO string our own export could have written may show. */
{
  const vm = require("node:vm");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function formatSyncTime"),
      app.indexOf("function greetingWord")) +
    app.slice(app.indexOf("function backupDateLabel"),
      app.indexOf("/* Applying a restored backup"));
  const ctx = vm.createContext({ console });
  vm.runInContext(seg, ctx);
  const label = at => ctx.backupDateLabel({ exportedAt: at });
  assert.equal(label(true), "", "boolean exportedAt shows no date");
  assert.equal(label(1234567890000), "", "epoch-number exportedAt shows no date");
  assert.equal(label("2999-01-01T00:00:00.000Z"), "",
    "far-future exportedAt shows no date");
  assert.equal(label("1970-01-01T00:00:00.000Z"), "",
    "pre-app exportedAt shows no date");
  assert.equal(label("garbage"), "", "unparseable exportedAt shows no date");
  assert.equal(label(null), "", "missing exportedAt shows no date");
  assert.equal(label("2026-12-29T02:00:00.000Z"), "2026-12-29 10:00",
    "real ISO export stamp still shows in Shanghai time");
}
console.log("backup-date-label regressions ok");

/* night-drawer-flip: the global night button rule painted the
   drawer word-flip button and the wrong-answers button.widget
   card #2C2721, and day-blue widget-tap/widget-big text dropped
   to ~3.4:1 on the dark card; the more-hint bubble lost its
   blue fill. Night overrides must stay in place. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  for (const sel of ['html[data-night="1"] body .widget-flip{background:transparent!important}',
                     'html[data-night="1"] body button.widget{background:rgba(52,45,38,.92)!important}',
                     'html[data-night="1"] .widget-tap,html[data-night="1"] .widget-big{color:#9CC3E8}',
                     'html[data-night="1"] body .more-hint-bubble{background:#2F6FAD!important;color:#fff!important}'])
    assert.ok(css.includes(sel), sel + " night drawer surface restored");
}
console.log("night-drawer-flip regressions ok");

/* system-dark-off: boss 2026-12-23 set white default + 夜晚护眼
   toggle as the only dark switch. The accumulated
   prefers-color-scheme:dark blocks still fired on a dark-mode
   iPhone with the toggle off: four tabs stayed white (pass156
   !important) while flow/profile/feedback cards went black and
   --muted/--ink flipped, a mixed unreadable theme. Every system
   -dark block must stay gated off; night rules are data-night
   only and untouched. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const all = css.match(/@media \(prefers-color-scheme:dark/g) || [];
  const gated = css.match(/prefers-color-scheme:dark\) and \(max-width:0px\)/g) || [];
  assert.ok(all.length > 100 && gated.length === all.length,
    "every system-dark block gated off (" + gated.length + "/" + all.length + ")");
  assert.ok(css.includes('html[data-night="1"] body{background:#211D19!important}'),
    "night eye-care still the dark switch");
  /* Native widgets (scrollbars, inputs) must follow the same switch:
     color-scheme:light dark let the OS flip them against the page. */
  assert.ok(!css.includes("color-scheme:light dark"),
    "native widgets not left to system dark");
  assert.ok(css.includes(":root{color-scheme:light;"),
    "default native scheme is light");
  assert.ok(css.includes('html[data-night="1"]{color-scheme:dark}'),
    "night toggle also flips native scheme");
  /* Night update banner: its background goes dark brown, but
     body #update-text{color:#000} (ID rule) beat the banner's
     inherited night colour, leaving black text on #2C2721
     (1.42:1) and a dim dismiss icon. Both need explicit
     night colours. */
  assert.ok(css.includes('html[data-night="1"] #update-text{color:#F0E7DA!important}'),
    "night update banner text is light on dark");
  assert.ok(css.includes('html[data-night="1"] body .update-banner #update-dismiss{color:#DCD2C2!important'),
    "night update banner dismiss icon is visible");
}
console.log("system-dark-off regressions ok");

/* Review list rows claim 今天先测: they must come from the capped
   buildReviewQueue (oldest first), not dueItems storage order. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function renderReviewList()"));
  const body = seg.slice(0, seg.indexOf("\nfunction ", 10));
  assert.ok(body.includes("L.buildReviewQueue(due).queue"),
    "review list shows the actual capped queue");
  assert.ok(!body.includes("due.slice(0, 15)"),
    "review list does not slice storage order");
}
console.log("review-list-queue regressions ok");

/* drawer-close-slide: setDrawer(0, true) set visibility:hidden in the
   same frame as the slide-out transform, so closing the 负一屏 drawer
   (tap outside / ✕ / swipe release) vanished instantly instead of
   sliding away. The visibility flip must be delayed by the slide. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function setDrawer("));
  const body = seg.slice(0, seg.indexOf("\nfunction ", 10));
  assert.ok(body.includes("visibility 0s linear .34s"),
    "drawer close delays visibility flip until slide-out ends");
  assert.ok(body.includes("const closing = animate && drawerP <= 0.001"),
    "only an animated close delays the flip (drag/init stay instant)");
}
console.log("drawer-close-slide regressions ok");

/* file-input-focus + input labels: hidden file inputs (import/avatar)
   took keyboard focus invisibly (1px, opacity 0, label not focusable),
   and several answer inputs had placeholder-only names. The label row
   must paint the focus ring, and every answer input needs aria-label. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  assert.ok(css.includes('label[for="import-input"]:has(+ .visually-hidden-input:focus-visible)'),
    "import label shows keyboard focus ring");
  assert.ok(css.includes('label[for="import-input-more"]:has(+ .visually-hidden-input:focus-visible)'),
    "drawer import label shows keyboard focus ring");
  assert.ok(css.includes('.profile-edit:has(> #avatar-input:focus-visible)'),
    "avatar label shows keyboard focus ring");
  for (const id of ["review-input", "pattern-input", "dict-input", "quiz-input"]) {
    const tags = app.match(new RegExp('<input[^>]*id="' + id + '"[^>]*>', "g")) || [];
    assert.ok(tags.length >= 1 && tags.every(t => t.includes("aria-label=")),
      id + " has an aria-label, not placeholder only");
  }
}
console.log("file-input-focus regressions ok");

/* delete-local-multitab: 删除本机数据 wrote a fresh state with a null
   updatedAt, which every other window read as older than its own
   progress — adoptExternalState refused the emptied copy and that
   window's next save resurrected the deleted records. The deletion
   must carry its own timestamp so other windows adopt the empty state. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function deleteLocalNow"),
    app.indexOf("function syncNow"));
  assert.ok(seg.includes("S = freshState();") &&
    seg.includes("S._meta = { updatedAt: new Date().toISOString() };") &&
    seg.indexOf("S._meta = { updatedAt:") < seg.indexOf("save(false);"),
    "delete-local stamps the emptied state before saving");
}
console.log("delete-local-multitab regressions ok");

/* profile-tag-flag: truncation splitting a subdivision flag
   (U+1F3F4 + tag letters + cancel tag) left the black flag plus
   invisible tag chars — a wrong flag in the nickname/bio. The
   incomplete sequence must drop whole; a complete flag stays. */
{
  const eng = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
  assert.equal(Sync.normalizeProfile({ nickname: "a".repeat(25) + eng }).nickname,
    "a".repeat(25), "cut subdivision flag drops whole, no fake black flag");
  assert.equal(Sync.normalizeProfile({ nickname: eng }).nickname, eng,
    "complete subdivision flag kept");
  assert.equal(Sync.normalizeProfile({ nickname: "ab\u{E0067}\u{E0062}" }).nickname,
    "ab", "bare trailing tag chars dropped");
  assert.equal(Sync.normalizeProfile({ nickname: "ab\u{1F3F4}" }).nickname,
    "ab\u{1F3F4}", "plain black flag kept");
  const once = Sync.normalizeProfile({ nickname: "e\u200D" + "a".repeat(23) + eng });
  assert.deepEqual(Sync.normalizeProfile(once), once, "normalize idempotent");
}
console.log("profile-tag-flag regressions ok");

/* game-blank-weak: a weak word with no meaning (old gallery label /
   imported backup) is never due in review, but gamePool added it —
   recall/spell rounds showed only 「」, and it overwrote a learned
   word's real meaning in the pool. It must be skipped. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function gamePool()"),
    app.indexOf("function renderGame()"));
  assert.ok(seg.includes('String(w.meaning || "").trim()'),
    "game pool skips blank-meaning weak words");
  assert.ok(seg.includes("phonetic: w.phonetic || (pool.get(t) || {}).phonetic"),
    "weak entry without phonetic keeps the lesson phonetic");
}
console.log("game-blank-weak regressions ok");

/* recording-pending-bedtime-crosstalk: two gaps in the 1.3.61 fix.
   (1) speak() only stopped a live recording — a recording still
   waiting on the mic permission prompt started mid-sentence once
   granted, capturing the TTS into the clip. (2) toggleRecord only
   cancelled the current utterance — bedtime looping from the 负一屏
   widget over the card kept its between-items timer and spoke the
   next item into the clip. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const speakFn = app.slice(app.indexOf("function speak(text, slow, onDone)"),
    app.indexOf("function playBtns"));
  assert.ok(speakFn.includes("if (isRecording() || recStarting) stopRecording();"),
    "speak cancels a permission-pending recording too");
  const recFn = app.slice(app.indexOf("async function toggleRecord"),
    app.indexOf("/* ---------- lesson / queue"));
  assert.ok(recFn.includes("if (bedtimeState.playing) stopBedtime();"),
    "starting a recording stops the bedtime loop, timer included");
  assert.ok(recFn.indexOf("stopBedtime()") < recFn.indexOf("getUserMedia"),
    "bedtime stops before the mic opens");
}
console.log("recording-pending-bedtime-crosstalk regressions ok");

/* instant-end-no-sound: engines with no voice data can fire onend
   instantly without onstart; that used to count as success, clearing
   the 没声音 banner and hiding the audio-skip escapes. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const speakFn = app.slice(app.indexOf("function speak(text, slow, onDone)"),
    app.indexOf("function playBtns"));
  assert.ok(speakFn.includes("queuedAt = Date.now()"),
    "speak stamps when utterances are queued");
  assert.ok(speakFn.includes("Date.now() - queuedAt >= 250"),
    "instant onend without onstart is not success");
  assert.ok(!speakFn.includes("finish(true); };"),
    "onend no longer unconditionally reports success");
}
console.log("instant-end-no-sound regressions ok");

/* review-queue-remaining-cap: a review queue restored from an old
   backup/import can hold far more than the 15-item cap still ahead
   (sanitize keeps up to 10000 well-shaped items); renderReview must
   trim what is LEFT to the cap (deferred, never deleted) while a
   legit cross-day merged queue (total past cap, idx advanced) keeps
   its remaining cap intact. */
{
  const weak = {}, queue = [];
  for (let i = 0; i < 100; i++) {
    const t = "w" + i;
    weak[t] = { term: t, meaning: "m" + i, nextDate: "2026-12-01", stage: 0 };
    queue.push({ kind: "weak", id: "weak:" + t, data: { term: t, meaning: "m" + i } });
  }
  const cleaned = Sync.sanitizeState({ weak,
    resume: { day: 1, stepIdx: 0, sub: { queue, idx: 0, again: queue } } },
    { lessonsProgress: {}, reviewSchedule: {}, wrong: [], weak: {}, stats: {},
      quizDone: {}, notes: {}, activityDates: [], carryVocab: [],
      carryVocabDays: [], resume: null, profile: {}, _meta: {} });
  assert.equal(cleaned.resume.sub.queue.length, 100,
    "sanitize keeps a well-shaped oversized queue (render must cap it)");
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function renderReview()"),
    app.indexOf("function renderPhoneme()"));
  assert.ok(seg.includes("s.queue.length - s.idx > L.capForTier()"),
    "remaining-to-test is capped, not stored queue length");
  assert.ok(seg.includes("s.queue = s.queue.slice(0, s.idx + L.capForTier())"),
    "merged queue keeps idx + cap (done items not dropped)");
  assert.ok(seg.includes("s.deferred = (s.deferred || 0) + excess"),
    "trimmed tail counted as deferred, not deleted");
  assert.ok(seg.includes("s.again = s.again.slice(0, L.capForTier())"),
    "practice again list capped too");
}
console.log("review-queue-remaining-cap regressions ok");

/* ios-inset-overflow-fallbacks: inset shorthand needs iOS 14.5+ and
   overflow-x:clip needs iOS 16+. Without fallbacks older Safari drops
   the declaration: the 负一屏 overlay collapses to zero size (no dim,
   tap-outside-to-close dead, underlying page tappable), ring/glass
   layers collapse, and the page can stretch wider than the viewport.
   Every inset must be preceded by top/right/bottom/left in its rule,
   and overflow-x:hidden must precede clip (clip wins where supported,
   keeping position:sticky intact on modern Safari). */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const rules = css.match(/[^{}]+\{[^{}]*\}/g) || [];
  let insetRules = 0;
  for (const rule of rules) {
    const body = rule.slice(rule.indexOf("{") + 1, -1);
    const m = body.match(/(?<![-\w])inset\s*:\s*([^;}]+)/);
    if (!m) continue;
    insetRules++;
    const before = body.slice(0, m.index);
    for (const side of ["top:", "right:", "bottom:", "left:"])
      assert.ok(before.includes(side),
        "inset rule has " + side + " fallback: " + rule.slice(0, 80));
  }
  assert.ok(insetRules >= 14, "all inset rules covered, saw " + insetRules);
  assert.ok(css.includes(
    "overflow-x:hidden!important;overflow-x:clip!important"),
    "overflow-x hidden fallback before clip");
  assert.ok(css.includes(
    ".more-overlay{position:fixed;top:0;right:0;bottom:0;left:0;inset:0;"),
    "drawer overlay covers viewport on old Safari");
}
console.log("ios-inset-overflow-fallbacks regressions ok");

/* catalog-now-play-contrast: current-lesson day tile glyph was
   forced to the same blue as its solid fill (invisible play icon),
   and night home primary kept bright #0A84FF instead of the muted
   night blue. The override block must stay after those rules. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("catalog-now-play-contrast");
  assert.ok(fix > css.indexOf(".catalog-lesson.now .catalog-day{color:#007AFF!important"),
    "contrast fix comes after the blue-on-blue rule");
  assert.ok(css.includes(
    "body .pass156 .catalog-lesson.now .catalog-day{color:#fff!important}"),
    "current lesson play glyph is white on the blue tile");
  assert.ok(css.slice(fix).includes("background:#2F6FAD!important;color:#fff!important"),
    "night primary/badge use muted blue with white text");
}
console.log("catalog-now-play-contrast regressions ok");

/* www-bundle-sync: www/ is the Capacitor webDir for the native
   package. It lagged one release behind (1.3.526 vs 1.3.527), so the
   next APK/IPA built from it would ship the old shell missing the
   latest fix. Every shell/content/icon file in www must byte-match
   the deployed root copy. */
{
  const files = ["index.html", "manifest.json", "sw.js", "privacy.html",
    "terms.html", "assets/app.css", "assets/logic.js", "assets/sync.js",
    "assets/config.js", "assets/account.js", "assets/app.js",
    "content/lessons.json", "content/quiz.json", "content/version.json",
    "icons/apple-touch-icon.png", "icons/icon-192.png",
    "icons/icon-512.png", "icons/icon-maskable-512.png"];
  for (const f of files) {
    const a = fs.readFileSync(path.join(root, f));
    const b = fs.readFileSync(path.join(root, "www", f));
    assert.ok(a.equals(b), "www/" + f + " matches deployed " + f);
  }
}
console.log("www-bundle-sync regressions ok");

/* day1-listening-origins: dialogue speakers alternate Tom/Anna, so
   Anna says "I am from China" and Tom says "I am from England"
   ("Goodbye, Anna"). The stored answers were swapped, marking the
   correct reasoning wrong on the very first listening step. */
{
  const day1 = lessons.lessons.find(l => l.day === 1);
  const lines = day1.listening.lines.map(x => x.en);
  assert.ok(lines.includes("I am from China. And you?"),
    "Anna's origin line present");
  assert.ok(lines.includes("I am from England. Goodbye, Anna."),
    "Tom's origin line present");
  const byPrompt = Object.fromEntries(
    day1.listening.questions.map(q => [q.prompt, q]));
  assert.equal(byPrompt["Tom 来自哪里？"].answer, "England",
    "Tom is from England per dialogue");
  assert.equal(byPrompt["Anna 来自哪里？"].answer, "China",
    "Anna is from China per dialogue");
  assert.ok(byPrompt["Tom 来自哪里？"].hint.includes("England"),
    "Tom hint points at his own line");
  assert.ok(byPrompt["Anna 来自哪里？"].hint.includes("China"),
    "Anna hint points at her own line");
}
console.log("day1-listening-origins regressions ok");

/* import-confirm-race: confirm() blocks this window while another
   window can learn or delete local data; its storage event is still
   queued and S identity is unchanged, so applying the backup right
   after confirm overwrote that newer progress / resurrected the
   deleted copy. The stored copy is re-read before applying. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("function bindImportInput"),
    app.indexOf("function renderResource"));
  const confirmAt = seg.indexOf("确定要恢复吗");
  const recheckAt = seg.indexOf("storedRaw !== lastStateRaw");
  const applyAt = seg.indexOf("applyImportedBackup(restored)");
  assert.ok(confirmAt >= 0 && recheckAt > confirmAt && applyAt > recheckAt,
    "stored copy re-checked after confirm, before applying backup");
  assert.ok(seg.includes("localStorage.getItem(LS_KEY)"),
    "re-check reads the stored state copy");
  assert.ok(seg.includes("stale() || (storedReadable"),
    "account/state drift after confirm also aborts the import");
}
console.log("import-confirm-race regressions ok");

/* contrast-more-restore: later glass/secondary-grey !important
   layers defeated the early prefers-contrast rules, so iOS
   Increase Contrast changed nothing (secondary text stayed
   3.44:1, tab bar stayed translucent). The restore block must
   stay after the glass tab bar rule it beats. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("contrast-more-restore");
  assert.ok(fix > css.indexOf(".tabbar{background:rgba(255,255,255,.52)!important"),
    "contrast restore comes after the glass tab bar rule");
  const seg = css.slice(fix);
  assert.ok(seg.includes("@media (prefers-contrast:more)"),
    "restore is scoped to prefers-contrast");
  assert.ok(seg.includes(".tabbar{background:#fff!important"),
    "tab bar goes solid under more contrast");
  assert.ok(seg.includes("color:rgba(60,60,67,.85)!important"),
    "secondary text deepens under more contrast");
  assert.ok(seg.includes('html[data-night="1"] .tabbar{background:#2C2721!important'),
    "night tab bar stays dark solid under more contrast");
}
console.log("contrast-more-restore regressions ok");

/* speech-chunk-surrogate: the hard cut in speechChunks counts UTF-16
   units, so a long no-space term (e.g. an imported carry word) with
   an emoji at the 140-unit boundary was split between its surrogate
   halves; TTS got two lone surrogates and could error into a false
   no-sound banner. The pair must stay together, text intact. */
{
  const t = "a".repeat(139) + "\u{1F600}" + "b".repeat(50);
  const chunks = L.speechChunks(t);
  assert.equal(chunks.join(""), t, "hard cut loses no characters");
  assert.ok(chunks.every(c => c.length <= 140), "chunks stay within cap");
  assert.ok(!chunks.some(c => /[\uD800-\uDBFF]$/.test(c) ||
    /^[\uDC00-\uDFFF]/.test(c)), "no chunk ends/starts with a lone surrogate");
}
console.log("speech-chunk-surrogate regressions ok");

/* sw-versioned-asset-stale-fallback: navigation is network-first, so a
   phone can receive the NEW index.html (assets ?v=new) and then lose
   the network before those assets load. The versioned-asset branch
   was cache-first with no fallback: exact ?v=new missed, fetch
   rejected, and the app sat on the launch screen even though the
   previous version of the same file was already cached. On network
   failure / non-ok it must fall back to any cached copy of the same
   pathname (ignoreSearch); with nothing cached the error still
   surfaces instead of inventing a response. */
{
  const vm = require("node:vm");
  const swSrc = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const base = "https://unsent-game.github.io/ielts-colearning/";
  function loadSw(fetchImpl, store) {
    const listeners = {};
    const self = {
      location: { origin: "https://unsent-game.github.io" },
      addEventListener: (t, fn) => { listeners[t] = fn; },
      skipWaiting: () => {}, clients: { claim: async () => {} }
    };
    const ctx = vm.createContext({
      self, console, URL, Response, Promise, Error,
      setTimeout, clearTimeout, fetch: fetchImpl,
      caches: {
        open: async () => ({ addAll: async () => {}, add: async () => {},
          put: async () => {} }),
        keys: async () => [], delete: async () => true,
        match: async (req, opts) => {
          const u = typeof req === "string" ? req : req.url;
          if (store.has(u)) return store.get(u).clone();
          if (opts && opts.ignoreSearch) {
            for (const [k, v] of store)
              if (k.split("?")[0] === u.split("?")[0]) return v.clone();
          }
          return undefined;
        }
      }
    });
    vm.runInContext(swSrc, ctx);
    return listeners;
  }
  const dispatch = (listeners, url) => {
    let out;
    listeners.fetch({ request: { url, method: "GET", mode: "cors" },
      respondWith: p => { out = p; } });
    return out;
  };
  const oldApp = new Response("old-app", { status: 200 });
  const store = new Map([[base + "assets/app.js?v=1.3.532", oldApp]]);

  // Offline after new index: serve the cached previous app.js.
  let listeners = loadSw(async () => { throw new Error("offline"); }, store);
  let res = await dispatch(listeners, base + "assets/app.js?v=9.9.9");
  assert.equal(res.status, 200,
    "versioned asset offline falls back to cached previous version");
  assert.equal(await res.text(), "old-app");

  // Host 5xx for the new asset: same fallback, not the error page body.
  listeners = loadSw(
    async () => new Response("err", { status: 500 }), store);
  res = await dispatch(listeners, base + "assets/app.js?v=9.9.9");
  assert.equal(await res.text(), "old-app",
    "versioned asset 5xx falls back to cached previous version");

  // Nothing cached at all: the network error still surfaces.
  listeners = loadSw(async () => { throw new Error("offline"); }, new Map());
  await assert.rejects(
    dispatch(listeners, base + "assets/app.js?v=9.9.9"), /offline/,
    "versioned asset offline with no cache still rejects");
}
console.log("sw-versioned-asset-stale-fallback regressions ok");

/* far-future-next-date: review intervals top out at 30 days, so a
   nextDate years ahead (fast-clock device studied, then the clock was
   corrected; or a crafted import) can never be a real schedule — kept
   verbatim it silently dropped the item out of review for years.
   Sanitize clamps every nextDate to today+30; a legit +30 stays. */
{
  const defaults = { lessonsProgress: {}, reviewSchedule: {}, wrong: [],
    weak: {}, stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const today = L.todayStr(), cap = L.addDays(today, 30);
  const cleaned = Sync.sanitizeState({
    reviewSchedule: { a: { stage: 4, nextDate: "9999-12-31", retired: false },
                      b: { stage: 4, nextDate: cap, retired: false },
                      c: { stage: 4, nextDate: L.addDays(today, 31), retired: false } },
    weak: { hello: { term: "hello", meaning: "你好", status: "active",
                     stage: 0, nextDate: "9999-12-31" } },
    wrong: [{ id: "w1", prompt: "p", answer: "a", status: "active",
              stage: 0, nextDate: "9999-12-31" }] }, defaults);
  assert.equal(cleaned.reviewSchedule.a.nextDate, cap,
    "far-future ledger nextDate clamped to today+30");
  assert.equal(cleaned.reviewSchedule.b.nextDate, cap,
    "legit today+30 nextDate kept");
  assert.equal(cleaned.reviewSchedule.c.nextDate, cap,
    "today+31 nextDate clamped to today+30");
  assert.equal(cleaned.weak.hello.nextDate, cap,
    "far-future weak nextDate clamped");
  assert.equal(cleaned.wrong[0].nextDate, cap,
    "far-future wrong nextDate clamped");
}
console.log("far-future-next-date regressions ok");

/* reduced-transparency-night: the reduced-transparency rule for
   the tab bar (.tabbar, white !important) loses on specificity to
   the night rule (html[data-night="1"] .tabbar, rgba .55
   !important), so night + Reduce Transparency kept a translucent
   bar over scrolling text; the lens glass gradient and the night
   drawer gradient likewise had no solid fallback. The restore
   block must come last and win in both modes. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("reduced-transparency-night");
  assert.ok(fix > css.indexOf("contrast-more-restore"),
    "reduced-transparency restore is the last accessibility layer");
  const seg = css.slice(fix);
  assert.ok(seg.includes("@media (prefers-reduced-transparency:reduce)"),
    "restore is scoped to prefers-reduced-transparency");
  assert.ok(seg.includes('html[data-night="1"] .tabbar{background:#2C2721!important'),
    "night tab bar goes solid under reduced transparency");
  assert.ok(seg.includes(".tab-lens{background:rgba(0,122,255,.16)!important"),
    "tab lens loses its glass gradient under reduced transparency");
  assert.ok(seg.includes('html[data-night="1"] .more-drawer{background:#211D19!important'),
    "night drawer goes solid under reduced transparency");
}
console.log("reduced-transparency-night regressions ok");

/* import-utf32-backup: a backup re-saved as UTF-32 (LE/BE, BOM or
   not) was mis-sniffed — the UTF-32LE BOM starts with the UTF-16LE
   BOM and a no-BOM UTF-32LE brace reads as a UTF-16LE brace — so
   decode produced NULs and import rejected a good backup. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const json = JSON.stringify({ exportedAt: "2027-01-01T00:00:00Z",
    state: { ...defaults, started: true,
      notes: { 1: { pattern: "笔记😀" } } } });
  const enc32 = (be, bom, text) => {
    const s = text || json;
    const b = bom ? (be ? [0, 0, 0xFE, 0xFF] : [0xFF, 0xFE, 0, 0]) : [];
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (be) b.push((c >> 24) & 255, (c >> 16) & 255, (c >> 8) & 255, c & 255);
      else b.push(c & 255, (c >> 8) & 255, (c >> 16) & 255, (c >> 24) & 255);
    }
    return new Uint8Array(b);
  };
  const cases = [
    ["utf32le-bom", enc32(false, true)],
    ["utf32le-nobom", enc32(false, false)],
    ["utf32be-bom", enc32(true, true)],
    ["utf32be-nobom", enc32(true, false)],
    ["utf32le-nobom-leading-ws", enc32(false, false, " \r\n\t" + json),
      " \r\n\t" + json],
    ["utf32be-nobom-leading-ws", enc32(true, false, "\n\n" + json),
      "\n\n" + json]
  ];
  for (const [name, bytes, expected] of cases) {
    assert.equal(Sync.decodeBackupText(bytes), expected || json,
      name + " backup decodes to the original JSON");
    const restored = Sync.parseBackup(
      JSON.parse(Sync.decodeBackupText(bytes)), defaults);
    assert.ok(restored && restored.notes[1].pattern === "笔记😀",
      name + " backup restores with notes intact");
  }
}
console.log("import-utf32-backup regressions ok");

/* import-many-blank-lines: the no-BOM UTF-16/UTF-32 sniff capped its
   leading-whitespace walk at 4096 units, so a backup re-saved with
   more blank lines than that before the brace decoded as NULs and
   import rejected it as "not a backup" (4095 blank lines restored,
   4096 did not). Import's 20MB size limit bounds the scan, so the
   walk now runs to the first non-whitespace unit. */
{
  const defaults = { tier: "60", voice: "en-GB", lessonsProgress: {},
    reviewSchedule: {}, wrong: [], weak: {}, stats: {}, quizDone: {},
    notes: {}, activityDates: [], carryVocab: [], carryVocabDays: [],
    resume: null, seeded: false, started: false, profile: {},
    phonemeOffset: null, hidePhonetic: false };
  const json = JSON.stringify({ exportedAt: "2027-01-01T00:00:00Z",
    state: { ...defaults, started: true,
      notes: { 1: { pattern: "笔记😀" } } } });
  const blanks = "\n".repeat(5000);
  const enc16 = be => {
    const s = blanks + json, b = [];
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (be) b.push(c >> 8, c & 255); else b.push(c & 255, c >> 8);
    }
    return new Uint8Array(b);
  };
  const enc32 = be => {
    const s = blanks + json, b = [];
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (be) b.push((c >> 24) & 255, (c >> 16) & 255, (c >> 8) & 255, c & 255);
      else b.push(c & 255, (c >> 8) & 255, (c >> 16) & 255, (c >> 24) & 255);
    }
    return new Uint8Array(b);
  };
  for (const [name, bytes] of [["utf16le", enc16(false)],
      ["utf16be", enc16(true)], ["utf32le", enc32(false)],
      ["utf32be", enc32(true)]]) {
    assert.equal(Sync.decodeBackupText(bytes), blanks + json,
      name + " backup with 5000 leading blank lines decodes intact");
    const restored = Sync.parseBackup(
      JSON.parse(Sync.decodeBackupText(bytes)), defaults);
    assert.ok(restored && restored.notes[1].pattern === "笔记😀",
      name + " many-blank-lines backup restores with notes intact");
  }
}
console.log("import-many-blank-lines regressions ok");

/* sw-unversioned-query-fallback: manifest/icons are precached without
   a query string, but the unversioned branch matched the cache
   exactly, so manifest.json?x=1 (cache-bust / shared link) failed
   offline and on a host error despite the precached copy. The cache
   key now drops the query and the fallback ignores it, like the
   content branch; with nothing cached the error still surfaces. */
{
  const vm = require("node:vm");
  const swSrc = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const base = "https://unsent-game.github.io/ielts-colearning/";
  function loadSw(fetchImpl, store) {
    const listeners = {};
    const self = {
      location: { origin: "https://unsent-game.github.io" },
      addEventListener: (t, fn) => { listeners[t] = fn; },
      skipWaiting: () => {}, clients: { claim: async () => {} }
    };
    const ctx = vm.createContext({
      self, console, URL, Response, Promise, Error,
      setTimeout, clearTimeout, fetch: fetchImpl,
      caches: {
        open: async () => ({ addAll: async () => {}, add: async () => {},
          put: async () => {} }),
        keys: async () => [], delete: async () => true,
        match: async (req, opts) => {
          const u = typeof req === "string" ? req : req.url;
          if (store.has(u)) return store.get(u).clone();
          if (opts && opts.ignoreSearch) {
            for (const [k, v] of store)
              if (k.split("?")[0] === u.split("?")[0]) return v.clone();
          }
          return undefined;
        }
      }
    });
    vm.runInContext(swSrc, ctx);
    return listeners;
  }
  const dispatch = (listeners, url) => {
    let out;
    listeners.fetch({ request: { url, method: "GET", mode: "cors" },
      respondWith: p => { out = p; } });
    return out;
  };
  const store = new Map([
    [base + "manifest.json", new Response("manifest", { status: 200 })],
    [base + "icons/icon-192.png", new Response("icon", { status: 200 })]
  ]);

  let listeners = loadSw(async () => { throw new Error("offline"); }, store);
  let res = await dispatch(listeners, base + "manifest.json?x=1");
  assert.equal(res.status, 200,
    "manifest with query offline falls back to precached copy");
  assert.equal(await res.text(), "manifest");
  res = await dispatch(listeners, base + "icons/icon-192.png?x=1");
  assert.equal(await res.text(), "icon",
    "icon with query offline falls back to precached copy");

  listeners = loadSw(
    async () => new Response("err", { status: 404 }), store);
  res = await dispatch(listeners, base + "manifest.json?x=1");
  assert.equal(await res.text(), "manifest",
    "manifest with query on host error falls back to precached copy");

  listeners = loadSw(async () => { throw new Error("offline"); }, new Map());
  await assert.rejects(
    dispatch(listeners, base + "manifest.json?x=1"), /offline/,
    "manifest with query offline and no cache still rejects");
}
console.log("sw-unversioned-query-fallback regressions ok");

/* night-hero-secondary: hero meta/next-step label and ring
   "/total" + unit label kept light secondary grey on the night
   card (~1.2:1, invisible). Night override must exist and come
   after the light pass160 rules it beats. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("night-hero-secondary");
  assert.ok(fix > css.indexOf("body .pass156 .hero-meta{"),
    "night hero secondary fix after light hero-meta rule");
  const seg = css.slice(fix);
  for (const sel of [".hero-meta", ".hero-next",
                     ".ring-center b small", ".ring-center>small"]) {
    assert.ok(seg.includes('html[data-night="1"] body .pass156 ' + sel),
      "night colour for " + sel);
  }
  assert.ok(seg.includes("color:#CFC2AE!important"),
    "night secondary colour restored");
}
console.log("night-hero-secondary regressions ok");

/* night-secondary-important: pass156 light !important secondary
   greys beat the generic night rule, leaving home-row small,
   level-count, catalog-unit, queued lessons, health metric unit
   and week-day labels at ~1.2:1 on the night card. The night
   override must exist after the light rules it beats. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("night-secondary-important");
  assert.ok(fix > css.indexOf("body .pass156 .week-day small{"),
    "night secondary fix after light week-day rule");
  const seg = css.slice(fix);
  for (const sel of [".home-row-text small", ".level-count",
                     ".catalog-unit", ".catalog-lesson.queued .catalog-name",
                     ".health-summary .rec-metric b small",
                     ".week-day small", ".catalog-chev",
                     ".health-empty-icon .ui-icon"]) {
    assert.ok(seg.includes('html[data-night="1"] body .pass156 ' + sel),
      "night colour for " + sel);
  }
  assert.ok(seg.includes("color:#CFC2AE!important"),
    "night secondary colour restored");
}
console.log("night-secondary-important regressions ok");

/* auth-query-strip: old email-link credentials can land in the
   query (?code= / ?token_hash=), not only the hash. Boot must drop
   auth params (keeping ?v=) or they persist in the address bar and
   every history entry. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("auth-query-strip"),
                        app.indexOf("auth-query-strip") + 900);
  for (const k of ["code", "token_hash", "access_token", "refresh_token",
                   "error", "error_code", "error_description"]) {
    assert.ok(seg.includes('"' + k + '"'), "boot strips ?" + k + "=");
  }
  assert.ok(seg.includes("params.delete(k)"), "boot deletes auth params");
  assert.ok(!seg.includes('params.delete("v")'), "boot keeps ?v=");
  const p = new URLSearchParams("?v=1.3.542&code=secret&error=x");
  for (const k of ["code", "error"]) p.delete(k);
  assert.equal(p.toString(), "v=1.3.542", "only auth params stripped");
}
console.log("auth-query-strip regressions ok");

/* night-multitab: 夜晚护眼 is stored outside S, so state adoption
   never carried it. Toggling it in another window left this window
   in the old theme while the switch showed the new state; the
   storage event and visibility resume must both re-apply it. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("night-multitab"),
                        app.indexOf("night-multitab") + 500);
  assert.ok(seg.includes("e.key === LS_NIGHT") &&
            seg.includes("applyNight(); render();"),
    "storage event follows night toggle from another window");
  const vis = app.slice(app.indexOf("!== nightOn()") - 200,
                        app.indexOf("!== nightOn()") + 200);
  assert.ok(vis.includes("!== nightOn()") && vis.includes("applyNight(); render();"),
    "visibility resume re-applies night after missed storage event");
}
console.log("night-multitab regressions ok");

/* night-privacy-foot: the delete-data warning kept its light
   !important grey with no night override (~1.2:1, invisible in
   night eye-care), and several secondary labels were missing from
   the prefers-contrast restore list. The fix block must stay last
   so it beats the light !important layers. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("night-privacy-foot");
  assert.ok(fix > css.indexOf("night-secondary-important"),
    "privacy-foot fix after earlier night secondary layer");
  const seg = css.slice(fix);
  assert.ok(seg.includes('html[data-night="1"] body .privacy-foot'),
    "night colour for delete-data warning");
  assert.ok(seg.includes("@media (prefers-contrast:more)"),
    "contrast leftovers scoped to prefers-contrast");
  for (const sel of [".home-row-text small", ".level-count",
                     ".catalog-state", ".rec-note", ".week-day small"]) {
    assert.ok(seg.includes("body .pass156 " + sel),
      "more-contrast colour for " + sel);
  }
  assert.ok(seg.includes("color:rgba(60,60,67,.85)!important"),
    "secondary text deepens under more contrast");
  assert.ok(seg.includes("color:#CFC2AE!important"),
    "night secondary colour restored");
}
console.log("night-privacy-foot regressions ok");

/* profile-supplementary-mark: MARK_RE was only tested against single
   BMP chars, so supplementary combining marks (U+101FD etc.) survived
   at the start of a nickname/bio and the fallback avatar initial was
   blank; same for Arabic prepended format marks (U+0600-U+0605,
   U+0890/U+0891/U+08E2), U+2065 and the extended Egyptian format
   controls U+13439-U+1343F. Attached marks still stay. */
{
  assert.equal(Sync.normalizeProfile({ nickname: "\u{101FD}小明" }).nickname,
    "小明", "supplementary mark at start dropped");
  assert.equal(Sync.normalizeProfile({ nickname: "\u{101FD}" }).nickname,
    "", "supplementary-mark-only nickname falls back");
  assert.equal(Sync.normalizeProfile({ nickname: "a \u{102E0}b" }).nickname,
    "a b", "supplementary mark after space dropped");
  assert.equal(Sync.normalizeProfile({ nickname: "a\u{101FD}" }).nickname,
    "a\u{101FD}", "attached supplementary mark kept");
  assert.equal(Sync.normalizeProfile({ nickname: "\u0600小明" }).nickname,
    "小明", "arabic prepended format mark at start dropped");
  assert.equal(Sync.normalizeProfile({ nickname: "\u0890\u08E2" }).nickname,
    "", "format-mark-only nickname falls back");
  assert.equal(Sync.normalizeProfile({ nickname: "\u2065小明" }).nickname,
    "小明", "U+2065 dropped");
  assert.equal(Sync.normalizeProfile({ nickname: "\u{13439}小明" }).nickname,
    "小明", "extended egyptian format control at start dropped");
  assert.equal(Sync.normalizeProfile({ bio: "\u{1D165}hi" }).bio,
    "hi", "supplementary mark at bio start dropped");
}
console.log("profile-supplementary-mark regressions ok");

/* speak-queue-throw: speechSynthesis.speak() throwing mid-queue left
   the delayed queueAll uncaught (onDone waited for the 10s+ cap,
   bedtime stalled) and the immediate path reported failure in catch
   while already-queued chunks later called onDone a second time.
   queueAll must route throws through finish(false) exactly once,
   catch must invalidate the seq + cancel before reporting, and
   finish must cancel a hung queue before onDone. */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const seg = app.slice(app.indexOf("const finish = ok"),
                        app.indexOf("function playBtns"));
  assert.ok(seg.includes("try { utterances.forEach(u => speechSynthesis.speak(u)); }"),
    "queueAll guards speak() throws");
  assert.ok(seg.includes("catch (err) { finish(false); }"),
    "queue throw finishes exactly once as failure");
  assert.ok(seg.indexOf("speechSynthesis.cancel()") <
            seg.indexOf("if (onDone) onDone(ok)"),
    "finish cancels hung queue before onDone");
  const catchSeg = seg.slice(seg.indexOf("} catch (e)"));
  assert.ok(catchSeg.includes("speakSeq++;") &&
            catchSeg.indexOf("speakSeq++;") <
              catchSeg.indexOf("if (onDone) onDone(false)"),
    "catch invalidates seq before reporting failure once");
  assert.ok(catchSeg.includes("speechSynthesis.cancel()"),
    "catch cancels already-queued chunks");
}
console.log("speak-queue-throw regressions ok");

/* profile-line-separator: U+2028/U+2029 interior in an imported
   nickname/bio survived cleanText (trim only strips edges) and forced
   a line break in the single-line profile, unlike raw newlines which
   already become a space. They must become a space too, and a mark
   after one is baseless again. */
{
  assert.equal(Sync.normalizeProfile({ nickname: "小\u2028明" }).nickname,
    "小 明", "interior line separator becomes space");
  assert.equal(Sync.normalizeProfile({ nickname: "小\u2029明" }).nickname,
    "小 明", "interior paragraph separator becomes space");
  assert.equal(Sync.normalizeProfile({ bio: "hi\u2028there" }).bio,
    "hi there", "bio line separator becomes space");
  assert.equal(Sync.normalizeProfile({ nickname: "小\u2028\u0301明" }).nickname,
    "小 明", "combining mark after line separator dropped");
  assert.equal(Sync.normalizeProfile({ nickname: "\u2028\u2029" }).nickname,
    "", "separator-only nickname falls back");
}
console.log("profile-line-separator regressions ok");

/* recording-clip-playback-crosstalk: re-recording the same card left
   the previous clip's native player visible/playable, so pressing
   play fed the old clip into the new recording. recordUi must hide
   it while recording, and toggleRecord must pause+hide the live
   player at start (no render happens then; it could also have been
   started during the permission prompt). */
{
  const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
  const ui = app.slice(app.indexOf("function recordUi"),
                       app.indexOf("function stopRecording"));
  assert.ok(ui.includes("recUrlKey === key && !isRecording()"),
    "recordUi hides previous clip while recording");
  const tog = app.slice(app.indexOf("async function toggleRecord"),
                        app.indexOf("/* ---------- lesson / queue"));
  const startAt = tog.indexOf("rec.start()");
  const hideAt = tog.indexOf("livePlay.hidden = true");
  assert.ok(startAt >= 0 && hideAt > startAt,
    "toggleRecord hides live player after rec.start()");
  assert.ok(tog.includes("livePlay.pause()"),
    "toggleRecord pauses live player at record start");
}
console.log("recording-clip-playback-crosstalk regressions ok");

/* review-queue-id-cap: queue/again/current ids were capped (or not)
   differently from the records they point at — wrong ids cap at 200
   in the wrong book but queued uncapped, weak ids are "weak:" + a
   200-cap term (205) but current capped at 200, truncating the term
   so grading looked up a weak record that does not exist. Numeric
   queue ids also never strictly matched string wrong ids. Caps are
   now kind-aware and dedupe runs after capping. */
{
  const defaults = { lessonsProgress: {}, reviewSchedule: {}, wrong: [],
    weak: {}, stats: { quizAttempts: 0, quizCorrect: 0, gameAttempts: 0,
      gameCorrect: 0, byCategory: [] }, quizDone: {}, notes: {},
    activityDates: [], carryVocab: [], carryVocabDays: [], resume: null,
    seeded: false, started: false, profile: Sync.defaultProfile(),
    _meta: { updatedAt: null } };
  const longWrong = "w-" + "x".repeat(300);
  const longTerm = "a".repeat(198);
  const cleaned = Sync.sanitizeState({
    wrong: [{ id: longWrong, prompt: "p", answer: "a" },
            { id: "123", prompt: "p2", answer: "b" }],
    weak: { [longTerm]: { term: longTerm, meaning: "x" } },
    resume: { day: 2, stepIdx: 0, sub: {
      queue: [
        { kind: "wrong", id: longWrong, data: { prompt: "p", answer: "a" } },
        { kind: "wrong", id: longWrong + "y", data: { prompt: "p", answer: "a" } },
        { kind: "wrong", id: 123, data: { prompt: "p2", answer: "b" } },
        { kind: "weak", id: "weak:" + longTerm,
          data: { term: longTerm, meaning: "x" } },
        { kind: "ledger", id: "ledger:" + "9".repeat(100),
          data: { id: 1e308 } } ],
      again: [{ kind: "wrong", id: longWrong, data: {} }],
      current: { kind: "weak", id: "weak:" + longTerm,
        answer: longTerm, prompt: "p" } } } }, defaults);
  const q = cleaned.resume.sub.queue;
  assert.equal(q[0].id, cleaned.wrong[0].id,
    "queued wrong id caps like the wrong-book id it points at");
  assert.equal(q.length, 4,
    "ids differing only past the cap dedupe to one queued item");
  assert.equal(q[1].id, "123", "numeric queue id stringified to match");
  assert.equal(q[2].id, "weak:" + longTerm,
    "weak queue id keeps the full 205-char id");
  assert.ok(q[3].id.length <= 64, "ledger queue id capped");
  assert.equal(q[3].data.id, 999999, "ledger data id capped");
  assert.equal(cleaned.resume.sub.again[0].id, cleaned.wrong[0].id,
    "again id caps like the wrong-book id");
  assert.equal(cleaned.resume.sub.current.id, "weak:" + longTerm,
    "current weak id not truncated at 200");
}
console.log("review-queue-id-cap regressions ok");

/* profile-unicode-space-base: only the ASCII space reset hasBase in
   cleanText, so a combining mark / skin-tone / filler after a Unicode
   space (NBSP, en space, ideographic space) counted as attached and
   survived; trim() then removed the edge space and exposed the
   invisible char at the nickname's start (blank avatar initial, and
   an all-invisible nickname stayed non-empty). A trailing Unicode
   space likewise shielded a dangling ZWJ / half-flag from cleanup.
   Unicode spaces themselves stay as typed. */
{
  const norm = s => Sync.normalizeProfile({ nickname: s }).nickname;
  assert.equal(norm("\u202E\u00A0\u0301小明"), "小明",
    "mark after NBSP is baseless");
  assert.equal(norm("\u202E\u00A0\u0301"), "",
    "all-invisible nickname normalizes to empty");
  assert.equal(norm("\u200B\u2000\u{1F3FB}小明"), "小明",
    "skin-tone after en space is baseless");
  assert.equal(norm("\u{E0001}\u3000\u{1D173}小明"), "小明",
    "musical format after ideographic space is baseless");
  assert.equal(norm("小\u3000\u0301明"), "小\u3000明",
    "interior mark after ideographic space dropped, space kept");
  assert.equal(norm("小　明"), "小　明",
    "typed ideographic space kept");
  assert.equal(norm("小明\u200D\u3000\u200B"), "小明",
    "trailing ideographic space does not shield dangling ZWJ");
  assert.equal(norm("小\u{1F1E6}\u3000\u200B"), "小",
    "trailing ideographic space does not shield half-flag");
  assert.equal(norm("🇨🇳小明"), "🇨🇳小明", "real flag untouched");
}
console.log("profile-unicode-space-base regressions ok");

/* contrast-more-leftovers-2: queued lesson names and other
   secondary labels were missing from the prefers-contrast restore
   lists, staying at rgba(60,60,67,.6) (3.44:1) under iOS Increase
   Contrast. The fix block must stay last and re-assert the night
   secondary so the light rule cannot leak into night eye-care. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("contrast-more-leftovers-2");
  assert.ok(fix > css.indexOf("night-privacy-foot"),
    "contrast leftovers-2 fix after earlier contrast layer");
  const seg = css.slice(fix);
  assert.ok(seg.includes("@media (prefers-contrast:more)"),
    "leftovers-2 scoped to prefers-contrast");
  for (const sel of [".catalog-lesson.queued .catalog-name",
                     ".hero-metrics span", ".health-week-top span",
                     ".voice-chev", ".library-main small",
                     ".courses-footnote", ".rec-subhead",
                     ".mine-status", ".home-quiet-head"]) {
    assert.ok(seg.includes("body .pass156 " + sel),
      "more-contrast colour for " + sel);
    assert.ok(seg.includes('html[data-night="1"] body .pass156 ' + sel),
      "night colour re-asserted for " + sel);
  }
  assert.ok(seg.includes("color:rgba(60,60,67,.85)!important"),
    "secondary text deepens under more contrast");
  assert.ok(seg.includes("color:#CFC2AE!important"),
    "night secondary colour restored");
}
console.log("contrast-more-leftovers-2 regressions ok");

/* contrast-more-leftovers-3: tab icons, mine chevron and a few
   secondary labels missed the prefers-contrast restore lists.
   The fix block must stay last and re-assert night colours. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const fix = css.indexOf("contrast-more-leftovers-3");
  assert.ok(fix > css.indexOf("contrast-more-leftovers-2"),
    "contrast leftovers-3 fix after leftovers-2 layer");
  const seg = css.slice(fix);
  assert.ok(seg.includes("@media (prefers-contrast:more)"),
    "leftovers-3 scoped to prefers-contrast");
  for (const sel of [".tabbar button .tab-icon",
                     ".tabbar button.on .tab-icon",
                     "body .pass156 .mine-band-chev",
                     "body .pass156 .home-footnote",
                     "body .privacy-v2 .sub-lede",
                     "body .legal-v2 .group-title"]) {
    assert.ok(seg.includes(sel), "more-contrast colour for " + sel);
  }
  assert.ok(seg.includes('html[data-night="1"] .tabbar button .tab-icon'),
    "night tab icon re-asserted");
  assert.ok(seg.includes('html[data-night="1"] body .pass156 .home-footnote'),
    "night home-footnote re-asserted");
  assert.ok(seg.includes("color:rgba(60,60,67,.85)!important"),
    "secondary text deepens under more contrast");
  assert.ok(seg.includes("color:#CFC2AE!important"),
    "night secondary colour restored");
}
console.log("contrast-more-leftovers-3 regressions ok");

/* sw-versioned-asset-slow-network: the stale fallback above only ran
   when fetch REJECTED. A hung connection (new index received, then
   the network stalls without failing) left the versioned-asset
   branch pending forever on the launch screen even though the
   previous shell was cached. It must race the same network timeout
   as networkFirst and serve the stale copy; with nothing cached a
   slow-but-alive network is still awaited in full. */
{
  const vm = require("node:vm");
  const swSrc = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const base = "https://unsent-game.github.io/ielts-colearning/";
  function loadSwSlow(fetchImpl, store, timers) {
    const listeners = {};
    const self = {
      location: { origin: "https://unsent-game.github.io" },
      addEventListener: (t, fn) => { listeners[t] = fn; },
      skipWaiting: () => {}, clients: { claim: async () => {} }
    };
    const ctx = vm.createContext({
      self, console, URL, Response, Promise, Error,
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; },
      clearTimeout: () => {}, fetch: fetchImpl,
      caches: {
        open: async () => ({ addAll: async () => {}, add: async () => {},
          put: async () => {} }),
        keys: async () => [], delete: async () => true,
        match: async (req, opts) => {
          const u = typeof req === "string" ? req : req.url;
          if (store.has(u)) return store.get(u).clone();
          if (opts && opts.ignoreSearch) {
            for (const [k, v] of store)
              if (k.split("?")[0] === u.split("?")[0]) return v.clone();
          }
          return undefined;
        }
      }
    });
    vm.runInContext(swSrc, ctx);
    return listeners;
  }
  const dispatchSlow = (listeners, url) => {
    let out;
    listeners.fetch({ request: { url, method: "GET", mode: "cors" },
      respondWith: p => { out = p; } });
    return out;
  };
  const tick = () => new Promise(r => setTimeout(r, 0));

  // Hung network + stale copy cached: timeout serves the stale shell.
  let timers = [];
  const store = new Map([[base + "assets/app.js?v=1.3.552",
    new Response("old-app", { status: 200 })]]);
  let listeners = loadSwSlow(() => new Promise(() => {}), store, timers);
  let pending = dispatchSlow(listeners, base + "assets/app.js?v=9.9.9");
  await tick(); await tick();
  assert.equal(timers.length, 1,
    "versioned asset fetch races a network timeout");
  assert.equal(timers[0].ms, 4000, "same 4s slow-network guard");
  timers[0].fn();
  let res = await pending;
  assert.equal(await res.text(), "old-app",
    "hung network falls back to cached previous version after timeout");

  // Hung-then-alive network, nothing cached: still awaited, not failed.
  timers = [];
  let resolveFetch;
  listeners = loadSwSlow(
    () => new Promise(r => { resolveFetch = r; }), new Map(), timers);
  pending = dispatchSlow(listeners, base + "assets/app.js?v=9.9.9");
  await tick(); await tick();
  timers[0].fn(); /* timeout fires with no stale copy to serve */
  await tick();
  resolveFetch(new Response("new-app", { status: 200 }));
  res = await pending;
  assert.equal(await res.text(), "new-app",
    "slow first load with no cache still gets the network response");
}
console.log("sw-versioned-asset-slow-network regressions ok");

/* ios-drawer-safe-area-left: the 负一屏 drawer is a fixed left layer, so
   body padding-left env(safe-area-inset-left) never reaches it. In iPhone
   landscape (manifest orientation is ignored by iOS) the notch/Dynamic
   Island side inset is ~47-59px and the drawer's flat 16px left padding
   put its heading/widgets under the island. Portrait inset is 0, so
   adding it changes nothing there. Manifest splash colours must match
   the app ground #F2F2F7 or launch flashes a different grey. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const m = css.match(/\.more-drawer-inner\{[^}]*\}/);
  assert.ok(m, "more-drawer-inner rule exists");
  assert.ok(m[0].includes("calc(16px + env(safe-area-inset-left))"),
    "drawer inner left padding includes safe-area-inset-left");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.equal(manifest.background_color, "#F2F2F7", "manifest background matches app ground");
  assert.equal(manifest.theme_color, "#F2F2F7", "manifest theme matches app ground");
}
console.log("ios-drawer-safe-area-left regressions ok");

/* placeholder-contrast: light mode had no explicit ::placeholder
   colour (only night did), so iOS Safari's tertiary-grey default
   (~1.7:1) and Firefox's 54% placeholder opacity made in-box
   instructions barely readable. */
{
  const css = fs.readFileSync(path.join(root, "assets/app.css"), "utf8");
  const m = css.match(/body input::placeholder,body textarea::placeholder\{[^}]*\}/);
  assert.ok(m, "light placeholder rule exists");
  assert.ok(m[0].includes("color:#6E6E73"), "placeholder uses secondary label grey");
  assert.ok(m[0].includes("opacity:1"), "placeholder not dimmed by Firefox default");
  assert.ok(css.includes('html[data-night="1"] body input::placeholder'),
    "night placeholder colour still re-asserted");
}
console.log("placeholder-contrast regressions ok");

/* pattern-sub-hint-example: substitution hints often tell the learner
   to change a skeleton word ("换主语和衣服：He is wearing a black
   jacket.") or answer the question ("回答：Yes, I am fine."), so
   copying the hint's own model sentence was marked wrong (120 hint
   examples across 156/527 patterns). Hint examples must pass;
   fragments and unrelated sentences must not. */
{
  const pat = (skeleton, substitutionHint) => ({ skeleton, substitutionHint });
  assert.ok(L.patternSubOk("He is wearing a black jacket.",
    pat(["she", "is", "wearing", "a"], "换主语和衣服：He is wearing a black jacket.")),
    "hint example changing the subject passes");
  assert.ok(L.patternSubOk("My head hurts",
    pat(["my", "tooth", "hurts"], "换部位：My head hurts. / My foot hurts.")),
    "hint alternative example passes");
  assert.ok(L.patternSubOk("My foot hurts.",
    pat(["my", "tooth", "hurts"], "换部位：My head hurts. / My foot hurts.")),
    "second hint alternative passes");
  assert.ok(L.patternSubOk("Yes, I am fine.",
    pat(["are", "you", "ok"], "回答可以说 Yes, I am fine. 或 No, I am sick.")),
    "hint answer example passes");
  assert.ok(L.patternSubOk("By bike.",
    pat(["how", "do", "you", "get", "to"], "回答：By bike. / On foot.")),
    "short punctuated hint answer passes");
  assert.ok(L.patternSubOk("She is wearing a blue shirt.",
    pat(["she", "is", "wearing", "a"], "换主语和衣服：He is wearing a black jacket.")),
    "ordinary skeleton completion still passes");
  assert.ok(!L.patternSubOk("I am",
    pat(["i", "am"], "用 I am 造一句新的，如 I am happy。")),
    "bare skeleton mention in hint is not an example");
  assert.ok(!L.patternSubOk("This is my",
    pat(["this", "is", "my"], "用 This is my ... 换一个家人词，如 This is my father。")),
    "ellipsis fragment in hint is not an example");
  assert.ok(!L.patternSubOk("I/you/we/they",
    pat(["she", "has", "already", "finished"], "she/he/it 用 has，I/you/we/they 用 have。")),
    "pronoun list in hint is not an example");
  assert.ok(!L.patternSubOk("He is wearing a black hat.",
    pat(["she", "is", "wearing", "a"], "换主语和衣服：He is wearing a black jacket.")),
    "non-example sentence without skeleton still fails");
  // Whole-library scan: every capitalised hint example the extractor
  // would accept must actually pass patternSubOk for its own pattern.
  const lessons = JSON.parse(fs.readFileSync(
    path.join(root, "content/lessons.json"), "utf8")).lessons;
  let hintPass = 0;
  for (const les of lessons) for (const p of les.patterns || []) {
    for (const raw of String(p.substitutionHint || "")
        .split(/[\u4e00-\u9fff，。；：、（）【】《》“”]+/)) {
      for (const part of raw.split(/\s+\/\s+/)) {
        const s = part.trim().replace(/^[^A-Za-z]+/, "").trim();
        if (!s || s.includes("...") || s.includes("…") ||
            s.includes("/") || !/^[A-Z]/.test(s)) continue;
        const words = s.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
        if (words.length < 2) continue;
        if (words.length === 2 && !/[.?!]$/.test(s)) continue;
        assert.ok(L.patternSubOk(s, p),
          `day${les.day} hint example passes: ${s}`);
        hintPass++;
      }
    }
  }
  assert.ok(hintPass >= 150, `hint examples scanned (${hintPass})`);
}
console.log("pattern-sub-hint-example regressions ok");
