# Google AI Studio — Implementation Master Prompt

Copy the entire prompt below into Google AI Studio Build mode. Build the application from scratch. Do not import, reuse, or imitate the backend logic of any previous audience-voting application.

---

## ROLE AND DELIVERY EXPECTATION

Act as a senior full-stack engineer, Firebase architect, application-security engineer, and test engineer. Build a complete, working, production-oriented responsive web application for **National Service Scheme (NSS), School of Computer Science Engineering (SCSE), KIIT University**.

The application is an individual participant scoring and audience-voting platform. It must use Google sign-in through Firebase Authentication and Cloud Firestore for persistent data. Use the current Google AI Studio full-stack web-app runtime: React + TypeScript frontend and Node.js server-side API. Deployable target is Cloud Run through Google AI Studio.

Do not produce a visual-only prototype. Every button and workflow described below must be wired to real authenticated server logic and Firestore persistence. Do not use mock authentication, local-only fake data, in-memory-only records, hardcoded judge accounts, placeholder success messages, or TODO stubs for critical functionality. Do not report an operation as successful until the server confirms the durable write.

Build from a clean architecture. There is no legacy code to migrate. Do not introduce teams, team leaders, rounds, quizzes, multi-criteria scoring, password login, custom JWTs, synthetic audience judge accounts, or the old mixed judge/audience score structure.

Before coding, establish the data model, role boundaries, scoring formula, session lifecycle, security rules, and API contracts below. Keep the implementation consistent across frontend, backend, Firestore Rules, tests, and documentation. If a Firebase/Admin SDK permission or platform limitation prevents a secure implementation, report the exact blocker and required setup; never silently weaken security by moving privileged writes to the browser.

## 1. APPLICATION STRUCTURE

The landing page must show the event identity and exactly four primary panels:

1. Judge Panel
2. Audience Panel
3. Participant Panel
4. Leaderboard

Each of the first three panels leads to Google sign-in and role-specific registration/entry. The Leaderboard is a separate destination and is read-only.

Use a polished, modern, institutional event design suitable for KIIT NSS SCSE. The experience should be clear and quick to use during a live event. Use a responsive desktop/mobile layout, strong information hierarchy, legible typography, accessible contrast, keyboard navigation, visible focus states, loading skeletons, empty states, and clear error states. Avoid unnecessary animations that interfere with the live timer or rapid judge use.

Suggested routes:
- `/` — home page
- `/judge` — Google sign-in, judge registration, pending approval, or verified judge dashboard
- `/audience` — Google sign-in and live audience voting panel
- `/participant` — Google sign-in and personal result panel
- `/leaderboard` — leaderboard

Route guards improve navigation only. Every protected action must also be authorized on the server.

## 2. REQUIRED TECHNOLOGY AND SECURITY ARCHITECTURE

Use:
- React + TypeScript frontend.
- Firebase Authentication Web SDK with Google provider only.
- Cloud Firestore.
- Node.js server-side API in the AI Studio full-stack runtime.
- Firebase Admin SDK on the server for token verification and Firestore privileged access.
- Firestore `onSnapshot` real-time listeners for active voting updates.
- Zod or a similarly strict schema validator for server request validation.
- Automated unit, integration, and end-to-end tests for business-critical flows.

The browser may use Firebase Auth and subscribe to explicitly safe read-only Firestore documents. All registration writes, role claims, judge scoring, voting-session creation, audience votes, score aggregation, performance completion, and public leaderboard projection writes must execute on the server using Firebase Admin SDK.

Every protected server request must:
1. Read the Firebase ID token from the Authorization bearer header.
2. Verify it using Firebase Admin SDK.
3. Derive the UID and email from the verified token/server user record.
4. Load the user's Firestore profile.
5. Check the stored role and judge approval state.
6. Validate every input and current business-state condition.

