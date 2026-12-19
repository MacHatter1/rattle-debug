'use strict'
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

function embedded(inputs, examples = false) {
  const data = JSON.stringify({ inputs, examples })
    .replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
  return 'globalThis.RattleCaptures = ' + data
}

function digest(text) {
  return "'sha256-" + createHash('sha256').update(text).digest('base64') + "'"
}

// Preserve exactly the same viewer in the downloaded file. Only the fixed
// assets and the escaped payload receive permission to run.
function html(inputs) {
  const read = path => readFileSync(resolve(__dirname, '..', path), 'utf8').replace(/\r\n?/g, '\n')
  const style = read('assets/style.css')
  const hashes = []
  let page = read('index.html')
    .replace('<link rel="stylesheet" href="assets/style.css">', () => '<style>' + style + '</style>')
    .replace(/<script defer src="(lib\/diagnostics|assets\/examples|assets\/viewer)\.js"><\/script>/g,
      (_, path) => {
        const script = path === 'assets/examples' ? embedded(inputs) : read(path + '.js')
        hashes.push(digest(script))
        return '<script>' + script + '</script>'
      })
  if (hashes.length !== 3 || !page.includes('<style>')) throw new Error('Unexpected viewer template.')
  page = page.replace("script-src 'self'", 'script-src ' + hashes.join(' '))
    .replace("style-src 'self'", 'style-src ' + digest(style))
  return page
}
module.exports = { embedded, html }
