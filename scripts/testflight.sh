#!/bin/bash
# Uses Xcode automatic signing. On a developer Mac, sign in to Xcode first.
# In CI, use the App Store Connect team API key from the testflight environment.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${APPLE_TEAM_ID:?Set the Apple Developer team ID}"
[[ "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || { echo 'Invalid Apple team ID.' >&2; exit 1; }
[[ "$(xcrun --sdk iphoneos --show-sdk-version | cut -d. -f1)" -ge 26 ]] || { echo 'Use Xcode with the iOS 26 SDK or newer.' >&2; exit 1; }
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
signing=(-allowProvisioningUpdates)
if [[ -n "${GITHUB_ACTIONS:-}" || -n "${ASC_PRIVATE_KEY:-}" ]]; then
  : "${ASC_PRIVATE_KEY:?Missing App Store Connect team API key}"
  : "${ASC_KEY_ID:?Missing API key ID}"
  : "${ASC_ISSUER_ID:?Missing API issuer ID}"
  printf '%s\n' "$ASC_PRIVATE_KEY" > "$work/auth.p8"
  unset ASC_PRIVATE_KEY
  signing+=(-authenticationKeyPath "$work/auth.p8" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi
archive="$work/Noesis.xcarchive"
build=()
if [[ -n "${BUILD_NUMBER:-}" ]]; then
  [[ "$BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]] || { echo 'Use a positive build number.' >&2; exit 1; }
  build+=("CURRENT_PROJECT_VERSION=$BUILD_NUMBER")
fi
if [[ -n "${TESTFLIGHT_URL:-}" ]]; then
  [[ "$TESTFLIGHT_URL" =~ ^https://testflight\.apple\.com/join/[A-Za-z0-9]+$ ]] || exit 1
  build+=("NOESIS_TESTFLIGHT_JOIN_URL=$TESTFLIGHT_URL")
fi
xcodebuild -quiet -project Noesis.xcodeproj -scheme Noesis -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" "${signing[@]}" ${build[@]+"${build[@]}"} archive
app="$archive/Products/Applications/Noesis.app"
codesign --verify --deep --strict "$app"
[[ "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" == app.noesis.tutor ]]
plutil -lint "$app/PrivacyInfo.xcprivacy"
python3 -c 'import plistlib,sys; a,b=(plistlib.load(open(p,"rb")) for p in sys.argv[1:]); sys.exit(a != b)' App/PrivacyInfo.xcprivacy "$app/PrivacyInfo.xcprivacy"
test -s "$app/StudyUI/proactive.js"
test -s "$app/video-creator/notebook.html"
cat > "$work/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>upload</string>
<key>teamID</key><string>$APPLE_TEAM_ID</string>
<key>signingStyle</key><string>automatic</string>
<key>manageAppVersionAndBuildNumber</key><false/>
<key>uploadSymbols</key><true/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$work/export" \
  -exportOptionsPlist "$work/export.plist" "${signing[@]}"
echo 'Upload finished. Check processing, compliance and beta review in App Store Connect.'
