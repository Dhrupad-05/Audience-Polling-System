import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Static and structural verification of Firestore Security Rules against the Dirty Dozen
 * security specification (all client writes denied, PII isolated, leaderboard 3-field locked).
 */
const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesContent = fs.readFileSync(rulesPath, 'utf8');

test('firestore.rules uses rules_version = 2 and global default-deny catch-all', () => {
  assert.match(rulesContent, /rules_version\s*=\s*'2'/);
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules denies all client writes across every collection', () => {
  const forbiddenAllowWrite = /allow\s+(create|update|delete|write)\s*:\s*if\s+(?!false\b)/g;
  const matches = rulesContent.match(forbiddenAllowWrite);
  assert.equal(matches, null, 'No collection may allow client writes');
});

test('firestore.rules isolates user PII, identityClaims, performances, scores, votes, and sessions', () => {
  assert.match(rulesContent, /match \/users\/\{uid\}[\s\S]*allow get:\s*if isValidId\(uid\) && isOwner\(uid\);\s*allow list:\s*if false;/);
  assert.match(rulesContent, /match \/identityClaims\/\{emailHash\}[\s\S]*allow read, write:\s*if false;/);
  assert.match(rulesContent, /match \/performances\/\{performanceId\}[\s\S]*allow read, write:\s*if false;/);
  assert.match(rulesContent, /match \/judgeScores\/\{judgeUid\}[\s\S]*allow read, write:\s*if false;/);
  assert.match(rulesContent, /match \/audienceVotes\/\{audienceUid\}[\s\S]*allow read, write:\s*if false;/);
  assert.match(rulesContent, /match \/audienceVoteShards\/\{shardId\}[\s\S]*allow read, write:\s*if false;/);
  assert.match(rulesContent, /match \/votingSessions\/\{sessionId\}[\s\S]*allow read, write:\s*if false;/);
  assert.match(rulesContent, /match \/adminConfig\/\{docId\}[\s\S]*allow read, write:\s*if false;/);
});

test('firestore.rules enforces 3-field projection on publicLeaderboard and verified auth on eventState/current', () => {
  assert.match(rulesContent, /isSafeLeaderboardDoc\(resource\.data\)/);
  assert.match(rulesContent, /hasOnly\(\['displayName', 'rollNumber', 'finalScore'\]\)/);
  assert.match(rulesContent, /match \/eventState\/\{stateId\}[\s\S]*allow get:\s*if isEmailVerified\(\) && stateId == 'current';/);
});
