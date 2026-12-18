// R1–R5. A fresh checkout must resolve local links on case-sensitive hosts.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { join, posix } = require('node:path')
const root = join(__dirname, '..')
const read = name => readFileSync(join(root,name),'utf8')

function checkPath(from, relative) {
  if (/^(?:[a-z]+:|#)/i.test(relative)) return
  const target = posix.join(posix.dirname(from), relative.split('#')[0])
  assert.ok(!target.startsWith('../'), target)
  let dir = root
  for (const part of target.split('/').filter(Boolean)) {
    assert.ok(readdirSync(dir).includes(part), from+' links to missing or mis-cased '+target)
    dir = join(dir, part)
  }
}

test('R1–R5 • the entry page and documentation link to portable local paths',()=>{
  for(const [,url] of read('index.html').matchAll(/(?:href|src)="([^"]+)"/g)) checkPath('index.html',url)
  for(const file of ['README.md','NOTICES.md','docs/thermal.md','docs/AUDIT-STATUS.md']) {
    for(const [,url] of read(file).matchAll(/\]\(([^)]+)\)/g)) checkPath(file,url)
  }
})

test('R1–R5 • shipped datasets and library files match the source inventory',()=>{
  const entries = [...read('NOTICES.md').matchAll(/^([A-F0-9]{64}) (\S+)$/gm)]
  assert.equal(entries.length,6)
  for(const [,hash,path] of entries){
    const bytes=readFileSync(join(root,path))
    assert.equal(createHash('sha256').update(bytes).digest('hex').toUpperCase(),hash,path)
  }
})
