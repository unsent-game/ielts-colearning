/* Personal account client: Supabase Auth + PostgREST over plain fetch.
   No third-party library and no CDN, so the offline shell keeps working;
   only account/sync calls need the network. The anon key is public by
   design and safe only because RLS (supabase/schema.sql) restricts every
   row to its owner. Session tokens stay in this device's localStorage. */
(function (root) {
  "use strict";
  var SESSION_KEY = "ielts7-session-v1";
  var Sync = root.IeltsSync;

  function createAccount(config, deps) {
    deps = deps || {};
    var storage = deps.storage || root.localStorage;
    var fetchFn = deps.fetch || root.fetch.bind(root);
    var cfg = Sync.normalizeConfig(config);
    var configured = Sync.isConfigured(config);

    function session() {
      try { return JSON.parse(storage.getItem(SESSION_KEY) || "null"); }
      catch (e) { return null; }
    }
    function setSession(s) {
      if (!s) { storage.removeItem(SESSION_KEY); return null; }
      var norm = {
        access_token: s.access_token,
        refresh_token: s.refresh_token,
        expires_at: s.expires_at ||
          Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
        user: s.user ? { id: s.user.id, email: s.user.email } : null
      };
      storage.setItem(SESSION_KEY, JSON.stringify(norm));
      return norm;
    }
    function errMsg(data, status) {
      return (data && (data.msg || data.message || data.error_description ||
        data.error)) || ("请求失败（" + status + "）");
    }
    async function call(path, opts) {
      if (!configured) throw new Error("云端账号未开通");
      opts = opts || {};
      var headers = { apikey: cfg.anonKey, "Content-Type": "application/json" };
      if (opts.token) headers.Authorization = "Bearer " + opts.token;
      if (opts.prefer) headers.Prefer = opts.prefer;
      var res = await fetchFn(cfg.url + path, {
        method: opts.method || "GET", headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
      var text = await res.text();
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON */ }
      if (!res.ok) throw new Error(errMsg(data, res.status));
      return data;
    }
    async function freshSession() {
      var s = session();
      if (!s) return null;
      if (s.expires_at && s.expires_at - Math.floor(Date.now() / 1000) > 60) return s;
      if (!s.refresh_token) { setSession(null); return null; }
      try {
        var data = await call("/auth/v1/token?grant_type=refresh_token", {
          method: "POST", body: { refresh_token: s.refresh_token } });
        return setSession(data);
      } catch (e) { setSession(null); return null; }
    }
    async function authed(path, opts) {
      var s = await freshSession();
      if (!s) throw new Error("登录已过期，请重新登录");
      opts = opts || {}; opts.token = s.access_token;
      return { data: await call(path, opts), user: s.user };
    }

    return {
      configured: configured,
      session: session,
      currentUser: function () { var s = session(); return s ? s.user : null; },
      async register(email, password) {
        var data = await call("/auth/v1/signup", {
          method: "POST", body: { email: email, password: password } });
        /* With email confirmation on, signup returns a user but no session. */
        if (data && data.access_token) return { session: setSession(data), needsConfirm: false };
        return { session: null, needsConfirm: true };
      },
      async login(email, password) {
        var data = await call("/auth/v1/token?grant_type=password", {
          method: "POST", body: { email: email, password: password } });
        return setSession(data);
      },
      async logout(scope) {
        var s = session();
        try {
          if (s) await call("/auth/v1/logout" + (scope ? "?scope=" + scope : ""),
            { method: "POST", token: s.access_token });
        } finally { setSession(null); }
      },
      async forgotPassword(email) {
        await call("/auth/v1/recover", { method: "POST", body: { email: email } });
      },
      async changePassword(password) {
        await authed("/auth/v1/user", { method: "PUT", body: { password: password } });
      },
      /* Returns { state, updated_at } or null when the account has no row yet. */
      async pullState() {
        var s = await freshSession();
        if (!s) throw new Error("登录已过期，请重新登录");
        var rows = await call(
          "/rest/v1/user_state?select=state,updated_at&user_id=eq." +
            encodeURIComponent(s.user.id),
          { token: s.access_token });
        return rows && rows.length ? rows[0] : null;
      },
      async pushState(state, updatedAt) {
        var s = await freshSession();
        if (!s) throw new Error("登录已过期，请重新登录");
        var rows = await call("/rest/v1/user_state?on_conflict=user_id", {
          method: "POST", token: s.access_token,
          prefer: "resolution=merge-duplicates,return=representation",
          body: { user_id: s.user.id, state: Sync.cleanState(state),
                  updated_at: updatedAt || new Date().toISOString() } });
        return rows && rows.length ? rows[0] : null;
      },
      /* Profile row: nickname/bio/avatar/visibility/stats summary only.
         RLS lets others read it only when visibility='public'. */
      async pullProfile() {
        var s = await freshSession();
        if (!s) throw new Error("登录已过期，请重新登录");
        var rows = await call(
          "/rest/v1/profiles?select=nickname,bio,avatar_data,visibility,stats_summary,updated_at&user_id=eq." +
            encodeURIComponent(s.user.id), { token: s.access_token });
        return rows && rows.length ? rows[0] : null;
      },
      async pushProfile(profile, statsSummary) {
        var s = await freshSession();
        if (!s) throw new Error("登录已过期，请重新登录");
        var rows = await call("/rest/v1/profiles?on_conflict=user_id", {
          method: "POST", token: s.access_token,
          prefer: "resolution=merge-duplicates,return=representation",
          body: { user_id: s.user.id, nickname: profile.nickname || "",
            bio: profile.bio || "", avatar_data: profile.avatar || "",
            visibility: profile.visibility === "public" ? "public" : "private",
            stats_summary: statsSummary || {},
            updated_at: new Date().toISOString() } });
        return rows && rows.length ? rows[0] : null;
      },
      async deleteCloudState() {
        var s = await freshSession();
        if (!s) throw new Error("登录已过期，请重新登录");
        await call("/rest/v1/user_state?user_id=eq." + encodeURIComponent(s.user.id),
          { method: "DELETE", token: s.access_token });
        await call("/rest/v1/profiles?user_id=eq." + encodeURIComponent(s.user.id),
          { method: "DELETE", token: s.access_token });
      }
    };
  }

  var api = { createAccount: createAccount, SESSION_KEY: SESSION_KEY };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.IeltsAccount = api;
})(typeof window !== "undefined" ? window : globalThis);
