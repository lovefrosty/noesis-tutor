# Private tutor relay

The iPad can write, import, reopen and export offline. For funded tutoring, the host supplies an HTTPS address and one expiring invitation per adult tester. Connecting is free. The provider key stays on the host. The iPad stores a separate bearer credential in device-only Keychain. The service has no enrollment page, billing or public code generator.

## 1. Check the build without a provider

Run these commands from the repository root with Node 22.18 or newer. The tests bind temporary loopback ports and inject synthetic providers.

```sh
npm ci
node --test Tests/tutor-service.test.mjs Tests/pilot-relay.test.mjs
```

They cover enrollment races, replay, expiry, revocation, replacement, restart, migrated totals, concurrent workers, rate and spend caps, evaluation flags, transport failures, malformed accounting and the operator pause. They do not verify an installed iPad or the provider's billing.

## 2. Configure an approved allowance

Before creating real invites, confirm the pilot and per-person spending limits with the owner. Review the selected provider's model, costs, privacy terms and processing region. Use a dedicated project with independent usage alerts. Inject credentials via the service account's secret manager. Keep them out of source, invites, shell history, logs and the app.

Set `NOESIS_LEDGER` to a persistent absolute path outside the checkout, for example `/var/lib/noesis/usage.sqlite`. The service user needs a private directory with mode 0700. Only for a **new** pilot, initialize that path once.

```sh
node service/authorize.mjs init
```

For an existing v0.6 database, stop the old relay and take a SQLite backup first. The new relay adds enrollment, control and dispatch tables on open while retaining tester hashes, revocations and historical usage. The first minute and hour windows count dispatches recorded after upgrade. Daily and lifetime totals include older reservations. Avoid running old and new relays concurrently. Preserve a consistent SQLite backup including outstanding WAL contents. Restore a lost ledger before restarting. Opening a missing or incomplete ledger fails.

Choose one provider. OpenAI uses `OPENAI_API_KEY` and `NOESIS_AGENT_MODEL` for an image-capable Responses model. Anthropic uses `ANTHROPIC_API_KEY` and optionally `ANTHROPIC_MODEL`, defaulting to `claude-sonnet-4-6`. The current relay chooses OpenAI if both credentials are present. Set `NOESIS_REMOTE_SPEECH=off` for device-only speech. The optional hosted speech path requires the OpenAI adapter and sends reply text to its speech endpoint. Keep it off unless funded and disclosed.

Set positive whole numbers for all budget and pricing fields. Prices are supplied by the host. Review current rates and tokenization assumptions for the exact provider and model before choosing them.

| Required environment variable | Meaning |
| --- | --- |
| `NOESIS_TESTER_DAILY_CALLS` | Maximum combined calls per person per UTC day |
| `NOESIS_TESTER_CAP_CENTS` | Lifetime allowance per tester for this pilot |
| `NOESIS_PILOT_CAP_CENTS` | Lifetime allowance shared by all testers |
| `NOESIS_TURN_RESERVE_CENTS` | Maximum funded charge per text and image turn, including observations |
| `NOESIS_SPEECH_RESERVE_CENTS` | Maximum per hosted speech call, required even when disabled |
| `NOESIS_INPUT_CENTS_PER_MILLION` | Upper-bound price per million input tokens, in cents |
| `NOESIS_OUTPUT_CENTS_PER_MILLION` | Upper-bound price per million output tokens, in cents |
| `NOESIS_TURN_OVERHEAD_TOKENS` | Worst-case input allowance for one image, message framing and provider overhead |

| Optional limit | Default |
| --- | --- |
| `NOESIS_TESTER_MINUTE_CALLS`, `NOESIS_PILOT_MINUTE_CALLS` | 10 per tester and 30 total in a rolling minute |
| `NOESIS_TESTER_HOURLY_CALLS`, `NOESIS_PILOT_HOURLY_CALLS` | 30 per tester and 120 total in a rolling hour |
| `NOESIS_PILOT_DAILY_CALLS` | Five times the tester daily limit, per UTC day |
| `NOESIS_PILOT_CONCURRENT` | Three concurrent paid calls across the pilot, with a fixed maximum of one per tester |
| `NOESIS_CODE_HOURS`, `NOESIS_ACCESS_HOURS` | 24 hours to redeem, 336 hours of access from redemption. Set these on the issuance command's environment. |
| `NOESIS_PORT` | 8789 on loopback |

