# Noesis Tutor · TestFlight

The GitHub release contains source and a Swift Playground project. Only an Apple-processed build in an external TestFlight group can supply a public invitation. A successful [unsigned build](https://github.com/lovefrosty/noesis-tutor/actions/workflows/ipad.yml) verifies compilation only.

## Publisher setup

Use an enrolled Apple Developer team with permission to register the app and upload builds. Confirm that the team controls `app.noesis.tutor`. Register that explicit identifier and [create the iOS app record](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/) for Noesis Tutor. The target is iPadOS 18+, scheme `Noesis`. If the identifier is unavailable, update the Xcode target and the verification in `scripts/testflight.sh` together before signing. Never publish a signing key or an invite file.

Choose one upload method.

- **From a Mac with Xcode 26 or later** — Sign in to the enrolled team in Xcode and run `APPLE_TEAM_ID=YOURTEAMID BUILD_NUMBER=3 bash scripts/testflight.sh`. This invokes automatic provisioning and uploads to App Store Connect. Xcode Organizer also supports manual distribution.
- **From GitHub** — The [testflight environment](https://github.com/lovefrosty/noesis-tutor/settings/environments) restricts deployments to `main`. Set its variable `APPLE_TEAM_ID`. In the same environment add the team API key ID, issuer ID and complete multiline private key as secrets `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_PRIVATE_KEY`. Use an Apple team key with access to automatic signing and uploads. Review the workflow and restrict administrative access before adding secrets. Run [Upload to TestFlight](https://github.com/lovefrosty/noesis-tutor/actions/workflows/testflight.yml) manually from `main`. The runner writes the key to a temporary private file and removes it on exit. Use a fresh positive build number for each upload. Keep the signing credentials out of Git, build artifacts and issue reports.

Both methods use automatic signing. If Apple reports a provisioning issue, check the team, signing permissions, bundle registration, and agreements in the developer portal. [Apple's upload guide](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/) explains processing and build status.

## Internal Pencil test

The notebook candidate is **0.2.0 (3)**. For GitHub uploads, verify that the tested notebook commit is on `main` before dispatching. For local uploads, check out the tested commit. Use a higher build number if 3 has already been uploaded.

After processing, resolve any compliance prompts for the build. In App Store Connect, open Noesis Tutor → TestFlight, create an internal testing group with manual distribution, add the processed build and invite your own eligible App Store Connect account. Accept the invitation on the iPad in TestFlight and check the version and build before testing. See [Apple’s internal testing guide](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/).

## External beta

After processing, complete the compliance questions, contact email, beta information and review details in App Store Connect. Create an internal group, then an external group for iPadOS 18+. Add the build and submit for beta review. Once available, use **Create Public Link** and test the link on another iPad. See [Apple's external testing instructions](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/).

Use the actual Apple join URL for `VITE_TESTFLIGHT_URL` when rebuilding the browser library and `TESTFLIGHT_URL` on later app uploads. The URL must begin with `https://testflight.apple.com/join/`. The library keeps the Playground download available.

## Suggested beta description

Write with Apple Pencil and get a short hint when you pause. Turn on Follow my writing to share recent writing with your connected AI provider. OpenRouter checks use your own credits, even if the tutor stays quiet. You can also study offline.

## What to test

1. Open Library → Connect your AI account, then return to a blank page. Tap Follow, review what gets shared and choose Follow my writing. Close chat.
2. Write “2x + 3 = 11” and below it “2x = 14”. Lift the Pencil and pause for at least four seconds. Leave the work uncircled. Watch for a check and a possible hint about the sign. The tutor may stay quiet. Check that leaving the page unchanged causes no additional requests.
3. Continue writing to dismiss the hint. Check for Pencil lag, accidental palm marks and misplaced strokes in portrait and landscape.
4. Switch pages or background the app during a check. Confirm Follow stops, a late hint never lands on another page and returning requires a new opt-in. See the [notebook guide](Notebook-preview.md) for sharing controls.
5. Report the build number and steps in TestFlight. Exclude credentials, identifying notes, student records and private notebook screenshots.
