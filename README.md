# Noesis Tutor

Write a step on iPad, pause for a prompt, and try a new problem on your own. The companion library lets you watch a lesson, change a model and practice beside it.

**[Download the iPad project](https://github.com/lovefrosty/noesis-tutor/releases/download/v0.2.0/Noesis-iPad-0.2.0.zip)** · [Open the video library](https://lovefrosty.github.io/noesis-tutor/) · [All v0.2.0 downloads](https://github.com/lovefrosty/noesis-tutor/releases/tag/v0.2.0)

## Notebook preview

The [notebook preview guide](docs/Notebook-preview.md) covers the local iPad redesign, automatic checks after a writing pause, and how to stop sharing. This feature is in the source preview. The v0.2.0 ZIP linked above still uses the original interface.

## Start on iPad

You need iPadOS 18 or later and Apple's Swift Playground app. This release is a runnable Swift project. TestFlight distribution is pending Apple signing and beta review. See the [publisher checklist](docs/TestFlight.md).

1. Download the iPad ZIP above. Tap it in Files to unpack it.
2. Open **Noesis.swiftpm** in Swift Playground and tap **Run**.
3. Choose **New notebook**. Open **Tutor**, then **+ → Lessons → Calculus**.
4. Choose **+ → Proactive tutor → Start local prompts**. Write the input to the sigmoid as a sum, then pause for 10–15 seconds.
5. Tap the lightbulb for a prompt about which input changes. Keep writing to dismiss an unopened prompt. Choose **Try alone** to work without hints.

<img src="docs/proactive-tutor.png" width="280" alt="The iPad tutor's Start local prompts control in a calculus lesson">

**Local prompts** use the selected problem, lesson and timing of edits. They work offline without a key. They cannot read or judge handwriting. No ink or messages are sent by this mode. Opening a hint counts as assistance. Use **Stop** to turn off prompts.

## Connect an AI account

No server setup is needed for OpenRouter. Use an account with available credits. This option uses GPT-4.1 mini through OpenRouter and does not use a ChatGPT or Claude subscription.

1. In **Notebooks**, tap **Connect your AI account → Continue with OpenRouter**. Review the proposed $2 limit and 30-day expiry. You can change these on OpenRouter.
2. Approve in your browser, copy the one-time code, return to the same sheet within ten minutes and tap **Connect account** after pasting. The iPad stores the resulting credential in device-only Keychain. Never paste an API key into a notebook.
3. Open **New notebook → Tutor → + → Lessons → Calculus**. Write a line. Open **+ → Proactive tutor → Review ink sharing**, check **Share visible ink** and choose **Allow this session**.
4. Tap **Circle work** and select a written step. Choose **Start live ink checks**. Keep chat open and write inside that area. A changed selection can be checked up to once every two minutes. Tap a lightbulb to see a hint. Use **Stop** to end checks.

Each live check can cost credits even if it produces no hint. It sends the current problem, tutoring instructions and selected ink to OpenRouter and its model provider. Ordinary tutor questions can include recent messages, study notes, selected excerpts and, with permission, visible work. Use **Stay local** for offline lessons. The browser library and video creator do not use this account.

**Disconnect tutor** removes the saved credential from this iPad. [Revoke or manage issued keys](https://openrouter.ai/settings/keys) separately, including any replaced keys. See [OpenRouter authorization](https://openrouter.ai/docs/guides/overview/auth/oauth) and [privacy settings](https://openrouter.ai/settings/privacy). Existing [private relay](service/README.md) users can select **Use a private relay instead**.

Use the video control in a notebook to work alongside a lesson. You can also import the [six-page practice PDF](web/public/Noesis-Practice.pdf). Export a backup in Library actions before changing projects or devices.

## Explore the library

[Open the browser library](https://lovefrosty.github.io/noesis-tutor/) or [download a local copy](https://github.com/lovefrosty/noesis-tutor/releases/download/v0.2.0/Noesis-Tutor-Web-0.2.0.zip). For the ZIP, unzip it, run `node server.mjs` from the extracted folder with Node.js 22.18+ and visit [localhost](http://127.0.0.1:5381).

![The Noesis lecture library with the Laplace transform video and illustrated lessons](docs/library.png)

Start with **The Laplace transform** or **Reading a SARIMAX forecast**. Both have recorded AI narration, chapter controls and visual explanations. The other 16 topics use slides. The browser also includes a scratchpad, built-in study prompts, quizzes, puzzles, study paths and a knowledge map.

The browser and iPad keep separate libraries. The public website serves static files. Browser storage can be cleared and is shared by origin, so use the local copy for private documents. Voice features may use your browser's speech service. The proactive tutor runs in the iPad notebook.

## Build and verify

Use Node.js 22.18+ and npm. The iPad project and packaging scripts require macOS. Open `Noesis.xcodeproj` and select your signing team to run a device build, or run `bash scripts/package-playground.sh` for the Swift Playground ZIP.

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
