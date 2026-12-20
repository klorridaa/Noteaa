# Firebase setup

The app uses Clerk for sign-in. Every Firestore request goes through the Next.js server, which authenticates the Clerk session and uses the Clerk user ID as the only Firestore path it can access. Firebase Admin credentials are server-only. Browser clients cannot access Firestore directly.

## Configure the app

1. In Firebase, create a project and a Cloud Firestore database. Firebase Authentication is not required for this server-mediated setup.
2. Set `FIREBASE_ADMIN_PROJECT_ID` in the local environment using your Firebase project ID.
3. Generate a Firebase service-account key in **Project settings → Service accounts**. Keep the downloaded JSON private. Set these server-only variables from it:
   - `FIREBASE_ADMIN_PROJECT_ID`
   - `FIREBASE_ADMIN_CLIENT_EMAIL`
   - `FIREBASE_ADMIN_PRIVATE_KEY`
4. Deploy the included rules:

   ```sh
   firebase deploy --only firestore:rules
   ```

Never commit a service-account key or put its private key in a `NEXT_PUBLIC_*` variable. If a key has been shared or exposed, revoke it and generate a replacement. The browser only calls authenticated `/api/user-data/...` endpoints; the server derives the user ID from Clerk and never accepts a user ID supplied by the browser.

## Configure the AI chatbot

The chatbot uses the Google Gemini Developer API through the authenticated `/api/chat` server endpoint. Create an API key in Google AI Studio, add it as the server-only environment variable `GEMINI_API_KEY`, and optionally set `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`) and `GEMINI_FALLBACK_MODEL` (defaults to `gemini-3.1-flash-lite`). Only the AI Studio Gemini API is used, authenticated with the `x-goog-api-key` header; Vertex AI, ADC, and service-account credentials are not used for Gemini. Keep the key private: never use a `NEXT_PUBLIC_*` variable and never commit it.

For speed and stability, the server requests the lowest thinking level supported by the selected model (`MINIMAL` for Flash-Lite models, `LOW` for models such as `gemini-3.8-flash`), limits output to 1024 tokens, gives each Gemini attempt a 20-second timeout, retries at most once after a short delay for 429/500/503/timeout, and uses `GEMINI_FALLBACK_MODEL` once if the primary model still times out or returns 503. Set `GEMINI_FALLBACK_MODEL` to the same value as `GEMINI_MODEL` to disable the fallback. The server sends only the signed-in user's recent chat history, their current message, and a compact summary of their tasks, projects, events, and notes to Gemini; proposed changes are only applied after the user confirms them in the UI. If `GEMINI_API_KEY` is missing the rest of the app keeps working and the chatbot shows that AI is not configured yet.

### Grounding with Google Search (general questions)

The chatbot answers general-knowledge questions with **Grounding with Google Search** through the Gemini Developer API (`GEMINI_API_KEY`, `x-goog-api-key` header only; no Vertex AI, ADC, or service-account credentials). The flow has two separate stages:

1. **Stage 1** — a fast JSON `generateContent` call without search (timeout ~20s) that returns `reply`, `actions`, and a `lookup` field (a short search query or `null`). The prompt allows and requires answering general questions; personal-data requests (tasks, schedules, events, notes, projects, recap, or change requests) must return `lookup: null` and stay on the existing context flow. Questions naming a person, contact, profile, or entity first check the user's own Catatan/Tugas/Project/Acara: if internal data answers the question, use it and cite the source; if not found or additional context from the internet is needed, fill `lookup` with a short query (including a person's name, whether public or non-public) so the server runs web search. If web search also finds nothing, answer naturally that the data was not found in notes or on the internet and offer to create a note. Only explicit requests for other people's sensitive personal data from the public internet (e.g. home address or national ID) and dangerous topics are refused without searching.
2. **Stage 2** — only when `lookup` is present, one plain-text `generateContent` call (no JSON mode/schema) with `tools: [{ google_search: {} }]` (timeout ~25s). The server extracts `sources` (title + URL, max 5, deduplicated, `http`/`https` only) and the required Search Suggestions (`searchEntryPoint.renderedContent`, rendered in a sandboxed iframe) from `groundingMetadata.groundingChunks`. It also builds `offerNote` on the server: a short title (max 80 chars) and content (max 9,000 chars) containing the answer, a `Sumber:` URL list, and a `Dicari pada <tanggal>` line in Indonesian date format.

Grounding with Google Search requires quota/billing in your Google AI Studio project for the Gemini API, separate from regular text generation quota. According to the official Gemini API pricing page, Grounding with Google Search is not available on the free tier for Gemini 3 and newer models and requires a paid-tier project; the paid tier includes 5,000 free search requests per month (shared across all Gemini 3 and newer models), then $14 per 1,000 requests, subject to a daily cap of 1,500 requests. Without grounding quota or billing, Google returns HTTP 429 `RESOURCE_EXHAUSTED`; check usage and limits in [Google AI Studio](https://aistudio.google.com/rate-limit). If search fails for any reason (quota exhausted / 429, 5xx, timeout, blocked, or empty result), the server falls back to a single no-search knowledge call, clearly marks the answer with "Jawaban ini tanpa pencarian web", returns no sources, logs only safe metadata (no message content or API key), and still offers saving the answer to Notes.

Privacy and safety: search queries contain only the topic/name from `lookup`; personal note contents, the user's name, email, credentials, and Firestore data are never included. Lookup is forced off for personal-data messages, action proposals, and dangerous requests, but is allowed normally for general questions and name questions (including non-public individuals) after internal workspace data is checked. Reading, searching, summarizing, and showing names/contacts/profiles stored in the signed-in user's own workspace is allowed and prioritized; only explicit requests to look up other people's sensitive personal data from the public internet are refused. Source chips open in a new tab with `rel="noopener noreferrer"`; answer Markdown is rendered safely without `dangerouslySetInnerHTML` or raw model HTML. "Simpan ke Catatan" uses the existing validated `create_note` action via `/api/chat/actions` (no extra AI call), appends a date suffix when the title already exists so old notes are never overwritten, and only shows for the latest answer.

Timing: `maxDuration` for `/api/chat` is 60 seconds to keep the two-stage flow safely within the Vercel function limit, with budgets Stage 1 ≤ 21s, Stage 2 ≤ 25s, and knowledge fallback ≤ 8s. Server logs include lookup used/not used, durations per stage, source count, and error status without logging user content or keys.

Note: server logs may show `The 'credentials' option is deprecated. Please use the 'auth' object constructor instead.` This warning comes from the internal `firebase-admin` → `@google-cloud/firestore` → `google-auth-library` chain forwarding the service-account credential, not from application code. It is harmless and does not require switching away from `FIREBASE_ADMIN_*` credentials.

## User data layout

Data is stored in each signed-in user's own subcollections:

- `users/{userId}/tasks`
- `users/{userId}/projects`
- `users/{userId}/events`
- `users/{userId}/notes`
- `users/{userId}/chatMessages`
- `users/{userId}/settings`

`firebase.json` points the Firebase CLI at [firestore.rules](./firestore.rules). These rules deny all direct client access. The trusted server uses Firebase Admin, which bypasses Firestore rules, so it must always scope every operation to the Clerk user ID obtained from the verified session.