Never trust a client-supplied UID, email, display name, roll number, role, judge approval flag, score aggregate, session deadline, or target performer. Do not put service-account JSON/private keys/Admin SDK secrets in frontend code or public environment variables.

Google AI Studio may provision Firebase Authentication and Firestore for this app, but ensure the server runtime's preview/deployment service account has the minimum required IAM access for Admin SDK operations. Firebase Admin SDK access is not automatically granted in every setup. Do not use permissive Firestore rules or browser-side privileged writes as a workaround.

## 3. GOOGLE AUTHENTICATION AND ROLE REGISTRATION

All panel registrations use Google OAuth through Firebase Authentication. Enable only the Google provider for the requested registration flow. Use Firebase Auth session management (`onAuthStateChanged`). Do not build username/password login, password storage, or a second JWT system.

A Google email must be verified.

### Participant registration
- Require the normalized email to end exactly in `@kiit.ac.in`.
- Reject any other domain. The check must reject lookalike strings such as `person@kiit.ac.in.attacker.example`.
- The Participant's name comes from the verified Google profile (`displayName`/verified token name); do not ask them to type a replacement name.
- Derive roll number from the email local part before `@kiit.ac.in`. Do not ask for roll number input.
- Store role `PARTICIPANT`.

### Audience registration
- Require the same exact verified `@kiit.ac.in` domain.
- Store role `AUDIENCE`.
- Do not ask for a participant name or roll number; Audience users are identified by their Google identity.

### Judge registration
- Any verified Google email domain is allowed, including `gmail.com` and `kiit.ac.in`.
- Store role `JUDGE` with `judgeVerified: false` by default.
- The user must see a pending-approval page with a message that the account is awaiting organizer verification.
- Until `judgeVerified` is manually set to boolean `true` in Firestore by the organizer, no judge dashboard data or judge actions are accessible.
- The pending screen must show the Firebase UID so the organizer can identify the exact user record.

### One identity, one role
A single normalized Google email may be registered as exactly one of `JUDGE`, `AUDIENCE`, or `PARTICIPANT`. A Judge cannot be an Audience member or Participant; an Audience member cannot be a Participant; a Participant cannot be an Audience member.

Implement server-side role locking with an `identityClaims` collection and a Firestore transaction. Use a deterministic hash of normalized email as the claim document ID. If an email/UID already has another role, return a clear `ROLE_CONFLICT`; do not overwrite the previous role. Same-role sign-in must be idempotent. Concurrent registration attempts for different roles must not both succeed.

The client must not write `role` or `judgeVerified`. Security Rules must deny those writes.

### Manual judge verification procedure
Create Judge profiles at `users/{firebaseUid}` with `role: "JUDGE"` and `judgeVerified: false`. The organizer manually opens Firebase Console → Firestore → `users` → exact UID document and changes only `judgeVerified` to `true`. The app should detect the approval after reloading/listening and unlock the Judge Dashboard. Changing it back to `false` must block future judge API actions.

Do not create a judge verification admin panel. The organizer explicitly wants to perform this approval manually in Firebase Console.

## 4. FIRESTORE DATA MODEL

Create the following collections. You may choose consistent field naming (`camelCase`) but do not collapse separate roles or submission types into one ambiguous record.

### `users/{uid}`
Fields:
- `uid`
- `role`: `JUDGE | AUDIENCE | PARTICIPANT`
- `email` (normalized and server-derived)
- `displayName` (Google profile name, server-derived)
- `photoURL` (optional)
- `rollNumber` (Participant only; derived from email local part)
- `judgeVerified` (only relevant to Judge; false on registration)
- `createdAt`, `updatedAt`

Only the authenticated owner can read their minimal profile. No client writes.

### `identityClaims/{emailHash}`
Fields: `uid`, `role`, `emailHash`, `claimedAt`. Server-only; transactionally enforces one role per normalized email.

### `eventConfig/{eventId}`
Fields:
- `eventName`
- `isOpen`
- `audienceVotingEnabled`
- `votingDurationSeconds: 90`
- `judgeWeight: 0.80`
- `audienceWeight: 0.20`
- timestamps

