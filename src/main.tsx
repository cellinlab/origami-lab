import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { crane } from './models/crane/index.ts'
import './style.css'
import './physics/inspector.css'

const root = createRoot(document.getElementById('root')!)
const mode = new URLSearchParams(location.search).get('mode')
if (mode === 'line' && new URLSearchParams(location.search).get('station') === 'B') {
  root.render(
    <p className="tray-loading" role="status">
      正在装入 B 站机构和 72 微米整纸轨迹…
    </p>,
  )
  import('./line/Handoff.tsx')
    .then(async ({ Handoff, loadMotion }) => {
      const query = new URLSearchParams(location.search)
      const motion = await loadMotion(query.get('turn') === '1' || query.get('reverse') === '1')
      root.render(<Handoff {...motion} closeUp={query.get('reverse') === '1'} />)
    })
    .catch(() =>
      root.render(
        <p role="alert">
          未能校验 72 微米纸轨迹。请使用本机地址或 HTTPS。<a href="?mode=line">返回整线</a>
        </p>,
      ),
    )
} else if (mode === 'line' && new URLSearchParams(location.search).get('station') === 'C') {
  root.render(
    <p className="tray-loading" role="status">
      正在装入 C 站和 72 微米颈部裁片…
    </p>,
  )
  import('./line/Beak.tsx')
    .then(async ({ Beak, loadBeak }) => {
      const sheet = await loadBeak()
      root.render(<Beak sheet={sheet} />)
    })
    .catch(() =>
      root.render(
        <p role="alert">
          颈部轨迹校验失败，请使用本机地址或 HTTPS。<a href="?mode=line">返回整线</a>
        </p>,
      ),
    )
} else if (mode === 'line') {
  root.render(
    <p className="tray-loading" role="status">
      正在装入整线和收角轨迹…
    </p>,
  )
  import('./line/Line.tsx')
    .then(async ({ Line, loadGather, loadForm, compressed }) => {
      const [spline, sheet] = await Promise.all([loadGather(), loadForm()])
      const query = new URLSearchParams(location.search)
      const quality = query.get('inspect') === '1'
      if (!quality && query.get('batch') === '1') {
        const { BatchLine } = await import('./line/BatchLine.tsx')
        root.render(<BatchLine spline={spline} sheet={sheet} />)
      } else if (quality || query.get('auto') === '1') {
        const { AutoLine } = await import('./line/AutoLine.tsx')
        if (quality) {
          const { extendForm, blocks } = await import('./line/closing.ts')
          const extended = extendForm(
            sheet,
            await Promise.all(blocks.map(([name, report]) => compressed(name, report.hash))),
          )
          root.render(<AutoLine spline={spline} sheet={extended} quality />)
        } else root.render(<AutoLine spline={spline} sheet={sheet} />)
      } else root.render(<Line spline={spline} sheet={sheet} />)
    })
    .catch(() =>
      root.render(
        <p role="alert">
          收角或试折轨迹校验失败，请使用本机地址或 HTTPS。<a href="./">返回教程</a>
        </p>,
      ),
    )
} else if (mode === 'feed' || mode === 'sequence') {
  root.render(<p role="status">正在核对原纸坐标…</p>)
  import('./physics/FeedView.tsx')
    .then(async ({ loadFeed, FeedView }) => {
      const data = await loadFeed()
      if (mode === 'sequence') {
        const { SequenceView } = await import('./physics/SequenceView.tsx')
        root.render(<SequenceView data={data} />)
      } else root.render(<FeedView data={data} />)
    })
    .catch((error) => {
      console.error(error)
      root.render(
        <p role="alert">
          原纸数据无法验证，请使用本机地址或 HTTPS。<a href="?mode=wrap&step=17">返回折边实验</a>
        </p>,
      )
    })
} else if (mode === 'tuck' || mode === 'spine') {
  root.render(<p role="status">正在追溯原纸和喙尖的层序…</p>)
  import('./physics/TuckView.tsx').then(({ TuckView }) =>
    root.render(
      <TuckView
        moving={mode === 'spine'}
        wide={mode === 'spine' && new URLSearchParams(location.search).get('wide') === '1'}
      />,
    ),
  )
} else if (mode === 'wrap') {
  import('./physics/WrapView.tsx').then(({ WrapView }) => root.render(<WrapView />))
} else if (mode === 'register') {
  import('./physics/RegisterView.tsx').then(({ RegisterView }) => root.render(<RegisterView />))
} else if (mode === 'warp') {
  root.render(<p role="status">正在生成 72 μm 纸角和测线…</p>)
  import('./physics/WarpView.tsx')
    .then(async ({ WarpView, loadReform, read }) => {
      if (new URLSearchParams(location.search).get('space') === '1') {
        const { SpaceView, loadSpace } = await import('./physics/SpaceView.tsx')
        root.render(<SpaceView {...await loadSpace(await loadReform(), read)} />)
        return
      }
      if (new URLSearchParams(location.search).get('slip') === '1') {
        const { PlyView, loadInterply } = await import('./physics/PlyView.tsx')
        const [flow, options] = await Promise.all([loadReform(), loadInterply(read)])
        root.render(<PlyView flow={flow} {...options} />)
        return
      }
      const flow =
        new URLSearchParams(location.search).get('flow') === '1' ? await loadReform() : undefined
      root.render(<WarpView flow={flow} />)
    })
    .catch((error) => {
      console.error(error)
      root.render(
        <p role="alert">
          未能校验内翻数据。请通过本机地址或 HTTPS 重新打开。<a href="?mode=warp">查看原路径</a>
        </p>,
      )
    })
} else if (mode === 'guide') {
  import('./physics/GuideView.tsx').then(({ GuideView }) => root.render(<GuideView />))
} else if (mode === 'roll') {
  root.render(<p role="status">正在生成纸角弯曲截面…</p>)
  import('./physics/RollView.tsx').then(({ RollView }) => root.render(<RollView />))
} else if (mode === 'kami') {
  root.render(<p role="status">正在核对纸厚与修正轨迹…</p>)
  import('./physics/KamiView.tsx')
    .then(async ({ KamiView, loadPaper }) => {
      const paper =
        new URLSearchParams(location.search).get('step') === '17' ? null : await loadPaper()
      root.render(<KamiView paper={paper} />)
    })
    .catch((error) => {
      console.error(error)
      root.render(
        <p role="alert">
          无法验证纸厚数据。请使用本机地址或 HTTPS。<a href="./">返回教程</a>
        </p>,
      )
    })
} else if (mode === 'petal') {
  root.render(<p role="status">正在核对整纸运动数据…</p>)
  import('./physics/PetalView.tsx')
    .then(async ({ PetalView, loadPetal }) => {
      const path = await loadPetal()
      root.render(<PetalView path={path} />)
    })
    .catch((error) => {
      console.error(error)
      root.render(
        <p role="alert">
          整纸数据未通过核对，请使用本机地址或 HTTPS。<a href="?step=9">返回教程</a>
        </p>,
      )
    })
} else if (mode === 'corner') {
  root.render(<p role="status">正在核对纸角实验数据…</p>)
  import('./physics/CornerView.tsx')
    .then(async ({ loadCorners, CornerView }) => {
      const props = await loadCorners()
      root.render(<CornerView {...props} />)
    })
    .catch((error) => {
      console.error(error)
      root.render(
        <p role="alert">
          纸角数据无法验证，请使用本机地址或 HTTPS。<a href="./">返回教程</a>
        </p>,
      )
    })
} else if (mode === 'prefold') {
  root.render(<p role="status">正在核对厚纸曲面数据…</p>)
  import('./physics/PrefoldView.tsx').then(async ({ PrefoldView, loadSquare }) => {
    if (new URLSearchParams(location.search).get('baseline') === '1')
      return root.render(<PrefoldView />)
    try {
      if (new URLSearchParams(location.search).get('press') === '1') {
        const { loadPress, PressView } = await import('./physics/PressView.tsx')
        const field = await loadPress()
        return root.render(<PressView field={field} />)
      }
      const field = await loadSquare()
      root.render(<PrefoldView field={field} />)
    } catch (e) {
      console.error(e)
      root.render(
        <p role="alert">
          收拢数据未通过核对，请使用本机地址或 HTTPS。
          <a href="?mode=prefold&baseline=1">查看原曲面</a>
        </p>,
      )
    }
  })
} else if (mode === 'body' || mode === 'path' || mode === 'round') {
  import('./physics/BodyView.tsx').then(({ BodyView }) => root.render(<BodyView />))
} else if (mode === 'sheet' || mode === 'rolling') {
  root.render(<p role="alert">正在核对纸厚实验数据…</p>)
  import('./physics/experiment.ts')
    .then(({ experiment }) => experiment(crane, mode === 'rolling'))
    .then((lesson) => root.render(<App lesson={lesson} />))
    .catch((error) => {
      console.error(error)
      root.render(
        <p role="alert">
          纸厚数据无法验证，请使用 HTTPS 或本机地址刷新。<a href="./">返回教程</a>
        </p>,
      )
    })
} else root.render(<App lesson={crane} />)
