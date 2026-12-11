# Product Requirements Document (PRD)
## NSS SCSE KIIT University — Audience Voting and Participant Scoring Platform

**Version:** 1.0  
**Status:** Build specification  
**Product type:** Responsive web application  
**Primary build environment:** Google AI Studio Build mode  
**Identity and data platform:** Firebase Authentication + Cloud Firestore

---

## 1. Product summary

Build a reliable, real-time scoring and audience-voting platform for National Service Scheme (NSS), School of Computer Science Engineering (SCSE), KIIT University.

The platform manages individual participants. It has three authenticated user roles—Judge, Audience, and Participant—and one public-facing Leaderboard destination. All users authenticate with Google. Participant and Audience accounts must use a verified `@kiit.ac.in` Google account. Judge accounts may use any verified Google account but cannot access judge functionality until an organizer manually approves that account in Firestore.

Judges give each participant an integer score from 1 to 10. When a judge starts audience voting for a participant, one shared 90-second voting window begins. Every connected Audience panel receives the same active participant and deadline through Firebase real-time updates. An Audience member may submit one integer rating from 1 to 10 for that participant during that window.

The participant's final score is:

`Final Score = (0.80 × Judge Average) + (0.20 × Audience Average)`

If audience voting was not started, or no valid audience votes were received, Audience Average is `0`. The final score remains on a 0–10 scale. Participants see only their own final score. The public Leaderboard displays only roll number, name, and final score. It must never reveal judge averages, audience averages, raw votes, or scoring breakdowns.

## 2. Product goals

1. Prevent one person from registering as more than one role.
2. Ensure only manually approved judges can perform judge actions.
3. Ensure only verified KIIT email accounts can register as Participants or Audience members.
4. Make each judge score and audience vote attributable, unique, range-checked, and persisted reliably.
5. Make the 90-second voting window server-authoritative and shared by all Audience clients.
6. Deliver immediate audience notifications without polling every few seconds.
7. Compute the final score consistently from actual valid submissions.
8. Expose only the minimum score information required by each role.
9. Provide a searchable participant roster and searchable leaderboard.
10. Make failures visible and recoverable; never show success when the server has not confirmed persistence.

## 3. Non-goals

- No teams, team leaders, team members, rounds, quizzes, quiz scoring, or multi-criteria judging from the old application.
- No password-based registration or custom password storage.
- No public self-approval of judges.
- No participant-to-participant voting, participant self-voting, or judge voting as an Audience member.
- No public display of judge scores, audience averages, vote counts, judge identities, or internal aggregation data.
- No phone-number collection unless it becomes a separately approved requirement. The participant roll number is derived from the email address, not entered manually.
- No dependency on the previous application's backend, database schema, scoring code, custom JWTs, or polling implementation.

## 4. Roles and access rules

### 4.1 Judge

- Sign in using Google OAuth/Firebase Authentication.
- May use any Google email domain, including `gmail.com`; there is no KIIT domain restriction for judges.
- The account is created with `role = JUDGE` and `judgeVerified = false`.
- Until `judgeVerified` is manually changed to `true` by an organizer in Firebase Console, the user sees a pending-verification screen and cannot access judge data or perform judge actions.
- Once approved, the judge can open the Judge Dashboard, search the participant roster, submit/update their own 1–10 score for each participant, start an audience voting session, and complete a participant's performance/result.
- A judge account is permanently role-locked as Judge unless an organizer performs an explicit administrative correction. It cannot also register as Participant or Audience.
- Judge score submissions are accepted only while the performance is not finalized and only while the submitting judge is currently approved.

### 4.2 Audience

- Sign in using Google OAuth/Firebase Authentication.
- The Google account must have a verified email ending exactly in `@kiit.ac.in` (case-insensitive after normalization).
- The account is created with `role = AUDIENCE`.
- Audience members can see participant names and roll numbers, the currently active voting participant, the shared countdown, and their own vote-submission state.
- They may submit exactly one rating from 1 to 10 per participant/performance, and only while that participant's server-created voting window is active.
- Audience members cannot vote before voting starts, after the server deadline, or for any other participant.
- Audience members cannot access judge or participant-only endpoints or see judge/audience score breakdowns.
- An Audience account cannot also be a Participant or Judge.

### 4.3 Participant

