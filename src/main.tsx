import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { crane } from './models/crane/index.ts'
import './style.css'
import './physics/inspector.css'

const root = createRoot(document.getElementById('root')!)
const mode = new URLSearchParams(location.search).get('mode')
if (mode === 'prefold') {
  import('./physics/PrefoldView.tsx').then(({ PrefoldView }) => root.render(<PrefoldView />))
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
