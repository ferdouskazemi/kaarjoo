#!/usr/bin/env bash
# Checks the built universal macOS app on a Mac (CI), the way a first run on a person's Mac would
# exercise it. Nobody has run Kaarjoo on a real Mac yet (2026-12-07), so this is the stand-in:
#   1. the disk image opens and holds the app;
#   2. the app, its Node runtime and the local-AI library exist for both chips;
#   3. the whole app carries a valid (ad-hoc) signature, without which macOS calls a downloaded
#      copy "damaged";
#   4. with the app's own Node, the engine answers, reads synthetic résumés and loads the local-AI
#      library, natively (Apple Silicon) and through Rosetta (Intel code);
#   5. the app itself opens and stays open, natively and through Rosetta, with its engine running.
# Results, logs and screenshots go to eval/smoke-artifacts/mac-app-check/. Exits 1 if any check fails.
#
# Usage: scripts/mac-app-check.sh [Kaarjoo.app] [Kaarjoo.dmg]   (default: the freshly built ones)
# On an Intel Mac only the Intel code can run, so the Apple Silicon runs are skipped there.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/eval/smoke-artifacts/mac-app-check"
BUNDLE_DIR="$ROOT/apps/desktop/src-tauri/target/universal-apple-darwin/release/bundle"
rm -rf "$OUT" && mkdir -p "$OUT"
FAILED=0
pass() { echo "PASS: $*" | tee -a "$OUT/summary.txt"; }
fail() { echo "::error::FAIL: $*"; echo "FAIL: $*" >> "$OUT/summary.txt"; FAILED=1; }
section() { echo; echo "== $* =="; }

APP="${1:-$(ls -d "$BUNDLE_DIR"/macos/*.app 2>/dev/null | head -1)}"
DMG="${2:-$(ls "$BUNDLE_DIR"/dmg/*.dmg 2>/dev/null | head -1)}"
if [ "$(uname -m)" = "arm64" ]; then ARCHES=(arm64 x86_64); else ARCHES=(x86_64); fi
echo "This Mac: $(uname -m), macOS $(sw_vers -productVersion); runs: ${ARCHES[*]}"
if [ -z "$APP" ]; then
  fail "no .app given or under $BUNDLE_DIR/macos"
  exit 1
fi
MACOS_DIR="$APP/Contents/MacOS"
MAIN="$MACOS_DIR/kaarjoo-desktop"
NODE="$MACOS_DIR/node"
ENGINE="$APP/Contents/Resources/engine"
echo "App: $APP"
ls -la "$MACOS_DIR" | tee "$OUT/macos-dir.txt"

