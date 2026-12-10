/**
 * FILE:      test/exact.test.ts
 * CREATED:   2026-12-09 15:38 +03
 * TASK:      #2172
 * AUTHOR:    M Alhassoun
 * WHAT:      Tests that the *-exact credit fields are preferred over the rounded plain fields.
 * WHY:       Accounts with a credit factor above 1.00 get rounded integers plus decimal *-exact fields.
 * USAGE:     node --import tsx/esm --test test/exact.test.ts
 * DEPENDS:   node:test; https.request is mocked (no network). Send tests need KWTSMS_TEST_NUMBER.
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { KwtSMS, type SendResult, type BulkSendResult } from '../src/client.ts';
import { testNumberSkip, testNumber } from './test-number.ts';

const needsNumber = { skip: testNumberSkip };

const BAL_EXACT = { result: 'OK', available: 44, purchased: 0, 'available-exact': 44.5, 'purchased-exact': 0 };
const SEND_EXACT = {
  result: 'OK', 'msg-id': 'm1', numbers: 1, 'points-charged': 3, 'balance-after': 44,
  'points-charged-exact': 2.5, 'balance-after-exact': 44.5,
};

/** Mock https.request: each call answers with the next object in `answers`. */
function mockApi(answers: Array<Record<string, unknown>>) {
  const queue = [...answers];
  return mock.method(https, 'request', ((_opts: unknown, cb: (res: EventEmitter) => void) => {
    const req = new EventEmitter() as EventEmitter & Record<string, unknown>;
    req.setTimeout = () => req;
    req.write = () => true;
    req.end = () => {
      const res = new EventEmitter();
      cb(res);
      res.emit('data', Buffer.from(JSON.stringify(queue.shift())));
      res.emit('end');
    };
    return req;
  }) as unknown as typeof https.request);
}

const client = () => new KwtSMS('js_username', 'js_password', { logFile: '' });

describe('*-exact credit fields', () => {
  test('verify() and balance cache use available-exact', async () => {
    const m = mockApi([BAL_EXACT]);
    try {
      const c = client();
      const [ok, bal] = await c.verify();
      assert.equal(ok, true);
      assert.equal(bal, 44.5);
      assert.equal(c.cachedBalance, 44.5);
    } finally { m.mock.restore(); }
  });

  test('verify() without *-exact keeps plain values', async () => {
    const m = mockApi([{ result: 'OK', available: 44, purchased: 100 }]);
    try {
      const c = client();
      const [, bal] = await c.verify();
      assert.equal(bal, 44);
      assert.equal(c.cachedPurchased, 100);
    } finally { m.mock.restore(); }
  });

  test('single send returns exact values and keeps the -exact keys', needsNumber, async () => {
    const m = mockApi([SEND_EXACT]);
    try {
      const c = client();
      const r = (await c.send(testNumber(), 'Hello')) as SendResult;
      assert.equal(r['points-charged'], 2.5);
      assert.equal(r['balance-after'], 44.5);
      assert.equal((r as unknown as Record<string, unknown>)['points-charged-exact'], 2.5);
      assert.equal(c.cachedBalance, 44.5);
    } finally { m.mock.restore(); }
  });

  test('single send without *-exact is unchanged', needsNumber, async () => {
    const m = mockApi([{ result: 'OK', 'msg-id': 'm1', numbers: 1, 'points-charged': 3, 'balance-after': 44 }]);
    try {
      const r = (await client().send(testNumber(), 'Hello')) as SendResult;
      assert.equal(r['points-charged'], 3);
      assert.equal(r['balance-after'], 44);
      assert.equal('points-charged-exact' in r, false);
    } finally { m.mock.restore(); }
  });

  test('bulk send totals use exact values', async () => {
    const m = mockApi([
      { result: 'OK', 'msg-id': 'b1', numbers: 200, 'points-charged': 3, 'balance-after': 44, 'points-charged-exact': 2.5, 'balance-after-exact': 44.5 },
      { result: 'OK', 'msg-id': 'b2', numbers: 1, 'points-charged': 1, 'balance-after': 44, 'points-charged-exact': 0.5, 'balance-after-exact': 44.0 },
    ]);
    try {
      const nums = Array.from({ length: 201 }, (_, i) => `9659${String(i).padStart(7, '0')}`);
      const r = (await client().send(nums, 'Bulk')) as BulkSendResult;
      assert.equal(r['points-charged'], 3);
      assert.equal(r['balance-after'], 44);
    } finally { m.mock.restore(); }
  });
});
