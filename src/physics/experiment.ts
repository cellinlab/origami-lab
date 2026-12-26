import type { Lesson } from '../lesson.ts'
import { readTrajectory, strainField } from './playback.ts'
import report from './report.json' with { type: 'json' }
const notes: Record<number, string> = {
  1: '150 mm 方纸，标称厚度 0.071 mm。假设辅助折线已经标好。三维视图显示纸张中面。',
  7: '沿预设折线抬起两侧至约 40°，给多层折边留出间隙。',
  8: '沿预设横痕轻弯上角后松开。这里没有模拟压痕的形成。',
  9: '松开两侧，提起最上层底角。注意看纸边向内收起时的面内形变。',
  10: '在背面轻弯两侧后松开，提起另一面的底角。',
  11: '收窄第一面。此处起局部形变超出筛查阈值，后续只供诊断。',
  13: '稍微张开两侧，撑开右侧纸层，托住尾尖。',
  14: '把尾部向上内翻，尾根保留开口。',
  16: '沿根部斜线向上内翻，前后两面间留出开口。',
  18: '先收拢两侧，再撑开翅膀。观察颈根的压缩变化。',
  17: '利用预设折痕，保持颈部张开，向内翻入喙尖。展开图可查看藏在纸层内的形变。',
}
export async function experiment(lesson: Lesson): Promise<Lesson> {
  const response = await fetch('./physics/crane-071.bin?v=' + report.sha256.slice(0, 12))
  if (!response.ok) throw Error('trajectory unavailable')
  const { pose } = await readTrajectory(await response.arrayBuffer(), lesson)
  const metric = strainField(lesson)
  return {
    ...lesson,
    simulate: pose,
    steps: lesson.steps.map(([title, text, ms], i) => [title, notes[i + 1] ?? text, ms]),
    surface: () => [0, 0],
    strain: metric,
    detail: undefined,
  }
}
