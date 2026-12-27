# Noesis Tutor · TestFlight

The GitHub release contains source and a Swift Playground project. Only an Apple-processed build in an external TestFlight group can supply a public invitation. A successful [unsigned build](https://github.com/lovefrosty/noesis-tutor/actions/workflows/ipad.yml) verifies compilation only.

## Publisher setup

Use an enrolled Apple Developer team with permission to register the app and upload builds. Confirm that the team controls `app.noesis.tutor`. Register that explicit identifier and [create the iOS app record](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/) for Noesis Tutor. The target is iPadOS 18+, scheme `Noesis`. If the identifier is unavailable, update the Xcode target and the verification in `scripts/testflight.sh` together before signing. Never publish a signing key or an invite file.

Choose one upload method.

- **From a Mac with Xcode 26 or later** — Sign in to the enrolled team in Xcode and run `APPLE_TEAM_ID=YOURTEAMID BUILD_NUMBER=2 bash scripts/testflight.sh`. This invokes automatic provisioning and uploads to App Store Connect. Xcode Organizer also supports manual distribution.
- **From GitHub** — The [testflight environment](https://github.com/lovefrosty/noesis-tutor/settings/environments) restricts deployments to `main`. Set its variable `APPLE_TEAM_ID`. In the same environment add the team API key ID, issuer ID and complete multiline private key as secrets `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_PRIVATE_KEY`. Use an Apple team key with access to automatic signing and uploads. Review the workflow and restrict administrative access before adding secrets. Run [Upload to TestFlight](https://github.com/lovefrosty/noesis-tutor/actions/workflows/testflight.yml) manually from `main`. The runner writes the key to a temporary private file and removes it on exit. Use a fresh positive build number for each upload. Keep the signing credentials out of Git, build artifacts and issue reports.

Both methods use automatic signing. If Apple reports a provisioning issue, check the team, signing permissions, bundle registration, and agreements in the developer portal. [Apple's upload guide](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/) explains processing and build status.

## External beta

After processing, complete the compliance questions, contact email, beta information and review details in App Store Connect. Create an internal group, then an external group for iPadOS 18+. Add the build and submit for beta review. Once available, use **Create Public Link** and test the link on another iPad. See [Apple's external testing instructions](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/).

Use the actual Apple join URL for `VITE_TESTFLIGHT_URL` when rebuilding the browser library and `TESTFLIGHT_URL` on later app uploads. The URL must begin with `https://testflight.apple.com/join/`. The library keeps the Playground download available.

## Suggested beta description

Write beside a lesson, circle a step and get a quiet prompt when the tutor sees something worth checking. The notebook includes offline lessons, video playback, PDF imports and independent practice. Connecting OpenRouter is optional and uses your own credits.

## What to test

1. Start a local Calculus lesson without an account. Write with Pencil, pause for 10–15 seconds and look for a lightbulb. Write again to dismiss it.
2. On Notebooks, connect OpenRouter using the one-time code. Confirm that a text-only question works with ink sharing off. Verify that canceling authorization leaves the original account unchanged.
3. Use a synthetic equation. Review ink sharing, circle a written line and explicitly start live checks. Change the circled work and wait at least two minutes with chat open. A legible mistake may produce a hint. Unchanged work should trigger no new charge.
4. Choose Try alone, switch apps and reopen the notebook. Verify no live checks restart automatically. Disconnect, export and restore a notebook. Confirm the new device has no saved account.
5. Report the build number and steps in TestFlight. Exclude credentials, identifying notes, student records and private notebook screenshots.