The relay checks the maximum text charge before dispatch using one token per UTF-8 byte of text, the host's overhead allowance and 1,800 output tokens. The ceiling in cents is the rounded-up sum of input and output tokens times their respective rates divided by one million. An undersized reservation rejects that turn before provider use. Budget for eight history messages of 1,900 characters each, a 1,500-character problem, 2,000-character question, 500-character excerpt with locator, two dated observations of 200 characters each, system instructions and one JPEG up to 200,000 bytes. Legacy clients can send three observations. Speech permits 4,096 UTF-16 units and caps the response at 4 MiB. Confirm that your rates and allowances bound every billable feature of the selected models. These application limits cannot enforce a provider invoice if those assumptions are wrong.

## 3. Start behind private HTTPS

```sh
npm run tutor
```

Keep the service on loopback behind an HTTPS reverse proxy trusted by the tester iPad. For example, a same-host Caddy configuration can forward to the default port.

```caddy
tutor.example.org {
    reverse_proxy 127.0.0.1:8789 {
        flush_interval -1
    }
}
```

Disable request and response body logging, authorization header logging and buffering. Rate-limit unauthenticated traffic at the edge. Use one service process per host, sharing a single local ledger for all workers. Keep database files off network shares.

## 4. Connect one iPad

Create the private invite directory outside the repository. Run the operator commands as the same service account with the same `NOESIS_LEDGER`.

```sh
node service/authorize.mjs issue https://tutor.example.org /private/invites/tester-01.json
```

1. Record the printed revocation ID privately. The file is created with mode 0600. Give it directly to that tester. Anyone holding the unused code can redeem it.
2. On the iPad, choose **Library actions → Tutor connection → Open private invite** or enter the HTTPS address and code manually. Read the sharing disclosure, enable **Allow this tutor connection** and tap **Connect tutor**.
3. The current app sends the code as a bearer with `POST /v1/pair` and `{"exchange":true}`. SQLite permits exactly one successful exchange. The code itself cannot buy a turn. The iPad saves the returned credential in Keychain and the original invite can be deleted from Files. Legacy direct credentials remain valid until revoked.
4. Reopen a notebook and ask one synthetic question. Test a follow-up while writing. Confirm the answer corresponds to the correct page. The system voice plays locally. Hosted voices send reply text when selected.
5. **Disconnect tutor** removes the iPad's Keychain entry. Server revocation is separate. If initial redemption or local saving is interrupted, revoke the original code and replace it. Supply the previous revocation ID as the last argument so the same tester keeps all prior charges, calls and in-flight limits.

```sh
node service/authorize.mjs revoke REVOCATION_ID
node service/authorize.mjs issue https://tutor.example.org /private/invites/replacement.json REVOCATION_ID
```

Store the replacement's new revocation ID. Omitting the previous ID creates a new tester with a fresh individual allowance. Both share the cohort ceiling. Revocation blocks future reservations. A dispatched provider call may finish.

## 5. Monitor and stop

```sh
node service/authorize.mjs status
node service/authorize.mjs pause
node service/authorize.mjs resume
```

The status shows aggregate calls, cents including outstanding reservations, pending requests, the pause flag and the accounting fault flag. Pause persists across restarts and stops new paid dispatches. It leaves pairing and offline study available. Each paid call reserves its full maximum atomically before provider access. Completed text turns reconcile once against provider-reported input and output counts at the configured upper rates, rounded up to whole cents. Completed hosted speech keeps the full reserve because the audio response lacks comparable token accounting. Interrupted calls with unconfirmed usage keep the maximum. Charged cents are conservative estimates. Reconcile them with the provider's independent billing records.

Missing usage on a completed text call or a charge beyond its reservation trips a persisted accounting fault and withholds that reply. The ledger retains at least the full reserve. A settlement write failure blocks paid work on the affected process. After a crash, incomplete rows also occupy slots. To recover, pause, stop all relay workers, inspect the provider records, restore any damaged database, and correct rates or funding under the approved limits. When outstanding reservations have been reviewed, run the following while stopped.

```sh
node service/authorize.mjs acknowledge-reservations
node service/authorize.mjs status
```

Acknowledgment marks interrupted work conservatively and clears the fault flag. It releases no reserved money. Restart and resume only after the totals and funding are verified.

The local SQLite ledger holds hashes, access deadlines, timestamps, counts, route names, durations, token counts, cents and outcome codes. It excludes raw credentials, screenshots, utterances, notes, transcripts and audio. These operational records are required to enforce funding. The service exports no analytics. Provider processing and retention depend on the host's agreement. An evaluation flag closes the relay path for the cooperating app. A modified client can omit that flag, so this is a study aid rather than exam proctoring.
