#!/bin/bash
# Build the iPad controllers against the Mac Catalyst SDK and exercise them
# with fixture data in named bundles. A physical Apple Pencil is a separate check.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=$(xcrun --sdk macosx --show-sdk-path)
sdk=$(cd "$sdk" && pwd -P)
support="$sdk/System/iOSSupport"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
flags=(-j 6 -swift-version 5 -target arm64-apple-ios18.0-macabi -sdk "$sdk"
  -Fsystem "$support/System/Library/Frameworks" -I "$support/usr/include"
  -L "$support/usr/lib" -L "$support/usr/lib/swift" -module-cache-path "${NOESIS_QA_MODULE_CACHE:-$scratch/cache}")
# Some CLT installations include two identical system module maps. Mask the
# duplicate only for this compiler invocation, leaving the toolchain untouched.
coreflags=(-swift-version 5 -sdk "$sdk" -module-cache-path "${NOESIS_QA_MODULE_CACHE:-$scratch/cache}")
includes="$(xcode-select -p)/usr/include/swift"
if [[ -f "$includes/bridging.modulemap" && -f "$includes/module.modulemap" ]] &&
   cmp -s <(sed '/^\/\//d' "$includes/bridging.modulemap") <(sed '/^\/\//d' "$includes/module.modulemap"); then
  touch "$scratch/empty"
  python3 - "$includes" "$scratch" <<'PY'
import json, pathlib, sys
inc, temp = map(pathlib.Path, sys.argv[1:])
(temp/'vfs.json').write_text(json.dumps({'version':0,'roots':[{'type':'file','name':str(inc/'module.modulemap'),'external-contents':str(temp/'empty')}]}))
PY
  overlay=(-vfsoverlay "$scratch/vfs.json" -Xcc -ivfsoverlay -Xcc "$scratch/vfs.json")
  flags+=("${overlay[@]}")
  coreflags+=("${overlay[@]}")
