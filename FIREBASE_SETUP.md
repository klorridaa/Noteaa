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

The chatbot uses the Google Gemini API through the authenticated `/api/chat` server endpoint. Create an API key in Google AI Studio, add it as the server-only environment variable `GEMINI_API_KEY`, and optionally set `GEMINI_MODEL` (defaults to `gemini-3.8-flash`). Keep the key private: never use a `NEXT_PUBLIC_*` variable and never commit it. The server sends only the signed-in user's recent chat history, their current message, and a compact summary of their tasks, projects, events, and notes to Gemini; proposed changes are only applied after the user confirms them in the UI. If `GEMINI_API_KEY` is missing the rest of the app keeps working and the chatbot shows that AI is not configured yet.

## User data layout

Data is stored in each signed-in user's own subcollections:

- `users/{userId}/tasks`
- `users/{userId}/projects`
- `users/{userId}/events`
- `users/{userId}/notes`
- `users/{userId}/chatMessages`
- `users/{userId}/settings`

`firebase.json` points the Firebase CLI at [firestore.rules](./firestore.rules). These rules deny all direct client access. The trusted server uses Firebase Admin, which bypasses Firestore rules, so it must always scope every operation to the Clerk user ID obtained from the verified session.
