# Security Specification — NSS SCSE KIIT University Audience Voting Platform

## 1. Data Invariants
1. **Default Deny & Server-Only Writes**: All Firestore client writes (`create`, `update`, `delete`) across every collection are denied (`allow write: if false;`). Privileged writes execute exclusively on the Express backend via Firebase Admin SDK after ID token verification and role/state authorization.
2. **PII & Profile Isolation**: `users/{uid}` is readable (`get`) only by the authenticated owner (`request.auth.uid == uid`), never listed, and never writable by clients.
3. **One Identity, One Role**: `identityClaims/{emailHash}` is completely inaccessible to clients (`allow read, write: if false;`).
4. **Score & Vote Privacy**: `performances`, `judgeScores`, `audienceVotes`, `audienceVoteShards`, `votingSessions`, and `eventConfig` are completely inaccessible to clients (`allow read, write: if false;`).
5. **Safe Real-Time Broadcast**: Only authenticated, email-verified users may `get` `/eventState/current`, which holds no marks, averages, or counts.
6. **Safe Public Leaderboard**: `/publicLeaderboard/{participantUid}` is readable only when documents contain strictly `['displayName', 'rollNumber', 'finalScore']` and nothing else.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. Client attempts to create `users/{ownUid}` with `role: "JUDGE"` and `judgeVerified: true`.
2. Client attempts to update own `users/{ownUid}` to flip `judgeVerified: true` or `role: "JUDGE"`.
3. Client attempts to `get` another user's `users/{otherUid}` document (PII email leak).
4. Client attempts to `list` `/users` collection to scrape KIIT emails.
5. Client attempts to create or overwrite `identityClaims/{hash}` to hijack an email claim.
6. Client attempts to write directly to `performances/{id}` setting `finalScore: 10` or `status: "COMPLETED"`.
7. Client attempts to write directly to `performances/{id}/judgeScores/{uid}` bypassing judge approval.
8. Client attempts to write directly to `performances/{id}/audienceVotes/{uid}` bypassing 90s deadline.
9. Client attempts to read `performances/{id}/judgeScores` or `audienceVotes` to leak raw marks.
10. Client attempts to overwrite `eventState/current` to extend `endsAt` or spoof `participantUid`.
11. Client attempts to write directly to `publicLeaderboard/{uid}` with a fabricated score.
12. Unauthenticated or unverified-email client attempts to read `eventState/current` or `publicParticipants`.

## 3. Concurrency and Recovery Protocol

1. All backend mutations use Firestore serializable transactions; every transaction completes its reads before issuing writes.
2. Hot resources use distributed leases in `concurrencyLocks/{encodedResource}`. Required locks are acquired in sorted order, held through commit, and released afterward (strict two-phase locking).
3. Leases have a bounded lifetime (30 seconds by default). A 15-second backend scheduler reclaims expired records, and any future acquirer can reclaim an expired record immediately if a process crashes.
4. Judge/lifecycle writes lock the participant performance and shared event-state resource. Audience writes lock only the participant/session vote shard, preserving throughput while Firestore transaction conflict retries protect finalization against a racing vote.
5. A lock contention timeout returns a retryable `409 CONCURRENCY_CONFLICT`; it never partially commits a score, vote, count, or leaderboard update.
