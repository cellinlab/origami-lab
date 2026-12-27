import { exportForm } from './preform.ts'
import { exportGather } from './gather.ts'
import { exportLeaf } from './leaf.ts'
import { exportScore } from './score.ts'
import { writeFileSync, mkdirSync } from 'node:fs'
import { machine } from '../src/line/machine.ts'
import { check } from '../src/line/check.ts'
import { exchangeAt } from '../src/line/preform.ts'
import { path, formStart } from '../src/line/cycle.ts'
console.log(check())
mkdirSync('.work/line', { recursive: true })
writeFileSync('.work/line/layout.json', JSON.stringify(machine(path[formStart + exchangeAt])))
writeFileSync('.work/line/cycle.json', JSON.stringify(path))
exportScore()
exportLeaf()
exportGather()
exportForm()
