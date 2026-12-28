# Noesis Tutor

**[Download Noesis Tutor for iPad · 0.2.0 build 3 (ZIP)](https://github.com/lovefrosty/noesis-tutor/releases/download/v0.2.0-build.3/Noesis-Tutor-0.2.0-3.zip)**

This is an interactive tutor that you can work with on an I-Pad with an apple pencil. There is a AI-tutor embdedded into the app that has perfect context of what you write down as well as your previous experience when talking or working with the tutor. So working with the tutor builds on itself. 

### Open on iPad

1. On iPadOS 18 or later, install Apple’s free [Swift Playground](https://apps.apple.com/app/id908519492). If you already use Noesis, export a backup from Library first.
2. Open the download link above in Safari. Choose **Noesis-Tutor-0.2.0-3.zip** if browsing Assets. GitHub’s “Source code” archives contain the entire repository.
3. In **Files → Downloads**, tap the ZIP once. Open **Noesis.swiftpm** in Swift Playground and press **▶ Run**. If Files offers a preview, touch and hold the project and choose **Share → Swift Playground**.

You can write offline right away. No Mac, server or paid Apple developer account is needed.

### Connect your own AI account

1. Open **Library → Connect your AI account → Continue with OpenRouter**. Use an [OpenRouter account with credits](https://openrouter.ai/credits). ChatGPT and Claude subscriptions do not cover this usage.
2. Review the proposed **$2 spending limit and 30-day expiry** in your browser. Approve only if the settings suit you. Copy the one-time authorization code.
3. Keep the connection sheet open. Return to Noesis within 10 minutes, paste the code into **Authorization code**, and tap **Connect account**. If it expires, choose **Restart authorization**. Never paste an API key into a note or GitHub issue.

The iPad saves the credential in device-only Keychain. Requests go directly to OpenRouter and its model provider (GPT-4.1 mini). Each person uses their own credits.

### Try a first hint

1. Return to the notebook, tap **Follow**, read the sharing notice and choose **Follow my writing**.
2. Write **2x + 3 = 11** and then **2x = 14**. Lift the Pencil and pause for at least four seconds. A hint might ask which operation undoes the addition. Tap it to discuss, or keep writing to dismiss it.
3. If no hint appears, check for **Following**, internet access and available credits. Try a new line and pause again. Checks are limited to one per 20 seconds. The tutor may stay quiet even when a check succeeds.

**Privacy and cost** · A check sends the problem, tutor instructions and an image of recent visible writing, which can include nearby notes and typed text. Checks can cost credits even when no hint appears. Tap **Following** to stop. Switching pages or leaving the app also stops automatic checks. Choose **Sharing settings → Stay local** to disable sharing for questions too.

Use **Disconnect tutor** to remove the local credential. [Manage or revoke issued keys](https://openrouter.ai/settings/keys) separately. See the [notebook guide](https://github.com/lovefrosty/noesis-tutor/blob/v0.2.0-build.3/docs/Notebook-preview.md) for more controls.

[Release notes and source](https://github.com/lovefrosty/noesis-tutor/releases/tag/v0.2.0-build.3) · [Earlier iPad build](https://github.com/lovefrosty/noesis-tutor/releases/tag/v0.2.0)

Use the video control in a notebook to work alongside a lesson. You can also import the [six-page practice PDF](web/public/Noesis-Practice.pdf). Export a backup in Library actions before changing projects or devices.

## Explore the library

[Open the browser library](https://lovefrosty.github.io/noesis-tutor/) or [download a local copy](https://github.com/lovefrosty/noesis-tutor/releases/download/v0.2.0/Noesis-Tutor-Web-0.2.0.zip). For the ZIP, unzip it, run `node server.mjs` from the extracted folder with Node.js 22.18+ and visit [localhost](http://127.0.0.1:5381).

![The Noesis lecture library with the Laplace transform video and illustrated lessons](docs/library.png)

Start with **The Laplace transform** or **Reading a SARIMAX forecast**. Both have recorded AI narration, chapter controls and visual explanations. The other 16 topics use slides. The browser also includes a scratchpad, built-in study prompts, quizzes, puzzles, study paths and a knowledge map.

The browser and iPad keep separate libraries. The public website serves static files. Browser storage can be cleared and is shared by origin, so use the local copy for private documents. Voice features may use your browser's speech service. The proactive tutor runs in the iPad notebook.

## Build and verify

Use Node.js 22.18+ and npm. The iPad project and packaging scripts require macOS. For the Follow version, check out `v0.2.0-build.3` first. Open `Noesis.xcodeproj` and select your signing team to run a device build, or run `bash scripts/package-playground.sh` for the Swift Playground ZIP.

```sh
npm ci
npm test
npx playwright install chromium
npm run test:agent
npm run test:pilot
npm run test:browser
npm run test:demos
cd web
npm ci
npm test
npm run build
npm run check:browser
npm start
```

The library browser test uses installed Google Chrome. On Apple silicon with the Catalyst SDK, run `bash scripts/verify-catalyst.sh` from the repository root for native fixture checks. Set `NOESIS_CHECK_PLAYGROUND=1` to compile the packaged Swift sources or `NOESIS_NATIVE_LOOPBACK=1 NOESIS_QA_TOPIC=worksheet` to exercise a synthetic HTTPS tutor. These checks do not verify physical Pencil input, iPad signing or provider billing.

See [versioning and release notes](CHANGELOG.md). The iPad project includes [KaTeX](App/video-creator/katex/LICENSE) and [PDF.js](App/video-creator/pdf-LICENSE.txt). The browser build includes `NOTICES.txt`.