- Sign in using Google OAuth/Firebase Authentication.
- The Google account must have a verified email ending exactly in `@kiit.ac.in`.
- The Participant name comes from the authenticated Google profile. The roll number is derived from the local part of the email address (the portion before `@kiit.ac.in`). Neither value is manually entered or accepted from an untrusted client payload. Audience accounts also require the KIIT domain, but their email local part is not treated as a participant roll number.
- The account is created with `role = PARTICIPANT`.
- The participant can view their own performance state and, after the result has been finalized, their own final score only.
- If the performance is still `REGISTERED`, show: **“You haven't performed yet.”** If it is `IN_PROGRESS`, show only a neutral status such as “Your performance is recorded. Your result will appear after finalization.” Once it is `COMPLETED`, show the final score only.
- A Participant cannot submit an audience vote, judge score, or any other participant's result request.
- A Participant account cannot also be an Audience member or Judge.

### 4.4 Leaderboard visitor

- The Leaderboard is a separate home-page destination, not a fourth account role.
- It displays exactly three data columns: **Roll Number**, **Name**, and **Score**.
- The Score column contains only the final weighted score, rounded for display to two decimal places. It must not expose Judge Average, Audience Average, raw marks, vote count, or judge/voter identities.
- Provide search by roll number or name and sort by final score descending.
- A participant with no finalized result may be shown with an em dash (`—`), not a fabricated score.

## 5. Registration and identity requirements

1. All panel registrations begin with Google sign-in using Firebase Authentication.
2. Require a verified Google email. The server must verify the Firebase ID token; never trust an email, UID, role, name, or roll number sent as ordinary request data.
3. Normalize email to lowercase and trim whitespace before domain and uniqueness checks.
4. Participant/Audience domain validation must use an exact suffix check for `@kiit.ac.in`; strings such as `person@kiit.ac.in.attacker.example` must fail.
5. Judge email domain is unrestricted, but it must still be an authenticated, verified Google identity.
6. Create one authoritative user profile and one server-controlled email identity-claim record per normalized email. Use a Firestore transaction to prevent two simultaneous registration requests from claiming different roles for the same email.
7. Once the email is claimed for a role, subsequent attempts to register the same identity under another role must be rejected with a clear role-conflict message. Signing back into the existing role is allowed.
8. The role field and judge approval field must never be writable from the browser.
9. Do not store Google passwords, OAuth access tokens, refresh tokens, or private service-account keys in Firestore.
10. If Google does not provide a usable display name, fail registration gracefully and explain that the Google profile needs a name; do not invent one or allow arbitrary name substitution.

## 6. Home page and navigation

The home page contains the event identity and exactly four primary destinations:

1. **Judge Panel** — Google sign-in, registration, pending-approval state, or verified Judge Dashboard.
2. **Audience Panel** — Google sign-in, KIIT-domain validation, and Audience voting panel.
3. **Participant Panel** — Google sign-in, KIIT-domain validation, and personal result panel.
4. **Leaderboard** — searchable public-facing score table with only roll number, name, and final score.

The panel cards must be obvious, keyboard accessible, responsive, and usable on mobile devices. Route guards are for user experience only; the server must independently enforce every permission.

## 7. Judge Dashboard requirements

- Show the full participant roster in a table/list view.
- Each participant row shows name, roll number, performance state, the judge's own submitted mark (if any), and the relevant actions.
- Provide search by participant name or roll number. Search should be case-insensitive and match partial strings.
- Provide **Give Marks**: open an accessible 1–10 integer score control; validate on both client and server; save the score against the authenticated judge UID and participant performance. One judge has one score record per participant/performance. Re-submitting updates that judge's score rather than creating a duplicate.
- Provide **Start Vote**: create the one 90-second audience voting session for that participant, subject to global event settings and session concurrency rules.
- Provide a minimal **Complete / Publish Result** action. This action is required to distinguish a performance whose judging is still in progress from a result that is final. It is available only when at least one valid score from an approved judge exists and no unexpired audience voting session is active. If no audience session was started, finalize using Audience Average = 0. If a session was started, wait until its 90-second deadline has passed.
- Once completed, the performance becomes immutable to ordinary judges; score changes require a separately authorized administrative correction procedure.
- If audience voting is globally disabled, Start Vote is disabled and judges can still complete the participant's result using Audience Average = 0.
- A judge's approval being revoked must block subsequent judge actions immediately after the next server authorization check.

