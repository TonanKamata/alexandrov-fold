import test from 'node:test';
import assert from 'node:assert/strict';
import { Field, gcd } from '../src/field.js';

let seed = 12345;
const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const randEl = F => F.make(Array.from({ length: F.m }, () => BigInt(rnd(11) - 5)), BigInt(1 + rnd(4)));

test('ring operations agree with floats, inverse is exact', () => {
  for (let k = 2; k <= 24; k++) {
    const F = new Field(k);
    for (let i = 0; i < 10; i++) {
      const a = randEl(F), b = randEl(F), p = F.approx(F.mul(a, b)), x = F.approx(a), y = F.approx(b);
      assert.ok(Math.abs(p.re - (x.re * y.re - x.im * y.im)) < 1e-9);
      assert.ok(Math.abs(p.im - (x.re * y.im + x.im * y.re)) < 1e-9);
      if (!F.isZero(a)) assert.ok(F.eq(F.mul(a, F.inv(a)), F.one));
      assert.ok(F.isReal(F.mul(a, F.conj(a))));
    }
  }
});
test('zeta has the right minimal polynomial and values', () => {
  for (let k = 2; k <= 30; k++) {
    const F = new Field(k);
    assert.ok(F.eq(F.zeta(k), F.int(-1)));
    for (let j = 0; j < F.N; j++) assert.ok(Math.abs(F.approx(F.zeta(j)).re - Math.cos(Math.PI * j / k)) < 1e-12);
  }
});
test('square roots and conductors', () => {
  for (let k = 2; k <= 60; k++) {
    const F = new Field(k);
    for (let n = 1; n <= 40; n++) {
      const e = F.sqrtInt(n);
      if (e) { assert.ok(F.eq(F.mul(e, e), F.int(n))); assert.equal(F.sgnRe(e), 1, `k=${k} n=${n}`); }
    }
  }
  assert.equal(new Field(2).sqrtInt(2), null);
  assert.ok(new Field(4).sqrtInt(2));
  assert.ok(new Field(6).sqrtInt(3));
  assert.equal(new Field(3).sqrtInt(3), null);
  assert.ok(new Field(5).sqrtInt(5));
});
test('tiny numbers get the right sign', () => {
  const F = new Field(4);
  let u = F.sub(F.sqrtInt(2), F.one), p = F.one;    // (sqrt2 - 1)^60 ~ 1e-23 with huge coefficients
  for (let i = 0; i < 60; i++) p = F.mul(p, u);
  assert.equal(F.sgnRe(p), 1);
  assert.equal(F.sgnRe(F.neg(p)), -1);
  assert.equal(F.sgnRe(F.sub(p, p)), 0);
  for (let i = 0; i < 400; i++) p = F.mul(p, u);
  assert.equal(F.sgnRe(p), 1);
});
test('change of field: embedding, restriction, violations', () => {
  for (let k = 2; k <= 24; k++) for (const r of [2, 3]) {
    const F = new Field(k), G = new Field(k * r);
    for (let i = 0; i < 5; i++) {
      const a = randEl(F), b = F.embedInto(G, a);
      assert.ok(Math.abs(F.re(a) - G.re(b)) < 1e-9);
      assert.ok(F.eq(G.restrictTo(F, b), a));
      // membership agrees with invariance under the Galois group of the extension
      const c = randEl(G);
      let fixed = true;
      for (let s = 1; s < G.N; s++) if (gcd(s, G.N) === 1 && s % F.N === 1 && !G.eq(G.galois(c, s), c)) fixed = false;
      assert.equal(G.restrictTo(F, c) !== null, fixed);
    }
  }
});
test('display and parse are inverse', () => {
  for (let k = 2; k <= 24; k++) {
    const F = new Field(k);
    for (let i = 0; i < 10; i++) {
      const a = randEl(F), x = F.add(a, F.conj(a)), s = F.show(x);
      assert.ok(F.eq(F.parse(s), x), `k=${k} ${s}`);
    }
  }
  const F = new Field(4);
  assert.equal(F.show(F.parse('(1+√2)/2')), '1/2 + √2/2');
  assert.equal(F.show(F.parse('1.5-2sqrt(2)')), '3/2 − 2√2');
  assert.throws(() => F.parse('√3'));
});
test('approximations keep their bound under heavy cancellation and for huge coefficients', () => {
  const F = new Field(5), u = F.sub(F.mul(F.parse('√5'), F.rat(1, 2)), F.rat(1, 2));   // 1 / golden ratio
  let p = F.one, want = 1;
  for (let i = 1; i <= 2000; i++) {
    p = F.mul(p, u);
    want *= (Math.sqrt(5) - 1) / 2;
    const f = F.approx(p);
    if (i % 97 === 0 && want > 1e-290) assert.ok(Math.abs(f.re / want - 1) < 1e-9 && f.err < 1e-8 * want, `power ${i}: ${f.re} ${want}`);
  }
  const big = F.mulQ(F.one, 10n ** 400n, 10n ** 399n);
  assert.equal(F.re(big), 10);
  assert.equal(F.re(F.rat(10n ** 250n, 10n ** 260n)), 1e-10);
  assert.ok(F.re(F.rat(10n ** 305n, 1n)) > 9e304);
});
test('inverse and display stay quick in large fields', () => {
  for (const k of [47, 53, 59, 60]) {
    const F = new Field(k), a = F.add(F.parse('3/7+c1+2c3'), F.c(5)), t0 = performance.now();
    assert.ok(F.eq(F.mul(a, F.inv(a)), F.one));
    const b = F.add(F.zeta(1), F.mul(F.zeta(7), F.rat(3, 11)));
    assert.ok(F.eq(F.mul(b, F.inv(b)), F.one));
    assert.ok(F.eq(F.parse(F.show(a)), a));
    assert.ok(performance.now() - t0 < 2000, `k=${k}`);
  }
});
test('lengths: what is read and what is refused', () => {
  const F = new Field(12), same = (a, b) => assert.ok(F.eq(F.parse(a), F.parse(b)), `${a} = ${b}`);
  same('1 + 1/2', '3/2');
  same('２√３', '2sqrt(3)');
  same('−(1 − √2)', '√2-1');
  same('2√2√3', '2*√6');
  same('1/√2', '√2/2');
  same('c25', 'c1');
  same('c' + '24'.padStart(40, '0'), '2');
  same('3×2÷4', '1.5');
  for (const bad of ['', '1 1/2', '1. 5', '1..5', '1/0', '1/(√4-2)', '√9007199254740993', '√2.5', '√(2', '(1', '1)', 'c', 'c1.5', 'x', '1e5', '--1', '2+', '√-1', 'NaN', '1,5', '1'.repeat(100001)])
    assert.throws(() => F.parse(bad), undefined, bad);
});
