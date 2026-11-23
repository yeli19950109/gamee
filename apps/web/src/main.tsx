import { createRoot } from 'react-dom/client'
import App from './App'
import PlayPage from './PlayPage'
import './layout.css'

const [, section, projectId] = window.location.pathname.split('/')
window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload()
})
createRoot(document.getElementById('root')!).render(
  section === 'studio' ? <App projectId={projectId}/> : <PlayPage projectId={section === 'play' ? projectId : undefined}/>
)
