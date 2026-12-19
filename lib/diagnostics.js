// Shared by the CLI and the offline viewer. Compiler output is always data.
(function (api) {
  'use strict'
  if (typeof module === 'object' && module.exports) module.exports = api
  else globalThis.RattleDiagnostics = api
})(function () {
  'use strict'

  const limits = Object.freeze({
    bytes: 4 * 1024 * 1024, lines: 100000, line: 131072, files: 64,
    errors: 1024, goals: 1024, facts: 8192, references: 120000,
  })
  const header = /^error: \x60([^\x60\n]+)\x60 has goals that (its tactic doesn't prove|proofs\/ doesn't answer)\s*$/
  const goal = /^goal ([^\s,]+)(?:, line (\d+))? : (.+)$/
  const sourceLine = /^\s*(\d+)\s+\| (.*)$/
  const entry = /^([^\s:|{}]+) : (.*)$/
  const loc = /^\s*-->\s+(.+):(\d+):(\d+)\s*$/
  const value = /\x60([^\x60]+)\x60 = \x60([^\x60]+)\x60/g
  const encoder = new TextEncoder()

  function check(amount, maximum, what) {
    if (amount > maximum) throw new RangeError('Too many ' + what + '. Limit is ' + maximum + '.')
  }

  function normalized(raw, label) {
    if (typeof raw !== 'string' || raw.includes('\0')) throw new Error(label + ' must be UTF-8 text.')
    check(raw.length, limits.bytes, 'input bytes')
    check(encoder.encode(raw).byteLength, limits.bytes, 'input bytes')
    const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    const lines = text.split('\n')
    check(lines.length, limits.lines, 'lines')
    for (const line of lines) check(line.length, limits.line, 'characters on a single line')
    return text
  }

  // Remove terminal coloring and progress redraws without altering proof indentation.
  function clean(raw) {
    return normalized(raw, 'Log')
      .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\x1b\][^\r\n\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
  }

  function positive(text) {
    const n = Number(text)
    return Number.isSafeInteger(n) && n > 0 ? n : null
  }

  // Only the explicit "hypotheses hold" case of AnTT's GoalFails carries
  // counterexample evidence. Partial searches can also print term/value pairs.
  function readModel(notes) {
    const text = notes.join(' ')
    const tactic = text.match(/\x60(grind(?:_qf)?|omega)\x60: /)?.[1] || null
    const empty = { kind: 'none', tactic, values: [], more: 0, part: null }
    const reported = text.match(/\x60(grind(?:_qf)?)\x60: the goal does not follow(?: as it is posed here, [^.\n]+)?\. The hypotheses hold, and the goal fails(?:, where it asks for \x60([^\x60]*)\x60,?)? at /)
    if (!reported) {
      // AnTT can explicitly refute a closed goal and show no assignments.
      if (/\x60grind(?:_qf)?\x60: the goal does not follow\. The hypotheses hold, and the goal fails(?:,|$)/.test(text)) {
        return { ...empty, kind: 'failure-without-values' }
      }
      return empty
    }
    const rest = text.slice(reported.index + reported[0].length)
    const values = []
    const terms = new Map()
    let cursor = 0
    for (const pair of rest.matchAll(value)) {
      const separator = rest.slice(cursor, pair.index)
      if (values.length ? !/^,? $/.test(separator) : separator !== '') break
      const [, term, shown] = pair
      if (terms.has(term) && terms.get(term) !== shown) return empty
      if (!terms.has(term)) values.push({ term, value: shown })
      terms.set(term, shown)
      cursor = pair.index + pair[0].length
    }
    if (!values.length) return empty
    const more = Number(rest.slice(cursor).match(/^,? and (\d+) more terms/)?.[1] || 0)
    return { kind: 'counterexample', tactic: reported[1], part: reported[2] || null, values, more }
  }

  // The compiler prints known records as a delta. Nested lines such as
  // "| inl way" must stay inside their parent, never become global facts.
  function parseBlock(lines, start, end, found, budget) {
    const diagnostic = {
      function: found[1], kind: found[2].startsWith('its') ? 'tactic' : 'unanswered',
      start: start + 1, end, location: null, snippet: [], givens: [], facts: [], goals: [],
    }
    const known = new Map()
    let removed = new Set()
    let previous = null
    let depth = null
    let finished = false

    function closeGoal() {
      if (previous) previous.model = readModel(diagnostic.kind === 'tactic' ? previous.notes : [])
      previous = null
    }

    for (let i = start + 1; i < end; ++i) {
      const raw = lines[i]
      const trimmed = raw.trimStart()
      const indent = raw.length - trimmed.length
      const location = raw.match(loc)
      const excerpt = raw.match(sourceLine)
      if (location && !diagnostic.location && !diagnostic.goals.length) {
        diagnostic.location = { path: location[1], line: positive(location[2]), column: positive(location[3]) }
        continue
      }
      if (excerpt && !diagnostic.goals.length) {
        diagnostic.snippet.push({ line: positive(excerpt[1]), text: excerpt[2] })
        continue
      }
      if (finished || !trimmed) continue
      if (depth == null && (trimmed.startsWith('given ') || goal.test(trimmed))) depth = indent
      if (depth == null && (entry.test(trimmed) || trimmed.startsWith('-- '))) depth = indent - 2
      if (depth == null) continue
      const base = indent - depth
      const match = base === 0 && trimmed.match(goal)
      if (match) {
        closeGoal()
        check(++budget.goals, limits.goals, 'goals')
        budget.refs += known.size
        check(budget.refs, limits.references, 'assumptions across goals')
        previous = {
          name: match[1], line: positive(match[2]), logLine: i + 1,
          statement: match[3], context: Array.from(known.values()),
          removed: Array.from(removed), notes: [],
        }
        diagnostic.goals.push(previous)
        removed = new Set()
        continue
      }
      if (base === 0 && trimmed.startsWith('given ')) {
        diagnostic.givens.push(trimmed.slice(6))
        continue
      }
      if (base === 2 && trimmed.startsWith('-- no longer known: ')) {
        closeGoal()
        for (const name of trimmed.slice('-- no longer known: '.length).split(', ')) {
          if (known.delete(name)) removed.add(name)
        }
        continue
      }
      if (base === 2 && trimmed.startsWith('-- ')) {
        if (previous) previous.notes.push(trimmed.slice(3))
        continue
      }
      const field = base === 2 && trimmed.match(entry)
      if (field) {
        closeGoal()
        check(++budget.facts, limits.facts, 'assumptions')
        const [_, name, type] = field
        const fact = { name, text: type, logLine: i + 1 }
        const children = []
        while (i + 1 < end) {
          const next = lines[i + 1]
          const relative = next.slice(indent)
          if (!next.startsWith(' '.repeat(indent))) break
          if (!(relative.startsWith('| ') || relative === '}' || relative.startsWith('  '))) break
          children.push(relative)
          ++i
        }
        if (children.length) fact.text += '\n' + children.join('\n')
        known.set(name, diagnostic.facts.length)
        diagnostic.facts.push(fact)
        removed.delete(name)
        continue
      }
      // Compiler advice and proof skeletons can also contain declarations.
      if (base === 0 && diagnostic.goals.length) finished = true
    }
    closeGoal()
    return diagnostic
  }

  function parseLog(raw) {
    const text = clean(raw)
    const lines = text.split('\n')
    const diagnostics = []
    const budget = { goals: 0, facts: 0, refs: 0 }
    let otherErrors = 0
    let start = -1
    let match
    for (let i = 0; i <= lines.length; ++i) {
      const line = lines[i] || ''
      const begins = /^error: /.test(line)
      if (start >= 0 && (i === lines.length || begins || /^(?:found \d+ errors?|ERROR: |INFO: |WARNING: )/.test(line))) {
        let end = i
        while (end > start && !lines[end - 1].trim()) --end
        diagnostics.push(parseBlock(lines, start, end, match, budget))
        start = -1
      }
      if (!begins) continue
      match = line.match(header)
      if (match) {
        check(diagnostics.length + 1, limits.errors, 'diagnostics')
        start = i
      } else ++otherErrors
    }
    return { text, diagnostics, otherErrors }
  }


  function basename(path) {
    return path.split(/[\\/]/).pop()
  }

  // A log path is only a label. The viewer and CLI read solely the files a
  // user explicitly selects. The excerpt must agree even with an exact path.
  function matchSource(diagnostic, files) {
    const location = diagnostic.location
    if (!location || !files.length) return { status: 'missing' }
    const path = location.path.replace(/\\/g, '/')
    const candidates = []
    for (const [index, file] of files.entries()) {
      const label = file.name.replace(/\\/g, '/').replace(/^\.\//, '')
      if (basename(label) !== basename(path)) continue
      const rank = label === path ? 3 : (label.includes('/') && path.endsWith('/' + label) ? 2 : 1)
      candidates.push({ index, rank })
    }
    if (!candidates.length) return { status: 'missing' }
    if (!diagnostic.snippet.length) return { status: 'no-excerpt' }
    const rank = Math.max(...candidates.map(file => file.rank))
    const matching = candidates.filter(file => file.rank === rank &&
      diagnostic.snippet.every(({ line, text }) => line &&
        files[file.index].lines[line - 1]?.trim() === text.trim()))
    if (!matching.length) return { status: 'mismatch' }
    if (matching.length > 1) return { status: 'ambiguous' }
    return { status: 'attached', index: matching[0].index }
  }

  function prepare(inputs) {
    if (!Array.isArray(inputs) || !inputs.length) throw new Error('Supply a log to inspect.')
    const report = { format: 'rattle-debug/v1', captures: [], summary: {
      diagnostics: 0, goals: 0, counterexamples: 0, otherErrors: 0, unparsed: 0,
    } }
    let bytes = 0
    let size = 0
    for (const input of inputs) {
      const files = input.sources || []
      check(size += files.length + 1, limits.files, 'input files')
      function checked(text) {
        if (typeof text !== 'string') throw new Error('Expected text input.')
        check(bytes += encoder.encode(text).byteLength, limits.bytes, 'input bytes')
        return text
      }
      const name = checked(input.name || 'diagnostic.log')
      const capture = { name, ...parseLog(checked(input.log)) }
      const sources = files.map(file => ({
        name: checked(file.name), lines: normalized(checked(file.text), 'Source').split('\n'),
      }))
      for (const diagnostic of capture.diagnostics) {
        diagnostic.source = matchSource(diagnostic, sources)
        report.summary.diagnostics++
        check(report.summary.goals += diagnostic.goals.length, limits.goals, 'goals')
        if (!diagnostic.goals.length) report.summary.unparsed++
        report.summary.counterexamples += diagnostic.goals.filter(g => g.model.kind === 'counterexample').length
      }
      report.summary.otherErrors += capture.otherErrors
      capture.sources = sources.map(file => ({ name: file.name, text: file.lines.join('\n') }))
      report.captures.push(capture)
    }
    return report
  }

  function rows(report) {
    return report.captures.flatMap(capture => capture.diagnostics.flatMap(diagnostic =>
      diagnostic.goals.map(goal => ({ capture, diagnostic, goal }))))
  }

  function sourceAt({ capture, diagnostic, goal }) {
    const file = capture.sources[diagnostic.source.index]
    if (!file) return { mode: diagnostic.source.status, lines: diagnostic.snippet }
    const lines = file.text.split('\n')
    if (lines.at(-1) === '') lines.pop()
    const selected = goal.line || diagnostic.location.line
    if (selected && selected > lines.length) return { mode: 'out-of-range', lines: diagnostic.snippet }
    return { mode: 'attached', lines: lines.map((text, i) => ({ line: i + 1, text })) }
  }

  function contextFor({ diagnostic, goal }) {
    return goal.context.map(i => diagnostic.facts[i])
  }

  function rawFor({ capture, diagnostic }) {
    return capture.text.split('\n').slice(diagnostic.start - 1, diagnostic.end).join('\n')
  }

  // Label only direct arguments and result aliases named in the goal. Other
  // values retain the solver's own expression, including any internal names.
  function labelsFor(goal) {
    const result = goal.statement.match(/(?: where |, )result = ([\w.-]+)(?=, |$)/)
    const items = goal.model.values.map(({ term, value }, index) => {
      const argument = term.match(/^known\.args\.([\w-]+(?:\.[\w-]+)*)$/)
      const label = argument ? argument[1] : (result && term === 'known.' + result[1] ? 'result' : null)
      const kind = argument ? 'input' : label ? 'result' : 'term'
      return { term, value, label: label ?? term, kind, index }
    })
    // Preserve the order from the solver within each group.
    const order = { input: 0, result: 1, term: 2 }
    return items.sort((a, b) => order[a.kind] - order[b.kind])
  }

  function describe(item) {
    const { diagnostic, goal } = item
    const path = diagnostic.location?.path
    const line = goal.line || diagnostic.location?.line
    const place = path ? path + (line ? ':' + line : '') : 'source unavailable'
    return [
      diagnostic.function + ' / ' + goal.name,
      place,
      goal.statement,
      goal.model.kind === 'counterexample'
        ? 'Counterexample to this proof goal. Runtime reachability is unknown.'
        : goal.model.kind === 'failure-without-values' ? 'The tactic reports a failed goal without term values.'
        : 'No explicit counterexample was recognized for this goal.',
      ...goal.model.values.map(v => '  ' + v.term + ' = ' + v.value),
      ...contextFor(item).map(f => '  ' + f.name + ' : ' + f.text),
    ].join('\n')
  }

  function markdown(items) {
    // Keep pasted compiler text inside one fence, even if it contains fences.
    let size = 0
    const content = items.map(item => {
      const text = describe(item)
      check(size += text.length, limits.bytes * 2, 'characters in the notes')
      return text
    }).join('\n\n')
    let length = 3
    for (const m of content.matchAll(/~+/g)) length = Math.max(length, m[0].length + 1)
    const fence = '~'.repeat(length)
    return '# Rattle proof obligations\n\n' + fence + 'text\n' + content + '\n' + fence + '\n'
  }

  return Object.freeze({
    limits, parseLog, prepare, rows, sourceAt, contextFor, rawFor, labelsFor, describe, markdown, basename,
  })
}())
