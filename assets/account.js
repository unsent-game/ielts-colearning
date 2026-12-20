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
    /* Accessing localStorage itself can throw (sandboxed frame); a
       missing/throwing store must not kill account creation. */
    var storage = deps.storage || null;
    if (!storage) { try { storage = root.localStorage; } catch (e) { storage = null; } }
    /* iOS Safari private mode / full storage: setItem throws even though
       login just succeeded server-side. Keep the session in memory for
       this visit instead of reporting a fake login failure. */
    var memorySession = null;
    /* True only when the session could not be persisted (private mode /
       quota). When storage works, a missing stored key means logged
       out — possibly in another window — and the memory copy must not
       resurrect that session for currentUser()/sync. */
    var memoryOnly = false;
    var fetchFn = deps.fetch || root.fetch.bind(root);
    var cfg = Sync.normalizeConfig(config);
    var configured = Sync.isConfigured(config);

    function session() {
      if (!storage) return memorySession;
      try {
        var raw = storage.getItem(SESSION_KEY);
        if (raw) return JSON.parse(raw);
        return memoryOnly ? memorySession : null;
      } catch (e) { return memorySession; }
    }
    function setSession(s) {
      if (!s) {
        memorySession = null; memoryOnly = false;
        try { if (storage) storage.removeItem(SESSION_KEY); } catch (e) {}
        return null;
      }
      var norm = {
        access_token: s.access_token,
        refresh_token: s.refresh_token,
        expires_at: s.expires_at ||
          Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
        user: s.user ? { id: s.user.id, email: s.user.email } : null
      };
      memorySession = norm;
      memoryOnly = !storage;
      try { if (storage) storage.setItem(SESSION_KEY, JSON.stringify(norm)); }
      catch (e) { memoryOnly = true; /* private mode / quota: memory covers this visit */ }
      return norm;
    }
    /* Where confirmation / reset emails should land: the deployed site,
       never Supabase's default (localhost) Site URL. Native shells have a
       capacitor:// origin, so prefer the configured https content host. */
    function redirectTo() {
      if (deps.redirectTo) return deps.redirectTo;
      var base = String((config && config.CONTENT_BASE_URL) || "").trim();
      if (/^https:\/\//.test(base)) return base.replace(/\/?$/, "/");
      var loc = deps.location || root.location;
      if (loc && /^https?:$/.test(loc.protocol || ""))
        return loc.origin + String(loc.pathname || "/").replace(/index\.html$/, "");
      return base || undefined;
    }
    /* Accurate Chinese messages for the common Supabase auth errors;
       unknown errors keep the server text so nothing is hidden. */
    function errMsg(data, status) {
      var raw = String((data && (data.msg || data.message ||
        data.error_description || data.error)) || "");
      var code = String((data && (data.error_code || data.code)) || "");
      if (/invalid login credentials/i.test(raw) || code === "invalid_credentials")
        return "邮箱或密码不对，请检查后重试（还没账号就先点注册）。";
      if (/email not confirmed/i.test(raw) || code === "email_not_confirmed")
        return "邮箱还没确认：去邮箱点确认链接（看看垃圾邮件），确认后再登录。";
      if (/already registered|already been registered|already exists|user_already_exists|email_exists/i.test(raw + code))
        return "这个邮箱已经注册过了，直接登录；忘了密码点「忘记密码」。";
      /* Recovery flow: typing the old password as the new one is
         common, and the raw English left zero-base users stuck. */
      if (/same_password|different from the old password/i.test(raw + code))
        return "新密码不能和旧密码一样，换一个没用过的。";
      if (/password should be at least/i.test(raw))
        return "密码太短，至少 6 位。";
      if (/weak.password|known to be weak/i.test(raw + code))
        return "这个密码太弱、太常见了，换一个更难猜的（字母加数字）。";
      if (/password cannot be longer than|password.*too long/i.test(raw))
        return "密码太长了，最多 72 位，缩短一点再试。";
      if (/unable to validate email|invalid email|email.*invalid/i.test(raw))
        return "邮箱格式不对，请检查。";
      /* Re-requesting a confirmation/reset email inside the server's
         60s window: not always a 429, so match the wording and code
         too, not only the status. */
      if (/rate limit|too many|for security purposes|over_email_send_rate_limit|over_request_rate_limit/i.test(raw + code) || status === 429)
        return "操作太频繁了，等一分钟再试（上一封邮件可能已经发了，先看一下邮箱和垃圾邮件箱）。";
      if (/signups not allowed/i.test(raw)) return "云端暂时不接受新注册，稍后再试。";
      return raw || ("请求失败（" + status + "）");
    }
    function parseAuthHash(hash) {
      var out = {};
      /* A stray "%" in a mail-client-mangled link must not throw URIError
         and hide the real (expired-link) message behind English text. */
      function dec(s) {
        try { return decodeURIComponent(s); } catch (e) { return s; }
      }
      String(hash || "").replace(/^#/, "").split("&").forEach(function (kv) {
        if (!kv) return;
        var i = kv.indexOf("=");
        var k = dec(i < 0 ? kv : kv.slice(0, i));
        var v = i < 0 ? "" : dec(kv.slice(i + 1).replace(/\+/g, " "));
        out[k] = v;
      });
      return out;
    }
    async function call(path, opts) {
      if (!configured) throw new Error("云端账号未开通");
      opts = opts || {};
      var headers = { apikey: cfg.anonKey, "Content-Type": "application/json" };
      if (opts.token) headers.Authorization = "Bearer " + opts.token;
      if (opts.prefer) headers.Prefer = opts.prefer;
      /* Weak-signal networks can hang a fetch forever without ever
         rejecting: login stayed on 正在处理… with buttons disabled, and
         one hung sync set the syncing flag for the rest of the session,
         silently blocking every later sync. Cap every account request;
         a timeout is transient (status 0, session kept), never a logout.
         Writes are idempotent upserts / same-password retries, so a
         request that landed server-side just before the cap is safe. */
      var timeoutMs = deps.timeoutMs || 15000;
      var controller = null;
      try { controller = new AbortController(); } catch (e) {}
      var timer = null;
      var timeout = new Promise(function (_, reject) {
        timer = setTimeout(function () {
          if (controller) { try { controller.abort(); } catch (e) {} }
          var err = new Error("网络太慢或连接超时，检查网络后再试（本机进度不受影响）。");
          err.status = 0;
          reject(err);
        }, timeoutMs);
      });
      var res, text;
      try {
        var reqOpts = {
          method: opts.method || "GET", headers: headers,
          body: opts.body ? JSON.stringify(opts.body) : undefined
        };
        if (controller) reqOpts.signal = controller.signal;
        res = await Promise.race([fetchFn(cfg.url + path, reqOpts), timeout]);
        text = await Promise.race([res.text(), timeout]);
      } catch (e) {
        if (e && e.status === 0) throw e; /* our timeout above */
        var netErr = new Error("网络连接失败，检查网络后再试（本机进度不受影响）。");
        netErr.status = 0; /* no answer at all: transient, never a logout */
        throw netErr;
      } finally { clearTimeout(timer); }
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON */ }
      if (!res.ok) {
        var err = new Error(errMsg(data, res.status));
        err.status = res.status;
        err.code = String((data && (data.error_code || data.code)) || "");
        throw err;
      }
      return data;
    }
    /* One in-flight refresh shared by every caller. Refresh tokens rotate:
       parallel refreshes with the same token used to invalidate each
       other and wipe the session, logging the user out. A transient
       failure (offline, 429, 5xx) must also keep the stored session so
       the next try can succeed — only a definitive rejection of the
       refresh token itself (400/401/403) clears it. */
    var refreshPromise = null;
    async function freshSession(force) {
      var s = session();
      if (!s) return null;
      if (!force && s.expires_at &&
          s.expires_at - Math.floor(Date.now() / 1000) > 60) return s;
      if (!s.refresh_token) { setSession(null); return null; }
      if (refreshPromise) return refreshPromise;
      var usedToken = s.refresh_token, oldUser = s.user;
      refreshPromise = (async function () {
        try {
          var data = await call("/auth/v1/token?grant_type=refresh_token", {
            method: "POST", body: { refresh_token: usedToken } });
          /* Logged out / switched account while refreshing: the newer
             stored session wins, never resurrect or overwrite it. */
          var now = session();
          if (!now || now.refresh_token !== usedToken) return now;
          if (data && !data.user && oldUser) data.user = oldUser;
          return setSession(data);
        } catch (e) {
          if (e && (e.status === 400 || e.status === 401 || e.status === 403)) {
            var cur = session();
            if (cur && cur.refresh_token === usedToken) setSession(null);
            return null;
          }
          throw e; /* transient: keep session, caller shows retry message */
        }
      })();
      try { return await refreshPromise; }
      finally { refreshPromise = null; }
    }
    /* Run fn(session); on a 401 force ONE refresh and retry once.
       Local expiry is not proof the server still accepts the token:
       a slow device clock thinks an expired token is still valid, so
       every sync failed with a raw "JWT expired" and never refreshed
       until the device clock caught up. All retried calls are
       idempotent (upserts, deletes, same-password PUT). If another
       window switched account meanwhile, never retry under it. */
    async function withSession(fn) {
      var s = await freshSession();
      if (!s || !s.user || !s.user.id)
        throw new Error("登录已过期，请重新登录");
      try { return await fn(s); } catch (e) {
        if (!e || e.status !== 401) throw e;
        var cur = session(), s2;
        if (cur && cur.access_token !== s.access_token) s2 = cur;
        else s2 = await freshSession(true);
        if (!s2 || !s2.user || s2.user.id !== s.user.id)
          throw new Error("登录已过期，请重新登录");
        return fn(s2);
      }
    }
    async function authed(path, opts) {
      return withSession(async function (s) {
        opts = opts || {}; opts.token = s.access_token;
        return { data: await call(path, opts), user: s.user };
      });
    }

    return {
      configured: configured,
      redirectTo: redirectTo,
      parseAuthHash: parseAuthHash,
      /* Email confirmation / password-reset links land back here with
         #access_token=... in the hash. Consume it into a stored session;
         returns { type } ("signup"/"recovery"/...) or null. Hash errors
         (expired link) throw with a readable message. */
      async handleAuthCallback(hash) {
        var h = parseAuthHash(hash);
        if (h.error || h.error_description)
          throw new Error(/expired|invalid/i.test(h.error_description || h.error || "")
            ? "邮件链接已过期或已用过，请重新注册确认或重新发送重置邮件。"
            : (h.error_description || h.error));
        if (!h.access_token) return null;
        var user = null;
        try { user = await call("/auth/v1/user", { token: h.access_token }); }
        catch (e) {
          /* Server definitively rejected this link's token: storing it
             would fake a login whose every sync/password change fails. */
          if (e && (e.status === 401 || e.status === 403))
            throw new Error("邮件链接已过期或已用过，请重新注册确认或重新发送重置邮件。");
          /* transient failure: fall through to JWT claims below */
        }
        if (!user) {
          /* If the user lookup fails (offline blip), the JWT itself carries
             sub/email — without it the UI looked logged-out and a password
             reset could not be completed. */
          try {
            var payload = h.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
            var claims = JSON.parse(decodeURIComponent(escape(atob(payload))));
            if (claims.sub) user = { id: claims.sub, email: claims.email || "" };
          } catch (e) { /* session still stored */ }
        }
        setSession({ access_token: h.access_token,
          refresh_token: h.refresh_token,
          expires_in: parseInt(h.expires_in, 10) || 3600,
          user: user ? { id: user.id, email: user.email } : null });
        return { type: h.type || "signup" };
      },
      session: session,
      currentUser: function () { var s = session(); return s ? s.user : null; },
      async register(email, password) {
        var rt = redirectTo();
        var data = await call("/auth/v1/signup" +
          (rt ? "?redirect_to=" + encodeURIComponent(rt) : ""), {
          method: "POST", body: { email: email, password: password } });
        /* With email confirmation on, signup returns a user but no session.
           An already-registered email returns a fake user with no
           identities (anti-enumeration) — surface it honestly. */
        var u = data && (data.user || data);
        if (u && Array.isArray(u.identities) && u.identities.length === 0)
          throw new Error("这个邮箱已经注册过了，直接登录；忘了密码点「忘记密码」。");
        if (data && data.access_token) return { session: setSession(data), needsConfirm: false };
        return { session: null, needsConfirm: true };
      },
      async login(email, password) {
        var data = await call("/auth/v1/token?grant_type=password", {
          method: "POST", body: { email: email, password: password } });
        return setSession(data);
      },
      /* Local session is always cleared, even offline / expired token.
         Report whether the server confirmed, so the UI never claims
         "退出出错" while actually logged out locally, nor claims other
         devices were signed out when the request never landed. */
      async logout(scope) {
        var s = session();
        var serverConfirmed = !s;
        var fresh = s;
        try {
          if (s) {
            /* Refresh an expired access token first, like every other
               account operation: with the stale token the server
               rejects the logout, 退出所有设备 silently leaves other
               devices signed in, and the local session cleared below
               means it can never be retried. A transient refresh
               failure falls back to the stored token (it may still be
               valid under clock skew). */
            try { fresh = (await freshSession()) || s; }
            catch (e) { fresh = s; }
            /* Refresh landed on another window's different-account
               login: never send the logout with that token. */
            if (fresh.user && s.user && fresh.user.id !== s.user.id)
              return { serverConfirmed: false, superseded: true };
            await call("/auth/v1/logout" + (scope ? "?scope=" + scope : ""),
              { method: "POST", token: fresh.access_token });
            serverConfirmed = true;
          }
        } catch (e) { /* local logout below still happens */ }
        /* Another window logged in (different account) while this
           logout was in flight: clearing unconditionally would sign
           that newer login straight back out. Same-account token
           rotation during the call still counts as this logout. */
        var cur = session();
        var curId = cur && cur.user && cur.user.id;
        var freshId = fresh && fresh.user && fresh.user.id;
        if (cur && curId && freshId && curId !== freshId)
          return { serverConfirmed: serverConfirmed, superseded: true };
        setSession(null);
        return { serverConfirmed: serverConfirmed };
      },
      async forgotPassword(email) {
        var rt = redirectTo();
        await call("/auth/v1/recover" +
          (rt ? "?redirect_to=" + encodeURIComponent(rt) : ""),
          { method: "POST", body: { email: email } });
      },
      async changePassword(password) {
        await authed("/auth/v1/user", { method: "PUT", body: { password: password } });
      },
      /* Returns { state, updated_at } or null when the account has no row yet. */
      async pullState() {
        return withSession(async function (s) {
        var rows = await call(
          "/rest/v1/user_state?select=state,updated_at&user_id=eq." +
            encodeURIComponent(s.user.id),
          { token: s.access_token });
        return rows && rows.length ? rows[0] : null;
        });
      },
      async pushState(state, updatedAt) {
        return withSession(async function (s) {
        var rows = await call("/rest/v1/user_state?on_conflict=user_id", {
          method: "POST", token: s.access_token,
          prefer: "resolution=merge-duplicates,return=representation",
          body: { user_id: s.user.id, state: Sync.cleanState(state),
                  updated_at: updatedAt || new Date().toISOString() } });
        return rows && rows.length ? rows[0] : null;
        });
      },
      /* Profile row: nickname/bio/avatar/visibility/stats summary only.
         RLS lets others read it only when visibility='public'. */
      async pullProfile() {
        return withSession(async function (s) {
        var rows = await call(
          "/rest/v1/profiles?select=nickname,bio,avatar_data,visibility,stats_summary,updated_at&user_id=eq." +
            encodeURIComponent(s.user.id), { token: s.access_token });
        return rows && rows.length ? rows[0] : null;
        });
      },
      async pushProfile(profile, statsSummary) {
        return withSession(async function (s) {
        var rows = await call("/rest/v1/profiles?on_conflict=user_id", {
          method: "POST", token: s.access_token,
          prefer: "resolution=merge-duplicates,return=representation",
          body: { user_id: s.user.id, nickname: profile.nickname || "",
            bio: profile.bio || "", avatar_data: profile.avatar || "",
            visibility: profile.visibility === "public" ? "public" : "private",
            stats_summary: statsSummary || {},
            updated_at: new Date().toISOString() } });
        return rows && rows.length ? rows[0] : null;
        });
      },
      async deleteCloudState() {
        return withSession(async function (s) {
        /* Two rows, no transaction: attempt BOTH even if the first
           fails, and flag partial success. Before, state deleted +
           profile delete failing left the caller thinking nothing was
           deleted, so the next auto-sync re-uploaded everything and
           silently undid the deletion. */
        var stateErr = null, profileErr = null;
        try {
          await call("/rest/v1/user_state?user_id=eq." + encodeURIComponent(s.user.id),
            { method: "DELETE", token: s.access_token });
        } catch (e) { stateErr = e; }
        try {
          await call("/rest/v1/profiles?user_id=eq." + encodeURIComponent(s.user.id),
            { method: "DELETE", token: s.access_token });
        } catch (e) { profileErr = e; }
        if (stateErr && profileErr) throw stateErr;
        if (stateErr || profileErr) {
          var err = new Error(stateErr
            ? "主页已删，但云端进度没删掉"
            : "云端进度已删，但主页没删掉");
          err.partial = true;
          /* A 401 half (token rejected mid-delete) is retryable by
             withSession: both deletes are idempotent. */
          err.status = (stateErr && stateErr.status) ||
            (profileErr && profileErr.status);
          throw err;
        }
        });
      }
    };
  }

  var api = { createAccount: createAccount, SESSION_KEY: SESSION_KEY };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.IeltsAccount = api;
})(typeof window !== "undefined" ? window : globalThis);