section "1. Disk image"
if [ -n "$DMG" ]; then
  MNT="$(mktemp -d)"
  if hdiutil attach -nobrowse -readonly -mountpoint "$MNT" "$DMG" > /dev/null; then
    if ls "$MNT"/*.app > /dev/null 2>&1; then pass "disk image opens and holds $(basename "$MNT"/*.app) ($(du -h "$DMG" | cut -f1))"; else fail "disk image has no app"; fi
    hdiutil detach "$MNT" > /dev/null || true
  else
    fail "disk image does not open"
  fi
else
  fail "no .dmg under $BUNDLE_DIR/dmg"
fi

section "2. Both chips"
for bin in "$MAIN" "$NODE"; do
  archs="$(lipo -archs "$bin" 2>&1)"
  if [[ "$archs" == *x86_64* && "$archs" == *arm64* ]]; then pass "$(basename "$bin"): $archs"; else fail "$(basename "$bin") holds only: $archs"; fi
done
for pkg in mac-arm64-metal mac-x64; do
  if [ -f "$ENGINE/node_modules/@node-llama-cpp/$pkg/package.json" ]; then pass "local-AI library @node-llama-cpp/$pkg"; else fail "local-AI library @node-llama-cpp/$pkg missing"; fi
done

section "3. Signature"
codesign -dv --verbose=4 "$APP" > "$OUT/codesign-info.txt" 2>&1 || true
cat "$OUT/codesign-info.txt"
if codesign --verify --deep --strict --verbose=2 "$APP" > "$OUT/codesign-verify.txt" 2>&1; then
  pass "app signature is valid ($(grep -m1 '^Signature=' "$OUT/codesign-info.txt" || echo 'Signature=?'))"
else
  fail "app signature is not valid: $(tail -3 "$OUT/codesign-verify.txt" | tr '\n' ' ')"
fi
for bin in "$MAIN" "$NODE"; do
  if codesign --verify --strict "$bin" > /dev/null 2>&1; then pass "$(basename "$bin") is signed"; else fail "$(basename "$bin") is not signed"; fi
done
# Without an Apple Developer ID, Gatekeeper rejects the app until the person allows it in System
# Settings > Privacy & Security > Open Anyway. Recorded, not a failure.
spctl --assess --type execute -vv "$APP" > "$OUT/gatekeeper.txt" 2>&1 || true
echo "Gatekeeper: $(tr '\n' ' ' < "$OUT/gatekeeper.txt")"

section "4. Engine with the app's own Node"
# On Apple Silicon, Intel code runs through Rosetta; install it if this Mac lacks it.
if [ "$(uname -m)" = "arm64" ] && ! arch -x86_64 /usr/bin/true 2> /dev/null; then
  softwareupdate --install-rosetta --agree-to-license > /dev/null 2>&1 || echo "(Rosetta could not be installed)"
fi
RESUMES=("$ROOT/eval/fixtures/discovery-resumes/devops_en.pdf" "$ROOT/eval/fixtures/discovery-resumes/backend_go_en.docx")
WORK="$(mktemp -d)"
for arch in "${ARCHES[@]}"; do
  if arch "-$arch" "$NODE" "$ROOT/scripts/mac-engine-check.mjs" "$ENGINE" "$WORK" "${RESUMES[@]}" > "$OUT/engine-$arch.json" 2> "$OUT/engine-$arch.stderr.txt"; then
    pass "engine on $arch: $(tail -1 "$OUT/engine-$arch.json")"
  else
    fail "engine on $arch: $(tail -1 "$OUT/engine-$arch.json") $(tail -5 "$OUT/engine-$arch.stderr.txt" | tr '\n' ' ')"
  fi
done

section "5. The app opens and stays open"
DATA_DIR="$HOME/Library/Application Support/com.kaarjoo.desktop"
for arch in "${ARCHES[@]}"; do
  arch "-$arch" "$MAIN" > "$OUT/app-$arch.stdout.txt" 2>&1 &
  pid=$!
  sleep 45
  screencapture -x "$OUT/screen-$arch.png" 2> /dev/null || echo "(no screenshot on this runner)"
  if kill -0 "$pid" 2> /dev/null; then
    pass "app ($arch) still open after 45 s"
    if pgrep -f "$MACOS_DIR/node" > /dev/null; then pass "engine ($arch) running beside the app"; else fail "engine ($arch) not running beside the app"; fi
  else
    wait "$pid"
    fail "app ($arch) closed within 45 s (exit $?): $(tail -5 "$OUT/app-$arch.stdout.txt" | tr '\n' ' ')"
  fi
  # Force-quit, as Force Quit or a crash does: the engine must not stay behind holding memory
  # (an AI model takes 2-4 GB; the first tester's Mac has 8 GB).
  if kill -0 "$pid" 2> /dev/null; then
    kill -KILL "$pid" 2> /dev/null || true
    for _ in $(seq 1 15); do pgrep -f "$MACOS_DIR/node" > /dev/null || break; sleep 1; done
    if pgrep -f "$MACOS_DIR/node" > /dev/null; then fail "engine ($arch) kept running after the app was force-quit"; else pass "engine ($arch) stopped when the app was force-quit"; fi
  fi
  pkill -KILL -f "$MACOS_DIR/node" 2> /dev/null || true
  wait "$pid" 2> /dev/null || true
done
if [ -d "$DATA_DIR/logs" ]; then
  cp "$DATA_DIR"/logs/*.log "$OUT/" 2> /dev/null || true
  if grep -hq "migrations applied successfully" "$DATA_DIR"/logs/kaarjoo*.log; then pass "database created and opened"; else fail "database not opened (see logs)"; fi
  if grep -hqi "panic" "$DATA_DIR"/logs/*.log; then fail "the app logged a panic: $(grep -hi -m2 panic "$DATA_DIR"/logs/*.log | tr '\n' ' ')"; fi
else
  fail "the app wrote no logs at $DATA_DIR/logs"
fi

echo
echo "== Summary =="
cat "$OUT/summary.txt"
exit "$FAILED"
