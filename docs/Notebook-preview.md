# Noesis Tutor on iPad · Notebook preview

The preview opens your last page. Use the sidebar or **+** to create a page, open the library, add a document, play a lecture or open another page alongside it. The original iPad library and the browser library remain separate. Back up your notebooks from the library before switching installations.

## Try Follow my writing

1. From **Library**, connect your own AI account. The OpenRouter route uses account credits. Return to the notebook and tap **Follow** at the top.
2. Read the sharing notice and tap **Follow my writing**. This starts a session on the active page. There's no need to select anything. You can close the chat.
3. Write a problem and a line of work, then pause. For example, try writing “2x + 3 = 11” and “2x = 14” on successive lines. A useful hint might ask which operation undoes the addition. The model can stay silent when the writing is unclear or looks fine.
4. Tap a hint to continue in chat, dictate a question, or keep writing. The visible hint clears when the work changes. Delivered hints stay in the problem’s history as assistance. Use **Add to page** on a short reply to keep it as a blue, editable tutor note. These notes retain their tutor attribution and are excluded from ink captures.
5. Tap **Following** to stop automatic checks. To turn off sharing for questions too, use **Sharing settings → Stay local**. Changing pages, backgrounding the app, or starting **Try alone** ends automatic checks. Returning to the app requires a new opt-in.

### What leaves the device

After fresh edits, the app waits at least four seconds from the last edit and for the pen to lift. It sends the current problem, tutoring instructions and a small image of the latest visible writing to your configured provider. This can include nearby handwriting and typed boxes. The primary page is on the right when two notes are open. No other pane, full-screen video, microphone stream, chat transcript, or underlying document is included in an automatic check. The app only follows the primary page. A drawing on a slide may need a separate question for context.

Checks are limited to one per 20 seconds within the open workspace. An unchanged image is skipped. A check can cost credits even when there is no hint. Follow mode also permits page context on questions you ask, including recent turns, study notes, and visible excerpts. OpenRouter sends requests to its model provider. If you configured a relay, requests go through that relay instead.

**Local prompts** use timing and lesson cues offline. **Circle work** remains available when you want to limit an ink check to a particular area.

## Writing and reading

- Use the in-page strip for ink, highlighter, brush, eraser, lasso, text, shapes, color and width. Scroll the strip sideways on small screens. Pinch to zoom and pan with two fingers in pen mode.
- Select **Text box** and tap to create or edit. Use bold or italic, tap the checkmark to save, and drag in text mode to reposition. Select **Shapes** and drag a line, rectangle or ellipse.
- Open **Page options** to fit the page, change the background or share a PDF. The original source stays intact when marking up a document.
- In a PDF or rendered Markdown document use **Files → Find in document**. **Mark up this page** makes a separate writable copy. Office files use the system preview and markup captures the visible view. For searchable slides and consistent page-by-page rendering, import a PDF export.

## Verification

Run the root Node tests and the three tutor browser fixtures. On a Mac with the Catalyst SDK, use the following to compile the packaged sources and run the real native-to-WebKit bridge with synthetic writing and a simulated provider.

```sh
NOESIS_CHECK_PLAYGROUND=1 bash scripts/verify-catalyst.sh
NOESIS_QA_DESK=1 NOESIS_QA_SCREENSHOTS="$PWD/dist/qa" bash scripts/verify-catalyst.sh
```

Before distribution, repeat the example on a physical iPad with Apple Pencil and an account with a small spending limit. Check hint quality, writing latency, device rotation, network loss, and stopping during a pending check. Do not use personal coursework for a provider smoke test.