Weights and duration are server-controlled configuration. Validate weights sum to 1.0. If `audienceVotingEnabled` is false, block Start Vote and allow judges to finalize results with Audience Average = 0.

### `performances/{performanceId}`
Use a deterministic ID based on the event and Participant UID so a Participant cannot get accidental duplicate performance records.

Fields:
- `eventId`
- `participantUid`
- `participantName` (Google name snapshot)
- `rollNumber` (email-derived snapshot)
- `status: REGISTERED | IN_PROGRESS | COMPLETED`
- `audienceSessionId` (nullable)
- private/internal score aggregates written at finalization: `judgeScoreCount`, `judgeAverage`, `audienceVoteCount`, `audienceAverage`, `finalScore`
- `createdAt`, `startedAt`, `completedAt`, `publishedAt`, `completedByUid`

These are server-managed fields. Never return aggregate fields to Audience or Participant clients.

Subcollection `performances/{performanceId}/judgeScores/{judgeUid}`:
- `judgeUid`
- `score` integer 1–10
- `submittedAt`
- `updatedAt`

One score document per Judge UID per performance. A Judge changing their score updates the same document, not a duplicate.

Subcollection `performances/{performanceId}/audienceVotes/{audienceUid}`:
- `audienceUid`
- `score` integer 1–10
- `votingSessionId`
- `submittedAt`

One vote document per Audience UID per performance. Use Audience UID as document ID so multiple tabs/retries cannot cast extra votes.

Create `performances/{performanceId}/audienceVoteShards/{shardId}` with 32 fixed shard documents, each containing `count` and `sum`. On each vote, derive a deterministic shard from the Audience UID hash, read the unique vote document and shard in one Firestore transaction, then create the vote and increment the shard atomically. This avoids a single hot aggregate document under concurrent voting. Sum shards at finalization to compute Audience Average. Do not update one shared performance aggregate document for every vote.

### `votingSessions/{sessionId}`
Fields:
- `eventId`
- `performanceId`
- `participantUid`
- `participantName`
- `rollNumber`
- `startedByUid`
- `startedAt`
- `endsAt`
- `status: ACTIVE | CLOSED`
- `closedAt`
- `createdAt`

Only one session per participant performance.

### `eventState/current`
This is the single real-time broadcast document. Fields:
- `eventId`
- `activeSessionId`
- `performanceId`
- `participantUid`
- `participantName`
- `rollNumber`
- `startedAt`
- `endsAt`
- monotonically increasing `version`
- `updatedAt`

This public live state must not contain judge marks, audience votes, score averages, or vote counts.

### `publicParticipants/{participantUid}`
Safe fields only: `participantUid`, `displayName`, `rollNumber`. No email or private user fields.

### `publicLeaderboard/{participantUid}`
Safe fields only: `displayName`, `rollNumber`, `finalScore`. It is the only public score projection. The public endpoint/UI must return exactly roll number, name, final score (no rank, breakdown, votes, counts, judge IDs, or private timestamps in the response).

## 5. JUDGE PANEL

After Google sign-in:
- If no role profile exists, offer Judge registration.
- If the account has another role, block Judge registration with a role-conflict message.
- If `role=JUDGE` and `judgeVerified=false`, show the pending-approval page only.
- If approved, show the Judge Dashboard.

