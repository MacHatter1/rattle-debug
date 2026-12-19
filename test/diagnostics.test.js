'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const api = require('..')

const read = path => readFileSync(resolve(__dirname, '..', path), 'utf8')
const sample = name => ({
  name, log: read('examples/' + name + '/diagnostic.log'),
  sources: [{ name: 'src/lib.rt', text: read('examples/' + name + '/src/lib.rt') }],
})
const neon = sample('neon')
const counter = sample('counter')
const load = input => api.rows(api.prepare([input]))

test('Bazel output locates both function and goal, including raw diagnostic boundaries', () => {
  const [item] = load(neon)
  const { diagnostic: d, goal: g } = item
  assert.equal(d.function, 'neon_fixed')
  assert.deepEqual(d.location, { path: 'controls/bad/src/lib.rt', line: 2, column: 1 })
  assert.equal(g.line, 5)
  assert.equal(g.name, 'returns')
  assert.equal(g.logLine, 31)
  assert.equal(g.statement, '⟦result ≡ cond (ltb 224 signal) 224 signal⟧ where signal = args.signal, result = if-signal-gt224.value')
  assert.equal(api.sourceAt(item).lines[g.line - 1].text.trim(), 'if signal > 224 { 0 } else { signal }')
  assert.match(api.rawFor(item), /^error: .*has goals/)
  assert.doesNotMatch(api.rawFor(item), /Invocation ID|INFO:|found 1 error/)
})

test('counterexample shows only compiler-reported assignments and direct aliases', () => {
  const [{ goal }] = load(neon)
  assert.equal(goal.model.kind, 'counterexample')
  assert.equal(goal.model.tactic, 'grind_qf')
  assert.equal(goal.model.values.length, 5)
  const labels = api.labelsFor(goal)
  assert.deepEqual(labels.slice(0, 2).map(b => [b.label, b.value]), [['signal', '226'], ['result', '0']])
  assert.equal(labels[2].value, '224')
  assert.match(labels[2].term, /^std.Bool.cond /)
  assert.equal(labels[2].kind, 'term')
})

test('addition, subtraction and joined return have three distinct contexts', () => {
  const items = load(counter)
  assert.equal(items.length, 4)
  assert.deepEqual(items.map(i => i.goal.line), [7, 9, 10, 15])
  const facts = items.map(item => api.contextFor(item))
  assert.deepEqual(facts.map(group => group.length), [4, 4, 5, 3])
  const rising = facts.map(group => group.find(f => f.name === 'if-rising')?.text)
  assert.match(rising[0], /≡ true/)
  assert.doesNotMatch(rising[0], /false/)
  assert.match(rising[1], /≡ false/)
  assert.doesNotMatch(rising[1], /true/)
  assert.match(rising[2], /\| inl way[\s\S]*\| inr way/)
  assert.equal(rising[3], undefined)
  assert.equal(items[3].diagnostic.function, 'row')
  assert.equal(items[3].goal.model.values.find(t => t.term === 'known.args.width').value, '0')
})

test('model assignments can wrap over several compiler lines', () => {
  const [a, b, c] = load(counter)
  assert.deepEqual(a.goal.model.values.map(x => x.value), ['255', '1', 'std.Bool.true'])
  assert.deepEqual(b.goal.model.values.map(x => x.value), ['1', '0', 'std.Bool.false'])
  assert.equal(c.goal.model.values.length, 4)
  assert.equal(api.labelsFor(c.goal).find(t => t.kind === 'result').value, '225')
})

test('unanswered goals inherit context but cannot acquire counterexamples', () => {
  const [a, b] = load(sample('open'))
  assert.equal(a.diagnostic.kind, 'unanswered')
  assert.deepEqual(a.goal.context, b.goal.context)
  assert.deepEqual(a.goal.model.values, [])
  assert.equal(b.goal.model.kind, 'none')
  assert.deepEqual(api.contextFor(b).map(f => f.name), ['this-call', 'args', 'requires', 'ranges'])
})

test('partial duotone model reports omitted terms and never fills in missing channels', () => {
  const [item] = load(sample('alpha'))
  assert.equal(item.diagnostic.function, 'duotone')
  assert.equal(item.goal.model.values.length, 12)
  assert.equal(item.goal.model.more, 74)
  assert.equal(item.goal.model.values.some(t => t.term === 'known.args.pixel.3'), false)
  assert.equal(item.goal.line, 117)
  assert.equal(api.sourceAt(item).mode, 'attached')
})

