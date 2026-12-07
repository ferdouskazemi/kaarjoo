#!/usr/bin/env bash
# Installs Kaarjoo on a Mac the way a person does after downloading it, then runs the app check on
# the installed copy (2026-12-07, before the first tester on a real Mac):
#   1. marks the disk image as downloaded from the internet (the quarantine flag a browser sets);
#   2. opens it and copies Kaarjoo.app into /Applications, as dragging it in Finder does;
#   3. checks that macOS would ask to allow the app ("Open Anyway"), not call it damaged: the copy
#      keeps a valid signature, and Gatekeeper's refusal is about the missing Apple Developer ID;
#   4. clears the flag, as allowing the app in System Settings does, and runs mac-app-check.sh on
#      /Applications/Kaarjoo.app.
#
# Usage: scripts/mac-install-check.sh <folder or .dmg>   (the folder is searched for a .dmg)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/eval/smoke-artifacts/mac-install-check"
rm -rf "$OUT" && mkdir -p "$OUT"
FAILED=0
pass() { echo "PASS: $*" | tee -a "$OUT/summary.txt"; }
fail() { echo "::error::FAIL: $*"; echo "FAIL: $*" >> "$OUT/summary.txt"; FAILED=1; }

SRC="${1:?usage: mac-install-check.sh <folder or .dmg>}"
if [ -d "$SRC" ]; then DMG="$(find "$SRC" -name '*.dmg' | head -1)"; else DMG="$SRC"; fi
if [ -z "$DMG" ] || [ ! -f "$DMG" ]; then
  fail "no .dmg in $SRC"
  exit 1
fi
echo "Disk image: $DMG"
echo "This Mac: $(uname -m), macOS $(sw_vers -productVersion)"

# 1. Downloaded from the internet: the flag Safari, Chrome and other browsers set.
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;$(uuidgen)" "$DMG"
xattr -p com.apple.quarantine "$DMG" > /dev/null && pass "disk image carries the downloaded-from-the-internet flag"

# 2. Open the disk image and copy the app into Applications.
MNT="$(mktemp -d)"
if ! hdiutil attach -nobrowse -readonly -mountpoint "$MNT" "$DMG" > "$OUT/hdiutil.txt" 2>&1; then
  fail "the disk image does not open: $(tail -2 "$OUT/hdiutil.txt" | tr '\n' ' ')"
  exit 1
fi
ls -la "$MNT" | tee "$OUT/dmg-contents.txt"
[ -L "$MNT/Applications" ] && pass "the disk image shows the Applications shortcut to drag into" || echo "(no Applications shortcut in the disk image)"
rm -rf /Applications/Kaarjoo.app
ditto "$MNT/Kaarjoo.app" /Applications/Kaarjoo.app
hdiutil detach "$MNT" > /dev/null 2>&1 || hdiutil detach -force "$MNT" > /dev/null 2>&1 || true
APP=/Applications/Kaarjoo.app
[ -d "$APP" ] && pass "Kaarjoo.app copied into /Applications ($(du -sh "$APP" | cut -f1))" || { fail "app not copied"; exit 1; }
# Files copied out of a flagged disk image carry the flag too; set it in case this macOS does not.
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;$(uuidgen)" "$APP" 2> /dev/null || true

# 3. What macOS says about the downloaded copy.
if codesign --verify --deep --strict --verbose=2 "$APP" > "$OUT/codesign-verify.txt" 2>&1; then
  pass "the installed copy keeps a valid signature, so macOS asks to allow it instead of calling it damaged"
else
  fail "the installed copy's signature is broken; macOS would call it damaged: $(tail -3 "$OUT/codesign-verify.txt" | tr '\n' ' ')"
fi
spctl --assess --type execute -vv "$APP" > "$OUT/gatekeeper.txt" 2>&1
echo "Gatekeeper: $(tr '\n' ' ' < "$OUT/gatekeeper.txt")"
if grep -qiE "sealed resource|invalid signature|damaged|not signed at all" "$OUT/gatekeeper.txt"; then
  fail "Gatekeeper reports a broken app, not just a missing Apple Developer ID"
else
  pass "Gatekeeper refuses only for the missing Apple Developer ID (expected until the app is signed)"
fi
if command -v syspolicy_check > /dev/null; then
  syspolicy_check distribution "$APP" > "$OUT/syspolicy-check.txt" 2>&1 || true
fi

# 4. Allowed, as with System Settings > Privacy & Security > Open Anyway; then the full check.
xattr -dr com.apple.quarantine "$APP"
bash "$ROOT/scripts/mac-app-check.sh" "$APP" "$DMG" || FAILED=1

echo
echo "== Install summary =="
cat "$OUT/summary.txt"
exit "$FAILED"
