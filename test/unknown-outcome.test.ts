import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { KwtSMS } from '../src/client.js';

const NUMBER = '96550000001';
const ACTION =
  'The message may have been accepted. Check the Sending Queue or message reports in your kwtSMS account before you send it again.';
const OK_BODY = JSON.stringify({ result: 'OK', 'msg-id': 'abc', numbers: 1, 'points-charged': 1, 'balance-after': 99 });

type Scenario = (ctx: { req: EventEmitter & Record<string, any>; cb: (res: EventEmitter) => void; fireTimeout: () => void }) => void;

/** Replace https.request with a fake that runs one scenario per request. Returns a counter and a restore. */
function fakeHttps(scenarios: Scenario[]) {
  const state = { requests: 0 };
  const m = mock.method(https, 'request', ((_opts: unknown, cb: (res: EventEmitter) => void) => {
    const scenario = scenarios[Math.min(state.requests, scenarios.length - 1)];
    state.requests++;
    const req = new EventEmitter() as EventEmitter & Record<string, any>;
    let timeoutFn: (() => void) | null = null;
    req.destroyed = false;
    req.setTimeout = (_ms: number, fn: () => void) => { timeoutFn = fn; return req; };
    req.destroy = () => { req.destroyed = true; };
    req.write = () => true;
    req.end = () => {
      setImmediate(() => scenario({ req, cb, fireTimeout: () => timeoutFn && timeoutFn() }));
    };
    return req;
  }) as unknown as typeof https.request);
  return { state, restore: () => m.mock.restore() };
}

const reply = (body: string, statusCode = 200): Scenario => ({ req, cb }) => {
  req.emit('finish');
  const res = new EventEmitter() as EventEmitter & { statusCode?: number };
  res.statusCode = statusCode;
  cb(res);
  res.emit('data', Buffer.from(body));
  res.emit('end');
};
const timeoutAfterWrite: Scenario = ({ req, fireTimeout }) => { req.emit('finish'); fireTimeout(); };
const failWith = (code: string, afterWrite: boolean): Scenario => ({ req }) => {
  if (afterWrite) req.emit('finish');
  const e = new Error(code) as NodeJS.ErrnoException;
  e.code = code;
  req.emit('error', e);
};

function client() {
  return new KwtSMS('js_username', 'js_password', { logFile: '', testMode: true });
}

function assertUnknown(r: any) {
  assert.equal(r.result, 'ERROR');
  assert.equal(r.code, 'UNKNOWN_OUTCOME');
  assert.equal(r.action, ACTION);
}

