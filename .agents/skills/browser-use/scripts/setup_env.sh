#!/bin/bash
# Build up LD_LIBRARY_PATH so Playwright-managed browsers (Chromium, Firefox,
# WebKit) can find native libraries that live in the Nix store rather than on
# the default linker path. The browser binaries are downloaded by Playwright
# itself (not built against nixpkgs), so they look for shared objects at
# canonical /usr/lib paths that do not exist on NixOS.
#
# Required libs by browser:
#   - Chromium: libgbm (mesa)
#   - WebKit:   libgbm, libatomic (gcc runtime), libharfbuzz-icu (harfbuzzFull)
#
# nix-build evaluations take ~40s combined, so we cache the resolved store
# paths to ~/.cache/playwright-nix-libs.env and re-resolve only when missing
# or stale (i.e. when the cached store path no longer exists).
CACHE_FILE="${HOME}/.cache/playwright-nix-libs.env"
mkdir -p "$(dirname "$CACHE_FILE")"

resolve_and_cache() {
  local mode="$1"   # "attr" or "expr"
  local key="$2"
  local var="$3"
  local current="${!var}"
  if [ -n "$current" ] && [ -d "$current/lib" ]; then
    return 0
  fi
  local path
  if [ "$mode" = "attr" ]; then
    path=$(nix-build '<nixpkgs>' -A "$key" --no-out-link 2>/dev/null)
  else
    path=$(nix-build -E "$key" --no-out-link 2>/dev/null)
  fi
  if [ -n "$path" ] && [ -d "$path/lib" ]; then
    printf '%s=%q\n' "$var" "$path" >>"$CACHE_FILE"
    eval "$var=\"\$path\""
  else
    echo "WARNING: Could not resolve nix $mode '$key'."
    return 1
  fi
}

# Load any previously-cached store paths.
if [ -f "$CACHE_FILE" ]; then
  # shellcheck disable=SC1090
  . "$CACHE_FILE"
fi

resolve_and_cache attr libgbm             PW_LIBGBM_PATH
# WebKit-only deps. Harmless for Chromium/Firefox.
resolve_and_cache attr "stdenv.cc.cc.lib" PW_LIBGCC_PATH
resolve_and_cache attr harfbuzzFull       PW_HARFBUZZICU_PATH
# WebKit links against libjpeg.so.8 (libjpeg-turbo built with API 8).
# Nixpkgs default libjpeg-turbo ships .so.62; the API-8 variant needs an
# override expression rather than a plain attribute path.
resolve_and_cache expr \
  'with import <nixpkgs> {}; (libjpeg.override { enableJpeg8 = true; }).out' \
  PW_LIBJPEG8_PATH

for path in "$PW_LIBGBM_PATH" "$PW_LIBGCC_PATH" "$PW_HARFBUZZICU_PATH" "$PW_LIBJPEG8_PATH"; do
  if [ -n "$path" ] && [ -d "$path/lib" ]; then
    case ":$LD_LIBRARY_PATH:" in
      *":$path/lib:"*) ;;
      *) export LD_LIBRARY_PATH="$path/lib:$LD_LIBRARY_PATH" ;;
    esac
  fi
done

# WebKit's bundled MiniBrowser wrapper script hard-overwrites LD_LIBRARY_PATH
# (it sets it to just `${MYDIR}/lib:${MYDIR}/sys/lib`), which clobbers the Nix
# paths we just added and causes WebKit to fail to find libatomic and
# libharfbuzz-icu. Patch the wrapper in place to PREPEND its dirs onto the
# inherited LD_LIBRARY_PATH instead of replacing it.
patch_webkit_wrapper() {
  local wrapper="$1"
  [ -f "$wrapper" ] || return 0
  if grep -q 'PRESERVE_PARENT_LD_LIBRARY_PATH' "$wrapper"; then
    return 0
  fi
  # The only line we need to change is the LD_LIBRARY_PATH=... assignment.
  # Append `:${LD_LIBRARY_PATH}` so the parent's value is preserved.
  sed -i \
    -e 's|^export LD_LIBRARY_PATH="\${MYDIR}/lib:\${MYDIR}/sys/lib"$|# PRESERVE_PARENT_LD_LIBRARY_PATH\nexport LD_LIBRARY_PATH="${MYDIR}/lib:${MYDIR}/sys/lib:${LD_LIBRARY_PATH}"|' \
    "$wrapper"
}

PLAYWRIGHT_CACHE="${PLAYWRIGHT_BROWSERS_PATH:-${HOME}/.cache/ms-playwright}"
if [ ! -d "$PLAYWRIGHT_CACHE" ]; then
  PLAYWRIGHT_CACHE="${PWD}/.cache/ms-playwright"
fi
for wrapper in "$PLAYWRIGHT_CACHE"/webkit-*/minibrowser-*/MiniBrowser; do
  patch_webkit_wrapper "$wrapper"
done

echo "Playwright LD_LIBRARY_PATH set (libgbm + libatomic + harfbuzz-icu)."
