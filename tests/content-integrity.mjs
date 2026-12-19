// content-integrity.mjs — 「说英语」180 课内容完整性检查
//
// 用法：node tests/content-integrity.mjs
// 读取 content/lessons.json 与 content/quiz.json（路径相对本脚本所在目录的上一级，
// 与运行时的 cwd 无关），断言目标规格：
//   - 180 课，day 1–180 连续、无重复；级别课数 A1(1–30)=30、A2(31–60)=30、
//     B1(61–100)=40、B2(101–140)=40、C1(141–180)=40
//     （有 level 字段时校验它与按 day 推导的级别一致；无字段时按 day 推导计数）
//   - 每课：title/goal 非空；vocab >= 10，每词 term + phonetic（含 /…/）+ meaning
//     + example + exampleZh 均非空；patterns >= 2；
//     listening.lines >= 4、questions >= 2 且每题 answer 在 options 内、dictation 非空；
//     reading.segments >= 4、questions >= 3 且每题 answer 在 options 内
//   - quiz：180 套（day 1–180 连续、无重复），每套 >= 10 题，题 id 全局唯一；
//     choice/listening/reading 的 answer 必须在 options 内；
//     fill/translate 的 answer 必须非空。
//     其余题型（如 dictation/chunk/pattern）按同一原则兜底：有 options 时
//     answer 必须在 options 内，无 options 时 answer 必须非空。
// 统计并打印：总词量（term 去重）、总题量、两文件体积。
// 任一断言失败：逐条列出具体课号/题号，最后 exit 1。内容未齐时如实报错
// （例如只有 4 课时会明确报出还缺多少课），不会假装通过。

import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LESSONS_PATH = join(ROOT, "content", "lessons.json");
const QUIZ_PATH = join(ROOT, "content", "quiz.json");

const TOTAL_DAYS = 180;
const LEVELS = [
  { name: "A1", from: 1, to: 30 },
  { name: "A2", from: 31, to: 60 },
  { name: "B1", from: 61, to: 100 },
  { name: "B2", from: 101, to: 140 },
  { name: "C1", from: 141, to: 180 },
];
const levelOfDay = (day) => LEVELS.find((l) => day >= l.from && day <= l.to)?.name ?? null;

const errors = [];
const fail = (msg) => errors.push(msg);
const isNonEmptyStr = (v) => typeof v === "string" && v.trim().length > 0;
const asArray = (v) => (Array.isArray(v) ? v : []);

// 把缺失的 day 列表压成区间描述，如 "5–180（共 176 个）"，避免刷屏又不丢信息。
function describeMissing(days) {
  if (days.length === 0) return "无";
  const ranges = [];
  let start = days[0], prev = days[0];
  for (const d of days.slice(1)) {
    if (d === prev + 1) { prev = d; continue; }
    ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
    start = prev = d;
  }
  ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
  return `${ranges.join(", ")}（共 ${days.length} 个）`;
}

function loadJson(path, label) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    fail(`${label} 读取失败：${path}（${e.message}）`);
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    fail(`${label} 不是合法 JSON：${path}（${e.message}）`);
    return null;
  }
}

// 检查一组选择题：每题 options 非空且 answer 在 options 内。
function checkChoiceQuestions(questions, where) {
  questions.forEach((q, i) => {
    const tag = `${where} 第 ${i + 1} 题`;
    const options = asArray(q?.options);
    if (options.length === 0) { fail(`${tag}：options 为空`); return; }
    if (!options.includes(q?.answer)) {
      fail(`${tag}：answer ${JSON.stringify(q?.answer)} 不在 options ${JSON.stringify(options)} 内`);
    }
    // quiz-synonym-distractor 1.3.3: duplicate options make two buttons
    // both "the" answer (or both wrong) — never fair.
    const normOpts = options.map((o) => String(o).trim().toLowerCase());
    if (new Set(normOpts).size !== normOpts.length) {
      fail(`${tag}：options 有重复 ${JSON.stringify(options)}`);
    }
  });
}

// ---------- lessons ----------
const lessonsDoc = loadJson(LESSONS_PATH, "lessons.json");
const lessons = asArray(lessonsDoc?.lessons ?? lessonsDoc);
if (lessonsDoc && !Array.isArray(lessonsDoc.lessons) && !Array.isArray(lessonsDoc)) {
  fail("lessons.json：顶层找不到 lessons 数组");
}