describe('unknown outcome', () => {
  test('timeout after the request was written is unknown and not retried', async () => {
    const f = fakeHttps([timeoutAfterWrite]);
    try {
      assertUnknown(await client().send(NUMBER, 'Hi'));
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('connection reset is unknown', async () => {
    const f = fakeHttps([failWith('ECONNRESET', true)]);
    try { assertUnknown(await client().send(NUMBER, 'Hi')); } finally { f.restore(); }
  });

  test('502 HTML body is unknown', async () => {
    const f = fakeHttps([reply('<html>Bad Gateway</html>')]);
    try {
      assertUnknown(await client().send(NUMBER, 'Hi'));
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('JSON 502 without a result key is unknown', async () => {
    const f = fakeHttps([reply('{"message":"bad gateway"}', 502), reply(OK_BODY)]);
    try {
      assertUnknown(await client().send(NUMBER, 'Hi'));
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('JSON 200 without a result key is unknown', async () => {
    const f = fakeHttps([reply('{"message":"hi"}')]);
    try { assertUnknown(await client().send(NUMBER, 'Hi')); } finally { f.restore(); }
  });

  test('JSON null, a number or an array is unknown for send and never hangs', async () => {
    for (const body of ['null', '42', '[1]']) {
      const f = fakeHttps([reply(body)]);
      try { assertUnknown(await client().send(NUMBER, 'Hi')); } finally { f.restore(); }
    }
  });

  test('JSON null on another endpoint rejects instead of hanging', async () => {
    const f = fakeHttps([reply('null')]);
    try {
      const [ok] = await client().verify();
      assert.equal(ok, false);
    } finally { f.restore(); }
  });

  test('connection refused stays NETWORK', async () => {
    const f = fakeHttps([failWith('ECONNREFUSED', false)]);
    try {
      const r: any = await client().send(NUMBER, 'Hi');
      assert.equal(r.code, 'NETWORK');
      assert.equal(r.action, 'Check your internet connection and try again.');
    } finally { f.restore(); }
  });

  test('DNS failure and a timeout before the request was written stay NETWORK', async () => {
    const f = fakeHttps([failWith('ENOTFOUND', false), ({ fireTimeout }) => fireTimeout()]);
    try {
      assert.equal(((await client().send(NUMBER, 'Hi')) as any).code, 'NETWORK');
      assert.equal(((await client().send(NUMBER, 'Hi')) as any).code, 'NETWORK');
    } finally { f.restore(); }
  });

  test('other endpoints keep the plain error', async () => {
    const f = fakeHttps([reply('<html>Bad Gateway</html>')]);
    try {
      const [ok, , err] = await client().verify();
      assert.equal(ok, false);
      assert.ok(err);
    } finally { f.restore(); }
  });

  test('bulk continues after an unknown chunk', async () => {
    const numbers = Array.from({ length: 1050 }, (_, i) => `9655${String(i).padStart(7, '0')}`);
    const f = fakeHttps([reply(OK_BODY), timeoutAfterWrite, reply(OK_BODY)]);
    const orig = global.setTimeout;
    // skip the 0.5 s pause between chunks
    (global as any).setTimeout = (fn: () => void, ms?: number, ...a: unknown[]) => orig(fn, ms === 500 ? 0 : ms, ...a);
    try {
      const r: any = await client().send(numbers, 'Hi');
      assert.equal(f.state.requests, 3);
      assert.equal(r.result, 'PARTIAL');
      assert.equal(r.errors[0].batch, 2);
      assert.equal(r.errors[0].code, 'UNKNOWN_OUTCOME');
    } finally {
      (global as any).setTimeout = orig;
      f.restore();
    }
  });
});

describe('clientRef', () => {
  test('repeat after OK sends once', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const c = client();
      const first: any = await c.send(NUMBER, 'Hi', undefined, 'r1');
      const second: any = await c.send(NUMBER, 'Hi', undefined, 'r1');
      assert.equal(f.state.requests, 1);
      assert.equal(first['msg-id'], 'abc');
      assert.equal(second['msg-id'], 'abc');
      assert.equal(second.already_sent, true);
      assert.ok(second.note);
    } finally { f.restore(); }
  });

  test('repeat after unknown returns unknown without sending', async () => {
    const f = fakeHttps([timeoutAfterWrite]);
    try {
      const c = client();
      await c.send(NUMBER, 'Hi', undefined, 'r1');
      assertUnknown(await c.send(NUMBER, 'Hi', undefined, 'r1'));
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('parallel calls with the same ref send once', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const c = client();
      const [a, b] = (await Promise.all([
        c.send(NUMBER, 'Hi', undefined, 'r1'),
        c.send(NUMBER, 'Hi', undefined, 'r1'),
      ])) as any[];
      assert.equal(f.state.requests, 1);
      assert.equal(a.result, 'OK');
      assert.equal(b.result, 'ERROR');
      assert.equal(b.code, 'SEND_IN_PROGRESS');
    } finally { f.restore(); }
  });

  test('an API error does not keep the ref', async () => {
    const f = fakeHttps([
      reply(JSON.stringify({ result: 'ERROR', code: 'ERR003', description: 'Wrong username or password.' })),
      reply(OK_BODY),
    ]);
    try {
      const c = client();
      assert.equal(((await c.send(NUMBER, 'Hi', undefined, 'r1')) as any).code, 'ERR003');
      assert.equal(((await c.send(NUMBER, 'Hi', undefined, 'r1')) as any).result, 'OK');
      assert.equal(f.state.requests, 2);
    } finally { f.restore(); }
  });

  test('ref over 128 characters is rejected and nothing is sent', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const r: any = await client().send(NUMBER, 'Hi', undefined, 'x'.repeat(129));
      assert.equal(r.result, 'ERROR');
      assert.equal(f.state.requests, 0);
      assert.equal(((await client().send(NUMBER, 'Hi', undefined, 'x'.repeat(128))) as any).result, 'OK');
    } finally { f.restore(); }
  });

  test('memory is bounded at 1000 refs', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const c = client();
      for (let i = 0; i < 1005; i++) await c.send(NUMBER, 'Hi', undefined, `r${i}`);
      assert.equal(f.state.requests, 1005);
      await c.send(NUMBER, 'Hi', undefined, 'r0'); // dropped, goes out again
      assert.equal(f.state.requests, 1006);
      await c.send(NUMBER, 'Hi', undefined, 'r1004'); // still kept
      assert.equal(f.state.requests, 1006);
    } finally { f.restore(); }
  });
});

const NUMS_501 = Array.from({ length: 501 }, (_, i) => `9659${String(i).padStart(7, '0')}`);
const REFUSED = reply(JSON.stringify({ result: 'ERROR', code: 'ERR010', description: 'x' }));

describe('more than 500 numbers', () => {
  test('clientRef is refused and nothing is sent', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const r = (await client().send(NUMS_501, 'Hi', undefined, 'r1')) as any;
      assert.equal(r.code, 'ERR_INVALID_INPUT');
      assert.equal(f.state.requests, 0);
      const ok = (await client().send([...NUMS_501.slice(1), NUMS_501[1]], 'Hi', undefined, 'r1')) as any;
      assert.equal(ok.result, 'OK');
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('nothing accepted and one batch lost is unknown', async () => {
    const f = fakeHttps([REFUSED, timeoutAfterWrite]);
    try {
      const r = (await client().send(NUMS_501, 'Hi')) as any;
      assertUnknown(r);
      assert.deepEqual(r.errors.map((e: any) => e.code), ['ERR010', 'UNKNOWN_OUTCOME']);
      assert.equal(f.state.requests, 2);
    } finally { f.restore(); }
  });

  test('all batches refused keeps the API code', async () => {
    const f = fakeHttps([REFUSED]);
    try {
      const r = (await client().send(NUMS_501, 'Hi')) as any;
      assert.equal(r.code, 'ERR010');
      assert.equal(r.action, undefined);
    } finally { f.restore(); }
  });
});

const REUSED = {
  result: 'ERROR',
  code: 'REFERENCE_REUSED',
  description: 'This client reference was already used for a different message.',
  action: 'Use a new reference for each new message.',
};

describe('clientRef content', () => {
  test('a finished ref with other content is refused', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const c = client();
      await c.send(NUMBER, 'Hi', undefined, 'r1');
      assert.deepEqual(await c.send(NUMBER, 'Other code', undefined, 'r1'), REUSED);
      assert.deepEqual(await c.send('96550000002', 'Hi', undefined, 'r1'), REUSED);
      assert.deepEqual(await c.send(NUMBER, 'Hi', 'OTHER', 'r1'), REUSED);
      (c as any).testMode = false;
      assert.deepEqual(await c.send(NUMBER, 'Hi', undefined, 'r1'), REUSED);
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('a running ref with other content is refused', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const c = client();
      const [a, b] = (await Promise.all([
        c.send(NUMBER, 'Hi', undefined, 'r1'),
        c.send(NUMBER, 'Other', undefined, 'r1'),
      ])) as any[];
      assert.equal(a.result, 'OK');
      assert.deepEqual(b, REUSED);
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('order and duplicates of numbers do not matter', async () => {
    const f = fakeHttps([reply(OK_BODY)]);
    try {
      const c = client();
      await c.send([NUMBER, '96550000002'], 'Hi', undefined, 'r1');
      const again: any = await c.send(['96550000002', NUMBER, `+${NUMBER}`], 'Hi', undefined, 'r1');
      assert.equal(again.already_sent, true);
      assert.equal(f.state.requests, 1);
    } finally { f.restore(); }
  });

  test('the limit never drops a running ref', async () => {
    let finish: (() => void) | undefined;
    const held: Scenario = (ctx) => { finish = () => reply(OK_BODY)(ctx); };
    const f = fakeHttps([held, reply(OK_BODY)]);
    try {
      const c = client();
      const slow = c.send(NUMBER, 'Hi', undefined, 'slow');
      for (let i = 0; i < 1005; i++) await c.send(NUMBER, 'Hi', undefined, `n${i}`);
      assert.equal(((await c.send(NUMBER, 'Hi', undefined, 'slow')) as any).code, 'SEND_IN_PROGRESS');
      assert.equal(f.state.requests, 1006);
      assert.equal((c as any)._refs.size, 1000);
      finish!();
      assert.equal(((await slow) as any).result, 'OK');
    } finally { f.restore(); }
  });

  test('the store grows when nothing is finished', () => {
    const c = client() as any;
    for (let i = 0; i < 1002; i++) assert.equal(c._refBegin(`p${i}`, 'x'), null);
    assert.equal(c._refBegin('p0', 'x').code, 'SEND_IN_PROGRESS');
  });
});

describe('unusable replies', () => {
  test('[], null, a string, a result-less 502 or 504 and non UTF-8 text are unknown', async () => {
    for (const [body, status] of [['[]', 200], ['null', 200], ['"ok"', 200], ['{"message":"x"}', 502], ['{"message":"x"}', 504], ['\ufffd\ufffd{', 200]] as const) {
      const f = fakeHttps([reply(body, status)]);
      try { assertUnknown(await client().send(NUMBER, 'Hi')); } finally { f.restore(); }
    }
  });

  test('a redirect is unknown and the send is not posted again', async () => {
    for (const status of [307, 308]) {
      const f = fakeHttps([reply('', status), reply(OK_BODY)]);
      try {
        assertUnknown(await client().send(NUMBER, 'Hi'));
        assert.equal(f.state.requests, 1);
      } finally { f.restore(); }
    }
  });
});

describe('error code with HTTP 5xx', () => {
  test('stays that code and the same clientRef can send the corrected retry', async () => {
    for (const status of [500, 502, 504]) {
      const f = fakeHttps([reply('{"result":"ERROR","code":"ERR003","description":"x"}', status), reply(OK_BODY)]);
      try {
        const c = client();
        assert.equal(((await c.send(NUMBER, 'Hi', undefined, 'r1')) as any).code, 'ERR003');
        assert.equal(((await c.send(NUMBER, 'Hi corrected', undefined, 'r1')) as any).result, 'OK');
        assert.equal(f.state.requests, 2);
      } finally { f.restore(); }
    }
  });
});

describe('replies that are no verdict', () => {
  const cases: [number, string][] = [
    [300, '{"result":"ERROR","code":"ERR010","description":"x"}'],
    [307, '{"result":"ERROR","code":"ERR010","description":"x"}'],
    [307, '{"result":"OK","msg-id":"m1","numbers":1,"points-charged":1,"balance-after":9}'],
    [200, '{"result":null,"code":"ERR010"}'],
    [500, '{"result":null,"code":"ERR010"}'],
    [200, '{"result":null}'],
    [500, '{"result":"OK","msg-id":"m1","numbers":1,"points-charged":1,"balance-after":9}'],
    [503, '{"result":"ERROR","code":"X1"}'],
  ];
  test('each is unknown', async () => {
    for (const [status, body] of cases) {
      const f = fakeHttps([reply(body, status)]);
      try {
        const r: any = await client().send(NUMBER, 'Hi');
        assert.equal(r.code, 'UNKNOWN_OUTCOME', `${status} ${body}`);
      } finally { f.restore(); }
    }
  });
});

describe('blocked numbers', () => {
  const numbers = Array.from({ length: 1050 }, (_, i) => `9655${1000000 + i}`);
  const okWith = (extra: object) => reply(JSON.stringify({ ...JSON.parse(OK_BODY), ...extra }));

  async function run<T>(scenarios: Scenario[], fn: (c: KwtSMS) => Promise<T>) {
    const fake = fakeHttps(scenarios);
    try {
      return { out: await fn(client()), requests: fake.state.requests };
    } finally {
      fake.restore();
    }
  }

  test('ERR038 is final: its text, one request, reference free', async () => {
    const body = JSON.stringify({ result: 'ERROR', code: 'ERR038', description: 'Blocked.' });
    const { out, requests } = await run([reply(body, 406)], async (c) => [
      await c.send(NUMBER, 'Hi', undefined, 'r1'),
      await c.send(NUMBER, 'Hi', undefined, 'r1'),
    ]);
    const first = out[0] as any;
    assert.equal(first.result, 'ERROR');
    assert.equal(first.code, 'ERR038');
    assert.equal(first.action, 'The number does not accept SMS from kwtSMS. Nothing was charged. Do not send to this number again.');
    assert.equal((out[1] as any).code, 'ERR038');
    assert.equal(requests, 2);
  });

  test('OK answer gives the blocked numbers, unknown field is fine', async () => {
    const { out } = await run([okWith({ 'blocked-numbers': ['96550000002'], 'new-field': {} })], (c) => c.send(NUMBER, 'Hi'));
    assert.equal(out.result, 'OK');
    assert.deepEqual(out['blocked-numbers'], ['96550000002']);
  });

  test('blocked-numbers that is not a list is ignored', async () => {
    for (const bad of ['96550000002', 5, { a: 1 }, null]) {
      const single = await run([okWith({ 'blocked-numbers': bad })], (c) => c.send(NUMBER, 'Hi'));
      assert.equal(single.out.result, 'OK');
      assert.equal(single.out['blocked-numbers'], undefined);
      const bulk = await run([okWith({ 'blocked-numbers': bad })], (c) => c.send(numbers, 'Hi'));
      assert.equal(bulk.out.result, 'OK');
      assert.equal(bulk.out['blocked-numbers'], undefined);
    }
  });

  test('lists of all batches are joined', async () => {
    const { out } = await run(
      [okWith({ 'blocked-numbers': ['1'] }), reply(OK_BODY), okWith({ 'blocked-numbers': ['2'] })],
      (c) => c.send(numbers, 'Hi'),
    );
    assert.deepEqual(out['blocked-numbers'], ['1', '2']);
  });
});
