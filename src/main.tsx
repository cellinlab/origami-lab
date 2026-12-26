import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { crane } from './models/crane/index.ts'
import './style.css'

createRoot(document.getElementById('root')!).render(<App lesson={crane} />)