Dashboard requirements:
- Show all registered Participants in a clear table/list.
- Show Participant name and roll number.
- Include a search box that searches case-insensitively by partial name or roll number.
- Each row contains the Participant, performance state, the current signed-in Judge's own saved mark if one exists, and controls: **Give Marks**, **Start Vote**, and a minimal **Complete / Publish Result** action when eligible.
- Give Marks opens a clear 1–10 integer rating input. Validate in UI and API. The server checks the Judge is still approved and the performance is not completed. Upsert by judge UID + performance.
- Do not use four separate criteria or totals above 10. There is exactly one score per Judge per Participant, on a 1–10 scale.
- Start Vote starts the single 90-second audience window for that Participant. Only a verified Judge can invoke it.
- Complete / Publish Result is needed to mark judging finished and publish a stable final score. It must be disabled while an audience window is unexpired and until at least one approved Judge has submitted a valid score.
- If audience polling is disabled globally or was not started for this Participant, Audience Average is zero.
- On completion, ordinary Judge changes are locked. The server must not rely on disabled buttons as the only lock.

If multiple Judges use the dashboard simultaneously, score submissions must not overwrite one another. Each Judge has a separate document in the per-performance `judgeScores` subcollection.

## 6. SHARED 90-SECOND AUDIENCE VOTING

This workflow is critical. Implement it exactly with a server-authoritative deadline.

### Start Vote
When a verified Judge presses Start Vote:
1. Send the performance ID to the server.
2. Server verifies current Judge approval, event config, participant, performance state, and session uniqueness.
3. Use a Firestore transaction. There must be at most one active event-wide voting session.
4. If the same session is already active, return that existing session and its original `endsAt`; never reset the clock.
5. If another Participant has an unexpired active session, reject with `ACTIVE_SESSION_EXISTS` and explain which session is active.
6. Create `startedAt` from server time and `endsAt = startedAt + 90 seconds`.
7. Write `votingSessions/{sessionId}`, link the performance, and update `eventState/current` atomically.

### Notify all Audience clients
The Audience panel subscribes to `eventState/current` with Firestore `onSnapshot` as soon as the signed-in Audience user opens the panel.

When a new session version/session ID arrives:
- Show an immediate prominent notification/modal/toast: “Voting has started for [Participant Name] ([Roll Number]).”
- Reveal the rating UI and shared countdown.
- Do not use a three-second polling interval.
- Do not start a new 90-second client countdown when the notification arrives.
- A client that opens/reconnects while a session is already active sees the exact same session and only the true remaining time.

Use the stored absolute `endsAt` deadline for display. The browser may refresh the countdown text every second, but that interval is presentation only. If practical, expose server time or a server offset so devices with inaccurate clocks display a more consistent countdown.

### Submit Audience vote
Audience member selects one integer rating from 1–10 and presses Submit.

The request should include only `sessionId` and `score`. The server determines the target Participant from the session record. Server checks:
- user role is exactly `AUDIENCE`;
- session is the current active session;
- event is open and audience voting enabled;
- server time is strictly earlier than `endsAt`;
- performance is not completed;
- score is integer 1–10;
- no `audienceVotes/{audienceUid}` already exists for that performance.

Use a Firestore transaction to create the unique vote and update aggregate state once. Two concurrent requests from the same UID must produce one accepted vote only. On confirmed success show “Vote submitted” and disable further submission for that Participant. If the server rejects the request, show a useful message and do not show success.

At or after `endsAt`, the server rejects the vote regardless of the displayed timer or client manipulation. A client must never be able to extend the time.

Audience users must never see judge marks, Judge Average, Audience Average, vote totals, other voters, or raw votes.

## 7. PARTICIPANT PANEL

- Authenticate with Google and enforce exact `@kiit.ac.in` domain.
- Show the Participant's Google profile name and derived roll number.
- If the performance status is `REGISTERED`, show exactly: **“You haven't performed yet.”**
- If status is `IN_PROGRESS`, show only a neutral status: “Your performance is recorded. Your result will appear after finalization.” Do not show partial scores.
- When the performance has been completed/published, display only **Final Score: X.XX / 10**.
- Do not show Judge Average, Audience Average, weighting, raw marks, vote count, individual judges, or any scoring details.
- No voting, judging, or editing controls.

The server endpoint for this panel must return a purpose-built response containing only status/message or finalScore. Do not fetch a full performance document and hide private fields in React.

