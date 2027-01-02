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
  /* Does this local state hold real progress worth protecting? A profile
     set up before any learning counts too: registering, choosing a
     nickname/avatar or switching visibility to public, then logging in
     on a new phone used to read the cloud copy as "both empty", never
     pull the profile, and the first lesson's upload then overwrote the
     cloud nickname/avatar (and public back to private) with defaults. */
  function hasProgress(state) {
    if (!state) return false;
    if (state.started || state.seeded) return true;
    if ((state.activityDates || []).length) return true;
    var st = state.stats || {};
    if (st.quizAttempts || st.gameAttempts || st.quizCorrect ||
        st.gameCorrect || (st.byCategory || []).length) return true;
    if (Object.keys(state.lessonsProgress || {}).some(function (d) {
      var e = state.lessonsProgress[d] || {};
      return (e.doneSteps || []).length > 0 || !!e.resume;
    })) return true;
    /* Everything else the user can create before/without the started
       flag (old backups, partial cloud rows): switching to US voice or
       hiding phonetics before the first lesson, wrong/weak items,
       notes, quiz results, review schedule, carried vocab, a resume
       breakpoint, learned symbols. These counted as "empty", so a
       settings-only account never uploaded (new phone lost the
       setting) and a settings-only phone meeting a cloud copy was
       silently overwritten by download instead of being asked. Empty
       containers and default settings still count as empty. */
    if (state.voice === "en-US" || state.hidePhonetic === true) return true;
    if ((state.wrong || []).length || (state.carryVocab || []).length)
      return true;
    if (Object.keys(state.weak || {}).length ||
        Object.keys(state.quizDone || {}).length ||
        Object.keys(state.reviewSchedule || {}).length) return true;
    if (Object.keys(state.notes || {}).some(function (d) {
      var n = state.notes[d] || {};
      return (n.hardWords || []).length ||
        (typeof n.pattern === "string" && n.pattern.trim()) ||
        (typeof n.cause === "string" && n.cause.trim());
    })) return true;
    if (state.resume || state.lastReviewDate) return true;
    if (typeof state.phonemeOffset === "number" && state.phonemeOffset > 0)
      return true;
    var p = state.profile || {};
    return !!((typeof p.nickname === "string" && p.nickname.trim()) ||
      (typeof p.bio === "string" && p.bio.trim()) ||
      /* Only an avatar normalizeProfile would keep counts: a junk
         string from an import/cloud row is not progress worth a
         sync conflict (it renders as nothing but a broken image). */
      isValidAvatar(p.avatar) ||
      p.visibility === "public");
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
    var decision = decideSyncInner(input);
    /* Explicit deletion must stick: after 删除云端数据 the cloud is empty
       and local progress remains, so plain auto-sync re-uploaded everything
       on the next save/boot and silently undid the deletion. Likewise
       删除本机数据 while logged in was undone by the next auto-download.
       Auto-sync therefore never uploads after a cloud deletion nor
       downloads after a local deletion; only the explicit 上传/恢复
       buttons (which bypass decideSync) clear those flags. A genuine
       both-sides conflict still surfaces for the user to choose. */
    /* Progress left on this phone by a DIFFERENT account (foreignLocal),
       or a backup imported while logged in that the user has not yet
       chosen over the cloud copy (syncHold), must never auto-sync in
       either direction: logging into a fresh account used to silently
       upload the previous account's progress into it (cloud empty ->
       "upload"), and the import conflict prompt was bypassed by the
       very next scheduled auto-sync uploading over the cloud. Only the
       explicit 用本机/用云端 buttons (which bypass decideSync) clear
       these flags. */
    if ((input.foreignLocal || input.syncHold) &&
        (decision.action === "upload" || decision.action === "download"))
      return { action: "conflict",
        reason: input.foreignLocal ? "account-switch" : "sync-hold" };
    if (input.cloudDeleted && decision.action === "upload")
      return { action: "none", reason: "cloud-deleted" };
    if (input.localDeleted && decision.action === "download")
      return { action: "none", reason: "local-deleted" };
    return decision;
  }
  function decideSyncInner(input) {
    var local = ts(input.localUpdatedAt), cloud = ts(input.cloudUpdatedAt),
        synced = ts(input.lastSyncedCloudUpdatedAt);
    var cloudChanged = synced !== null && cloud !== null && cloud !== synced;
    var localChanged = !!input.localPending ||
      (local !== null && synced !== null && local !== synced);
    if (!input.cloudHasState || cloud === null) {
      if (!input.localHasProgress)
        return { action: "none", reason: "both-empty" };
      /* An emptied cloud row (profile/settings cleared on another
         device, uploaded as an empty state) is a change, not "never
         had anything": re-uploading the unchanged local copy used to
         resurrect the cleared nickname/public visibility. Only with
         a baseline and a moved cloud timestamp — a guest meeting a
         never-synced empty cloud still uploads. */
      if (cloudChanged && localChanged)
        return { action: "conflict", reason: "both-changed" };
      if (cloudChanged)
        return { action: "download", reason: "cloud-changed" };
      return { action: "upload", reason: "cloud-empty" };
    }
    if (!input.localHasProgress) {
      /* Same in reverse: clearing the last profile/setting locally
         makes this side "empty", but with a baseline and a pending
         edit it is the newest change — downloading used to bring the
         old public profile straight back. A fresh phone (no
         baseline, nothing pending) still downloads. */
      if (synced !== null && localChanged)
        return cloudChanged
          ? { action: "conflict", reason: "both-changed" }
          : { action: "upload", reason: "local-changed" };
      return { action: "download", reason: "local-empty" };
    }
    if (input.sameState) return { action: "none", reason: "in-sync" };
    if (synced === null)
      return { action: "conflict", reason: "first-sync-both" };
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
  /* Key-order-insensitive comparison: cloud state lives in Postgres
     jsonb, which returns object keys reordered (weak terms, schedule
     ids), so plain JSON.stringify called two identical copies
     different and first sync / an import identical to the cloud
     demanded a conflict choice between identical progress. Array
     order still matters (wrong-book order is real state). */
  function canonical(v) {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === "object") {
      var out = {};
      Object.keys(v).sort().forEach(function (k) { out[k] = canonical(v[k]); });
      return out;
    }
    return v;
  }
  function sameState(a, b) {
    return JSON.stringify(canonical(cleanState(a))) ===
      JSON.stringify(canonical(cleanState(b)));
  }
  /* Profile defaults: private unless the user explicitly opts in. */
  function defaultProfile() {
    return { nickname: "", bio: "", avatar: "", visibility: "private", friendCode: "" };
  }
  /* Truncate by character, not UTF-16 code unit: slice(0, 30) on a
     nickname whose 30th unit is half of an emoji left a lone surrogate
     ("\ud83d") in the profile — the fallback avatar showed a broken
     glyph, and the invalid-unicode JSON made every profile push fail,
     so even switching visibility back to private never reached the
     cloud. Postgres char_length counts characters, so 30 whole
     characters (emoji included) still fit the table check. Lone
     surrogates already present (imported/cloud copy) are dropped. */
  /* Any combining mark (not just the Latin ranges below) is baseless
     at the start / after a space. Built via RegExp so engines without
     Unicode property escapes still parse this file; they keep the
     explicit ranges. */
  var MARK_RE = null;
  try { MARK_RE = new RegExp("\\p{M}", "u"); } catch (e) { /* old engine */ }
  function cleanText(v, max) {
    var s = String(v || ""), out = "", count = 0, hasBase = false;
    for (var i = 0; i < s.length && count < max; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF) {
        var d = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
        if (d >= 0xDC00 && d <= 0xDFFF) {
          var cp = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00);
          /* Skin-tone modifiers, tag characters and supplementary
             variation selectors only render attached to a preceding
             base; alone (or after a space) they are an invisible /
             broken avatar initial. Same for the other default-
             ignorable supplementary format controls a paste/import
             can carry: the rest of the tags plane (language tag
             U+E0001, unassigned tag space), shorthand format
             controls, musical formatting controls and Egyptian
             hieroglyph format controls. Attached tag/VS sequences
             (subdivision flags) still stay. */
          if (!hasBase && ((cp >= 0x1F3FB && cp <= 0x1F3FF) ||
              (cp >= 0xE0000 && cp <= 0xE0FFF) ||
              (cp >= 0x1BCA0 && cp <= 0x1BCA3) ||
              (cp >= 0x1D173 && cp <= 0x1D17A) ||
              (cp >= 0x13430 && cp <= 0x1343F) ||
              /* Supplementary combining marks (U+101FD & friends)
                 only render attached to a base, same as the BMP
                 marks below: MARK_RE was only ever tested against
                 single BMP chars, so a nickname starting with one
                 kept it and the fallback avatar initial was blank. */
              (MARK_RE && MARK_RE.test(s[i] + s[i + 1])))) {
            i++; continue;
          }
          out += s[i] + s[i + 1]; i++; count++; hasBase = true;
        }
        continue;
      }
      if (c >= 0xDC00 && c <= 0xDFFF) continue;
      /* Imported/cloud nickname/bio can carry raw newlines and bidi
         controls the single-line inputs never produce: newlines break
         the menu/profile layout, and U+202E & friends spoof text
         direction on the public profile. Whitespace controls become a
         space; other C0/C1/bidi controls are dropped. ZWJ/ZWNJ stay
         (emoji sequences and some scripts need them). */
      /* U+2028/U+2029 are line/paragraph separators: trim() only
         removes them at the edges, so an interior one survived and
         forced a line break in the single-line nickname/bio, same
         as a raw newline. Treat them as whitespace too. */
      if (c === 0x09 || c === 0x0A || c === 0x0D ||
          c === 0x2028 || c === 0x2029) {
        out += " "; count++; hasBase = false; continue;
      }
      /* The other Unicode spaces (NBSP, en/em spaces, ideographic
         space & friends) stay as typed, but they are still spaces:
         only the ASCII space reset hasBase, so a combining mark /
         skin-tone / filler after one counted as attached to a base
         and survived — then the caller's trim() removed the edge
         space and exposed the invisible char at the nickname's
         start (blank avatar initial, and a nickname of nothing
         else stayed non-empty instead of the empty fallback). */
      if (c === 0x00A0 || c === 0x1680 ||
          (c >= 0x2000 && c <= 0x200A) ||
          c === 0x202F || c === 0x205F || c === 0x3000) {
        out += s[i]; count++; hasBase = false; continue;
      }
      if (c < 0x20 || (c >= 0x7F && c <= 0x9F) ||
          (c >= 0x202A && c <= 0x202E) || (c >= 0x2066 && c <= 0x2069) ||
          c === 0x200E || c === 0x200F || c === 0xFEFF ||
          /* Zero-width space / word joiner / soft hyphen render as
             nothing: as a nickname's first character they made the
             fallback avatar initial invisible. Same for the other
             format characters a paste/import can carry: Arabic letter
             mark, invisible math operators, deprecated format chars
             and interlinear annotation anchors. */
          c === 0x200B || c === 0x2060 || c === 0x00AD ||
          c === 0x061C || c === 0x180E || c === 0x2065 ||
          (c >= 0x2061 && c <= 0x2064) ||
          (c >= 0x206A && c <= 0x206F) ||
          (c >= 0xFFF0 && c <= 0xFFFB)) continue;
      /* Combining marks, variation selectors and ZWJ likewise only
         render attached to a base: a nickname of nothing else (some
         IMEs / an imported backup) showed a blank avatar initial and
         a blank-looking name instead of the empty-profile fallback.
         Attached ones stay (e + U+0301, keycaps, ZWJ emoji). */
      if (!hasBase && (c === 0x200D || c === 0x200C ||
          /* Arabic prepended concatenation / currency format marks
             render as nothing on their own: at the start they made
             the fallback avatar initial invisible. */
          (c >= 0x0600 && c <= 0x0605) || c === 0x0890 || c === 0x0891 ||
          c === 0x08E2 ||
          /* Hangul fillers and the braille blank likewise render as
             nothing on their own. */
          c === 0x115F || c === 0x1160 || c === 0x3164 || c === 0xFFA0 ||
          c === 0x2800 ||
          (c >= 0x0300 && c <= 0x036F) || (c >= 0x1AB0 && c <= 0x1AFF) ||
          (c >= 0x1DC0 && c <= 0x1DFF) || (c >= 0x20D0 && c <= 0x20FF) ||
          (c >= 0xFE00 && c <= 0xFE0F) || (c >= 0xFE20 && c <= 0xFE2F) ||
          (MARK_RE && MARK_RE.test(s[i]))))
        continue;
      out += s[i]; count++; hasBase = s[i] !== " ";
    }
    /* Truncation can split a grapheme at the limit: a trailing ZWJ
       (cut ZWJ emoji sequence) or a lone regional indicator (half a
       flag) renders as a broken glyph, so drop the dangling piece.
       Loop: dropping the half-flag can expose a ZWJ (or a space the
       caller then trims, exposing one) that was not trailing before,
       e.g. "e\u200D<half-flag>" kept its ZWJ until a second normalize. */
    for (;;) {
      var before = out;
      /* Unicode spaces too: a trailing ideographic space shielded a
         dangling ZWJ / half-flag / tag sequence from this cleanup,
         and the caller's trim() then exposed it at the end. */
      out = out.replace(
        /[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\u200D]+$/, "");
      var ri = 0;
      for (var j = out.length - 2; j >= 0; j -= 2) {
        var hi = out.charCodeAt(j), lo = out.charCodeAt(j + 1);
        if (hi < 0xD800 || hi > 0xDBFF || lo < 0xDC00 || lo > 0xDFFF) break;
        var p = 0x10000 + ((hi - 0xD800) << 10) + (lo - 0xDC00);
        if (p < 0x1F1E6 || p > 0x1F1FF) break;
        ri++;
      }
      if (ri % 2 === 1) out = out.slice(0, -2);
      /* Same split for subdivision flags (England/Scotland/Wales:
         U+1F3F4 + tag letters + U+E007F cancel tag): truncation
         before the cancel tag left the black flag plus invisible
         tag chars — a wrong flag, not the one picked. Drop the
         whole incomplete sequence; a complete one ends in the
         cancel tag and stays. Bare trailing tag chars (no flag
         base) are invisible junk and go too. */
      var tagEnd = out.length;
      while (tagEnd >= 2) {
        var thi = out.charCodeAt(tagEnd - 2), tlo = out.charCodeAt(tagEnd - 1);
        if (thi < 0xD800 || thi > 0xDBFF || tlo < 0xDC00 || tlo > 0xDFFF) break;
        var tp = 0x10000 + ((thi - 0xD800) << 10) + (tlo - 0xDC00);
        if (tp < 0xE0020 || tp > 0xE007E) break;
        tagEnd -= 2;
      }
      if (tagEnd < out.length) {
        out = out.slice(0, tagEnd);
        if (out.length >= 2) {
          var bhi = out.charCodeAt(out.length - 2),
            blo = out.charCodeAt(out.length - 1);
          if (bhi >= 0xD800 && bhi <= 0xDBFF && blo >= 0xDC00 && blo <= 0xDFFF &&
              0x10000 + ((bhi - 0xD800) << 10) + (blo - 0xDC00) === 0x1F3F4)
            out = out.slice(0, -2);
        }
      }
      if (out === before) break;
    }
    return out;
  }
  /* The small base64 raster the app itself produces, structurally
     valid: charset alone let "data:image/png;base64,====" (padding
     with no data) and mid-payload padding through, which render as a
     broken <img> instead of the fallback initial. Padding, when
     present, must be the correct tail of a multiple-of-4 payload;
     unpadded payloads are fine except the impossible length % 4 == 1.
     Structure alone still let "data:image/png;base64,AAAA" (valid
     base64, not an image at all — or a JPEG payload mislabelled png)
     through to the same broken <img>, and hasProgress counted it as
     a real avatar. The decoded head must carry the declared format's
     magic bytes; the app only ever stores canvas JPEGs, so a real
     avatar always does. */
  function isValidAvatar(v) {
    if (typeof v !== "string" || v.length > 200000) return false;
    var m = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+)(={0,2})$/
      .exec(v);
    if (!m) return false;
    var data = m[2], pad = m[3].length;
    if (pad ? (data.length + pad) % 4 !== 0 : data.length % 4 === 1)
      return false;
    /* Decode just the head (12 bytes covers every magic, WebP's
       RIFF....WEBP included) without atob, so old engines agree. */
    var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ" +
      "abcdefghijklmnopqrstuvwxyz0123456789+/";
    var head = [];
    for (var i = 0; i + 1 < data.length && head.length < 12; i += 4) {
      var a = B64.indexOf(data[i]), b = B64.indexOf(data[i + 1]);
      var c = i + 2 < data.length ? B64.indexOf(data[i + 2]) : -1;
      var d = i + 3 < data.length ? B64.indexOf(data[i + 3]) : -1;
      head.push((a << 2) | (b >> 4));
      if (c >= 0) head.push(((b & 15) << 4) | (c >> 2));
      if (d >= 0) head.push(((c & 3) << 6) | d);
    }
    var is = function (bytes, at) {
      at = at || 0;
      if (head.length < at + bytes.length) return false;
      for (var j = 0; j < bytes.length; j++)
        if (head[at + j] !== bytes[j]) return false;
      return true;
    };
    if (m[1] === "jpeg") return is([0xFF, 0xD8, 0xFF]);
    if (m[1] === "png")
      return is([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    if (m[1] === "gif")
      return is([0x47, 0x49, 0x46, 0x38]) &&
        (head[4] === 0x37 || head[4] === 0x39) && head[5] === 0x61;
    return is([0x52, 0x49, 0x46, 0x46]) &&
      is([0x57, 0x45, 0x42, 0x50], 8);
  }
  /* Trim before truncating (30 leading spaces used to eat the whole
     nickname limit and truncate the real name away) and again after
     (edge newlines/tabs become spaces inside cleanText). A
     whitespace-only nickname otherwise rendered as a blank fallback
     avatar and blank menu label instead of 我的主页. Typed input is
     already trimmed on save; imported/cloud copies were not. */
  function cleanProfileText(v, max) {
    /* Non-string junk from an import/cloud row (nickname:{}) used to
       String() into "[object Object]" as the visible nickname. */
    return typeof v === "string" ? cleanText(v.trim(), max).trim() : "";
  }
  function normalizeProfile(p) {
    p = p || {};
    return {
      nickname: cleanProfileText(p.nickname, 30),
      bio: cleanProfileText(p.bio, 120),
      /* Only the small base64 raster the app itself produces. A loose
         "data:image/" prefix check let an imported/cloud avatar carry a
         quote that broke out of the <img src="..."> attribute, an SVG
         payload, or >200000 chars that the profiles table rejects — and
         that rejection failed every sync's profile push, so even switching
         visibility back to private never reached the cloud. */
      avatar: isValidAvatar(p.avatar) ? p.avatar : "",
      visibility: p.visibility === "public" ? "public" : "private",
      /* 起步说号: 8 random chars, unambiguous charset (no I/L/O/0/1).
         Anything else (import junk) is dropped, never pushed. */
      friendCode: /^[A-HJ-KM-NP-Z2-9]{8}$/.test(String(p.friendCode || ""))
        ? String(p.friendCode) : ""
    };
  }
  /* Public-safe stats summary: counts only, never answers/notes/email. */
  function computeStats(state, learnedCount) {
    state = state || {};
    var weak = state.weak || {};
    var conquered = Object.keys(weak).filter(function (t) {
      return weak[t].status === "conquered" || weak[t].status === "retired";
    }).length;
    return {
      /* Future activity dates (fast-clock device / old backup) are days
         not lived yet: counting them inflated 累计学习天数 in the profile
         summary pushed to the cloud. */
      days: (state.activityDates || []).filter(function (d) {
        return validDate(d) && d <= todayStr();
      }).length,
      ledger: learnedCount || 0,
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
  /* Imported/cloud strings and collections were unbounded: a backup
     under the 20MB file limit could carry a 10MB note or 200k wrong
     rows, after which every localStorage save failed (progress lost
     on close) and the records page rendered a huge DOM. Caps below
     sit far above anything the app itself writes (180 lessons,
     ~1.7k vocab terms, short notes), so real progress is untouched. */
  function capStr(v, max) {
    if (typeof v !== "string") return "";
    var out = v.slice(0, max);
    /* slice counts UTF-16 units: an emoji straddling the cap was cut
       in half, leaving a lone surrogate that renders as � in notes
       and imported backups. Drop the orphaned half instead. */
    if (out.length === max && out.length) {
      var c = out.charCodeAt(out.length - 1);
      if (c >= 0xD800 && c <= 0xDBFF) out = out.slice(0, -1);
    }
    return out;
  }
  function objMap(v, cap) {
    if (!isPlainObject(v)) return null;
    var out = {}, kept = 0;
    /* "__proto__" is not a day/term/id this app ever writes, and
       assigning it would swap the map's prototype for the imported
       entry instead of storing a row. Drop that one key. */
    Object.keys(v).forEach(function (k) {
      /* Keys are day numbers / terms / ledger ids (all short); a
         multi-MB key in a corrupt backup rode through verbatim and
         bloated storage exactly like an uncapped value. */
      if (k !== "__proto__" && k.length <= 200 && isPlainObject(v[k]) &&
          kept < (cap || 10000)) { out[k] = v[k]; kept++; }
    });
    return out;
  }
  /* Scheduling fields are compared as YYYY-MM-DD strings, so a malformed
     date ("2026-99-99", "garbage", unpadded "2026-1-5") from a backup or
     the cloud never compares as due: the item silently drops out of
     review forever and its answer unlocks in records. Only real calendar
     dates survive; callers fall back to "due now" / the ledger dueDate. */
  function validDate(v) {
    if (typeof v !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return null;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 &&
      d.getUTCDate() === +m[3] ? v : null;
  }
  function datePlusDays(dateStr, days) {
    var p = String(dateStr).split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
    var pad = function (n) { return String(n).padStart(2, "0"); };
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" +
      pad(d.getUTCDate());
  }
  function todayStr() {
    var d = new Date();
    try {
      var parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai",
        year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
      var get = function (t) { return parts.find(function (x) { return x.type === t; }).value; };
      return get("year") + "-" + get("month") + "-" + get("day");
    } catch (e) {
      var p = function (n) { return String(n).padStart(2, "0"); };
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
    }
  }
  /* Review stage indexes the 1/3/7/14/30-day intervals (5 = retired);
     an out-of-range stage used to retire an item on its next correct
     answer or produce a NaN nextDate that never came due. */
  /* Only numbers and numeric strings are numbers: Number("")/Number(false)/
     Number([]) are all 0 and Number(true) is 1, so junk fields used to
     become real values — a phonemeOffset of "" sanitized to 0 (blocking
     inference, relearn finished symbols), a resume day of "" became
     day 0, sub idx true became 1. Anything else is NaN (absent). */
  function numValue(v) {
    if (typeof v === "number") return v;
    if (typeof v === "string" && v.trim() !== "") return Number(v);
    return NaN;
  }
  function clampStage(v) {
    var n = numValue(v);
    return isFinite(n) ? Math.min(5, Math.max(0, Math.floor(n))) : 0;
  }
  /* The resume breakpoint's sub-state drives every step's render
     (s.words.map, s.queue[s.idx], s.retest.order, s.letters.find...), but
     only its outer shape was checked: an imported/cloud/local sub with
     words:"hello" or queue:[null] crashed that step on every open, with
     no way to finish it. Keep only known fields with the right type and
     drop the rest, so the step re-initializes just that piece and the
     rest of the breakpoint (and all progress) survives. */
  function numField(v, cap) {
    var n = numValue(v);
    return isFinite(n) && n >= 0 ? Math.min(cap, Math.floor(n)) : null;
  }
  function intArray(v) {
    if (!Array.isArray(v)) return null;
    /* Number(null)/Number("")/Number(false) are all 0, so junk entries
       used to become a real 0: quiz ids [null] -> [0], retest order
       [null,1] -> [0,1] (a fake complete order). Only numbers and
       numeric strings are ids/positions. */
    /* Cap the stored length too: ids/picked/retest arrays hold one
       lesson's worth (tens), but an uncapped 500k-entry array in a
       backup sanitized verbatim and pushed state over the
       localStorage quota, failing every later save. */
    return v.slice(0, 10000).map(function (x) { return numField(x, 9999); })
      .filter(function (x) { return x !== null; });
  }
  function boolMap(v) {
    if (!isPlainObject(v)) return null;
    var out = {}, kept = 0;
    /* percept/played/shadowed keys are small step indices; cap count
       and key length like objMap, or a backup's 200k-entry (or one
       1MB-key) map rides through and breaks every later save. */
    Object.keys(v).forEach(function (k) {
      if (k !== "__proto__" && k.length <= 200 && v[k] && kept < 10000) {
        out[k] = true; kept++;
      }
    });
    return out;
  }
  function reviewId(kind, id) {
    var cap = kind === "weak" ? 205 : kind === "ledger" ? 64 : 200;
    return capStr(String(id), cap);
  }
  function reviewQueueItems(v) {
    if (!Array.isArray(v)) return null;
    /* Same kind+id twice (stored queue built from duplicate-id wrong
       items) re-grades the same entry and never advances the other. */
    var seenQ = Object.create(null);
    return v.slice(0, 10000).filter(isPlainObject).map(function (it) {
      if (["wrong", "weak", "ledger"].indexOf(it.kind) < 0) return null;
      if (!(typeof it.id === "string" && it.id) &&
          !isFinite(numValue(it.id))) return null;
      var data = {};
      if (isPlainObject(it.data)) {
        ["prompt", "audioText", "answer", "explanation", "category",
         "term", "meaning", "phonetic", "example", "kind"].forEach(function (k) {
          if (typeof it.data[k] === "string") data[k] = capStr(it.data[k], 2000);
        });
        ["options", "accept"].forEach(function (k) {
          var arr = strArray(it.data[k]);
          if (arr) data[k] = arr.slice(0, 20).map(function (x) {
            return capStr(x, 1000); });
        });
        var dataId = numField(it.data.id, 999999);
        if (dataId !== null && it.data.id != null) data.id = dataId;
      }
      /* The queue id must be capped exactly like the record it points
         at, or the two stop matching after a restore: wrong ids cap
         at 200 in the wrong book, weak ids are "weak:" + a term capped
         at 200 (205 total), ledger ids are "ledger:" + a small number.
         Uncapped, a long imported id was pruned as a deleted item and
         its feedback/current pointer lost; numeric ids also never
         strictly matched the string ids in the wrong book. Dedupe
         after capping, so two ids differing only past the cap (one
         record after capping) do not both queue. */
      var rid = reviewId(it.kind, it.id);
      var qkey = it.kind + ":" + rid;
      if (seenQ[qkey]) return null;
      seenQ[qkey] = 1;
      return { kind: it.kind, id: rid, data: data };
    }).filter(Boolean);
  }
  /* Source-lesson days aligned with a term list (carryVocabDays /
     sub.wordDays): a junk entry must become 0 (unknown source) in
     place — dropping it like intArray would shift every later day
     onto the wrong term and teach that term in another lesson's
     sense. Length is forced to the term list's when known. */
  function dayArray(v, len) {
    if (!Array.isArray(v)) return null;
    var out = v.map(function (x) {
      var n = numField(x, 9999); return n === null ? 0 : n;
    });
    if (typeof len === "number") {
      out = out.slice(0, len);
      while (out.length < len) out.push(0);
    } else out = out.slice(0, 10000); /* standalone wordDays: same cap */
    return out;
  }
  /* Term lists inside a breakpoint (vocab words / game queue / missed):
     blank, padded or duplicate terms are not real entries — padded
     terms were pruned as unknown on render, duplicates were taught
     and retested twice, and a blank-only final-lesson breakpoint made
     home claim queued words remained. Trim, drop blanks, dedupe;
     keptIndices aligns a parallel day list, and uniqueBefore(pos)
     remaps a saved position past dropped entries onto the same
     surviving term (a duplicate current term is already done, so it
     lands on the next one). */
  /* With a parallel source-day list, identity is term + day: the same
     spelling taught in two senses (left 左边 / 离开了) is two real
     entries, and deduping by spelling alone dropped one sense on
     every reload/import. Without days, spelling alone still dedupes. */
  function cleanTermList(v, days) {
    var keyOf = function (t, i) {
      return days ? t + "\0" + (days[i] || 0) : t;
    };
    var seen = Object.create(null), list = [], kept = [];
    v.forEach(function (t, i) {
      if (typeof t !== "string") return;
      t = capStr(t.trim(), 200);
      if (!t || seen[keyOf(t, i)] || list.length >= 10000) return;
      seen[keyOf(t, i)] = 1; list.push(t); kept.push(i);
    });
    return { list: list, keptIndices: kept,
      uniqueBefore: function (pos) {
        var s2 = Object.create(null), n = 0;
        for (var i = 0; i < Math.min(pos, v.length); i++) {
          var t = typeof v[i] === "string" ? capStr(v[i].trim(), 200) : "";
          if (t && !s2[keyOf(t, i)]) { s2[keyOf(t, i)] = 1; n++; }
        }
        return n;
      } };
  }
  function sanitizeSub(sub) {
    if (!isPlainObject(sub)) return {};
    var out = {};
    /* Position caps match the 10000 term-list cap, not 999: under a
       heavy review backlog the carry queue lags so far that the last
       lesson's vocab list holds 1600+ words, and that breakpoint is
       meant to split across days — clamping idx/pos (and the *For
       markers that key cached options to them) at 999 sent a learner
       who had passed word 999 back to word 999 on every reopen. */
    [["idx", 10000], ["qIdx", 999], ["pos", 10000], ["seg", 999],
     ["phase", 6], ["stage", 1], ["tries", 99], ["shadow", 99],
     ["shadowSlow", 99], ["shadowNormal", 99], ["exShadow", 99],
     ["done", 999], ["score", 999], ["skipped", 999], ["backlog", 9999],
     ["batchOffset", 9999],
     ["deferred", 9999], ["qWrong", 99], ["dictWrong", 99], ["optsFor", 10000],
     ["quizFor", 10000], ["lettersFor", 10000]].forEach(function (pair) {
      var n = numField(sub[pair[0]], pair[1]);
      if (n !== null && sub[pair[0]] != null) out[pair[0]] = n;
    });
    /* qWrong/dictWrong are miss counters now (second miss reveals +
       records); they used to be booleans, and a legacy true means the
       one miss it represented. Whitelisting dictWrong as boolean (and
       never keeping dictRecorded) reset the dictation count and the
       revealed answer whenever the app was closed mid-dictation. */
    if (sub.qWrong === true) out.qWrong = 1;
    if (sub.dictWrong === true) out.dictWrong = 1;
    ["deadline", "readAt"].forEach(function (k) {
      var n = Number(sub[k]);
      if (isFinite(n) && n > 0) out[k] = n;
    });
    ["secondRound", "reviewing", "retaking", "relearn", "revealed", "showHow",
     "perceptWrong", "quizWrong", "spellWrong", "spellEmpty", "spellWarn",
     "subWrong", "dictRecorded", "dictEmpty", "emptyWarn"].forEach(function (k) {
      if (typeof sub[k] === "boolean") out[k] = sub[k];
    });
    ["guess", "error", "backAnswer", "currentTerm", "skipGuard",
     "contentKey"].forEach(function (k) {
      if (typeof sub[k] === "string") out[k] = capStr(sub[k], 2000);
    });
    if (validDate(sub.queueDate)) out.queueDate = sub.queueDate;
    if (["listen", "spell", "recall"].indexOf(sub.mode) >= 0) out.mode = sub.mode;
    if (isFinite(numValue(sub.currentQ)))
      out.currentQ = numValue(sub.currentQ);
    ["opts", "quizOpts"].forEach(function (k) {
      var arr = strArray(sub[k]);
      if (arr) out[k] = arr.slice(0, 20).map(function (x) {
        return capStr(x, 1000); });
    });
    var wordsDropped = false, wordsAtRetest = false;
    if (Array.isArray(sub.words)) {
      /* Keep wordDays absent when it was absent: the app rebuilds
         lesson-day senses from that, zeros would pin the first sense. */
      var rawWordDays = Array.isArray(sub.wordDays)
        ? (dayArray(sub.wordDays, sub.words.length) || []) : null;
      var cleanedWords = cleanTermList(sub.words, rawWordDays);
      out.words = cleanedWords.list;
      wordsDropped = cleanedWords.list.length !==
        sub.words.filter(function (x) { return typeof x === "string"; }).length;
      if (rawWordDays) {
        out.wordDays = cleanedWords.keptIndices.map(function (i) {
          return rawWordDays[i] || 0;
        });
      }
      if (typeof out.idx === "number") {
        wordsAtRetest = out.idx >= sub.words.length;
        out.idx = wordsAtRetest ? cleanedWords.list.length
          : cleanedWords.uniqueBefore(out.idx);
      }
    } else {
      var wordDays = dayArray(sub.wordDays, undefined);
      if (wordDays) out.wordDays = wordDays;
    }
    if (Array.isArray(sub.missed))
      out.missed = cleanTermList(sub.missed).list;
    /* queue is overloaded: review items (objects) in step 1, game terms
       (strings) in step 8. Keep it homogeneous or the other step crashes. */
    if (Array.isArray(sub.queue)) {
      if (sub.queue.some(isPlainObject)) {
        out.queue = reviewQueueItems(sub.queue);
      } else {
        var cleanedQueue = cleanTermList(sub.queue);
        out.queue = cleanedQueue.list;
        if (typeof out.pos === "number")
          out.pos = out.pos >= sub.queue.length
            ? cleanedQueue.list.length
            : cleanedQueue.uniqueBefore(out.pos);
      }
    }
    var again = reviewQueueItems(sub.again); if (again) out.again = again;
    var ids = intArray(sub.ids); if (ids) out.ids = ids;
    var picked = intArray(sub.picked); if (picked) out.picked = picked;
    if (Array.isArray(sub.letters)) {
      /* Two tiles sharing one i pass the render multiset check, but
         picking either disables both and built can never reach the
         word length — the spell game is stuck forever. Keep one tile
         per i; the shortened list then fails the multiset check and
         the tiles are rebuilt. */
      var seenTile = Object.create(null);
      out.letters = sub.letters.filter(function (x) {
        if (!(isPlainObject(x) && typeof x.c === "string" && x.c.length === 1 &&
          numField(x.i, 9999) !== null)) return false;
        var ti = Math.floor(Number(x.i));
        if (seenTile[ti]) return false;
        seenTile[ti] = 1; return true;
      }).slice(0, 10000)
        .map(function (x) { return { c: x.c, i: Math.floor(Number(x.i)) }; });
    }
    ["percept", "played", "shadowed"].forEach(function (k) {
      var m = boolMap(sub[k]); if (m) out[k] = m;
    });
    /* A retest order indexes the old word list; if cleaning dropped
       entries those indices point at other words. Drop it — at the
       retest point idx is the cleaned count, so a fresh retest is
       built over the survivors; mid-teaching it was stale anyway. */
    if (wordsDropped && isPlainObject(sub.retest)) out.retest = null;
    else if (isPlainObject(sub.retest)) {
      var r = {}, order = intArray(sub.retest.order),
          wrong = intArray(sub.retest.wrong), ropts = strArray(sub.retest.opts);
      if (order) r.order = order;
      if (wrong) r.wrong = wrong;
      if (ropts) r.opts = ropts.slice(0, 20).map(function (x) { return capStr(x, 1000); });
      var rpos = numField(sub.retest.pos, 10000);
      if (rpos !== null && sub.retest.pos != null) r.pos = rpos;
      var rof = numField(sub.retest.optsFor, 10000);
      if (rof !== null && sub.retest.optsFor != null) r.optsFor = rof;
      out.retest = r;
    } else if (sub.retest === null) out.retest = null;
    if (isPlainObject(sub.draft))
      out.draft = { hardWords: (strArray(sub.draft.hardWords) || [])
          .slice(0, 10).map(function (x) { return capStr(x, 200); }),
        pattern: capStr(sub.draft.pattern, 1000),
        cause: capStr(sub.draft.cause, 2000) };
    if (isPlainObject(sub.feedback))
      out.feedback = { ok: sub.feedback.ok === true,
        answer: capStr(sub.feedback.answer, 1000),
        prompt: capStr(sub.feedback.prompt, 2000),
        given: capStr(sub.feedback.given, 1000) };
    else if (sub.feedback === null) out.feedback = null;
    if (isPlainObject(sub.current) &&
        ["wrong", "weak", "ledger"].indexOf(sub.current.kind) >= 0 &&
        typeof sub.current.id === "string")
      out.current = { kind: sub.current.kind,
        id: reviewId(sub.current.kind, sub.current.id),
        answer: capStr(sub.current.answer, 1000),
        prompt: capStr(sub.current.prompt, 2000),
        accept: (strArray(sub.current.accept) || []).slice(0, 20)
          .map(function (x) { return capStr(x, 1000); }),
        skeletonWords: Array.isArray(sub.current.skeletonWords)
          ? strArray(sub.current.skeletonWords).slice(0, 100)
            .map(function (x) { return capStr(x, 200); }) : null };
    return out;
  }
  var STEP_KEYS = ["review", "phoneme", "vocab", "pattern", "listening",
    "reading", "quiz", "game", "notes"];
  var STATE_FIELDS = ["tier", "voice", "lessonsProgress", "reviewSchedule",
    "wrong", "weak", "stats", "quizDone", "notes", "activityDates",
    "carryVocab", "carryVocabDays", "resume", "seeded", "started", "profile", "lastReviewDate",
    "phonemeOffset", "hidePhonetic"];
  function sanitizeState(state, defaults) {
    if (!isPlainObject(state)) return null;
    var out = JSON.parse(JSON.stringify(defaults || {}));
    /* todayStr() builds an Intl formatter; calling it per imported
       wrong/weak/quiz row made a large corrupt backup take seconds.
       One sanitize pass happens on one day: compute it once. */
    var todayOnce = todayStr();
    /* Review intervals top out at 30 days, so a nextDate further out
       (fast-clock device studied, then the clock was corrected, or a
       crafted import) is not a real schedule: kept verbatim the item
       silently dropped out of review for years. Clamp to today+30. */
    var maxNextDate = datePlusDays(todayOnce, 30);
    var capNextDate = function (v) {
      var d = validDate(v);
      return d && d > maxNextDate ? maxNextDate : d;
    };
    /* Pace choice removed (1.2.23): any old tier migrates to the fixed
       normal amount; every other field (progress/resume) is untouched. */
    out.tier = "60";
    if (state.voice === "en-GB" || state.voice === "en-US") out.voice = state.voice;
    /* Symbol-queue offset: keep a real number; absent stays null so the app
       can infer it from old progress instead of resetting to 0 and making
       the user relearn symbols they already finished. */
    var pho = numValue(state.phonemeOffset);
    out.phonemeOffset = isFinite(pho)
      ? Math.min(9999, Math.max(0, Math.floor(pho))) : null;
    out.hidePhonetic = state.hidePhonetic === true;
    ["lessonsProgress", "reviewSchedule", "weak", "quizDone"].forEach(function (k) {
      var m = objMap(state[k],
        (k === "lessonsProgress" || k === "quizDone") ? 1000 : 10000);
      if (m) out[k] = m;
    });
    if (isPlainObject(out.lessonsProgress)) {
      Object.keys(out.lessonsProgress).forEach(function (d) {
        /* Only real step keys, deduped: nine junk/duplicate strings used
           to count as a finished lesson and skip it entirely. The entry
           is rebuilt, not patched: extra fields rode along verbatim, so
           a prog.resume with vocabIndex -1 / "abc" fed startFlow an idx
           that indexes no word and crashed the vocab step on every
           open, and a junk resume.step counted as past-phoneme when
           inferring the symbol offset. Only a real step key with a
           clean index survives. */
        var entry = out.lessonsProgress[d];
        var done = strArray(entry.doneSteps) || [];
        var clean = { doneSteps: STEP_KEYS.filter(function (k) {
          return done.indexOf(k) >= 0;
        }) };
        if (isPlainObject(entry.resume) &&
            STEP_KEYS.indexOf(entry.resume.step) >= 0) {
          var vi = numField(entry.resume.vocabIndex, 10000);
          clean.resume = { step: entry.resume.step,
            vocabIndex: vi === null ? 0 : vi };
        }
        out.lessonsProgress[d] = clean;
      });
    }
    if (isPlainObject(out.reviewSchedule)) {
      Object.keys(out.reviewSchedule).forEach(function (id) {
        var sch = out.reviewSchedule[id];
        if (sch.retired === true) {
          out.reviewSchedule[id] = { stage: 5, nextDate: null, retired: true };
        } else if (validDate(sch.nextDate)) {
          out.reviewSchedule[id] = { stage: clampStage(sch.stage),
            nextDate: capNextDate(sch.nextDate), retired: false };
        } else {
          /* No usable date: drop the entry so the ledger dueDate applies
             again and the item comes due instead of vanishing. */
          delete out.reviewSchedule[id];
        }
      });
    }
    if (isPlainObject(out.quizDone)) {
      Object.keys(out.quizDone).forEach(function (d) {
        var q = out.quizDone[d];
        var total = numValue(q.total), score = numValue(q.score);
        if (!isFinite(total) || total <= 0) { delete out.quizDone[d]; return; }
        /* Counts cap at 1e6 like byCategory below: a corrupt 1e308
           total/score rendered as-is and stopped incrementing. */
        total = Math.min(1000000, Math.floor(total));
        out.quizDone[d] = {
          score: isFinite(score) ? Math.min(total, Math.max(0, Math.floor(score))) : 0,
          total: total,
          /* A quiz cannot have been finished in the future (fast-clock
             sync/import); blank it instead of showing a future date. */
          date: validDate(q.date) && q.date <= todayOnce ? q.date : "",
          /* App-written note is one short line; uncapped, a corrupt
             backup's multi-MB note rendered as a huge DOM and broke
             every later save. */
          note: capStr(q.note, 200)
        };
        if (!out.quizDone[d].note) delete out.quizDone[d].note;
      });
    }
    if (Array.isArray(state.wrong))
      out.wrong = state.wrong.slice(0, 10000).filter(isPlainObject);
    if (isPlainObject(state.stats)) {
      var st = out.stats || {};
      ["quizAttempts", "quizCorrect", "gameAttempts", "gameCorrect"].forEach(function (k) {
        var n = numValue(state.stats[k]);
        /* Same 1e6 cap as byCategory: uncapped, a corrupt backup
           showed 「做题答对 1e+308/1e+308」 and the count never moved. */
        if (isFinite(n) && n >= 0) st[k] = Math.min(1000000, Math.floor(n));
      });
      /* Correct can never exceed attempts: a corrupt backup showed
         "做题 2 道对 99 道" and category rows at NaN% / over 100%. */
      st.quizCorrect = Math.min(st.quizCorrect || 0, st.quizAttempts || 0);
      st.gameCorrect = Math.min(st.gameCorrect || 0, st.gameAttempts || 0);
      if (Array.isArray(state.stats.byCategory)) {
        var byCat = Object.create(null); /* a category named __proto__/toString must be a row, not Object.prototype */
        state.stats.byCategory.forEach(function (c) {
          if (!isPlainObject(c) || typeof c.category !== "string" || !c.category) return;
          var attempts = numField(c.attempts, 1000000),
              correct = numField(c.correct, 1000000);
          if (attempts === null) return;
          var name = capStr(c.category, 30);
          var row = byCat[name] || (byCat[name] =
            { category: name, attempts: 0, correct: 0 });
          /* Merged duplicates cap like the totals above: 50 rows of
             1e6 merged to 5e7, a count that never moves again. */
          row.attempts = Math.min(1000000, row.attempts + attempts);
          row.correct = Math.min(row.attempts,
            row.correct + Math.min(correct || 0, attempts));
        });
        st.byCategory = Object.keys(byCat).slice(0, 1000)
          .map(function (k) { return byCat[k]; })
          .filter(function (c) { return c.attempts > 0; });
      }
      out.stats = st;
    }
    var notes = objMap(state.notes, 1000);
    if (notes) {
      Object.keys(notes).forEach(function (d) {
        notes[d] = {
          hardWords: (strArray(notes[d].hardWords) || []).slice(0, 10)
            .map(function (x) { return capStr(x, 200); }),
          pattern: capStr(notes[d].pattern, 1000),
          cause: capStr(notes[d].cause, 2000)
        };
      });
      out.notes = notes;
    }
    var dates = strArray(state.activityDates);
    if (dates) {
      /* Real dates only, deduped, and not in the future: junk/duplicates
         inflated 已学天数, and a fast-clock device's tomorrow-dated
         activity counted a study day that has not happened yet (the
         progress itself is kept; studying that day for real re-adds it). */
      var seenDay = Object.create(null), today = todayOnce;
      /* Keep the most recent 10000 days (~27 years): an uncapped
         list of every calendar date bloated state past quota. */
      out.activityDates = dates.filter(function (d) {
        return validDate(d) && d <= today && !seenDay[d] && (seenDay[d] = 1);
      }).sort().slice(-10000);
    }
    /* Blank/padded/duplicate carry terms are not queued words: a
       blank-only queue counted as progress and, after the last lesson,
       made home claim words remained and start an empty catch-up.
       Trim, drop blanks, dedupe, and keep source days aligned.
       Identity is term + source day: one spelling queued in two
       senses (left 左边 / 离开了) is two queued words, and deduping
       by spelling alone lost a sense on every reload/import. */
    if (Array.isArray(state.carryVocab)) {
      var rawDays = dayArray(state.carryVocabDays, state.carryVocab.length) || [];
      var seenCarry = Object.create(null), cleanCarry = [], cleanDays = [];
      state.carryVocab.forEach(function (t, i) {
        if (typeof t !== "string") return;
        t = capStr(t.trim(), 200);
        var key = t + "\0" + (rawDays[i] || 0);
        if (!t || seenCarry[key] || cleanCarry.length >= 10000) return;
        seenCarry[key] = 1; cleanCarry.push(t); cleanDays.push(rawDays[i] || 0);
      });
      out.carryVocab = cleanCarry; out.carryVocabDays = cleanDays;
    }
    /* A malformed breakpoint (sub:"x", stepIdx:99) used to crash every
       later open; only a well-shaped resume survives sanitizing, and its
       sub-state is field-cleaned by sanitizeSub (words:"hello" crashed
       the vocab step forever). */
    if (state.resume === null) out.resume = null;
    else if (isPlainObject(state.resume) &&
             numValue(state.resume.day) >= 1 &&
             numValue(state.resume.stepIdx) >= 0 &&
             numValue(state.resume.stepIdx) <= 8 &&
             isPlainObject(state.resume.sub)) {
      out.resume = { day: Math.floor(numValue(state.resume.day)),
        stepIdx: Math.floor(numValue(state.resume.stepIdx)),
        sub: sanitizeSub(state.resume.sub) };
      if (state.resume.insertReview === true) out.resume.insertReview = true;
      var rsi = numField(state.resume.returnStepIdx, 8);
      if (rsi !== null && state.resume.returnStepIdx != null)
        out.resume.returnStepIdx = rsi;
      var rr = state.resume.returnResume;
      if (isPlainObject(rr) && numValue(rr.day) >= 1 &&
          numValue(rr.stepIdx) >= 0 && numValue(rr.stepIdx) <= 8 &&
          isPlainObject(rr.sub))
        out.resume.returnResume = { day: Math.floor(numValue(rr.day)),
          stepIdx: Math.floor(numValue(rr.stepIdx)), sub: sanitizeSub(rr.sub) };
    } else out.resume = null;
    if (isPlainObject(out.weak)) {
      /* Weak entries are keyed by term everywhere in the app (due id
         "weak:<key>", grading looks up S.weak[data.term]). An imported/
         cloud entry whose key differs from its term (hello -> goodbye)
         was graded against a record that does not exist, so its
         schedule never moved and it stayed due forever. Re-key by term;
         two entries for one term merge (counts add, earliest date and
         lowest stage win, active beats conquered/retired). */
      var weakByTerm = {};
      Object.keys(out.weak).forEach(function (t) {
        var raw = out.weak[t];
        /* Rebuild, not patch (like lessonsProgress above): unknown
           fields in an imported/cloud entry rode along verbatim and
           then persisted in localStorage, every backup export and
           every sync upload — a huge junk field could fill storage
           until saves started failing. Only app-written fields stay.
           Whitespace-only term/meaning are truthy strings: a blank term
           came due with a blank answer nobody could ever type, and a
           blank meaning slipped past the dueItems no-meaning guard as
           an unanswerable 「 」 prompt — both rescheduled forever.
           Trim, drop blank terms, blank meaning stays "" (never due). */
        var term = capStr((typeof raw.term === "string" && raw.term.trim()
          ? raw.term : t).trim(), 200);
        if (!term || term === "__proto__") return;
        var status = ["active", "conquered", "retired"].indexOf(raw.status) >= 0
          ? raw.status : "active";
        var count = function (v) {
          /* Cap like stats: two uncapped 1e308 entries for one term
             merged to Infinity, which JSON saves as null. */
          var n = numValue(v);
          return isFinite(n) && n >= 0 ? Math.min(1000000, Math.floor(n)) : 0;
        };
        var w = {
          term: term,
          meaning: capStr(typeof raw.meaning === "string" ? raw.meaning.trim() : "", 500),
          phonetic: capStr(typeof raw.phonetic === "string" ? raw.phonetic.trim() : "", 200),
          status: status,
          streak: count(raw.streak),
          stage: clampStage(raw.stage),
          /* Retired stays retired (no date, never due again); anything
             else with a broken date is due today rather than never. */
          nextDate: status === "retired" ? null
            : (capNextDate(raw.nextDate) || todayOnce),
          wrongCount: count(raw.wrongCount),
          correctCount: count(raw.correctCount)
        };
        /* Own-property lookup: a term like "toString"/"constructor"
           otherwise "merges" into the inherited function and the
           entry vanishes (and mutates that function). */
        var prev = Object.prototype.hasOwnProperty.call(weakByTerm, w.term)
          ? weakByTerm[w.term] : null;
        if (!prev) { weakByTerm[w.term] = w; return; }
        prev.meaning = prev.meaning || w.meaning;
        prev.phonetic = prev.phonetic || w.phonetic;
        prev.streak = Math.max(prev.streak, w.streak);
        prev.wrongCount = Math.min(1000000, prev.wrongCount + w.wrongCount);
        prev.correctCount = Math.min(1000000, prev.correctCount + w.correctCount);
        prev.stage = Math.min(prev.stage, w.stage);
        if (prev.status !== "active" && w.status === "active") prev.status = "active";
        else if (prev.status === "retired" && w.status === "conquered")
          prev.status = "conquered";
        prev.nextDate = prev.status === "retired" ? null
          : [prev.nextDate, w.nextDate].filter(Boolean).sort()[0] || todayOnce;
      });
      out.weak = weakByTerm;
    }
    /* Wrong ids must be unique: review grading find()s by id, so two
       imported/cloud items sharing one (or a generated w-imported-N
       colliding with a real id) meant the second item's schedule never
       moved and it stayed due forever. Later duplicates get a suffix;
       both items and their progress are kept. The next suffix per base id
       is remembered: rescanning from -2 for every duplicate made a corrupt
       backup with tens of thousands of same-id wrong items quadratic and
       froze the tab on import (100k duplicates never finished). */
    var seenWrongId = Object.create(null), dupNext = Object.create(null);
    out.wrong = (out.wrong || []).map(function (w, i) {
      var wid = typeof w.id === "string" && w.id ? capStr(w.id, 200) : "w-imported-" + i;
      if (seenWrongId[wid]) {
        var n = dupNext[wid] || 2;
        while (seenWrongId[wid + "-" + n]) n++;
        dupNext[wid] = n + 1;
        wid = wid + "-" + n;
      }
      seenWrongId[wid] = 1;
      /* Same whitespace trap as weak: prompt/answer "  " are truthy, so
         the item came due blank and unanswerable forever. Trimming also
         lets padded options contain the (trimmed) answer again. */
      var answer = capStr(typeof w.answer === "string" ? w.answer.trim() : "", 1000);
      /* Options that do not contain the answer (old backup / cloud row
         whose snapshot drifted) make the review item impossible: every
         pick is graded wrong, stage resets, and it stays due forever.
         Drop such options so review falls back to typed input, where
         the answer is reachable. Duplicates go too. */
      var seenOpt = Object.create(null), options = (Array.isArray(w.options) ? w.options.slice(0, 20) : [])
        .map(function (x) { return typeof x === "string" ? capStr(x.trim(), 1000) : x; })
        .filter(function (x) {
          return typeof x === "string" && x && !seenOpt[x] && (seenOpt[x] = 1);
        });
      if (options.length && options.indexOf(answer) < 0) options = [];
      return {
        id: wid,
        prompt: capStr(typeof w.prompt === "string" ? w.prompt.trim() : "", 2000),
        audioText: capStr(w.audioText, 2000),
        options: options,
        answer: answer,
        accept: Array.isArray(w.accept) ? w.accept.slice(0, 20)
          .map(function (x) { return typeof x === "string" ? capStr(x.trim(), 1000) : x; })
          .filter(function (x) { return typeof x === "string" && x; }) : [],
        myAnswer: capStr(w.myAnswer, 1000),
        category: capStr(w.category, 100),
        explanation: capStr(w.explanation, 2000),
        stage: clampStage(w.stage),
        nextDate: w.status === "conquered"
          ? (capNextDate(w.nextDate) || null)
          : (capNextDate(w.nextDate) || todayOnce),
        wrongCount: isFinite(numValue(w.wrongCount)) ? Math.min(1000000, Math.max(0, Math.floor(numValue(w.wrongCount)))) : 1,
        status: w.status === "conquered" ? "conquered" : "active"
      };
    }).filter(function (w) { return w.prompt && w.answer; });
    if (typeof state.seeded === "boolean") out.seeded = state.seeded;
    if (typeof state.started === "boolean") out.started = state.started;
    /* A future lastReviewDate (fast-clock sync/import) is not a real
       review day; drop it so the stamp only ever means a day that
       actually happened. */
    if (validDate(state.lastReviewDate) && state.lastReviewDate <= todayOnce)
      out.lastReviewDate = state.lastReviewDate;
    else delete out.lastReviewDate;
    out.profile = normalizeProfile(isPlainObject(state.profile) ? state.profile : out.profile);
    /* _meta is app-written sync bookkeeping (updatedAt only); an
       imported/cloud copy carrying extra fields kept them verbatim in
       storage/exports/uploads forever, same trap as weak above. Keep
       only a parseable updatedAt stamp. */
    out._meta = { updatedAt: isPlainObject(state._meta) &&
      typeof state._meta.updatedAt === "string" &&
      !isNaN(Date.parse(state._meta.updatedAt))
      ? state._meta.updatedAt : null };
    /* Aggregate budget: the per-field/per-collection caps above
       multiply — 9000 wrong rows with 1900-char prompts are each
       under their caps and the backup file is under the 20MB import
       limit, yet sanitized state was ~18MB, far over the ~5MB
       localStorage quota: import alerted 恢复好了, save() threw, and
       closing the app silently reverted to the old progress. Real
       app-written state (180 lessons, ~1.7k terms, 200k avatar) is
       well under this budget, so only corrupt/crafted bulk is
       trimmed: halve the largest bulk collection (newest kept;
       carryVocab keeps its queue head with days aligned, a giant
       resume breakpoint is dropped whole) until the whole state
       fits. Core fields (lessonsProgress/quizDone/profile/stats)
       are never trimmed — losing some bulk rows beats losing the
       entire save on close. */
    var BUDGET = 3800000;
    var total = JSON.stringify(out).length;
    while (total > BUDGET) {
      var bulk = [
        ["wrong", out.wrong], ["weak", out.weak], ["notes", out.notes],
        ["reviewSchedule", out.reviewSchedule],
        ["carryVocab", out.carryVocab],
        ["activityDates", out.activityDates], ["resume", out.resume]
      ];
      var worst = null, worstSize = 0;
      bulk.forEach(function (pair) {
        if (!pair[1]) return;
        var n = Array.isArray(pair[1]) ? pair[1].length
          : Object.keys(pair[1]).length;
        if (!n && pair[0] !== "resume") return;
        var size = JSON.stringify(pair[1]).length;
        if (size > worstSize) { worstSize = size; worst = pair[0]; }
      });
      if (!worst || worstSize <= 2) break;
      if (worst === "resume") out.resume = null;
      else if (worst === "carryVocab") {
        var keepHead = Math.ceil(out.carryVocab.length / 2);
        out.carryVocab = out.carryVocab.slice(0, keepHead);
        out.carryVocabDays = (out.carryVocabDays || []).slice(0, keepHead);
      } else if (Array.isArray(out[worst])) {
        out[worst] = out[worst].slice(Math.ceil(out[worst].length / 2));
      } else {
        var keys = Object.keys(out[worst]);
        var kept = {};
        keys.slice(Math.ceil(keys.length / 2)).forEach(function (k) {
          kept[k] = out[worst][k];
        });
        out[worst] = kept;
      }
      total = JSON.stringify(out).length;
    }
    return out;
  }
  /* Plausible type per state field, for recognizing a real backup.
     Counting key names alone let another app's JSON export that merely
     shares generic keys (profile/notes/stats) — or junk-typed fields —
     pass as a backup: it sanitized to an empty state, "restored"
     successfully, and replaced current progress with nothing. A real
     export always carries nearly every field with these types (even
     the oldest ones), so require several of them, correctly typed. */
  var FIELD_TYPES = { tier: "string", voice: "string",
    lessonsProgress: "object", reviewSchedule: "object", wrong: "array",
    weak: "object", stats: "object", quizDone: "object", notes: "object",
    activityDates: "array", carryVocab: "array", carryVocabDays: "array",
    resume: "objectOrNull", seeded: "boolean", started: "boolean",
    profile: "object", lastReviewDate: "string",
    phonemeOffset: "numberOrNull", hidePhonetic: "boolean" };
  function fieldTypeOk(k, v) {
    switch (FIELD_TYPES[k]) {
      case "array": return Array.isArray(v);
      case "object": return isPlainObject(v);
      case "objectOrNull": return v === null || isPlainObject(v);
      case "numberOrNull": return v === null ||
        (typeof v === "number" && isFinite(v));
      default: return typeof v === FIELD_TYPES[k];
    }
  }
  /* A backup that passed through a Windows editor can come back saved
     as "Unicode" (UTF-16LE/BE, with or without BOM) instead of UTF-8:
     file.text() decodes it as UTF-8, every other byte is NUL, and
     JSON.parse rejects a perfectly good backup as "not a backup".
     Sniff the BOM (or the NUL beside the opening brace) and decode
     UTF-16 by hand so old engines agree; UTF-8 goes through
     TextDecoder when present. Content validation in parseBackup
     still guards progress either way. */
  function decodeBackupText(bytes) {
    if (!bytes) return "";
    var b = bytes;
    if (typeof ArrayBuffer !== "undefined" && b instanceof ArrayBuffer)
      b = new Uint8Array(b);
    if (!b || typeof b.length !== "number") return "";
    var start = 0, utf16 = null, utf32 = null;
    /* UTF-32 first: its LE BOM (FF FE 00 00) starts with the UTF-16LE
       BOM, and a no-BOM UTF-32LE opening brace (7B 00 00 00) reads as
       a UTF-16LE brace — either way the old sniff decoded a good
       backup (re-saved as UTF-32 by an editor) into NULs and import
       rejected it as "not a backup". */
    if (b.length >= 4 && b[0] === 0xFF && b[1] === 0xFE &&
        b[2] === 0 && b[3] === 0) { utf32 = "le"; start = 4; }
    else if (b.length >= 4 && b[0] === 0 && b[1] === 0 &&
        b[2] === 0xFE && b[3] === 0xFF) { utf32 = "be"; start = 4; }
    else if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE) { utf16 = "le"; start = 2; }
    else if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF) { utf16 = "be"; start = 2; }
    else {
      /* No BOM UTF-32: leading units must be ASCII whitespace (or the
         brace) with three NULs beside each, in one byte order. A
         UTF-16 file cannot pass: its second unit puts a non-NUL where
         UTF-32 needs a NUL. */
      for (var e32 = 0; e32 < 2 && !utf32; e32++) {
        /* No unit cap: import already refuses files over 20MB, and a
           fixed cap (4096) made a backup with more leading blank
           lines than that decode as NULs and read as "not a backup"
           while one line fewer restored fine. The scan breaks on
           the first non-whitespace unit either way. */
        for (var u32 = 0; (u32 + 1) * 4 <= b.length; u32++) {
          var o = u32 * 4;
          var c32 = e32 === 0 ? b[o] : b[o + 3];
          var z1 = e32 === 0 ? b[o + 1] : b[o + 2];
          var z2 = e32 === 0 ? b[o + 2] : b[o + 1];
          var z3 = e32 === 0 ? b[o + 3] : b[o];
          if (z1 !== 0 || z2 !== 0 || z3 !== 0) break;
          if (c32 === 0x7B) { utf32 = e32 === 0 ? "le" : "be"; break; }
          if (c32 !== 0x20 && c32 !== 0x09 && c32 !== 0x0A && c32 !== 0x0D)
            break;
        }
      }
    }
    if (!utf32 && !utf16 && start === 0) {
      /* No BOM: the opening brace may not be the very first unit — an
         editor can leave a blank line / spaces before it, and JSON
         allows that leading whitespace. Sniffing only unit 0 missed
         those files: the NULs decoded as valid UTF-8 and JSON.parse
         then rejected a good backup. Walk the leading units (caps
         of 16, then 4096, still missed files with more blank lines
         than that; import's 20MB limit bounds the scan): every
         one must be ASCII whitespace (or the brace) with a NUL beside
         it, in one consistent byte order, before calling it UTF-16. */
      for (var endian = 0; endian < 2 && !utf16; endian++) {
        for (var u = 0; (u + 1) * 2 <= b.length; u++) {
          var lo = endian === 0 ? b[u * 2] : b[u * 2 + 1];
          var hi = endian === 0 ? b[u * 2 + 1] : b[u * 2];
          if (hi !== 0) break;
          if (lo === 0x7B) { utf16 = endian === 0 ? "le" : "be"; break; }
          if (lo !== 0x20 && lo !== 0x09 && lo !== 0x0A && lo !== 0x0D)
            break;
        }
      }
    }
    if (!utf16 && b.length >= 3 &&
        b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF)
      start = 3;
    var out = "";
    if (utf32) {
      var parts = [];
      for (var i32 = start; i32 + 3 < b.length; i32 += 4) {
        var cp32 = utf32 === "le"
          ? (b[i32] | (b[i32 + 1] << 8) | (b[i32 + 2] << 16) |
             (b[i32 + 3] << 24)) >>> 0
          : ((b[i32] << 24) | (b[i32 + 1] << 16) | (b[i32 + 2] << 8) |
             b[i32 + 3]) >>> 0;
        if (cp32 > 0x10FFFF || (cp32 >= 0xD800 && cp32 <= 0xDFFF))
          parts.push("\uFFFD");
        else if (cp32 < 0x10000) parts.push(String.fromCharCode(cp32));
        else {
          var v32 = cp32 - 0x10000;
          parts.push(String.fromCharCode(0xD800 + (v32 >> 10),
            0xDC00 + (v32 & 0x3FF)));
        }
        if (parts.length >= 8192) { out += parts.join(""); parts = []; }
      }
      if (parts.length) out += parts.join("");
    } else if (utf16) {
      var units = [];
      for (var i = start; i + 1 < b.length; i += 2) {
        units.push(utf16 === "le" ? b[i] | (b[i + 1] << 8)
          : (b[i] << 8) | b[i + 1]);
        if (units.length >= 8192) {
          out += String.fromCharCode.apply(null, units); units = [];
        }
      }
      if (units.length) out += String.fromCharCode.apply(null, units);
    } else if (typeof TextDecoder !== "undefined") {
      var slice = typeof Uint8Array !== "undefined" &&
          b instanceof Uint8Array
        ? b.subarray(start) : new Uint8Array(
            Array.prototype.slice.call(b, start));
      try {
        out = new TextDecoder("utf-8", { fatal: true }).decode(slice);
      } catch (e) {
        /* Not valid UTF-8. A backup re-saved by a Chinese Windows
           editor as "ANSI" is GBK: lossy UTF-8 kept the ASCII JSON
           structure, so import "succeeded" with nickname/notes
           silently garbled into U+FFFD. GB18030 (the GBK superset
           every browser decoder ships) only gets the file when it
           decodes strictly clean — a genuine UTF-8 backup, even a
           corrupted one, does not — and anything else falls back to
           the old lossy UTF-8, so parseBackup still decides. */
        try {
          out = new TextDecoder("gb18030", { fatal: true }).decode(slice);
        } catch (e2) {
          out = new TextDecoder("utf-8").decode(slice);
        }
      }
    } else {
      /* No TextDecoder (very old engine): decode UTF-8 by hand,
         invalid bytes become U+FFFD like file.text() would. */
      var j = start;
      while (j < b.length) {
        var c = b[j], cp = null, len = 0;
        if (c < 0x80) { cp = c; len = 1; }
        else if (c >= 0xC2 && c <= 0xDF && j + 1 < b.length &&
            (b[j + 1] & 0xC0) === 0x80) {
          cp = ((c & 0x1F) << 6) | (b[j + 1] & 0x3F); len = 2;
        } else if (c >= 0xE0 && c <= 0xEF && j + 2 < b.length &&
            (b[j + 1] & 0xC0) === 0x80 && (b[j + 2] & 0xC0) === 0x80) {
          cp = ((c & 0x0F) << 12) | ((b[j + 1] & 0x3F) << 6) |
            (b[j + 2] & 0x3F); len = 3;
        } else if (c >= 0xF0 && c <= 0xF4 && j + 3 < b.length &&
            (b[j + 1] & 0xC0) === 0x80 && (b[j + 2] & 0xC0) === 0x80 &&
            (b[j + 3] & 0xC0) === 0x80) {
          cp = ((c & 0x07) << 18) | ((b[j + 1] & 0x3F) << 12) |
            ((b[j + 2] & 0x3F) << 6) | (b[j + 3] & 0x3F); len = 4;
        }
        if (cp === null || cp > 0x10FFFF ||
            (cp >= 0xD800 && cp <= 0xDFFF)) { out += "\uFFFD"; j++; }
        else if (cp < 0x10000) { out += String.fromCharCode(cp); j += len; }
        else {
          cp -= 0x10000;
          out += String.fromCharCode(0xD800 + (cp >> 10),
            0xDC00 + (cp & 0x3FF));
          j += len;
        }
      }
    }
    return out.replace(/^\uFEFF/, "");
  }
  function parseBackup(data, defaults) {
    if (!isPlainObject(data)) return null;
    var state = isPlainObject(data.state) ? data.state
      : ("state" in data ? null : data);
    if (!state) return null;
    var known = STATE_FIELDS.filter(function (k) {
      return k in state && fieldTypeOk(k, state[k]);
    }).length;
    if (known < 6) return null; /* not one of our backups: refuse, keep progress */
    return sanitizeState(state, defaults);
  }
  var api = { isConfigured: isConfigured, normalizeConfig: normalizeConfig,
    defaultProfile: defaultProfile, normalizeProfile: normalizeProfile,
    computeStats: computeStats, sanitizeState: sanitizeState,
    parseBackup: parseBackup, decodeBackupText: decodeBackupText,
    hasProgress: hasProgress, decideSync: decideSync,
    cleanState: cleanState, sameState: sameState };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.IeltsSync = api;
})(typeof window !== "undefined" ? window : globalThis);
