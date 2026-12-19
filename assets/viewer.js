'use strict'

;(() => {
  const api = globalThis.RattleDiagnostics
  const bundle = globalThis.RattleCaptures
  const $ = id => document.getElementById(id)
  const all = selector => Array.from(document.querySelectorAll(selector))
  const on = (id, event, callback) => $(id).addEventListener(event, callback)
  const modal = $('modal')
  const mobile = $('mobile')
  const rail = $('sidebar')
  const tabs = all('[role=tab]')
  const compact = matchMedia('(max-width: 875px)')
  const filters = all('[data-view]')
  const initial = api.prepare(bundle.inputs)
  let report = initial
  let items = []
  let visible = []
  let current = null
  let tab = 'source'
  let filter = 'all'
  let base = 10
  let showAll = false
  let toastTimer
  let sequence = 0

  function el(tag, cls, text) {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (text != null) node.textContent = text
    return node
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('class', 'icon')
    svg.setAttribute('aria-hidden', 'true')
    const use = document.createElementNS(ns, 'use')
    use.setAttribute('href', '#i-' + name)
    svg.append(use)
    return svg
  }
  function button(cls, text, click, symbol) {
    const node = el('button', cls)
    node.type = 'button'
    if (symbol) node.append(icon(symbol))
    if (text) node.append(text)
    node.addEventListener('click', click)
    return node
  }
  function action(name, title, fn) {
    const node = button('icon-btn quiet', '', fn, name)
    node.title = title
    node.setAttribute('aria-label', title)
    return node
  }
  function message(text) {
    clearTimeout(toastTimer)
    $('toast').textContent = text
    toastTimer = setTimeout(() => { $('toast').textContent = '' }, 3000)
  }
  function dialog(title, ...content) {
    $('modal-title').textContent = title
    $('modal-body').replaceChildren(...content)
    modal.className = ''
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
  }
  function textDialog(title, text) {
    const body = el('pre', 'document')
    body.textContent = text
    body.tabIndex = 0
    dialog(title, body)
    modal.className = 'wide'
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      if (modal.open) modal.close()
      message('Copied to clipboard')
    } catch {
      const box = el('textarea', 'full')
      box.readOnly = true
      box.value = text
      box.setAttribute('aria-label', 'Text to copy')
      dialog('Copy the selected text', box)
      box.focus()
      box.select()
    }
  }
  function save(filename, type, text) {
    const data = new Blob([text], { type })
    const link = el('a')
    link.href = URL.createObjectURL(data)
    link.download = filename
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    modal.close()
  }
  function closeList() {
    if (mobile.open) mobile.close()
    if (rail.parentElement === mobile) document.querySelector('.workspace').prepend(rail)
  }
  function openList(find = false) {
    if (compact.matches) {
      mobile.append(rail)
      mobile.showModal()
    }
    if (find) $('filter').focus()
    else rail.querySelector('[aria-current]')?.focus()
  }

  const hasModel = item => item.goal.model.kind === 'counterexample'
  const plural = (n, text) => n + ' ' + text + (n === 1 ? '' : 's')
  const nameOf = item => item.diagnostic.function + ' / ' + item.goal.name
  function matches(item, query) {
    const { capture, diagnostic, goal } = item
    if (filter !== 'all' && hasModel(item) !== (filter === 'model')) return false
    return !query || [capture.name, diagnostic.function, diagnostic.location?.path, goal.name,
      goal.statement, ...goal.model.values.map(v => v.value)].join(' ').toLowerCase().includes(query)
  }
  function populate() {
    const query = $('filter').value.trim().toLowerCase()
    visible = items.filter(item => matches(item, query))
    $('total').textContent = visible.length === items.length ? items.length : visible.length + '/' + items.length
    const list = $('list')
    list.replaceChildren()
    for (const button of filters) button.setAttribute('aria-pressed', String(button.dataset.view === filter))
    let prior
    if (!visible.length) {
      const box = el('div', 'placeholder')
      box.append(el('p', '', items.length ? 'No matching goals.' : 'No recognized proof goals.'))
      if (items.length) box.append(button('', 'Clear filters', clear))
      list.append(box)
    }
    for (const [index, item] of visible.entries()) {
      const { diagnostic, goal, capture } = item
      if (prior !== diagnostic) {
        const group = el('div', 'case')
        const sigil = el('span', 'fn', 'ƒ')
        sigil.setAttribute('aria-hidden', 'true')
        group.append(sigil, el('span', '', diagnostic.function))
        group.title = diagnostic.function + ' · ' + capture.name
        list.append(group)
        prior = diagnostic
      }
      const label = goal.name + (goal.line ? ' · line ' + goal.line : '')
      const link = button('entry', '', () => {
        closeList()
        select(item)
        if (compact.matches) $('focus').focus({ preventScroll: true })
      })
      link.title = label + ' · ' + capture.name
      const status = el('span', hasModel(item) ? 'dot' : 'dot hollow')
      status.setAttribute('aria-hidden', 'true')
      link.append(status, el('span', 'goal-name', goal.name), ' ', el('span', 'loc', goal.line ? 'L' + goal.line : ''))
      link.setAttribute('aria-label', diagnostic.function + ' ' + link.textContent + (goal.line ? ', line ' + goal.line : '') + (hasModel(item) ? ', counterexample' : ', no model'))
      link.dataset.index = index
      list.append(link)
    }
    select(visible.includes(current) ? current : visible[0], false)
  }
  function clear() {
    filter = 'all'
    $('filter').value = ''
    populate()
  }

  function load(next) {
    report = next
    items = api.rows(report)
    current = null
    tab = 'source'
    $('origin').textContent = (report === initial && bundle.examples ? 'Example logs' : 'Local log') +
      ' · ' + plural(report.summary.counterexamples, 'model')
    $('reset').hidden = report === initial
    $('reset').lastChild.textContent = bundle.examples ? 'Restore examples' : 'Restore original'
    clear()
  }

  function select(item, scroll = true) {
    if (item !== current) showAll = false
    current = item || null
    const index = visible.indexOf(current)
    $('prev').disabled = index <= 0
    $('next').disabled = index < 0 || index === visible.length - 1
    $('position').textContent = index < 0 ? '0 / 0' : (index + 1) + ' / ' + visible.length
    rail.querySelector('[aria-current]')?.removeAttribute('aria-current')
    const active = rail.querySelector('[data-index="' + index + '"]')
    if (active) {
      active.setAttribute('aria-current', 'true')
      if (scroll) active.scrollIntoView({ block: 'nearest' })
    }
    const crumb = $('breadcrumb')
    crumb.replaceChildren()
    $('summary').replaceChildren()
    $('detail').hidden = !current
    if (!current) {
      const search = !!items.length
      $('summary').append(el('h1', '', search ? 'No matching goals' : 'No proof goals recognized'),
        el('p', 'muted', search ? 'Try a different name or clear the current filters.' :
          'A log without recognized goals can still contain errors. Inspect the original output before drawing conclusions.'),
        search ? button('', 'Clear filters', clear) : button('', 'View full log', logView, 'log'))
      return
    }
    const { capture, diagnostic, goal } = current
    crumb.append(icon('log'), el('span', '', capture.name))
    if (diagnostic.location) {
      const path = diagnostic.location.path
      const parts = path.split(/[\\/]/).slice(-2).join('/')
      const filename = el('span', 'crumb-path', parts + (goal.line ? ':' + goal.line : ''))
      filename.title = path
      crumb.append(icon('next'), filename)
    }
    const heading = el('h1')
    heading.append(el('span', 'func-title', diagnostic.function), el('span', 'separator', '/'), el('span', 'goal-title', goal.name))
    const title = el('div', 'row heading')
    title.append(heading, el('span', 'state ' + diagnostic.kind, diagnostic.kind === 'tactic' ? 'Tactic failed' : 'Unanswered'))
    const claim = el('div', 'claim')
    const claimLabel = el('div', 'label')
    claimLabel.append(icon('goal'), 'Goal')
    const formula = el('code')
    const split = goal.statement.indexOf('⟧ where ')
    let source = split >= 0 ? goal.statement.slice(0, split + 1) : goal.statement
    if (source.startsWith('⟦') && source.endsWith('⟧')) source = source.slice(1, -1)
    formula.append(highlight(source))
    claim.append(claimLabel, formula, action('copy', 'Copy goal', () => copy(goal.statement)))
    $('obligation').replaceChildren(title, claim)
    if (split >= 0) $('obligation').append(el('div', 'where', goal.statement.slice(split + 2)))
    document.title = diagnostic.function + ' · Sidewinder · Rattle Debug'
    $('facts-count').textContent = goal.context.length
    drawModel()
    inspect(tab)
    if (scroll) $('focus').scrollTop = 0
  }

  function move(by) {
    const match = visible[visible.indexOf(current) + by]
    if (match) select(match)
  }

  function highlight(text) {
    const part = document.createDocumentFragment()
    const token = /\/\/.*$|\b(fn|pub|if|else|let|return|mut|use|as|for|while|true|false)\b|\b(requires|ensures|result|total|ltb|cond|this-call)\b|\b(u8|u16|u32|usize|bool)\b|\b(\d+)\b|([≡≤≥×<>→⊤⊥])/g
    let prev = 0
    for (const m of text.matchAll(token)) {
      part.append(text.slice(prev, m.index))
      const cls = m[1] ? 'keyword' : m[2] ? 'op' : m[3] ? 'type' : m[4] ? 'num' : m[5] ? 'symbol' : 'comment'
      part.append(el('span', cls, m[0]))
      prev = m.index + m[0].length
    }
    part.append(text.slice(prev))
    return part
  }

  function formatted(value) {
    if (/^\d{1,24}$/.test(value) && base !== 10) {
      const digits = BigInt(value).toString(base)
      return base === 2 ? '0b' + digits.padStart(8, '0') : '0x' + digits.padStart(2, '0').toUpperCase()
    }
    return value.replace(/^std\.Bool\.(true|false)$/, '$1')
  }
  function concise(term) {
    const head = term.split(' ', 1)[0].split('.').pop()
    return term.includes(' ') ? head + '(…)' : head
  }

  function meter(binding, label) {
    const numeric = /^\d{1,3}$/.test(binding.value) && Number(binding.value) < 256
    const tile = button('meter ' + binding.kind, '', () => {
      expandBindings(true)
      const row = $('binding-' + binding.index)
      row.classList.add('reveal')
      row.focus()
    })
    const name = binding.kind === 'term' ? concise(binding.label) : binding.label
    tile.title = binding.term + ' = ' + binding.value
    tile.append(el('span', 'meter-name', name), ' ')
    const display = formatted(binding.value)
    tile.append(el('span', 'number' + (display.length > 6 ? ' small-number' : ''), display))
    const bits = el('span', 'bits')
    if (numeric) {
      for (const bit of Number(binding.value).toString(2).padStart(8, '0')) {
        bits.append(el('i', bit === '1' ? 'bit on' : 'bit'))
      }
    } else bits.append(el('span', 'bit-string', label))
    bits.setAttribute('aria-hidden', 'true')
    tile.append(bits)
    tile.append(el('span', 'sr', ', show exact term'))
    return tile
  }
  function drawModel() {
    const { diagnostic, goal } = current
    const area = $('model')
    const title = el('h2')
    title.id = 'model-heading'
    title.append(icon('model'), hasModel(current) ? 'Counterexample' : goal.model.kind === 'failure-without-values' ? 'Failed goal without values' : 'No counterexample shown')
    const top = el('div', 'row')
    top.append(title)
    area.replaceChildren(top)
    if (!hasModel(current)) {
      area.className = 'unmodeled'
      area.append(el('p', '', diagnostic.kind === 'unanswered'
        ? 'Rattle requested a proof for this goal. Inspect the assumptions or see the suggested declarations in the diagnostic.'
        : goal.model.kind === 'failure-without-values' ? 'The tactic explicitly reports that the hypotheses hold and the goal fails. No concrete term values were printed.'
        : 'The tactic left this goal open. The log gives no recognized model that contradicts it. Check the assumptions and the compiler’s explanation.'))
      const actions = el('div', 'actions')
      actions.append(button('', 'Inspect assumptions', () => inspect('facts', true), 'assumptions'),
        button('', 'See diagnostic', () => inspect('raw', true), 'log'))
      area.append(actions)
      return
    }
    area.className = ''
    const full = api.labelsFor(goal)
    const head = full.slice(0, 3)
    const bases = el('div', 'switch')
    bases.setAttribute('role', 'group')
    bases.setAttribute('aria-label', 'Value display')
    for (const [radix, label] of [[10, 'Dec'], [16, 'Hex'], [2, 'Bin']]) {
      const btn = button('', label, () => {
        base = radix
        drawModel()
        $('base-' + radix).focus({ preventScroll: true })
      })
      btn.id = 'base-' + radix
      btn.setAttribute('aria-pressed', String(radix === base))
      bases.append(btn)
    }
    top.append(bases)
    const readouts = el('div', 'meters')
    for (const binding of head) readouts.append(meter(binding, binding.kind))
    const bottom = el('div', 'model-foot')
    const toggle = button('quiet', '', () => expandBindings(!showAll))
    toggle.id = 'show-bindings'
    toggle.setAttribute('aria-controls', 'all-values')
    const all = el('div')
    all.id = 'all-values'
    const text = el('span', 'solver')
    text.append(el('code', '', goal.model.tactic), ' · Proof model only. No program was run.')
    bottom.append(text, toggle)
    area.append(readouts, bottom, all)
    expandBindings(showAll)
  }
  function expandBindings(expand) {
    showAll = expand
    const { goal } = current
    const toggle = $('show-bindings')
    const all = $('all-values')
    toggle.setAttribute('aria-expanded', String(showAll))
    toggle.replaceChildren((showAll ? 'Hide ' : 'Show all ') + plural(goal.model.values.length, 'binding'),
      icon(showAll ? 'up' : 'down'))
    all.replaceChildren()
    all.hidden = !showAll
    if (!showAll) return
    for (const binding of api.labelsFor(goal)) {
      const row = el('div', 'binding')
      row.id = 'binding-' + binding.index
      row.tabIndex = -1
      row.append(el('code', '', binding.term), el('code', 'value', binding.value))
      all.append(row)
    }
    if (goal.model.more) all.append(el('p', 'muted', 'The solver omitted ' + plural(goal.model.more, 'term') + '.'))
    all.append(el('p', 'muted', 'The values satisfy the hypotheses supplied to the tactic. A missing invariant or weak contract can admit states the program never reaches.'))
  }


  function inspect(mode, focus = false) {
    tab = mode
    const pane = $('pane')
    pane.replaceChildren()
    pane.setAttribute('aria-labelledby', tab + '-tab')
    for (const tabButton of tabs) {
      const active = tabButton.dataset.tab === tab
      tabButton.setAttribute('aria-selected', String(active))
      tabButton.tabIndex = active ? 0 : -1
      if (active && focus) tabButton.focus()
    }
    if (!current) return
    const { diagnostic, goal } = current
    const path = diagnostic.location?.path || 'Unknown file'
    const at = diagnostic.location ? [path, diagnostic.location.line, diagnostic.location.column].filter(Boolean).join(':') : path
    const toolbar = el('div', 'row toolbar')
    const label = el('span', 'toolbar-label')
    const actions = el('div', 'tools')
    const scroll = el('div', 'content')
    scroll.tabIndex = 0
    toolbar.append(label, actions)
    pane.append(toolbar, scroll)
    let text = ''
    let title = ''
    if (mode === 'source') {
      const source = api.sourceAt(current)
      const attached = source.mode === 'attached'
      title = path
      label.title = at
      label.textContent = (attached ? api.basename(path) : 'Log excerpt') +
        (diagnostic.location ? ' · function at ' + diagnostic.location.line + ':' + diagnostic.location.column : '') +
        (goal.line ? ' · goal at ' + goal.line : '')
      text = source.lines.map(line => line.text).join('\n')
      const selected = goal.line || diagnostic.location?.line
      const pad = String(source.lines.at(-1)?.line || 0).length
      const lo = attached ? Math.max(0, selected - 8) : 0
      const hi = attached ? selected + 6 : source.lines.length
      if (lo > 0) scroll.append(el('div', 'ellipsis', '…'))
      let spans = 0
      for (const { line, text } of source.lines.slice(lo, hi)) {
        const row = el('div', 'line' + (line === selected && goal.line ? ' point' : ''))
        const number = el('span', 'lineno', String(line).padStart(pad, ' '))
        const code = el('code')
        spans += text.length
        code.append(spans < 12000 ? highlight(text) : text)
        row.append(number, code)
        scroll.append(row)
      }
      if (hi < source.lines.length) scroll.append(el('div', 'ellipsis', '…'))
      if (!attached) {
        const reasons = {
          missing: 'Attach the matching source file to see more context.',
          ambiguous: 'Several files match the excerpt. Attach just the relevant file.',
          mismatch: 'The attached source differs from the logged excerpt.',
          'out-of-range': 'The reported line exceeds the supplied source.',
          'no-excerpt': 'No source excerpt could be matched.',
        }
        const info = el('div', 'source-note')
        info.append(el('span', '', reasons[source.mode]), button('', 'Attach source', () => attach(current), 'open'))
        scroll.append(info)
      }
      if (hi - lo > 10) requestAnimationFrame(() => {
        const row = scroll.querySelector('.point')
        if (row) scroll.scrollTop = row.offsetTop - scroll.clientHeight * 0.5
      })
    } else if (mode === 'facts') {
      const context = api.contextFor(current)
      title = 'Assumptions for ' + nameOf(current)
      label.textContent = 'In scope at log line ' + goal.logLine
      text = context.map(f => f.name + ' : ' + f.text).join('\n')
      const previous = diagnostic.goals[diagnostic.goals.indexOf(goal) - 1]
      if (goal.removed.length) scroll.append(el('p', 'facts-note', 'Out of scope here · ' + goal.removed.join(', ')))
      if (!context.length) scroll.append(el('p', 'facts-note', 'The log lists no assumptions in scope for this goal.'))
      for (const fact of context) {
        const row = el('div', 'fact')
        const name = el('div', 'fact-name')
        const changed = previous && !previous.context.includes(diagnostic.facts.indexOf(fact))
        if (changed) name.append(el('span', 'change', 'New'))
        const term = el('code', '', fact.name)
        term.title = 'Log line ' + fact.logLine
        name.append(term)
        const body = el('code', 'fact-body')
        for (const [i, line] of fact.text.split('\n').entries()) {
          if (i) body.append('\n')
          if (line.trimStart().startsWith('|')) body.append(el('span', 'branch', line))
          else body.append(line)
        }
        row.append(name, body)
        scroll.append(row)
      }
      if (diagnostic.givens.length) {
        scroll.append(el('p', 'facts-note', 'Requested definitions · ' + diagnostic.givens.join(' · ')))
      }
      if (context.some(f => f.text.includes('\n| '))) {
        scroll.append(el('p', 'facts-note', 'Each line beginning with | starts a separate branch. Facts inside one branch apply only on that path.'))
      }
    } else {
      title = 'Diagnostic for ' + diagnostic.function
      text = api.rawFor(current)
      label.textContent = 'Log lines ' + diagnostic.start + '–' + diagnostic.end + ' · ' + at
      label.title = at
      const raw = el('pre', 'raw')
      for (const [i, line] of text.split('\n').entries()) {
        const row = el('span', i + diagnostic.start === goal.logLine ? 'point' : '', line)
        raw.append(row, '\n')
      }
      scroll.append(raw)
      requestAnimationFrame(() => {
        const row = scroll.querySelector('.point')
        if (row) scroll.scrollTop = Math.max(0, row.offsetTop - 45)
      })
    }
    if (text) actions.append(action('copy', 'Copy ' + mode, () => copy(text)),
      action('expand', 'Expand ' + mode, () => textDialog(title, text)))
  }

  function logView() {
    closeList()
    const select = el('select')
    select.setAttribute('aria-label', 'Choose log')
    const box = el('pre', 'document')
    box.tabIndex = 0
    report.captures.forEach((capture, index) => {
      const opt = el('option', '', capture.name)
      opt.value = index
      opt.selected = capture === current?.capture
      select.append(opt)
    })
    const set = () => {
      box.textContent = report.captures[Number(select.value)].text
      box.scrollTop = 0
    }
    select.addEventListener('change', set)
    set()
    dialog('Full compiler log', select, box)
    modal.className = 'wide'
  }
  function guide() {
    dialog('Reading a goal',
      el('p', '', 'The compiler prints an obligation with the facts available at that point. Select a goal to see its statement, model and source.'),
      el('h3', '', 'What the values mean'),
      el('p', '', 'Only an explicit solver report that the hypotheses hold and the goal fails produces a counterexample here. The model belongs to that proof obligation. An incomplete invariant can allow an unreachable state.'),
      el('p', '', 'Select any reading to inspect its exact term. The eight squares show an unsigned byte representation for small numbers, most significant bit first. The base switch changes the display only.'),
      el('h3', '', 'What the compiler knows'),
      el('p', '', 'Assumptions follow the compiler’s additions and removals. Joined branches stay together. A missing answer on its own says nothing about whether the code is correct.'),
      el('h3', '', 'Local files'),
      el('p', '', 'Open a Rattle log from a trusted build. Add source files to show nearby lines. Matching uses the filename and logged excerpt. Check the revision yourself before editing. Nothing is uploaded.'),
      el('h3', '', 'Keys'),
      el('p', 'shortcut', 'J / K   Next / previous goal\n1–3     Evidence tabs\n/       Find a goal\n?       This guide\nEsc     Close dialog'),
      el('p', 'muted', 'This independent viewer parses text. It does not run Rattle or verify a proof.'))
  }
  function exportView() {
    const choices = el('div', 'choices')
    if (current) choices.append(button('', 'Copy selected goal and assumptions', () => copy(api.describe(current)), 'copy'))
    choices.append(button('', 'Download full report · JSON', () => save('rattle-diagnostics.json', 'application/json',
      JSON.stringify(report, null, 2) + '\n'), 'save'))
    const output = el('p', 'error')
    output.setAttribute('role', 'alert')
    if (visible.length) choices.append(button('', 'Download ' + plural(visible.length, 'visible goal') + ' · Markdown', () => {
      try { save('rattle-goals.md', 'text/markdown', api.markdown(visible)) }
      catch (err) { output.textContent = err.message }
    }, 'save'))
    dialog('Export', el('p', '', 'The full report includes paths, logs and attached source files. Review sensitive details before sharing.'), choices, output)
  }

  const sourceType = /\.(rt|rs|antt)$/i
  const bytes = text => new TextEncoder().encode(text).length
  function pick(accept, multiple, update) {
    const input = el('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.addEventListener('change', () => { if (input.files.length) update(Array.from(input.files)) })
    input.click()
  }
  async function read(file) {
    if (file.size > api.limits.bytes) throw new Error('Keep each input under 4 MiB.')
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  }
  async function readSources(files) {
    if (files.length >= api.limits.files || files.reduce((n, f) => n + f.size, 0) > api.limits.bytes) {
      throw new Error('Attach up to 63 source files totaling less than 4 MiB.')
    }
    if (files.some(f => !sourceType.test(f.name))) throw new Error('Use .rt, .rs or .antt source files.')
    return Promise.all(files.map(async file => ({ name: file.name, text: await read(file) })))
  }
  function attach(item) {
    pick('.rt,.rs,.antt', false, async files => {
      try {
        const [extra] = await readSources(files)
        if (item !== current) return
        const index = items.indexOf(item)
        const inputs = report.captures.map(capture => ({
          name: capture.name, log: capture.text,
          sources: capture !== item.capture ? capture.sources :
            [...capture.sources.filter(f => f.name !== extra.name), extra],
        }))
        const updated = api.prepare(inputs)
        const source = api.rows(updated)[index].diagnostic.source
        if (source.status !== 'attached') throw new Error('No unique match for this source and logged excerpt.')
        load(updated)
        select(items[index])
        message('Attached ' + extra.name)
      } catch (err) { message(err.message) }
    })
  }
  function importView(inputFiles = []) {
    closeList()
    const ticket = ++sequence
    const label = el('label', 'log-label', 'Paste compiler output')
    const area = el('textarea')
    area.id = 'log-text'
    label.htmlFor = area.id
    area.spellcheck = false
    area.placeholder = 'Paste a Rattle diagnostic here, or drop a log and optional source files.'
    const error = el('p', 'error')
    error.setAttribute('role', 'alert')
    const chosen = el('p', 'selection')
    let files = []
    let name = 'pasted.log'
    let busy = false
    let serial = 0

    async function choose(dropped) {
      const id = ++serial
      busy = true
      error.textContent = ''
      try {
        const logs = dropped.filter(f => !sourceType.test(f.name))
        const src = dropped.filter(f => sourceType.test(f.name))
        if (logs.length > 1) throw new Error('Choose one log at a time.')
        if (logs.length) {
          const text = await read(logs[0])
          if (ticket !== sequence || id !== serial) return
          area.value = text
          name = logs[0].name
        }
        if (src.length) files = src
        chosen.textContent = [name, ...files.map(f => f.name)].join(' · ')
      } catch (err) { error.textContent = err.message }
      finally { if (id === serial) busy = false }
    }
    const tools = el('div', 'actions')
    tools.append(button('', 'Choose log', () => pick('.log,.txt,text/plain', false, choose), 'open'),
      button('', 'Add source files', () => pick('.rt,.rs,.antt', true, choose), 'code'))
    const actions = el('div', 'actions end')
    const submit = button('primary', 'Inspect log', async () => {
      if (busy) { error.textContent = 'Wait for the current file to finish loading.'; return }
      try {
        if (!area.value.trim()) throw new Error('Paste a diagnostic or choose a log.')
        if (bytes(area.value) > api.limits.bytes) throw new Error('Keep the log under 4 MiB.')
        submit.disabled = true
        const sources = await readSources(files)
        if (ticket !== sequence || !modal.open) return
        const result = api.prepare([{ name, log: area.value, sources }])
        load(result)
        modal.close()
        message(plural(result.summary.goals, 'proof goal') + ' recognized')
      } catch (err) { error.textContent = err.message }
      finally { submit.disabled = false }
    })
    actions.append(button('quiet', 'Cancel', () => modal.close()), submit)
    dialog('Open a Rattle log', el('p', '', 'Choose one UTF-8 log and optional source files from the same revision. The combined limit is 4 MiB. Everything stays in this tab.'),
      tools, chosen, label, area, error, actions)
    if (inputFiles.length) choose(inputFiles)
    area.focus()
  }

  on('prev', 'click', () => move(-1))
  on('next', 'click', () => move(1))
  on('browse', 'click', () => openList())
  on('close-list', 'click', closeList)
  on('mobile', 'close', closeList)
  on('dismiss', 'click', () => modal.close())
  on('modal', 'close', () => { sequence++; $('modal-body').replaceChildren() })
  on('open', 'click', () => importView())
  on('logs', 'click', logView)
  on('help', 'click', guide)
  on('tips', 'click', guide)
  on('reset', 'click', () => { closeList(); load(initial); message('Original report restored') })
  on('filter', 'input', populate)
  compact.addEventListener('change', closeList)
  for (const button of filters) button.addEventListener('click', () => { filter = button.dataset.view; populate() })
  on('export', 'click', exportView)
  for (const [index, button] of tabs.entries()) {
    button.addEventListener('click', () => inspect(button.dataset.tab))
    button.addEventListener('keydown', event => {
      const target = { ArrowRight: (index + 1) % 3, ArrowLeft: (index + 2) % 3, Home: 0, End: 2 }[event.key]
      if (!Number.isInteger(target)) return
      event.preventDefault()
      inspect(tabs[target].dataset.tab, true)
    })
  }
  document.addEventListener('keydown', event => {
    if (modal.open || mobile.open || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
    if (event.target === $('filter')) {
      if (event.key === 'Escape') { clear(); $('focus').focus() }
      if (event.key === 'Enter' && current) $('focus').focus()
      return
    }
    if (event.key === '?') guide()
    if (event.key === '/') { event.preventDefault(); openList(true) }
    if (event.key === 'j') move(1)
    if (event.key === 'k') move(-1)
    if (current && /^[123]$/.test(event.key)) inspect(tabs[Number(event.key) - 1].dataset.tab, true)
  })
  document.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault()
  })
  document.addEventListener('drop', event => {
    if (!event.dataTransfer.files.length) return
    event.preventDefault()
    importView(Array.from(event.dataTransfer.files))
  })

  load(initial)
})()