## 8. LEADERBOARD

The home page's fourth button opens a searchable leaderboard.

Columns must be exactly:
- Roll Number
- Name
- Score

The Score is the final weighted score only. Do not show judge average, audience average, vote count, judge count, rank column, or breakdown. Search by name/roll number; sort by score descending; keep participants with no completed result at the bottom with `—` as their score. A public leaderboard endpoint/document may be read without authentication, but it must reveal only the three approved values. No direct client writes.

## 9. SCORING ENGINE — EXACT RULES

Use a pure tested score calculation service and call it from finalization. Do not calculate final scores independently in multiple UI components.

Judge Average:

`judgeAverage = sum(valid scores submitted by currently approved Judges) / count(those valid judge score records)`

Each verified Judge contributes at most one score per Participant. If a verified Judge has not submitted a score for that Participant, do not silently treat the missing score as zero and do not include that missing submission in the denominator.

Audience Average:

`audienceAverage = sum(valid unique Audience votes) / count(valid unique Audience votes)`

If there was no voting session or there were zero valid votes, `audienceAverage = 0`.

Final Score:

`finalScore = (0.80 * judgeAverage) + (0.20 * audienceAverage)`

Example: Judge marks `5, 7, 8, 10` → Judge Average `7.5`. Audience Average `8.0` → Final Score `7.6`.

No audience voting → Audience Average `0`. Judge Average `7.5` → Final Score `6.0`.

Persist full precision and format to two decimals for display. Final score remains 0–10. Reject out-of-range values, decimals, strings, NaN, null, or missing values.

Keep judge score records and audience vote records separate. Do not divide audience score by number of participants/teams. Do not add Judge Average and Audience Average. Do not include unverified judge records in aggregation.

## 10. PERFORMANCE FINALIZATION

Implement a clear server-owned performance state:
- `REGISTERED`
- `IN_PROGRESS`
- `COMPLETED`

When a verified Judge first saves a score or starts an audience session, set the performance to `IN_PROGRESS`.

A Judge finalizes through **Complete / Publish Result**. This extra completion action is required so the system can distinguish “not performed yet,” “judging in progress,” and “final result.”

The server must refuse finalization if:
- there are no valid scores from currently approved Judges;
- a voting session for that Participant is still unexpired;
- the performance is already completed with a conflicting request.

On finalization:
1. Re-read valid judge score records and verify judge approval.
2. Re-read valid audience vote totals by summing the fixed 32 audience-vote shards (and verify underlying vote records as required).
3. Compute Judge Average, Audience Average, and Final Score according to the exact formula.
4. Atomically mark performance completed and save final values internally.
5. Write `publicLeaderboard/{participantUid}` with only name, roll number, final score.
6. Clear the current active-session pointer if it points to this performance/session.
7. Return only finalScore to the completing Judge action; Participant API returns only finalScore; public leaderboard exposes only finalScore as the score value.

Once completed, block ordinary score edits and audience votes. Implement an idempotent finalization endpoint.

If no audience session was ever started, the Judge can complete the result and Audience Average is zero. If polling has been globally disabled, Start Vote is disabled and this same zero-audience calculation applies.

## 11. SERVER API ENDPOINTS

Create a clean server API layer with shared authentication/authorization middleware. At minimum implement:

- `GET /api/me`
- `POST /api/auth/register-role`
- `GET /api/participants`
- `PUT /api/judge/performances/:performanceId/score`
- `POST /api/judge/performances/:performanceId/start-voting`
- `POST /api/judge/performances/:performanceId/complete`
- `POST /api/audience/vote`
- `GET /api/participant/my-result`
- `GET /api/leaderboard`
- `GET /api/time` (or include reliable server time with session responses)

Return consistent JSON success/error envelopes with stable error codes. Never return raw Firestore documents. Keep request/response TypeScript types centralized. Validate all parameters and body schemas on the server.