const lessonDays = lessons.map((l) => l?.day);
const dayCounts = new Map();
for (const d of lessonDays) dayCounts.set(d, (dayCounts.get(d) ?? 0) + 1);
for (const [d, n] of dayCounts) {
  if (!Number.isInteger(d) || d < 1 || d > TOTAL_DAYS) fail(`lessons：存在非法 day=${JSON.stringify(d)}（应在 1–${TOTAL_DAYS}）`);
  else if (n > 1) fail(`lessons：第 ${d} 课重复出现 ${n} 次`);
}
const missingLessonDays = [];
for (let d = 1; d <= TOTAL_DAYS; d++) if (!dayCounts.has(d)) missingLessonDays.push(d);
if (lessons.length !== TOTAL_DAYS || missingLessonDays.length > 0) {
  fail(`lessons：目标 ${TOTAL_DAYS} 课，现有 ${lessons.length} 课，还缺 ${missingLessonDays.length} 课，缺失 day：${describeMissing(missingLessonDays)}`);
}

// 各级别课数（按 day 推导；有 level 字段时另校验一致性）
const levelCounts = Object.fromEntries(LEVELS.map((l) => [l.name, 0]));
for (const l of lessons) {
  const derived = Number.isInteger(l?.day) ? levelOfDay(l.day) : null;
  if (derived) levelCounts[derived]++;
  if (l?.level != null && derived && l.level !== derived) {
    fail(`第 ${l.day} 课：level 字段为 ${JSON.stringify(l.level)}，与按 day 推导的 ${derived} 不一致`);
  }
}
for (const { name, from, to } of LEVELS) {
  const expected = to - from + 1;
  if (levelCounts[name] !== expected) {
    fail(`级别 ${name}（day ${from}–${to}）：目标 ${expected} 课，现有 ${levelCounts[name]} 课，还缺 ${expected - levelCounts[name]} 课`);
  }
}

// 每课内容
const allTerms = new Set();
let totalVocabEntries = 0;
for (const l of lessons) {
  const day = l?.day;
  const where = `第 ${day} 课`;
  if (!isNonEmptyStr(l?.title)) fail(`${where}：title 为空`);
  if (!isNonEmptyStr(l?.goal)) fail(`${where}：goal 为空`);

  const vocab = asArray(l?.vocab);
  if (vocab.length < 10) fail(`${where}：vocab 只有 ${vocab.length} 个词，要求 >= 10`);
  vocab.forEach((w, i) => {
    const tag = `${where} vocab[${i}]${isNonEmptyStr(w?.term) ? `「${w.term}」` : ""}`;
    if (!isNonEmptyStr(w?.term)) fail(`${tag}：term 为空`);
    else { allTerms.add(w.term.trim().toLowerCase()); totalVocabEntries++; }
    if (!isNonEmptyStr(w?.phonetic) || !/^\/.*\/$/.test(w.phonetic.trim())) {
      fail(`${tag}：phonetic ${JSON.stringify(w?.phonetic)} 不是 /…/ 形式`);
    }
    if (!isNonEmptyStr(w?.meaning)) fail(`${tag}：meaning 为空`);
    if (!isNonEmptyStr(w?.example)) fail(`${tag}：example 为空`);
    if (!isNonEmptyStr(w?.exampleZh)) fail(`${tag}：exampleZh 为空`);
  });

  const patterns = asArray(l?.patterns);
  if (patterns.length < 2) fail(`${where}：patterns 只有 ${patterns.length} 个，要求 >= 2`);

  const listening = l?.listening ?? {};
  const lines = asArray(listening.lines);
  if (lines.length < 4) fail(`${where}：listening.lines 只有 ${lines.length} 行，要求 >= 4`);
  const lq = asArray(listening.questions);
  if (lq.length < 2) fail(`${where}：listening.questions 只有 ${lq.length} 题，要求 >= 2`);
  checkChoiceQuestions(lq, `${where} listening.questions`);
  if (!isNonEmptyStr(listening.dictation)) fail(`${where}：listening.dictation 为空`);

  const reading = l?.reading ?? {};
  const segments = asArray(reading.segments);
  if (segments.length < 4) fail(`${where}：reading.segments 只有 ${segments.length} 段，要求 >= 4`);
  const rq = asArray(reading.questions);
  if (rq.length < 3) fail(`${where}：reading.questions 只有 ${rq.length} 题，要求 >= 3`);
  checkChoiceQuestions(rq, `${where} reading.questions`);
}

// ---------- quiz ----------
const quizDoc = loadJson(QUIZ_PATH, "quiz.json");
const sets = asArray(quizDoc?.sets ?? quizDoc);
if (quizDoc && !Array.isArray(quizDoc.sets) && !Array.isArray(quizDoc)) {
  fail("quiz.json：顶层找不到 sets 数组");
}

