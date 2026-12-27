# Noesis Tutor releases

## v0.1.0 · iPad and video library

The first public release includes PencilKit notebooks, optional proactive prompts, a self-hosted tutor connection, practice sheets, independent attempts and local backup. The companion library includes 18 topics, two narrated video lessons, quizzes and a scratchpad. The experience simulator is outside this release.

## Versioning

The iPad app and library ship together under Git tags of the form `vMAJOR.MINOR.PATCH`. While the major version is zero, use a minor release for features or incompatible changes and a patch for compatible fixes. Increase the Apple build number for each new build. Document any required backup or migration before publishing.

Update both npm manifests and lockfiles, the Xcode and Playground versions, the archive name in `scripts/package-playground.sh` and download links in the README and web app. From a clean checkout on macOS, install both npm projects and run the checks in the README. Run `bash scripts/release.sh` to generate both archives, the practice PDF and their SHA-256 checksums in `dist/`. The static site for the `gh-pages` branch is in `web/dist/`. Verify both archives and the deployed site before announcing the release.