Important error codes to implement include:
`UNAUTHENTICATED`, `EMAIL_NOT_VERIFIED`, `KIIT_EMAIL_REQUIRED`, `ROLE_CONFLICT`, `IDENTITY_ALREADY_CLAIMED`, `JUDGE_PENDING_APPROVAL`, `FORBIDDEN_ROLE`, `INVALID_SCORE`, `PERFORMANCE_NOT_FOUND`, `PERFORMANCE_COMPLETED`, `AUDIENCE_VOTING_DISABLED`, `ACTIVE_SESSION_EXISTS`, `SESSION_ALREADY_USED`, `SESSION_NOT_ACTIVE`, `VOTING_EXPIRED`, `ALREADY_VOTED`, `NO_JUDGE_SCORES`, `VOTING_STILL_ACTIVE`, `EVENT_CLOSED`, `INTERNAL_ERROR`.

## 12. FIRESTORE SECURITY RULES

Generate explicit `rules_version = '2'` rules using default-deny.

- Users may read only their own minimal user document.
- No client may create/update/delete user role, judge approval, identity claims, performance records, judge scores, audience votes, audience vote shards, voting sessions, aggregate fields, or leaderboard projections.
- Authenticated Audience/Judge clients may read only the safe active-session document needed for the panel.
- Safe public participant projection may be read by authenticated app users.
- Public leaderboard may be read without authentication only if all documents contain the three permitted values and nothing else.
- No user can write to `eventState/current`.
- No user can write `endsAt`, score aggregates, or final score fields.

Also implement server-side checks. Admin SDK bypasses Firestore Rules, so the API must enforce role and state authorization itself. Add tests that prove direct browser writes are denied.

## 13. RELIABILITY AND ERROR HANDLING

- Wrap all multi-document state changes in Firestore transactions.
- Use unique document IDs for identity claims, judge score submissions, and audience votes.
- Transaction callbacks must be safe to retry and have no external side effects.
- Prevent duplicate scores/votes when a user double-clicks or retries after a timeout.
- Do not show success until the durable server write has committed.
- On transient network error, preserve form selection and allow retry while valid.
- On reconnect, re-read auth/profile and re-subscribe to current event state; never reset an active timer.
- Show useful user-facing errors and request IDs when appropriate; do not expose stack traces or secrets.
- Keep business state in Firestore, not process memory, so server restarts do not lose the active session.
- Use request logging without recording ID tokens or unnecessary personal data.
- Use Firebase App Check when configured and appropriate; it supplements but does not replace Authentication/authorization.

Do not promise that cloud/network failures are impossible. Engineer for atomic writes, transaction retries, idempotency, monitoring, and clear failure feedback so there is no silent or duplicate data corruption.

## 14. REQUIRED TESTS BEFORE DECLARING COMPLETE

Write and run unit, integration, and end-to-end tests for all of these:

### Identity/role tests
- Gmail Judge registration creates pending Judge.
- Pending Judge cannot fetch protected judge roster or submit score/start vote/complete.
- After organizer manually sets `judgeVerified=true`, Judge actions work.
- Judge domain is unrestricted.
- Participant and Audience registration reject non-KIIT emails.
- Exact `@kiit.ac.in` suffix check rejects lookalike suffixes.
- Google name and roll number are derived server-side.
- Same email cannot register under two roles, including concurrent requests.
- Same role re-registration is idempotent.

### Authorization tests
- Participant cannot vote or judge.
- Audience cannot judge or access Participant private results.
- Judge cannot audience-vote.
- A pending/revoked Judge is blocked even if their browser still has the dashboard open.
- Client cannot modify role/approval, scores, votes, deadlines, aggregates, or public leaderboard.

### Score tests
- Reject scores 0, 11, 2.5, `"8"`, null, NaN, and missing.
- Judge score upsert creates one document per judge/performance.
- Re-scoring updates the same document and recalculates average correctly.
- Unverified judges are excluded.
- Audience vote average handles zero, one, and many votes.
- Final formula is always exactly 80% + 20%.
- No audience voting produces 80% judge average + 20% of zero.
- No valid judge score prevents publication.

