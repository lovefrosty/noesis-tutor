# Noesis Tutor

Write a step on iPad, pause for a prompt, and try a new problem on your own. The companion library lets you watch a lesson, change a model and practice beside it.

**[Download the iPad project](https://github.com/lovefrosty/noesis-tutor/releases/download/v0.1.0/Noesis-iPad-0.1.0.zip)** · [Open the video library](https://lovefrosty.github.io/noesis-tutor/) · [All v0.1.0 downloads](https://github.com/lovefrosty/noesis-tutor/releases/tag/v0.1.0)

## Start on iPad

You need iPadOS 18 or later and Apple's Swift Playground app. This release is a runnable Swift project. There is no App Store or TestFlight build.

1. Download the iPad ZIP above. Tap it in Files to unpack it.
2. Open **Noesis.swiftpm** in Swift Playground and tap **Run**.
3. Choose **New notebook**. Open **Tutor**, then **+ → Lessons → Calculus**.
4. Choose **+ → Proactive tutor → Start local prompts**. Write the input to the sigmoid as a sum, then pause for 10–15 seconds.
5. Tap the lightbulb for a prompt about which input changes. Keep writing to dismiss an unopened prompt. Choose **Try alone** to work without hints.

<img src="docs/proactive-tutor.png" width="280" alt="The iPad tutor's Start local prompts control in a calculus lesson">

**Local prompts** use the selected problem, lesson and timing of edits. They work offline without a key. They cannot read or judge handwriting. No ink or messages are sent by this mode. Opening a hint counts as assistance. Use **Stop** to turn off prompts.

**Live ink checks** are optional. Set up a [private HTTPS tutor relay](service/README.md) with your own provider account. Open **Library actions → Tutor connection** and pair using a private invite. In the notebook, choose **+ → Private tutor**, review sharing, allow ink and tap **Allow this session**. Under **Proactive tutor**, choose **Circle work** and select a region. Return to **Proactive tutor → Start live ink checks**. Keep chat open and write inside the selection. Checks can send the problem and changed ink to the relay and provider up to once every two minutes. A check may produce no hint. Regular tutor questions can also share recent messages and visible reference material. Provider charges may apply. No service access or credentials are bundled.

Use the video control in a notebook to work alongside a lesson. You can also import the [six-page practice PDF](web/public/Noesis-Practice.pdf). Export a backup in Library actions before changing projects or devices.

## Explore the library

[Open the browser library](https://lovefrosty.github.io/noesis-tutor/) or [download a local copy](https://github.com/lovefrosty/noesis-tutor/releases/download/v0.1.0/Noesis-Tutor-Web-0.1.0.zip). For the ZIP, unzip it, run `node server.mjs` from the extracted folder with Node.js 22.18+ and visit [localhost](http://127.0.0.1:5381).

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
