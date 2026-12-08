# Working notes for this repo

- The developer's "הדמיית כניסה ראשונה" (`demoFirstRun` in app.js) must always mirror the real first-run flow.
  Whenever the entry flow changes (install page `instRoute`, login `v-login`, join/setup `v-setup`, welcome/tour,
  notification ask, or any new screen a new commander passes through), update `demoFirstRun`'s steps in the same commit.
  The demo shows the real screens live, so only the list of steps and their captions need keeping in sync.
- Every animation must follow the 12 principles of animation. Use the motion tokens in the "MOTION SYSTEM" block at the
  end of index.html's CSS (--m-ease / --m-out / --m-spring, --m-xs/s/m/l) and the `wa()` helper in app.js for scripted
  animations (it picks the curve). No linear motion, no new ad-hoc cubic-beziers.