### Timer/voting tests
- Start Vote stores one server-generated deadline at exactly 90 seconds after start.
- Multiple clients receive same session ID and `endsAt` through real-time subscription.
- Client joining midway sees remaining time, not a new 90 seconds.
- Browser refresh/reconnect does not restart the timer.
- Vote is accepted before deadline and rejected at/after deadline.
- Two concurrent vote requests for the same Audience UID create one vote only.
- A second session for another participant is blocked while one is active.
- Duplicate Start Vote for the same active participant does not reset deadline.
- A performance cannot get another voting session after its one session expires.
- Audience voting disabled blocks Start Vote and still permits valid result finalization with audience average zero.

### Privacy tests
- Participant API payload contains only status/message or final score.
- Audience API payload never contains judge averages, audience averages, vote counts, or raw votes.
- Public leaderboard API returns only roll number, name, and final score.
- Browser network inspection confirms no score breakdown leaks to Participant/Audience clients.

### Quality tests
- TypeScript build succeeds.
- No broken routes, console-breaking exceptions, dead buttons, or placeholder success handlers.
- Responsive layout works on mobile and desktop.
- Loading, waiting, pending, submitted, expired, disconnected, and error states are all implemented.

Do not claim complete until tests are run and results are reported honestly. If a test cannot be run due to a missing Firebase project or credential, state exactly what is blocked and supply the exact manual verification step.

## 15. MANUAL SETUP DOCUMENTATION TO GENERATE

Create a project README with:
1. Firebase project setup and linking steps in AI Studio.
2. Enable Google Authentication provider.
3. Firestore database creation and region selection reminder.
4. Required server runtime service-account IAM setup for Firebase Admin SDK.
5. Environment variables and which ones are server-only.
6. Firestore Rules and index deployment instructions.
7. How to register and manually verify a Judge using `users/{uid}.judgeVerified = true`.
8. How to set `eventConfig.audienceVotingEnabled` true/false and configure 90 seconds.
9. How to run tests and verify the 90-second timer with multiple browser sessions.
10. How to deploy using Google AI Studio/Cloud Run.
11. A production rehearsal checklist.

Never embed service-account secrets in the README or frontend source.

## 16. IMPLEMENTATION ORDER

Implement in this order, keeping each layer coherent:

1. Project setup, TypeScript types, Firebase client initialization, Firebase Admin server initialization, environment validation.
2. Firestore schema helpers, strict Security Rules, indexes, and role/identity registration transaction.
3. Google sign-in flows and role-specific route guards/pending Judge state.
4. Server authorization middleware and protected API layer.
5. Participant roster and Judge score upsert.
6. Voting session transaction and `eventState/current` real-time listener.
7. Audience rating UI and atomic unique vote submission.
8. Aggregation and Complete/Publish Result flow.
9. Participant personal result and safe public Leaderboard.
10. Error/loading/reconnect states, security tests, end-to-end tests, README, build verification.

You may refine the visual design as needed, but do not change the security model, role rules, score formula, 90-second server deadline, or privacy constraints.

## 17. FINAL RESPONSE REQUIRED FROM YOU (THE CODING AGENT)

When implementation is complete, report:
- What routes and core flows were implemented.
- Firestore collections/subcollections created.
- Server endpoints implemented.
- Security Rules and indexes created.
- How real-time session notification works.
- How the server enforces the 90-second deadline.
- How judge verification is done manually.
- Exact test commands and which tests passed/failed/not run.
- Any required Firebase Console or IAM setup still outstanding.
- Any genuine limitations or unresolved blockers.

Do not state “production ready” merely because the preview renders. Production readiness requires real Firebase-backed tests, permission checks, and a complete build.

---

**End of master prompt.**
