# Playwright browsers on Replit

## Symptom

A headless-browser agent (PIXEL testing subagent, e2e tests, `browser-use`,
mockup screenshot tools) hangs or fails with one of:

- `Executable doesn't exist at /home/runner/workspace/.cache/ms-playwright/chromium-*/chrome-linux/chrome`
- `Please run the following command to download new browsers: npx playwright install`
- `error while loading shared libraries: libgbm.so.1: cannot open shared object file`
- (WebKit-only) `error while loading shared libraries: libatomic.so.1` /
  `libharfbuzz-icu.so.0` / `libjpeg.so.8: cannot open shared object file`

## Root cause

Replit's NixOS container does **not** ship Playwright browser binaries by
default, and a fresh checkpoint / rollback wipes `.cache/ms-playwright/`. The
nix-store chromium exposed via `$REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE` is
older than what `playwright@1.58` expects, so launching it produces a `GLIBC`
version error. We therefore need Playwright's own download.

`npx playwright install --with-deps` fails because installing system libs
requires sudo, which is not available in Replit. The libs we need live in
`nixpkgs` and have to be added to `LD_LIBRARY_PATH` at launch time instead.

## Fix (one-time, then automated)

```bash
# 1. Download the browsers (skips the sudo-required system-deps validation)
PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 \
  npx playwright install chromium firefox webkit

# 2. Wire up LD_LIBRARY_PATH and patch the WebKit wrapper.
source .agents/skills/browser-use/scripts/setup_env.sh
```

After step 1, browsers live in `./.cache/ms-playwright/`. Step 2 does two
things:

1. Prepends the relevant nix-store `/lib` directories to `LD_LIBRARY_PATH`:
   - `mesa-libgbm` (Chromium needs `libgbm.so.1`)
   - `gcc-lib` (WebKit needs `libatomic.so.1`)
   - `harfbuzzFull` (WebKit needs `libharfbuzz-icu.so.0`)
   - `libjpeg-turbo` built with `enableJpeg8 = true` (WebKit needs `libjpeg.so.8`)
2. Idempotently patches `.cache/ms-playwright/webkit-*/minibrowser-*/MiniBrowser`
   so its hard-coded `LD_LIBRARY_PATH=…` *prepends* its bundle dirs onto the
   inherited value instead of replacing it. Without this patch the nix-store
   paths from step 1 are clobbered before MiniBrowser starts.

Resolved nix-store paths are cached to `~/.cache/playwright-nix-libs.env`, so
the second `source` of `setup_env.sh` runs in <100ms instead of repeating the
~40s nix evaluation.

## Prevention

- `scripts/post-merge.sh` runs the install automatically on every merge if a
  Playwright dependency is detected and the browser cache is missing — this
  covers fresh containers, rollbacks, and new checkouts. It also re-sources
  `setup_env.sh` after every merge so the WebKit wrapper patch is re-applied
  if `.cache/ms-playwright/` was re-downloaded.
- E2E tests (see `tests/e2e/applayout-header.test.ts`) already prefer
  `$REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE` when set, so they keep working
  even if the download is partially wiped.
- Agents that drive Chromium/Firefox/WebKit directly should `source
  .agents/skills/browser-use/scripts/setup_env.sh` before launching.

## System dependencies

The Replit System Dependencies pane (`.replit` → `[nix]` → `packages`) must
include the following on top of the existing `alsa-lib`, `mesa`, GTK, X11,
etc. additions. These are added automatically by Task #316 and pinned in
`.replit`:

```
enchant, woff2, libmanette, hyphen, flite, libevent, libsecret, libavif,
libwebp, libvpx, libopus, gtk4, libepoxy, gdk-pixbuf, x264, libxslt, libxml2,
harfbuzz, icu, icu74, sqlite, harfbuzzFull, libgcc,
gst_all_1.{gstreamer, gst-plugins-base, gst-plugins-good, gst-plugins-bad, gst-libav}
```

If you ever see a fresh `libXXX.so.N: cannot open shared object file` error
from WebKit, the file is usually in nixpkgs — add the attribute via
`installSystemDependencies()` and extend `setup_env.sh` to put its `/lib` on
`LD_LIBRARY_PATH`.

## Verifying

```bash
source .agents/skills/browser-use/scripts/setup_env.sh
PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 node -e "
  (async () => {
    for (const name of ['chromium', 'firefox', 'webkit']) {
      const b = await require('playwright')[name].launch({ headless: true });
      console.log(name, b.version());
      await b.close();
    }
  })();
"
```

Should print something like:

```
chromium 145.0.7632.6
firefox 146.0.1
webkit 26.0
```

All three browsers — including WebKit — launch cleanly on this container.
