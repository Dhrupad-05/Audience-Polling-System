import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractRollNumber,
  isExactKiitEmail,
  isValidEmailFormat,
  normalizeEmail,
  validateIntegerScore,
} from './validation';
import { getShardId, getShardIndex, hashEmail, SHARD_COUNT } from '../../server/cryptoUtils';

test('normalizeEmail trims and lowercases', () => {
  assert.equal(normalizeEmail('  22051234@KIIT.AC.IN  '), '22051234@kiit.ac.in');
});

test('isValidEmailFormat accepts teacher @kiit.ac.in and gmail without roll checks', () => {
  assert.equal(isValidEmailFormat('prof.sharma@kiit.ac.in'), true);
  assert.equal(isValidEmailFormat('chief.judge@gmail.com'), true);
  assert.equal(isValidEmailFormat('dean_scse@kiituniversity.ac.in'), true);
  assert.equal(isValidEmailFormat('not-an-email'), false);
  assert.equal(isValidEmailFormat('missing@tld'), false);
  assert.equal(isValidEmailFormat('bad user@gmail.com'), false);
});

test('isExactKiitEmail accepts valid @kiit.ac.in emails and rejects lookalikes', () => {
  assert.equal(isExactKiitEmail('22051234@kiit.ac.in'), true);
  assert.equal(isExactKiitEmail('  Alice.Student@KIIT.AC.IN '), true);
  assert.equal(isExactKiitEmail('person@kiit.ac.in.attacker.example'), false);
  assert.equal(isExactKiitEmail('person@sub.kiit.ac.in'), false);
  assert.equal(isExactKiitEmail('person@gmail.com'), false);
  assert.equal(isExactKiitEmail('@kiit.ac.in'), false);
  assert.equal(isExactKiitEmail('bad user@kiit.ac.in'), false);
});

test('extractRollNumber derives roll number from KIIT email local part', () => {
  assert.equal(extractRollNumber('22051234@kiit.ac.in'), '22051234');
  assert.equal(extractRollNumber('  2305999@KIIT.AC.IN '), '2305999');
  assert.throws(() => extractRollNumber('judge@gmail.com'), /KIIT_EMAIL_REQUIRED/);
});

test('validateIntegerScore accepts integers 1..10 only', () => {
  for (let i = 1; i <= 10; i++) {
    assert.equal(validateIntegerScore(i), i);
  }
  assert.equal(validateIntegerScore(0), null);
  assert.equal(validateIntegerScore(11), null);
  assert.equal(validateIntegerScore(-3), null);
  assert.equal(validateIntegerScore(2.5), null);
  assert.equal(validateIntegerScore('8'), null);
  assert.equal(validateIntegerScore(null), null);
  assert.equal(validateIntegerScore(undefined), null);
  assert.equal(validateIntegerScore(NaN), null);
  assert.equal(validateIntegerScore(Infinity), null);
});

test('hashEmail is deterministic and case-insensitive', () => {
  const a = hashEmail('TestUser@KIIT.AC.IN');
  const b = hashEmail('  testuser@kiit.ac.in ');
  assert.equal(a, b);
  assert.equal(a.length, 64);
});

test('getShardIndex and getShardId map deterministically into 32 shards', () => {
  const idx = getShardIndex('audience-uid-123');
  assert.ok(idx >= 0 && idx < SHARD_COUNT);
  assert.equal(getShardIndex('audience-uid-123'), idx);
  assert.match(getShardId('audience-uid-123'), /^shard_\d{2}$/);
});