## 8. Audience Panel requirements

### Waiting state

- Display a clear “Waiting for the next performance” state when there is no active audience session.
- Listen to the single authoritative active-session document in Firestore using a real-time subscription. Do not implement a three-second polling loop.

### Voting-start event

- When a verified Judge starts voting, the server persists the session and updates the event's active-session pointer.
- Every connected Audience panel receives the new active session through the real-time listener and displays a prominent notification/modal/toast containing the participant's name and roll number.
- All clients receive the same `startsAt` and `endsAt` timestamps. A client joining late sees only the actual remaining time; the timer must never restart for that client.
- Duration is exactly 90 seconds, measured from the server-generated start/deadline, not from when a notification reaches an individual browser.

### Vote submission

- Display the participant's name and roll number, a shared countdown, and an integer 1–10 rating control.
- The Audience member submits one score for the active participant. The server derives the participant from the session record; do not trust a target participant ID supplied by the client.
- Once the server confirms a successful vote, show a confirmation and disable further voting for that participant.
- If the account has already voted for that participant, show “You have already voted” and do not offer another submission.
- A failed network request must not show a success state. Permit a safe retry while the session is still active; the server must make the operation idempotent and prevent duplicate votes.
- At or after the server deadline, all vote submissions are rejected even if a browser countdown is inaccurate or manipulated.
- Audience users never see judge marks, judge average, audience average, vote totals, or other audience members' submissions.

## 9. Participant Panel requirements

- Show the authenticated participant's Google display name and derived roll number.
- If there is no completed performance/result, show “You haven't performed yet.”
- After finalization, show one score only: **Final Score: X.XX / 10**.
- Do not show judge average, audience average, weight calculations, raw judge marks, raw votes, voter counts, or judge identities.
- No voting or scoring controls are present.

## 10. Scoring and aggregation rules

### Judge Average

For a participant performance, collect the valid score records submitted by judges who are currently approved (`role = JUDGE` and `judgeVerified = true`). Each such score is an integer from 1 to 10. A judge contributes at most one score record to a given participant performance; an allowed edit replaces that judge's prior score.

`Judge Average = sum(valid approved-judge scores) / count(valid approved-judge score records)`

The denominator is the number of approved judges who actually submitted a valid score for that participant. A missing submission is not silently treated as zero. If there are no valid judge scores, the result cannot be published.

### Audience Average

Collect the valid, unique votes from Audience-role users for that participant performance.

`Audience Average = sum(valid audience vote scores) / count(valid audience vote records)`

If no audience voting session was started, or the session ended with zero valid votes, Audience Average is defined as `0`.

### Final Score

`Final Score = (Judge Average × 0.80) + (Audience Average × 0.20)`

- Use full numeric precision for calculation and persistence; round only for display (two decimal places).
- The final score remains between 0 and 10.
- Example: Judge scores `5, 7, 8, 10` produce Judge Average `7.5`. If the Audience Average is `8.0`, Final Score is `7.6`.
- If Judge Average is `7.5` and audience polling was not used, Audience Average is `0`, so Final Score is `6.0`.
- If the audience window is active, the result cannot be finalized until the deadline has passed.

## 11. Performance and voting state model

### Performance states

- `REGISTERED` — participant exists but has not been marked as performing/scored.
- `IN_PROGRESS` — a verified judge has saved a score or started the audience session; marks may still be submitted/updated.
- `COMPLETED` — judge has finalized the result; ordinary score changes and votes are blocked.

### Voting session states

- `ACTIVE` — a judge-started session exists and server time is before `endsAt`.
- `EXPIRED` — server time is at or beyond `endsAt`; no vote can be accepted.
- `CLOSED` — the server has recorded closure for audit/state cleanup.

Each participant performance can have at most one audience voting session in this event. This prevents restarting a participant's window to create extra vote opportunities. An event-level `audienceVotingEnabled` setting can disable audience voting globally.

### Global concurrency rule

Only one participant's audience voting session may be active at a time for the event. Starting another participant while an unexpired session exists must fail with a clear “Another voting session is active” message. A duplicate start request for the same active session must return that same session and must not reset its deadline.

## 12. Reliability and user experience requirements

