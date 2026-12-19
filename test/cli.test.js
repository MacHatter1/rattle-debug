'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const fs = require('node:fs')
const { html } = require('../lib/report')
const root = join(__dirname, '..')
const cmd = join(root, 'bin', 'rattle-debug.js')
const log = join(root, 'examples', 'counter', 'diagnostic.log')
const source = join(root, 'examples', 'counter', 'src', 'lib.rt')
const run = (args, input) => spawnSync(process.execPath, [cmd, ...args], { input, encoding: 'utf8' })

test('CLI summarizes goals and writes deterministic JSON from stdin', () => {
  const summary = run([log])
  assert.equal(summary.status, 0)
  assert.match(summary.stdout, /4 goals · 4 with counterexamples/)
  const result = run(['-', '--source', source, '--json', '-'], fs.readFileSync(log))
  assert.equal(result.status, 0)
  const report = JSON.parse(result.stdout)
  assert.equal(report.summary.goals, 4)
  assert.equal(report.captures[0].diagnostics[0].source.status, 'attached')
  assert.equal(report.captures[0].name, 'stdin.log')
  assert.equal(result.stdout, run(['-', '--source', source, '--json', '-'], fs.readFileSync(log)).stdout)
})

test('HTML, JSON and notes are written to new files only', t => {
  const folder = fs.mkdtempSync(join(tmpdir(), 'rattle-debug-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const paths = ['a.html', 'a.json', 'a.md'].map(name => join(folder, name))
  const request = [log, '--html', paths[0], '--json', paths[1], '--markdown', paths[2]]
  assert.equal(run(request).status, 0)
  assert.match(fs.readFileSync(paths[0], 'utf8'), /RattleCaptures/)
  assert.match(fs.readFileSync(paths[1], 'utf8'), /"goals": 4/)
  assert.match(fs.readFileSync(paths[2], 'utf8'), /overflow_add-result/)
  assert.equal(run(request).status, 2)
})

test('empty scans, required goals, duplicate outputs and invalid UTF-8 are distinct', () => {
  assert.equal(run(['-'], '').status, 0)
  assert.equal(run(['-', '--require-goals'], '').status, 1)
  assert.equal(run(['-', '--json', '-', '--html', '-'], '').status, 2)
  assert.equal(run(['-'], Buffer.from([255, 255])).status, 2)
  assert.equal(run([]).status, 2)
  assert.equal(run(['--help']).status, 0)
})

test('generated HTML carries exact CSP hashes and no executable user markup', () => {
  const payload = '</script><img src=x onerror="alert(123)">\n<!-- $&'
  const output = html([{ name: payload, log: payload, sources: [{ name: 'x.rt', text: payload }] }])
  assert.doesNotMatch(output, /<img src=x|<script [^>]*src=|stylesheet" href=/)
  const blocks = [...output.matchAll(/<(script|style)>([\s\S]*?)<\/\1>/g)]
  assert.equal(blocks.length, 4)
  for (const [, kind, body] of blocks) {
    const digest = createHash('sha256').update(body).digest('base64')
    assert.ok(output.includes("'sha256-" + digest + "'"), kind)
  }
})