fi
# Exercise the actual archive, including the SwiftPM-only code paths. CLT
# has no AppleProductTypes, so stand in only for SwiftPM's resource accessor.
if [[ "${NOESIS_CHECK_PLAYGROUND:-}" == 1 ]]; then
  archive=$(bash scripts/package-playground.sh "$scratch/study.zip")
  ditto -x -k "$archive" "$scratch/unpacked"
  package="$scratch/unpacked/Noesis.swiftpm"
  printf '%s\n' 'import Foundation' 'extension Bundle { static let module = Bundle.main }' > "$scratch/Bundle.swift"
  swiftc "${flags[@]}" -swift-version 6 -warnings-as-errors -parse-as-library \
    -D SWIFT_PACKAGE -module-name NoesisApp "$package"/App/*.swift "$scratch/Bundle.swift" -o "$scratch/study"
  echo "Playground sources compiled and linked with Swift 6 on Catalyst."
  exit 0
fi
# Optional smoke check for CLT-only machines with no working XCTest runtime.
# Run the five unmodified method bodies with a minimal throwing assertion shim.
if [[ "${NOESIS_CORE_ONLY:-}" == 1 ]]; then
  python3 - "$scratch/main.swift" <<'PYCORE'
from pathlib import Path
import re,sys
s=Path('Tests/NoesisCoreTests/NotebookTests.swift').read_text().replace('import XCTest','''import Foundation
func XCTAssertEqual<T:Equatable>(_ a:T,_ b:T){precondition(a==b)}
func XCTAssertEqual(_ a:Double,_ b:Double,accuracy:Double){precondition(abs(a-b)<=accuracy)}
func XCTAssertTrue(_ a:Bool){precondition(a)}
func XCTAssertThrowsError<T>(_ expr:@autoclosure () throws->T){do{_ = try expr();fatalError("Expected throw")}catch{}}
''').replace('@testable import NoesisCore','').replace('class NotebookTests: XCTestCase','class NotebookTests')
for f,t in re.findall(r'func (test\w+)\(\)( throws)?',s):
 s+='\n'+('try ' if t else '')+'NotebookTests().'+f+'();print("passed '+f+'")\n'
assert len(re.findall(r'func test\w+\(',s))==s.count('print("passed ')==5, "Update the direct harness for new tests"
Path(sys.argv[1]).write_text(s)
PYCORE
  swiftc "${coreflags[@]}" \
    Sources/NoesisCore/Notebook.swift "$scratch/main.swift" -o "$scratch/check-core"
  "$scratch/check-core"
  exit 0
fi
if [[ "${NOESIS_QA_DESK:-}" != 1 ]]; then
  swiftc -typecheck "${flags[@]}" App/*.swift Sources/NoesisCore/*.swift
fi
controllers=(App/DraftStore.swift App/InkCodec.swift App/StudyCapture.swift)
checks=(StudyInkCheck WorkspaceCheck LibraryCheck)
if [[ "${NOESIS_QA_DESK:-}" == 1 ]]; then checks=(StudyInkCheck WorkspaceCheck); fi
unset NOESIS_QA_HOSTED NOESIS_LIVE_INVITE NOESIS_MAC_CHECK
if [[ "${NOESIS_NATIVE_LOOPBACK:-}" == 1 ]]; then
  checks=(TutorLoopCheck)
fi
for check in "${checks[@]}"; do
  bundle="$scratch/$check.app/Contents"
  mkdir -p "$bundle/MacOS" "$bundle/Resources"
  cp -R App/StudyUI App/video-creator "$bundle/Resources/"
  python3 - "$bundle" "$check" <<'PY'
import os, pathlib, plistlib, sys
folder, name = sys.argv[1:]
(pathlib.Path(folder)/'Info.plist').write_bytes(plistlib.dumps(dict(
 CFBundleIdentifier='app.noesis.qa.'+name.lower(),CFBundleName=name,CFBundleExecutable=name,
 # Launch the local QA window as an accessory to avoid a macOS Spaces
 # switch deactivating the session. Keep all iPad foreground checks intact.
 LSUIElement=name in ('WorkspaceCheck','TutorLoopCheck'),
 NSLocalNetworkUsageDescription='Verify a user-selected private tutor relay.',
 CFBundleVersion='2',CFBundlePackageType='APPL',UIDeviceFamily=[2])))
PY
  if [[ "$check" == WorkspaceCheck || "$check" == TutorLoopCheck ]]; then
    flags+=(-D NOESIS_UI_QA)
    controllers+=(App/StudyAppearance.swift App/VideoLessons.swift App/NoesisApp.swift App/LocalLibrary.swift App/TutorConnection.swift App/DirectTutor.swift App/StudyVoice.swift App/StudyWorkspace.swift App/PencilBoardController.swift)
  fi
  if [[ "$check" == WorkspaceCheck ]]; then controllers+=(Tests/Native/DirectAccountCheck.swift); fi
  if [[ "$check" == TutorLoopCheck ]]; then controllers+=(Tests/Native/CoachReview.swift); fi
  swiftc "${flags[@]}" "${controllers[@]}" Sources/NoesisCore/*.swift "Tests/Native/$check.swift" -o "$bundle/MacOS/$check"
  codesign -s - --force "$scratch/$check.app"
  if [[ "$check" == TutorLoopCheck ]]; then
    if [[ "${NOESIS_NATIVE_LOOPBACK:-}" == 1 ]]; then
      unset NOESIS_MAC_CHECK
      if [[ "${NOESIS_QA_TOPIC:-}" == all ]]; then
        topics=(handout cycles worksheet review)
        if [[ "${NOESIS_QA_HOSTED:-}" == 1 ]]; then topics+=(limits); fi
        for topic in "${topics[@]}"; do
          echo "Checking $topic"
          NOESIS_QA_TOPIC="$topic" node Tests/native-loopback.mjs "$bundle/MacOS/$check" "$scratch"
        done
      else
        node Tests/native-loopback.mjs "$bundle/MacOS/$check" "$scratch"
      fi
    else
      "$bundle/MacOS/$check"
    fi
  elif [[ "$check" == WorkspaceCheck && -n "${NOESIS_QA_SCREENSHOTS:-}" ]]; then
    for layout in ${NOESIS_QA_LAYOUTS:-landscape portrait narrow large-type}; do
      NOESIS_QA_LAYOUT="$layout" NOESIS_QA_SCREENSHOTS="$NOESIS_QA_SCREENSHOTS/$layout" "$bundle/MacOS/$check"
    done
  else
    "$bundle/MacOS/$check"
  fi
done
