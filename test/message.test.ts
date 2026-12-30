import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { cleanMessage } from '../src/message.ts';

describe('cleanMessage', () => {
  test('preserves plain English text', () => {
    assert.equal(cleanMessage('Hello World'), 'Hello World');
  });

  test('preserves Arabic letters: must NOT strip Arabic text', () => {
    const arabic = 'مرحبا بالعالم';
    assert.equal(cleanMessage(arabic), arabic);
  });

  test('preserves newlines', () => {
    assert.equal(cleanMessage('line1\nline2'), 'line1\nline2');
  });

  test('preserves tabs', () => {
    assert.equal(cleanMessage('col1\tcol2'), 'col1\tcol2');
  });

  test('converts Arabic-Indic digits ١٢٣ → 123', () => {
    // ١٢٣٤٥٦٧٨٩٠ (U+0661-U+0669, U+0660)
    assert.equal(cleanMessage('\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u0660'), '1234567890');
  });

  test('converts Persian digits ۱۲۳ → 123', () => {
    assert.equal(cleanMessage('\u06f1\u06f2\u06f3'), '123');
  });

  test('strips grinning face emoji (U+1F600, surrogate pair \\uD83D\\uDE00)', () => {
    const result = cleanMessage('Hello \uD83D\uDE00 World');
    assert.ok(!result.includes('\uD83D'), 'surrogate high should be stripped');
    assert.ok(!result.includes('\uDE00'), 'surrogate low should be stripped');
    assert.ok(result.includes('Hello'));
    assert.ok(result.includes('World'));
  });

  test('strips party popper emoji (U+1F389)', () => {
    const result = cleanMessage('Done \uD83C\uDF89');
    assert.ok(!result.includes('\uD83C'));
    assert.ok(result.includes('Done'));
  });

  test('strips sun emoji U+2600 (Misc symbols range)', () => {
    const result = cleanMessage('Sunny \u2600 day');
    assert.ok(!result.includes('\u2600'));
    assert.ok(result.includes('Sunny'));
    assert.ok(result.includes('day'));
  });

  test('strips HTML tags', () => {
    assert.equal(cleanMessage('<b>Hello</b> World'), 'Hello World');
  });

  test('strips complex HTML', () => {
    assert.equal(cleanMessage('<p style="color:red">Hi</p>'), 'Hi');
  });

  test('strips BOM U+FEFF', () => {
    assert.equal(cleanMessage('\uFEFFHello'), 'Hello');
  });

  test('strips zero-width space U+200B', () => {
    assert.equal(cleanMessage('Hello\u200BWorld'), 'HelloWorld');
  });

  test('strips soft hyphen U+00AD', () => {
    assert.equal(cleanMessage('Hello\u00ADWorld'), 'HelloWorld');
  });

  test('strips zero-width non-joiner U+200C', () => {
    assert.equal(cleanMessage('Hello\u200CWorld'), 'HelloWorld');
  });

  test('strips zero-width joiner U+200D', () => {
    assert.equal(cleanMessage('Hello\u200DWorld'), 'HelloWorld');
  });

  test('strips word joiner U+2060', () => {
    assert.equal(cleanMessage('Hello\u2060World'), 'HelloWorld');
  });

  test('handles empty string', () => {
    assert.equal(cleanMessage(''), '');
  });

  test('mixed: Arabic text + emoji + BOM + Arabic digits', () => {
    const input = '\uFEFFمرحبا \uD83D\uDE00 \u0661\u0662\u0663';
    const result = cleanMessage(input);
    assert.ok(result.includes('مرحبا'), 'Arabic text preserved');
    assert.ok(result.includes('123'), 'Arabic digits converted');
    assert.ok(!result.includes('\uFEFF'), 'BOM stripped');
    assert.ok(!result.includes('\uD83D'), 'emoji stripped');
  });

  test('OTP message with emoji stripped, digits and text preserved', () => {
    const input = 'Your OTP is: 123456 \uD83C\uDF89';
    const result = cleanMessage(input);
    assert.ok(result.includes('123456'));
    assert.ok(!result.includes('\uD83C'));
  });
});

describe('cleanMessage: extended emoji ranges', () => {
  test('strips US flag regional indicators U+1F1FA + U+1F1F8', () => {
    // 🇺🇸 is two regional indicator symbols
    const result = cleanMessage('Hello \u{1F1FA}\u{1F1F8}');
    assert.equal(result, 'Hello ');
  });

  test('strips keycap combining char U+20E3', () => {
    // variation selector + keycap stripped, base # preserved
    const result = cleanMessage('#\uFE0F\u20E3');
    assert.equal(result, '#');
  });

  test('strips mahjong tile U+1F004', () => {
    const result = cleanMessage('game \u{1F004}');
    assert.equal(result, 'game ');
  });

  test('strips tags block char U+E0067 (subdivision flags)', () => {
    const result = cleanMessage('test \u{E0067}');
    assert.equal(result, 'test ');
  });
});

// stripTags removes only real tags and stays linear (CodeQL js/polynomial-redos)
import { stripTags } from '../src/message.ts';
import { buildUserAgent } from '../src/request.ts';
import { test as t2 } from 'node:test';
import assert2 from 'node:assert/strict';
t2('stripTags on tricky inputs', () => {
  const cases: Array<[string, string]> = [['', ''], ['plain', 'plain'], ['<b>x</b>', 'x'], ['a < b and c > d', 'a < b and c > d'], ['<a <b>', ''], ['<<<', '<<<'], ['>>><<', '>>><<'], ['x<y', 'x<y'], ['<scr<script>ipt>', 'ipt>'], ['a<b>c<d', 'ac<d'], ['<>', '<>'], ['1 < 2', '1 < 2'], ['price <5 KD', 'price <5 KD'], ['a<br/>b', 'ab'], ['<!-- c -->x', 'x'], ['5 <6 and 7> 3', '5 <6 and 7> 3']];
  for (const [c, want] of cases) assert2.equal(stripTags(c), want, JSON.stringify(c));
  assert2.equal(cleanMessage('<<x>a href=http://e.example>'), '');
  assert2.equal(cleanMessage('<\u200bb>hi'), 'hi');
  assert2.equal(cleanMessage('</<b>b>q'), 'q');
});
t2('stripTags is fast on 200k "<"', () => {
  const t0 = Date.now();
  stripTags('<'.repeat(200000));
  assert2.ok(Date.now() - t0 < 1000);
});
t2('buildUserAgent trims dashes like before and is fast', () => {
  assert2.match(buildUserAgent('  my app  '), /^my-app kwtsms-js\//);
  assert2.match(buildUserAgent('--x--'), /^x kwtsms-js\//);
  assert2.match(buildUserAgent('---'), /^kwtsms-js\//);
  const t0 = Date.now();
  buildUserAgent('-'.repeat(200000) + 'a');
  assert2.ok(Date.now() - t0 < 1000);
});

t2('removes emoji outside the main blocks, hidden marks, and unifies line endings', () => {
  assert2.equal(cleanMessage('\u231a\u23f0\u2b50\u2b55\u2b1b\u25fd'), '');
  assert2.equal(cleanMessage('\u2192 \u00d7 \u20ac'), '\u2192 \u00d7 \u20ac');
  assert2.equal(cleanMessage('a\r\nb\rc'), 'a\nb\nc');
  assert2.equal(cleanMessage('a\u061cb\u180ec\u0085d\u200ee'), 'abcde');
});
