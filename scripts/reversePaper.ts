import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { lineSheet } from './lineSheet.ts'
import { dump } from '../physics/petal/grid.ts'
import assert from 'node:assert/strict'
import { curlDrive } from './curlDrive.ts'
import { reverseSheet } from './reverseSheet.ts'
const dir = '.work/reverse/'
mkdirSync(dir, { recursive: true })
const sheet = lineSheet()
writeFileSync(dir + 'seed', Buffer.from(sheet.poles(510).buffer))
if (!process.argv.includes('--seed')) {
  const curl = process.argv.includes('--curl')
  const tag = curl ? 'curl-' : ''
  const rev = reverseSheet(sheet)
  const path = curl ? curlDrive(rev).path : rev
  const nets = Buffer.concat(
    Array.from({ length: path.count + 1 }, (_, k) => Buffer.from(path.poles(k).buffer)),
  )
  writeFileSync(dir + tag + 'nets', nets)
  console.log('grid', dump(path, dir + tag + 'pick.grid', 224))
  execFileSync('c++', [
    '-std=c++20',
    '-O3',
    '-ffp-contract=off',
    '-DJIN_KAMI',
    'physics/corner/check.cpp',
    '-o',
    dir + 'check72',
  ])
  const out = execFileSync(dir + 'check72', ['--whole'], { input: nets, encoding: 'utf8' })
  const rows = out
    .trim()
    .split('\n')
    .map((s) => s.split(' ').map(Number))
  assert.equal(rows.length, path.count)
  let pairs = 0
  rows.forEach((r, j) => {
    const [i, bad, , lo, hi, cover, room, , count, witness] = r
    assert.ok(
      r.length === 10 &&
        r.every(Number.isFinite) &&
        i === j &&
        bad === 0 &&
        lo >= 0.98 &&
        hi <= 1.02 &&
        cover === 1 &&
        room === 1 &&
        count >= 112 ** 2 &&
        witness === 0,
      r.join(' '),
    )
    pairs += count
  })
  writeFileSync(dir + tag + 'solid.txt', out)
  console.log(rows.length, 'solid intervals,', pairs, 'pairs')
}