const setDayCounts = new Map();
for (const s of sets) setDayCounts.set(s?.day, (setDayCounts.get(s?.day) ?? 0) + 1);
for (const [d, n] of setDayCounts) {
  if (!Number.isInteger(d) || d < 1 || d > TOTAL_DAYS) fail(`quiz：存在非法 day=${JSON.stringify(d)}（应在 1–${TOTAL_DAYS}）`);
  else if (n > 1) fail(`quiz：第 ${d} 套重复出现 ${n} 次`);
}
const missingSetDays = [];
for (let d = 1; d <= TOTAL_DAYS; d++) if (!setDayCounts.has(d)) missingSetDays.push(d);
if (sets.length !== TOTAL_DAYS || missingSetDays.length > 0) {
  fail(`quiz：目标 ${TOTAL_DAYS} 套，现有 ${sets.length} 套，还缺 ${missingSetDays.length} 套，缺失 day：${describeMissing(missingSetDays)}`);
}

const CHOICE_TYPES = new Set(["choice", "listening", "reading"]);
const TEXT_TYPES = new Set(["fill", "translate"]);
const seenIds = new Map(); // id -> 首次出现位置
let totalQuestions = 0;
for (const s of sets) {
  const questions = asArray(s?.questions);
  if (questions.length < 10) fail(`quiz 第 ${s?.day} 套：只有 ${questions.length} 题，要求 >= 10`);
  for (const q of questions) {
    totalQuestions++;
    const tag = `quiz 第 ${s?.day} 套 题 id=${JSON.stringify(q?.id)}（type=${JSON.stringify(q?.type)}）`;
    if (q?.id == null) fail(`${tag}：id 缺失`);
    else if (seenIds.has(q.id)) fail(`${tag}：id 与 ${seenIds.get(q.id)} 重复，题 id 必须全局唯一`);
    else seenIds.set(q.id, `quiz 第 ${s?.day} 套`);

    const options = asArray(q?.options);
    if (CHOICE_TYPES.has(q?.type)) {
      if (options.length === 0) fail(`${tag}：options 为空`);
      else if (!options.includes(q?.answer)) {
        fail(`${tag}：answer ${JSON.stringify(q?.answer)} 不在 options ${JSON.stringify(options)} 内`);
      }
    } else if (TEXT_TYPES.has(q?.type)) {
      if (!isNonEmptyStr(q?.answer)) fail(`${tag}：answer 为空`);
    } else if (options.length > 0) {
      // 其他题型兜底：有选项就必须选得中
      if (!options.includes(q?.answer)) {
        fail(`${tag}：answer ${JSON.stringify(q?.answer)} 不在 options ${JSON.stringify(options)} 内`);
      }
    } else if (!isNonEmptyStr(q?.answer)) {
      fail(`${tag}：answer 为空`);
    }
  }
}

