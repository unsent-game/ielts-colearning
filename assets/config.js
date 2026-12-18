/* Cloud account config (Supabase free tier, project ielts-colearning,
   Singapore region, created 2026-12-18 with the dedicated mailbox).
   - SUPABASE_ANON_KEY is the "anon public" key. It is safe to publish ONLY
     because Row Level Security is enabled (supabase/schema.sql): every
     account can read/write only its own row.
   - NEVER put the service_role key here or anywhere in this repo: it
     bypasses RLS and would expose everyone's data. */
window.IELTS_CONFIG = {
  // Cloud content host for the native APK/IPA shell: lessons/quiz/version
  // JSON are fetched from <CONTENT_BASE_URL>content/*.json network-first,
  // so new lessons update without reinstalling. Web/PWA mode ignores this
  // (same-origin relative fetch, no double-fetch). Also used as the auth
  // email-confirmation / password-reset redirect target.
  CONTENT_BASE_URL: "https://unsent-game.github.io/ielts-colearning/",
  SUPABASE_URL: "https://grnvbizmealinqskuplg.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdybnZiaXptZWFsaW5xc2t1cGxnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1NjA2NzksImV4cCI6MjExMzEzNjY3OX0.M-nx_1BG--D793jlcCkIH6NEPaD15Bxxhz74rh2p_4Q"
};