test('ground failure with no printed values stays distinct from an unanswered goal', () => {
  const [{ goal }] = load({ log: read('test/fixtures/diag-probe.log') })
  assert.equal(goal.model.kind, 'failure-without-values')
  assert.deepEqual(goal.model.values, [])
})

test('ordinary compile errors, successful output and unrecognized goals do not imply anything', () => {
  const log = read('test/fixtures/diag-gate.log')
  assert.equal(api.parseLog(log).otherErrors, 1)
  assert.equal(load({ log }).length, 0)
  assert.equal(load({ log: '' }).length, 0)
  const clipped = neon.log.split('    goal returns')[0]
  assert.equal(api.prepare([{ log: clipped }]).summary.unparsed, 1)
  assert.equal(load({ log: neon.log.slice(neon.log.indexOf('    goal returns')) }).length, 0)
})

test('weak, absent and truncated solver text cannot certify a counterexample', () => {
  for (const log of [
    neon.log.replace('The hypotheses hold, and', 'By the other facts alone,'),
    neon.log.split('      -- at ')[0],
    neon.log.replace('the goal does not follow', 'stopped at its own limit'),
    neon.log.replace("its tactic doesn't prove", "proofs/ doesn't answer"),
  ]) assert.deepEqual(load({ log })[0].goal.model.values, [])
})

test('ANSI, CRLF and a Windows path with spaces retain point locations', () => {
  const log = neon.log.replace('controls/bad/src/lib.rt:2', 'C:\\temp files\\lib.rt:2')
    .replace(/^error:/m, '\x1b[31merror:\x1b[0m').replaceAll('\n', '\r\n')
  const [item] = load({ log })
  assert.equal(item.diagnostic.location.path, 'C:\\temp files\\lib.rt')
  assert.equal(item.goal.line, 5)
  assert.equal(item.goal.model.values.length, 5)
})

test('ambiguous, absent, mismatched and short source files use the compiler excerpt', () => {
  const src = neon.sources[0]
  for (const [files, expected] of [
    [[], 'missing'], [[src, src], 'ambiguous'], [counter.sources, 'mismatch'],
    [[{ ...src, text: src.text.split('\n').slice(0, 2).join('\n') }], 'out-of-range'],
  ]) {
    const [item] = load({ ...neon, sources: files })
    const source = api.sourceAt(item)
    assert.equal(source.mode, expected)
    assert.deepEqual(source.lines, [{ line: 2, text: 'pub fn neon_fixed(signal: u8) -> u8' }])
  }
})

test('a matched header cannot prove the rest of a source file matches', () => {
  const changed = { name: 'lib.rt', text: neon.sources[0].text.replace('{ 0 }', '{ 224 }') }
  const [item] = load({ ...neon, sources: [changed] })
  assert.equal(api.sourceAt(item).mode, 'attached')
  assert.equal(api.labelsFor(item.goal).find(b => b.kind === 'result').value, '0')
})

test('source location and line numbers can be omitted', () => {
  const log = neon.log.replace(/^ --> .*$/m, '').replace('returns, line 5', 'returns')
  const [item] = load({ log })
  assert.equal(item.diagnostic.location, null)
  assert.equal(item.goal.line, null)
  assert.equal(api.contextFor(item).length, 5)
})

test('the input caps reject binary, overlong and excessively numerous files', () => {
  assert.throws(() => api.parseLog('\0'), /UTF-8/)
  assert.throws(() => api.parseLog('a'.repeat(api.limits.line + 1)), /single line/)
  assert.throws(() => api.prepare(Array.from({ length: api.limits.files + 1 }, () => ({ log: '' }))), /files/)
  assert.throws(() => api.parseLog('…'.repeat(api.limits.bytes / 2)), /bytes/)
})

test('Markdown uses a longer fence than all embedded text', () => {
  const report = api.markdown(load({ log: neon.log.replace('neon_fixed', '~~~~~') }))
  assert.match(report, /\n~~~~~~text\n/)
  assert.match(report, /\n~~~~~~\n$/)
})