- Use atomic server-side transactions for role claims, starting a session, score upserts, vote uniqueness, and finalization.
- Use stable IDs and idempotent request handling so double-clicks/retries cannot create duplicate records.
- Never report a successful registration, score, vote, session start, or publication until the server confirms it.
- Provide distinct loading, success, empty, pending, permission-denied, validation, network, and server-error states.
- If a submission fails due to a transient network problem, retain the selected score locally in the form and allow retry while the operation is still valid.
- If a client disconnects during a session, it must reconnect to the current real-time state and show the correct remaining time.
- The backend, not client state, is authoritative for roles, marks, votes, deadlines, performance completion, and final scores.
- No system can guarantee that networks or cloud services never fail. The engineering requirement is to prevent silent data loss, avoid partial writes, detect errors, and make retries safe.

## 13. Security and privacy requirements

- Verify Firebase ID tokens on every protected server request.
- Read role and `judgeVerified` from Firestore on the server; never trust role claims supplied by the browser.
- Enforce Firestore Security Rules with default-deny access. All role assignment, score, vote, session, aggregate, and leaderboard writes are server-only.
- Expose only a safe public participant projection and safe leaderboard projection. Never return raw private Firestore documents to the browser.
- Audience and Participant response payloads must not contain judge scores, audience averages, vote counts, raw votes, or judge IDs.
- The Judge Dashboard may display the currently signed-in judge's own submitted mark; it does not need to expose other judges' marks or audience vote details.
- Do not expose internal exception traces, service-account details, or tokens to users.
- Apply server-side input validation, request size limits, basic rate limiting, and Firebase App Check where configured and compatible with the deployment.

## 14. Acceptance criteria

The product is not complete until all of the following pass in a real Firebase-backed environment:

1. Google sign-in succeeds for a normal Gmail account in the Judge flow; the account remains pending until `judgeVerified` is manually set true.
2. A pending judge cannot call any judge API or read the Judge Dashboard's protected data.
3. An approved judge can use judge actions from a Gmail or KIIT account.
4. A non-KIIT account is rejected by Participant and Audience registration.
5. A verified `@kiit.ac.in` account can register as Participant or Audience.
6. The same normalized email cannot register under two roles, including two concurrent attempts.
7. A participant email's local part is used as the roll number; the Google profile name is used as the display name.
8. A Participant cannot submit a vote or judge score, and a Judge cannot submit an audience vote.
9. Scores outside integer range 1–10 are rejected server-side.
10. Two simultaneous vote requests from the same Audience UID yield exactly one accepted vote.
11. A vote cannot be accepted before voting starts, after expiry, for a different session, or after performance completion.
12. Starting a session generates one server deadline exactly 90 seconds after the server start time.
13. Multiple connected Audience clients receive the same session ID and `endsAt`; reconnecting clients do not receive a fresh 90 seconds.
14. A second active session cannot be started for another participant while the first is unexpired.
15. Judge average, audience average, and final score match the defined formulas.
16. With no audience votes, Audience Average is zero and final score is 80% of Judge Average.
17. The Participant page displays only “You haven't performed yet” before completion and only the final score after completion.
18. The public Leaderboard payload and UI contain only roll number, name, and final score.
19. Direct browser writes to protected Firestore collections are denied.
20. Refreshing or reconnecting does not duplicate votes or scores.
21. The app has no production mock data, fake authentication, placeholder success handlers, or unimplemented critical action buttons.
22. The generated project builds without TypeScript errors and passes the defined automated tests.

## 15. Assumptions made to make the system deterministic

- This is an individual-participant event, not a team event.
- Each participant has one performance/result in the current event.
- Each judge may submit one 1–10 score per participant; an update replaces that judge's previous score until the result is finalized.
- Each Audience member may submit one 1–10 vote per participant, regardless of whether the client has multiple tabs open.
- Missing judge submissions are excluded from the average rather than treated as zero. The average denominator is valid submissions from currently approved judges.
- A distinct Complete/Publish action is included because the system needs an unambiguous point at which a participant's result becomes final. It also allows audience polling to be skipped without waiting indefinitely.
- If the organizers disable audience voting or never start a session for a participant, the Audience Average is zero.
- No mobile-number field is collected; “number” is interpreted as the roll number derived from the KIIT email address.
- The Leaderboard may be read without signing in, but it exposes only its three approved fields. If public access is not desired, make it authenticated-read without changing the payload.
