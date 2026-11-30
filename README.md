# Quiet Proof

**Prove your income and portfolio. Organize your work and money. Keep it private.**

Freelancers are asked for bank statements to rent a flat, get a loan or win a client. Those statements show every
purchase, every client and every balance. Quiet Proof reads them **on your own device** with Gemini Nano, cross-checks
deposits against your invoices with code, and gives you a short **income passport**: a link that shows only the claims you
choose ("average monthly income", "months above $2,500") and how strong each one is. Your documents never leave the
computer.

Built for #BuildHybridAI 2026 with **Firebase AI Logic hybrid inference** (web, Chrome).
Try it: **https://quiet-proof.web.app** · without Gemini Nano: add `?mock=1` (simulated answers, fictional data).

> Education only, not tax, legal or financial advice. Quiet Proof is not a bank and does not verify identities.

## What it does

- **Income passport** — add statements (CSV, PDF or photos) and invoices. Private AI on the device reads them; code
  checks the statement arithmetic and matches each deposit to an invoice. Each payment is marked *self-reported*,
  *documented*, *cross-checked* (invoice matches a deposit) or *client-confirmed*. Share a passport link you can revoke.
- **Client confirmations** — a client confirms one payment and the work behind it with two yes/no answers. No account needed.
- **Confidential portfolio** — find names, emails, amounts and references in a screenshot of your work, cover them
  (solid boxes or blur), and export a clean PNG. The original never leaves the device.
- **Photos from your phone** — scan a QR code, take a photo of a paper invoice; it is locked on the phone (AES-GCM, the
  key is only in the QR code), passed through a relay as scrambled data, then unlocked and read on the computer.
- **Work** — clients (invoices, payments, on-time record), invoices and payment receipts with a PDF made on the device,
  projects and time, inbox triage for client messages (pasted, or dropped as .eml files), a contract check (not legal advice), a scope guard for client
  requests, and a job post check for warning signs.
- **Money** — safe-to-spend this month, set-aside pots, a quarterly tax estimate, payment reminders for late invoices,
  a pack and a private review room for your accountant. All amounts are computed by tested code.
- **News** — industry news for your sectors, with a sector label on every item (from public news services your browser
  reads after you agree to the exact search words).
- **Privacy log** — every AI call says where it ran (on this device or in the cloud) and, for the cloud, exactly what was sent.
- **Works offline** after the first visit (service worker) for reading, checks and passports; finding words in portfolio
  images the first time, cloud writing, link revocation and confirmations need a connection.

## Why hybrid

| Task | Where it runs | Why |
| --- | --- | --- |
| Read statements, invoices, receipts, screenshots; match payer names; find confidential words; check job posts and client messages | **On device only** (Gemini Nano) | These are private documents. Free and fast for many small reads. |
| Short drafts (payment reminders, change-order replies) | **On device only** | They contain client names and amounts |
| Cover letter, case study, job proposal | **On device when Gemini Nano is ready, cloud (Gemini) when it isn't** — always after the user approves the exact data in a privacy receipt | No documents involved; the model receives only the passport's claims, already-covered portfolio text, or a job post (contact details removed where found) with the user's skills |

If private AI is not available, Quiet Proof never falls back to the cloud for documents: they wait for it, CSV
statements are still read by code, and amounts can be typed by hand.

Money math (totals, averages, taxes, reserves) is done by deterministic, tested code. The AI reads, matches and explains;
answers read from documents are checked by code (shape, numbers that must appear in the document, quotes that must
really be in the text) and are not used when a check fails. A cover letter or job proposal is shown with a warning when it contains numbers that
were not in the approved data.

## Where Firebase AI Logic is called

All AI goes through one module, [`web/ai.js`](web/ai.js):

