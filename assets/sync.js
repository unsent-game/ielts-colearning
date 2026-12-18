/* Pure sync/privacy logic shared by the app and node tests. No DOM here.
   Merge strategy (documented in README): one state blob per account with an
   updated_at timestamp. We remember the cloud updated_at we last synced
   with; if only one side changed since then, that side wins automatically.
   If BOTH sides changed since the last sync we never guess — the UI asks
   the user to pick 云端 or 本机. Manual buttons always remain available. */
(function (root) {
  "use strict";

  function isConfigured(config) {
    if (!config) return false;
    var url = String(config.SUPABASE_URL || "").trim();
    var key = String(config.SUPABASE_ANON_KEY || "").trim();
    if (!url || !key) return false;
    if (/YOUR|PLACEHOLDER|example/i.test(url) || /YOUR|PLACEHOLDER/i.test(key)) return false;
    return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url);
  }
  function normalizeConfig(config) {
    config = config || {};
    return {
      url: String(config.SUPABASE_URL || "").trim().replace(/\/+$/, ""),
      anonKey: String(config.SUPABASE_ANON_KEY || "").trim()
    };
  }
  /* Does this local state hold real progress worth protecting? */
  function hasProgress(state) {
    if (!state) return false;
    if (state.started || state.seeded) return true;
    if ((state.activityDates || []).length) return true;
    var st = state.stats || {};
    if (st.quizAttempts || st.gameAttempts) return true;
    return Object.keys(state.lessonsProgress || {}).some(function (d) {
      return (state.lessonsProgress[d].doneSteps || []).length > 0;
    });
  }
  function ts(v) { var n = v ? Date.parse(v) : NaN; return isNaN(n) ? null : n; }

  /* input: { localUpdatedAt, cloudUpdatedAt, lastSyncedCloudUpdatedAt,
              localHasProgress, cloudHasState, localPending, sameState }
     output: { action: "upload"|"download"|"conflict"|"none", reason }
     Timestamps come from device clocks, so "newer" is not proof of which
     side changed: a phone with a slow clock used to have its fresh edits
     silently overwritten by the cloud, and a slow-clock upload moved the
     cloud timestamp backwards so the next device uploaded over it. Change
     is therefore detected against the last-synced baseline (any movement,
     either direction), plus the pending flag for local edits; with no
     baseline at all (first login, guest progress meeting an account that
     already has progress) both sides count as changed and the user picks,
     whichever timestamp happens to be larger. */
  function decideSync(input) {
    input = input || {};
    var local = ts(input.localUpdatedAt), cloud = ts(input.cloudUpdatedAt),
        synced = ts(input.lastSyncedCloudUpdatedAt);
    if (!input.cloudHasState || cloud === null) {
      return input.localHasProgress
        ? { action: "upload", reason: "cloud-empty" }
        : { action: "none", reason: "both-empty" };
    }
    if (!input.localHasProgress) return { action: "download", reason: "local-empty" };
    if (input.sameState) return { action: "none", reason: "in-sync" };
    if (synced === null)
      return { action: "conflict", reason: "first-sync-both" };
    var cloudChanged = cloud !== synced;
    var localChanged = !!input.localPending ||
      (local !== null && local !== synced);
    if (cloudChanged && localChanged)
      return { action: "conflict", reason: "both-changed" };
    if (cloudChanged) return { action: "download", reason: "cloud-changed" };
    if (localChanged) return { action: "upload", reason: "local-changed" };
    return { action: "none", reason: "in-sync" };
  }
  /* Strip sync metadata before upload/export comparison. */
  function cleanState(state) {
    var copy = JSON.parse(JSON.stringify(state || {}));
    delete copy._meta;
    return copy;
  }
  function sameState(a, b) {
    return JSON.stringify(cleanState(a)) === JSON.stringify(cleanState(b));
  }
  /* Profile defaults: private unless the user explicitly opts in. */
  function defaultProfile() {
    return { nickname: "", bio: "", avatar: "", visibility: "private" };
  }
  function normalizeProfile(p) {
    p = p || {};
    return {
      nickname: String(p.nickname || "").slice(0, 30),
      bio: String(p.bio || "").slice(0, 120),
      /* Only the small base64 raster the app itself produces. A loose
         "data:image/" prefix check let an imported/cloud avatar carry a
         quote that broke out of the <img src="..."> attribute, an SVG
         payload, or >200000 chars that the profiles table rejects — and
         that rejection failed every sync's profile push, so even switching
         visibility back to private never reached the cloud. */
      avatar: typeof p.avatar === "string" && p.avatar.length <= 200000 &&
        /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p.avatar)
        ? p.avatar : "",
      visibility: p.visibility === "public" ? "public" : "private"
    };
  }
  /* Public-safe stats summary: counts only, never answers/notes/email. */
  function computeStats(state, ledgerCount) {
    state = state || {};
    var weak = state.weak || {};
    var conquered = Object.keys(weak).filter(function (t) {
      return weak[t].status === "conquered" || weak[t].status === "retired";
    }).length;
    return {
      days: (state.activityDates || []).length,
      ledger: ledgerCount || 0,
      conquered: conquered
    };
  }
  /* State coming from a backup file, localStorage or the cloud is untrusted
     shape-wise: a wrong JSON file used to wipe progress (merged over a fresh
     state and reported as restored), and mistyped fields (notes:null,
     activityDates:"x") were saved verbatim and crashed rendering on every
     later open. sanitizeState keeps only known fields with the right type,
     falling back to defaults per field; parseBackup additionally requires
     enough recognizable backup fields, else returns null so the caller can
     reject the file and leave current progress untouched. */
  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }
  function strArray(v) {
    return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : null;
  }
  function objMap(v) {
    if (!isPlainObject(v)) return null;
    var out = {};
    Object.keys(v).forEach(function (k) { if (isPlainObject(v[k])) out[k] = v[k]; });
    return out;
  }
  var STATE_FIELDS = ["tier", "voice", "lessonsProgress", "reviewSchedule",
    "wrong", "weak", "stats", "quizDone", "notes", "activityDates",
    "carryVocab", "resume", "seeded", "started", "profile", "lastReviewDate"];
  function sanitizeState(state, defaults) {
    if (!isPlainObject(state)) return null;
    var out = JSON.parse(JSON.stringify(defaults || {}));
    if (["30", "60", "120"].indexOf(String(state.tier)) >= 0) out.tier = String(state.tier);
    if (state.voice === "en-GB" || state.voice === "en-US") out.voice = state.voice;
    ["lessonsProgress", "reviewSchedule", "weak", "quizDone"].forEach(function (k) {
      var m = objMap(state[k]); if (m) out[k] = m;
    });
    if (isPlainObject(out.lessonsProgress)) {
      Object.keys(out.lessonsProgress).forEach(function (d) {
        var done = strArray(out.lessonsProgress[d].doneSteps);
        out.lessonsProgress[d].doneSteps = done || [];
      });
    }
    if (Array.isArray(state.wrong))
      out.wrong = state.wrong.filter(isPlainObject);
    if (isPlainObject(state.stats)) {
      var st = out.stats || {};
      ["quizAttempts", "quizCorrect", "gameAttempts", "gameCorrect"].forEach(function (k) {
        var n = Number(state.stats[k]);
        if (isFinite(n) && n >= 0) st[k] = Math.floor(n);
      });
      if (Array.isArray(state.stats.byCategory))
        st.byCategory = state.stats.byCategory.filter(isPlainObject);
      out.stats = st;
    }
    var notes = objMap(state.notes);
    if (notes) {
      Object.keys(notes).forEach(function (d) {
        notes[d] = {
          hardWords: strArray(notes[d].hardWords) || [],
          pattern: typeof notes[d].pattern === "string" ? notes[d].pattern : "",
          cause: typeof notes[d].cause === "string" ? notes[d].cause : ""
        };
      });
      out.notes = notes;
    }
    var dates = strArray(state.activityDates); if (dates) out.activityDates = dates;
    var carry = strArray(state.carryVocab); if (carry) out.carryVocab = carry;
    /* A malformed breakpoint (sub:"x", stepIdx:99) used to crash every
       later open; only a well-shaped resume survives sanitizing. */
    if (state.resume === null) out.resume = null;
    else if (isPlainObject(state.resume) &&
             isFinite(Number(state.resume.day)) &&
             Number(state.resume.stepIdx) >= 0 && Number(state.resume.stepIdx) <= 8 &&
             isPlainObject(state.resume.sub)) {
      out.resume = state.resume;
      out.resume.day = Number(state.resume.day);
      out.resume.stepIdx = Math.floor(Number(state.resume.stepIdx));
      if (out.resume.returnResume && !(isPlainObject(out.resume.returnResume) &&
          isPlainObject(out.resume.returnResume.sub))) delete out.resume.returnResume;
    } else out.resume = null;
    if (isPlainObject(out.weak)) {
      Object.keys(out.weak).forEach(function (t) {
        var w = out.weak[t];
        w.term = typeof w.term === "string" && w.term ? w.term : t;
        w.meaning = typeof w.meaning === "string" ? w.meaning : "";
        w.phonetic = typeof w.phonetic === "string" ? w.phonetic : "";
        if (["active", "conquered", "retired"].indexOf(w.status) < 0) w.status = "active";
        ["streak", "stage", "wrongCount", "correctCount"].forEach(function (k) {
          var n = Number(w[k]); w[k] = isFinite(n) && n >= 0 ? Math.floor(n) : 0;
        });
        if (typeof w.nextDate !== "string") w.nextDate = null;
      });
    }
    out.wrong = (out.wrong || []).map(function (w, i) {
      return {
        id: typeof w.id === "string" && w.id ? w.id : "w-imported-" + i,
        prompt: typeof w.prompt === "string" ? w.prompt : "",
        audioText: typeof w.audioText === "string" ? w.audioText : "",
        options: Array.isArray(w.options) ? w.options.filter(function (x) { return typeof x === "string"; }) : [],
        answer: typeof w.answer === "string" ? w.answer : "",
        accept: Array.isArray(w.accept) ? w.accept.filter(function (x) { return typeof x === "string"; }) : [],
        myAnswer: typeof w.myAnswer === "string" ? w.myAnswer : "",
        category: typeof w.category === "string" ? w.category : "",
        explanation: typeof w.explanation === "string" ? w.explanation : "",
        stage: isFinite(Number(w.stage)) ? Math.max(0, Math.floor(Number(w.stage))) : 0,
        nextDate: typeof w.nextDate === "string" ? w.nextDate : null,
        wrongCount: isFinite(Number(w.wrongCount)) ? Math.max(0, Math.floor(Number(w.wrongCount))) : 1,
        status: w.status === "conquered" ? "conquered" : "active"
      };
    }).filter(function (w) { return w.prompt && w.answer; });
    if (typeof state.seeded === "boolean") out.seeded = state.seeded;
    if (typeof state.started === "boolean") out.started = state.started;
    if (typeof state.lastReviewDate === "string") out.lastReviewDate = state.lastReviewDate;
    out.profile = normalizeProfile(isPlainObject(state.profile) ? state.profile : out.profile);
    out._meta = isPlainObject(state._meta) ? state._meta : (out._meta || { updatedAt: null });
    return out;
  }
  function parseBackup(data, defaults) {
    if (!isPlainObject(data)) return null;
    var state = isPlainObject(data.state) ? data.state
      : ("state" in data ? null : data);
    if (!state) return null;
    var known = STATE_FIELDS.filter(function (k) { return k in state; }).length;
    if (known < 3) return null; /* not one of our backups: refuse, keep progress */
    return sanitizeState(state, defaults);
  }
  var api = { isConfigured: isConfigured, normalizeConfig: normalizeConfig,
    defaultProfile: defaultProfile, normalizeProfile: normalizeProfile,
    computeStats: computeStats, sanitizeState: sanitizeState,
    parseBackup: parseBackup,
    hasProgress: hasProgress, decideSync: decideSync,
    cleanState: cleanState, sameState: sameState };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.IeltsSync = api;
})(typeof window !== "undefined" ? window : globalThis);
