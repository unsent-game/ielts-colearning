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
              localHasProgress, cloudHasState }
     output: { action: "upload"|"download"|"conflict"|"none", reason } */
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
    var cloudChanged = synced === null ? true : cloud > synced;
    var localChanged = synced === null
      ? (local !== null && local > cloud)
      : (local !== null && local > synced);
    if (cloudChanged && localChanged && local !== cloud)
      return { action: "conflict", reason: "both-changed" };
    if (cloudChanged && cloud >= (local || 0))
      return { action: "download", reason: "cloud-newer" };
    if (localChanged) return { action: "upload", reason: "local-newer" };
    if (local !== null && cloud !== null && local > cloud)
      return { action: "upload", reason: "local-newer" };
    if (cloud !== null && local !== null && cloud > local)
      return { action: "download", reason: "cloud-newer" };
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
      avatar: typeof p.avatar === "string" && p.avatar.indexOf("data:image/") === 0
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
  var api = { isConfigured: isConfigured, normalizeConfig: normalizeConfig,
    defaultProfile: defaultProfile, normalizeProfile: normalizeProfile,
    computeStats: computeStats,
    hasProgress: hasProgress, decideSync: decideSync,
    cleanState: cleanState, sameState: sameState };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.IeltsSync = api;
})(typeof window !== "undefined" ? window : globalThis);
