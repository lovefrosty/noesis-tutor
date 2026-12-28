#!/bin/bash
# The unsigned CI archive and the signed TestFlight archive must contain the same notebook.
set -euo pipefail
app=${1:?Pass the archived app path}
expected_build=${2:?Pass the expected build number}
version=$(plutil -extract CFBundleShortVersionString raw "$app/Info.plist")
build=$(plutil -extract CFBundleVersion raw "$app/Info.plist")
echo "Checking Noesis Tutor $version ($build)"
[[ "$version" = 0.2.0 && "$build" = "$expected_build" ]] || {
  echo "Expected version 0.2.0 ($expected_build)" >&2
  exit 1
}
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = app.noesis.tutor
plutil -lint "$app/PrivacyInfo.xcprivacy"
python3 -c 'import plistlib,sys; a,b=(plistlib.load(open(p,"rb")) for p in sys.argv[1:]); sys.exit(a != b)' App/PrivacyInfo.xcprivacy "$app/PrivacyInfo.xcprivacy"
test -s "$app/Noesis"
test -s "$app/StudyUI/proactive.js"
grep -q 'id="followPage"' "$app/StudyUI/index.html"
grep -q 'checkPage(watch)' "$app/StudyUI/workspace.js"
test -s "$app/video-creator/notebook.html"
test -s "$app/Assets.car"