// quiz-synonym-distractor 1.3.3: a vocab meaning question must have
// exactly one defensible option. Day 145 asked 几乎不；刚……就 with both
// hardly and scarcely (identical gloss in the same lesson) as options;
// Day 110/147/153 had distractors sharing a gloss component with the
// prompt (influence=影响， in addition=此外， heading=标题）, so picking
// the other right answer was graded wrong and filed in the wrong book.
// A parenthetical qualifier in the prompt （一些（疑问/否定）=any,
// 必须（说话人强调）=must) is the taught distinction and stays fair,
// unless another option carries that exact qualified gloss too.
{
  const glossParts = (g) => String(g).split(/[；;、，,]/)
    .map((x) => x.trim().replace(/（[^）]*）/g, "").trim()).filter(Boolean);
  const termGlosses = new Map(); // term -> {full:Set, parts:Set}
  for (const l of lessons) for (const w of asArray(l?.vocab)) {
    if (!isNonEmptyStr(w?.term) || !isNonEmptyStr(w?.meaning)) continue;
    const t = w.term.trim().toLowerCase();
    if (!termGlosses.has(t)) termGlosses.set(t, { full: new Set(), parts: new Set() });
    const e = termGlosses.get(t);
    e.full.add(w.meaning.trim());
    glossParts(w.meaning).forEach((x) => e.parts.add(x));
  }
  for (const s of sets) for (const q of asArray(s?.questions)) {
    const options = asArray(q?.options);
    if (!options.length) continue;
    const m = String(q?.prompt ?? "").match(/[“「](.+?)[”」]用英语怎么说/)
      || String(q?.prompt ?? "").match(/哪个词的意思是[「“](.+?)[」”]/);
    if (!m) continue;
    const gloss = m[1].trim();
    const qualified = /[（(]/.test(gloss);
    const parts = glossParts(gloss);
    for (const o of options) {
      if (o === q.answer) continue;
      const e = termGlosses.get(String(o).trim().toLowerCase());
      if (!e) continue;
      const exact = e.full.has(gloss);
      const shared = parts.filter((x) => e.parts.has(x));
      if (exact || (!qualified && shared.length)) {
        fail(`quiz 第 ${s.day} 套 题 id=${q.id}：干扰项 ${JSON.stringify(o)} 与题面意思「${gloss}」重叠（${shared.join("/")}），两个选项都对`);
      }
    }
  }
}

// apostrophe-less-answer 1.3.5: six pattern back-translations stored
// the answer without its apostrophe ("we didnt cook at home",
// "dont be afraid of mistakes", ...). Typing the correct didn't /
// don't / mustn't / doesn't canonicalizes to did not / do not /
// must not / does not and never matched the stored didnt/dont, so
// the right answer was graded wrong and, after two tries, the app
// taught the misspelling as "the answer". No stored answer/accept
// may carry an apostrophe-less contraction.
{
  const BAD = /\b(dont|didnt|cant|wont|isnt|arent|wasnt|werent|doesnt|havent|hasnt|hadnt|wouldnt|couldnt|shouldnt|mustnt)\b/i;
  const check = (v, where) => {
    if (typeof v === "string" && BAD.test(v))
      fail(`${where}：标准答案漏撇号 ${JSON.stringify(v)}，打对的缩写会被判错`);
  };
  for (const l of lessons) for (const pat of asArray(l?.patterns))
    asArray(pat?.backTranslation?.answers).forEach((a) =>
      check(a, `第 ${l.day} 课句型回译`));
  for (const s of sets) for (const q of asArray(s?.questions)) {
    check(q?.answer, `quiz 第 ${s.day} 套 题 id=${q?.id}`);
    asArray(q?.accept).forEach((a) => check(a, `quiz 第 ${s.day} 套 题 id=${q?.id} accept`));
  }
}

// pattern-skeleton 1.3.6: 21 pattern skeletons carried content words
// from the example sentence that the back-translation answer itself
// does not contain ("the more the greater" vs answer "...the harder",
// "depends on origin purpose", "if invested would fall"). The
// substitution stage then rejected correct sentences that used the
// structure with different words, and the tries>=2 skeleton pass could
// never match the revealed answer's own wording. Every skeleton must
// be a subsequence of its first stored answer (the app's own
// skeletonOk, so contraction/UK-US canonicalization matches grading).
{
  const { createRequire } = await import("node:module");
  const logic = createRequire(import.meta.url)("../assets/logic.js");
  for (const l of lessons) for (const pat of asArray(l?.patterns)) {
    const ans = asArray(pat?.backTranslation?.answers)[0];
    if (ans && !logic.skeletonOk(ans, pat?.skeleton))
      fail(`第 ${l.day} 课句型骨架 ${JSON.stringify(pat?.skeleton)} 不在标准答案里：${JSON.stringify(ans)}，造句会被误判`);
  }
}

// ---------- 统计与结论 ----------
const fmtSize = (p) => {
  try {
    const bytes = statSync(p).size;
    return `${bytes} B（${(bytes / 1024).toFixed(1)} KiB / ${(bytes / 1024 / 1024).toFixed(2)} MiB）`;
  } catch {
    return "文件不存在";
  }
};

console.log("=== 内容完整性统计 ===");
console.log(`课程：${lessons.length} / ${TOTAL_DAYS} 课` +
  `（${LEVELS.map((l) => `${l.name} ${levelCounts[l.name]}/${l.to - l.from + 1}`).join("，")}）`);
console.log(`词量：vocab 条目 ${totalVocabEntries} 个，去重 term ${allTerms.size} 个`);
console.log(`题库：${sets.length} / ${TOTAL_DAYS} 套，共 ${totalQuestions} 题，唯一题 id ${seenIds.size} 个`);
console.log(`lessons.json 体积：${fmtSize(LESSONS_PATH)}`);
console.log(`quiz.json 体积：${fmtSize(QUIZ_PATH)}`);

if (errors.length > 0) {
  console.log(`\n=== 完整性检查失败（${errors.length} 条）===`);
  for (const e of errors) console.log(`- ${e}`);
  process.exit(1);
}
console.log("\n完整性检查通过：180 课 + 180 套题全部达标。");