- [`getGenerativeModel` with `InferenceMode.ONLY_ON_DEVICE`](web/ai.js#L22) — `deviceReader`, text and image input; used by `readOnDevice()` and `writeOnDevice()`.
- [`getGenerativeModel` with `InferenceMode.PREFER_ON_DEVICE`](web/ai.js#L34) — `drafter`, used by `writeApproved()` for the
  cover letter, case study and job proposal after the privacy receipt: on this device when Gemini Nano is available, in
  the cloud when it is not (and in the cloud with the same approved data if the on-device call fails). The result badge
  shows where it really ran.
- [`getGenerativeModel` with `InferenceMode.ONLY_IN_CLOUD`](web/ai.js#L37) — `planner`, `planInCloud()`: cloud only, not used by a
  feature today (writing goes through `writeApproved()`). Every cloud call runs only after the privacy receipt
  ([`web/cloud/receipt.js`](web/cloud/receipt.js)) is approved.
- Every response's `inferenceSource` is logged ([`web/ai.js`](web/ai.js#L70)) and shown in the privacy log and the
  developer panel (*For developers* link in the footer: calls on device vs cloud, tokens, cloud cost avoided).

The Firebase app, App Check (reCAPTCHA Enterprise) and the SDK version are in [`web/firebase-app.js`](web/firebase-app.js)
and [`web/firebase-version.js`](web/firebase-version.js). The cloud model is set in [`web/ai-config.js`](web/ai-config.js).

## How to monetize it

Quiet Proof costs almost nothing to run: the private AI is Gemini Nano in the user's own browser, so reading documents
has no per-call cost, and Firestore only holds small records (link revocation, confirmations, encrypted relays).

- **Free for freelancers and for the people who view a proof.** The more passports are shared, the more verifiers see them.
- **Verifiers pay for volume** — landlords, lenders, HR teams and embassies' agents: bulk income requests, a dashboard
  of answered requests, and a team account.
- **Pro extras (optional subscription)** — the accountant pack and review rooms with longer life, more invoice and
  statement templates, longer-lived and branded passport links.
- **Accountant hub** — a network of verified accountants: a fee per completed review, with payment held until the
  review is done (today a clearly labelled preview in the app).

## Run locally

```bash
npm test        # all code checks (no network needed)
npm start       # serves web/ at http://localhost:5000
npm run smoke   # headless browser check of every page with sample AI answers (needs Playwright)
```

No Gemini Nano on your machine? Open `http://localhost:5000/?mock=1` (or the hosted app with `?mock=1`) to try everything with simulated AI answers and fictional sample data (nothing is
sent anywhere). Use **See it with Ana's sample** on the Passport page (Prove).

### Real on-device AI
- Chrome on desktop (Windows, macOS, Linux or ChromeOS on Chromebook Plus) on hardware that meets
  [Chrome's built-in AI requirements](https://developer.chrome.com/docs/ai/get-started) (at the time of writing: enough
  free disk space for the model, and a GPU with more than 4 GB of VRAM or 16 GB of RAM with 4+ CPU cores). Chrome on
  Android and iOS does not run Gemini Nano yet.
- Image input needs Chrome's Prompt API multimodal input; if your Chrome version does not have it on by default, enable
  `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`.
- The first use downloads the model once; **Set up private AI** → **Prepare private AI** starts it.

### Languages
The app opens in English; the globe button in the top bar switches it to Português, Español or 中文 (reviewed
translations in `web/i18n/`, no AI writes the interface). Shared pages (passport, client confirmation, income request)
open in the viewer's language. AI answers and news can be translated on the device with the browser's built-in
translator when it is available. What is signed, sent or logged stays in English.

The fictional sample (Ana) has 12 months of statements (November 2025 – October 2026) and 18 invoices.

### Firebase setup
1. Create a Firebase project and a web app; put its config and your App Check site key in `web/firebase-config.js`.
2. Enable Firebase AI Logic (Gemini Developer API), App Check (reCAPTCHA Enterprise, then turn on enforcement for
   AI Logic and Firestore), Anonymous Auth and Firestore.
3. Deploy the rules: `firebase deploy --only firestore:rules,hosting` (see `firebase.json`, `firestore.rules`).
4. Optional: add a Firestore TTL policy on the field `expireAt` (collection groups `relays` and `items`) so phone-relay
   leftovers are removed automatically.

Firestore stores no documents. It holds only: passport ids and whether they were revoked, client confirmation requests
and their answers, and, for a few minutes, encrypted phone photos that only your computer can unlock.

## Pre-existing work (disclosure)

This project starts from **SteadPal** (github.com/pammab/steadpal, MIT), the author's entry to an earlier hackathon. The
first commit of this repository (`da5c1b9`, "Baseline: SteadPal v1") is an exact copy of SteadPal as of Nov 11, 2026.

SteadPal already had: the income engine (`web/engine/core.js`, `web/engine/analysis.js`) and its tests, the fictional
demo profile (`web/data/ana.json`), and an earlier **income passport**: a server-signed certificate built from PayPal
payments, with a verification page, a 30-day link and a largest-clients claim.

Built during the #BuildHybridAI submission period: the hybrid AI layer (Firebase AI Logic), reading statements,
invoices and receipts on the device, the cross-checks and strength levels, the new passport (chosen claims with
yes/no, range or exact values, signed on the device, revocable), client confirmations, the confidential portfolio,
phone capture, the extras, offline support, the privacy log and developer panel, and the whole interface.

`legacy/` holds SteadPal's old server and UI for reference and is not used by the app.

Built with Anthropic's Claude.

## License

MIT. See [`LICENSE`](LICENSE).
