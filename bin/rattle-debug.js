#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const api = require('../lib/diagnostics.js')
const { html } = require('../lib/report.js')

const usage = [
  'Usage: rattle-debug LOG|- [--source FILE] [--html OUT] [--json OUT] [--markdown OUT]',
  '       rattle-debug --help',
  '',
  'Pass - as LOG to read stdin, or as OUT to write one output to stdout.',
  'Repeat --source for each Rattle file to attach. The log never selects files to read.',
  'With no output option, print a brief summary. Existing files are preserved.',
  'Use --require-goals to exit 1 if the input has no recognized proof goals.',
  'Run only on logs you may inspect. Reports include input paths and source text.',
].join('\n')

function options(args) {
  const opts = { sources: [], outputs: [], require: false }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--help' || arg === '-h') return { help: true }
    if (arg === '--require-goals') { opts.require = true; continue }
    if (['--source', '--html', '--json', '--markdown'].includes(arg)) {
      const file = args[++i]
      if (!file || file.startsWith('--')) throw new Error('Missing path after ' + arg)
      if (arg === '--source') opts.sources.push(file)
      else opts.outputs.push({ type: arg.slice(2), file })
      continue
    }
    if (arg.startsWith('-') && arg !== '-') throw new Error('Unknown option ' + arg)
    if (opts.log) throw new Error('Provide exactly one log.')
    opts.log = arg
  }
  if (!opts.log) throw new Error('Expected a path or - for stdin.')
  if (opts.sources.length + 1 > api.limits.files) throw new Error('Too many source files.')
  const used = new Set()
  for (const { file } of opts.outputs) {
    const abs = file === '-' ? '-' : path.resolve(file)
    if (used.has(abs)) throw new Error('Output paths must be distinct.')
    if (file !== '-' && fs.existsSync(file)) throw new Error('Output already exists: ' + file)
    used.add(abs)
  }
  return opts
}

async function text(file, budget) {
  const chunks = []
  const stream = file === '-' ? process.stdin : fs.createReadStream(file)
  for await (const chunk of stream) {
    budget.bytes += chunk.length
    if (budget.bytes > api.limits.bytes) throw new Error('Combined input exceeds 4 MiB.')
    chunks.push(chunk)
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
}

async function main() {
  const opts = options(process.argv.slice(2))
  if (opts.help) return console.log(usage)
  const budget = { bytes: 0 }
  const log = await text(opts.log, budget)
  const sources = []
  for (const file of opts.sources) {
    if (file === '-') throw new Error('Pass a source file path, not stdin.')
    const name = path.isAbsolute(file) ? path.basename(file) : file
    sources.push({ name, text: await text(file, budget) })
  }
  const inputs = [{ name: opts.log === '-' ? 'stdin.log' : path.basename(opts.log), log, sources }]
  const report = api.prepare(inputs)
  const rows = api.rows(report)
  const { goals, counterexamples, otherErrors, unparsed } = report.summary
  const rendered = new Map()
  for (const { type } of opts.outputs) {
    if (!rendered.has(type)) rendered.set(type,
      type === 'html' ? html(inputs) :
      type === 'json' ? JSON.stringify(report, null, 2) + '\n' : api.markdown(rows))
  }
  for (const { type, file } of opts.outputs) {
    if (file === '-') process.stdout.write(rendered.get(type))
    else fs.writeFileSync(file, rendered.get(type), { flag: 'wx', mode: 0o600 })
  }
  if (!opts.outputs.length) {
    console.log(goals + ' goals · ' + counterexamples + ' with counterexamples · ' + otherErrors + ' other errors')
    for (const { diagnostic, goal } of rows) {
      console.log(diagnostic.function + ' / ' + goal.name +
        (goal.line ? ' · line ' + goal.line : '') +
        (goal.model.kind === 'counterexample' ? ' · ' + goal.model.values.length + ' values' : ' · no model'))
    }
  }
  if (!goals) console.error('No proof goals recognized. This does not establish a passing build.')
  if (unparsed) console.error(unparsed + ' proof headers have no recognized goal. Check the raw log.')
  if (opts.require && !goals) process.exitCode = 1
}

main().catch(error => {
  console.error('rattle-debug: ' + error.message)
  process.exitCode = 2
})
