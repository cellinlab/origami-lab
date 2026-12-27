import { ArrowDownToLine } from 'lucide-react'
export function FixtureLinks() {
  return (
    <>
      <h3>机构与打印件</h3>
      <div className="kits">
        {(
          [
            ['C14', '双托位整机'],
            ['A01', 'A · 纸仓与测厚叉'],
            ['A03', 'A · 折边'],
            ['A04', 'A · 收角'],
            ['B07', 'B · 预折'],
            ['B09-draw', 'B · 双侧牵引'],
            ['B09-brace', 'B · 中线夹持'],
            ['B09-alternate', 'B · 分侧收折'],
            ['B10-installed', 'B → C · 移载'],
            ['C13', 'C · 接料与整机'],
            ['C17', 'C · 折喙台'],
            ['Line-01', '初版整机'],
          ] as const
        ).map(([id, title]) => (
          <a download key={id} href={'./line/' + id + '.zip'}>
            <ArrowDownToLine size={14} />
            {title}
          </a>
        ))}
      </div>
    </>
  )
}
