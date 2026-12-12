# NSS SCSE KIIT University — Audience Voting & Participant Scoring Platform

Full-stack real-time scoring and 3-minute audience voting platform built for **National Service Scheme (NSS), School of Computer Science Engineering (SCSE), KIIT University**.

## Architecture Overview

- **Frontend (`/`)**: React + TypeScript + Tailwind CSS + Firebase Web SDK (Google Sign-In & Firestore `onSnapshot` listeners) + client-side LRU cache with TTL (`src/utils/lruCache.ts`).
- **Backend (`/api/*`)**: Express + TypeScript (`server.ts`) verifying Firebase ID tokens and executing atomic Firestore transactions via `firebase-admin`.
- **Concurrency control**: Hot write paths use deterministic, distributed Firestore lease locks around serializable transactions. Locks are acquired in sorted order (two-phase locking), expire after 30 seconds if a server dies, and are swept every 15 seconds. Audience votes lock only their deterministic vote shard, while judge/lifecycle operations lock the participant performance and shared event-state resource.
- **Scoring Formula**: `Final Score = (0.80 × Judge Average) + (0.20 × Audience Average)` (with missing judge marks excluded and zero audience votes or skipped poll yielding `audienceAverage = 0`).

## Routes

- `/` — Institutional landing page with Judge, Audience, Participant, and Leaderboard panels
- `/judge` — Google sign-in, pending verification gate, and verified Judge Scoring Dashboard (1–10 scoring)
- `/audience` — `@kiit.ac.in` Google sign-in and real-time 3-minute audience voting panel
- `/participant` — `@kiit.ac.in` Google sign-in and personal result status (`REGISTERED`, `IN_PROGRESS`, or `Final Score: X.XX / 10`)
- `/leaderboard` — Public searchable standings (`Roll No`, `Name`, `Score`)
- `/admin` — Hidden direct-URL Organizer Panel (not linked in navigation) protected by `ADMIN_SECRET` with two tabs: **Judge Verification** and **Audience Voting & Completion** (start 3-minute audience vote & finalize/lock scores)

## Firebase & IAM Setup

1. **Google Authentication Provider**:
   - Open Firebase Console (`audience-voting-platform`) → Authentication → Sign-in method → enable **Google**.
   - Under **Authentication → Settings → Authorized domains**, ensure both your preview domain (`ais-dev-vzqrwlzrptjv2xjaexiwm3-925401314268.asia-east1.run.app`) and shared/published domain (`ais-pre-vzqrwlzrptjv2xjaexiwm3-925401314268.asia-east1.run.app`) are listed.
2. **Firestore Database & Location**:
   - Database ID configured in `firebase-applet-config.json`: `ai-studio-98a742a5-ab75-4417-abff-b3bb82e7fe79` (project `audience-voting-platform`).
3. **Server Runtime IAM Permission (Required for Admin SDK)**:
   - Grant `roles/datastore.user` (**Cloud Datastore User**) on project `audience-voting-platform` to the active server runtime service account:
     - **Development / Preview URL (`ais-dev-...`)**: `ais-sandbox@ais-asia-east1-68fc2246d954421.iam.gserviceaccount.com`
     - **Shared / Published App URL (`ais-pre-...` / Cloud Run)**: Grant `roles/datastore.user` to the runtime service account shown in the Cloud Run service details (or shown directly in the app's 503 error banner if missing).
   - Do **not** grant `Owner` or `Editor`. Keep all secrets server-side; never commit service account JSON keys.
4. **Deploy Security Rules & Indexes**:
   - Security rules (`firestore.rules`) deny all client writes and restrict reads to owner `users/{uid}`, verified `eventState/current`, and strict 3-field `publicLeaderboard`.
   - Validate rules with `npx eslint firestore.rules` and copy/paste `firestore.rules` into **Firebase Console → Firestore Database → Rules** (and click **Publish**), or deploy via Firebase CLI (`firebase deploy --only firestore:rules,firestore:indexes`).

## Judge Verification (`/admin`)

1. Set the server secret **`ADMIN_SECRET`** in your environment (`.env` / AI Studio **Settings → Secrets**). If `ADMIN_SECRET` is not yet configured in the environment, visiting `/admin` lets the organizer claim an initial secret once.
2. Judge signs in on `/judge` using any verified Google email (`gmail.com` or `kiit.ac.in`).
3. The server creates `users/{uid}` with `role: "JUDGE"` and `judgeVerified: false`.
4. Organizer navigates directly to **`/admin`**, enters the admin secret, searches the judge by Name or Email, and clicks **Verify**.
5. The Judge UI detects `judgeVerified: true` automatically and unlocks the Judge Scoring Dashboard (no manual Firestore Console editing required). Setting `judgeVerified` back to `false` in Firestore immediately blocks subsequent judge API requests.

## Event Configuration (`eventConfig/nss-scse-kiit-2026`)

Auto-created on first registration with:
- `isOpen: true`
- `audienceVotingEnabled: true` (toggle to `false` in Firestore Console to disable audience polling; judges can still finalize with `audienceAverage = 0`)
- `votingDurationSeconds: 180`
- `judgeWeight: 0.80`, `audienceWeight: 0.20`

## Testing & Verification

Run all unit, rules, and API integration tests:

```bash
npx --yes tsx --test src/shared/validation.test.ts src/shared/scoring.test.ts src/shared/session.test.ts src/utils/lruCache.test.ts firestore.rules.test.ts server/concurrency.test.ts tests/concurrencyIntegration.test.ts tests/votingIntegration.test.ts
npx eslint firestore.rules
npm run lint
npm run build
```

### Concurrency protocol

Every mutation follows the same sequence: validate/authenticate, acquire all required resource leases in a deterministic order, execute the existing Firestore transaction with all reads before writes, commit, then release the leases. Firestore optimistic transaction retries remain the final serialization guard if a vote on another shard races with finalization. A busy lease returns `409 CONCURRENCY_CONFLICT`; clients may safely retry the request. Lease expiry and the server-side sweeper prevent abandoned locks from becoming permanent.

### Multi-Session 3-Minute Timer Verification

1. Open two separate browser windows signed in as two different `@kiit.ac.in` Audience accounts on `/audience`.
2. Open `/admin`, unlock with the admin secret, switch to **Audience Voting & Completion**, and click **Start Vote** for a participant.
3. Confirm both Audience tabs immediately display the live notification banner, the same participant, and synchronized `03:00` countdown.
4. Open a third Audience tab 20 seconds later and verify it shows `~02:40` (never resetting to `03:00`).

## Pre-Event Rehearsal Checklist

- Confirm all event Judges have `judgeVerified: true` in `users/{uid}`.
- Confirm `eventConfig/nss-scse-kiit-2026` has `isOpen: true` and desired `audienceVotingEnabled`.
- Test one end-to-end participant flow with two Audience sessions, then clear test documents before live event kickoff.
