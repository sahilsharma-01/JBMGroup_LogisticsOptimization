import { lazy, Suspense, useEffect, useState } from 'react'
import './index.css'
import ChairmanBrief from './pages/ChairmanBrief'
import FleetView from './pages/FleetView'

// The optimizer pulls in Three.js, so it loads on demand.
const LoadPlanner = lazy(() => import('./pages/LoadPlanner'))

// One job: load the truck with the least empty air and the fewest trucks.
const NAV = [
  { id: 'loadPlanner', label: 'Load Optimizer' },
  { id: 'chairmanBrief', label: 'Savings Summary' },
  { id: 'fleet', label: 'Truck Sizes' },
]

const PAGES = {
  loadPlanner: LoadPlanner,
  chairmanBrief: ChairmanBrief,
  fleet: FleetView,
}

const pageFromHash = () => {
  const hash = typeof window !== 'undefined' ? window.location.hash.slice(1) : ''
  return PAGES[hash] ? hash : 'loadPlanner'
}

export default function App() {
  const [activePage, setActivePage] = useState(pageFromHash)
  const PageComponent = PAGES[activePage]

  useEffect(() => {
    const onHash = () => setActivePage(pageFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = (id) => {
    setActivePage(PAGES[id] ? id : 'loadPlanner')
    window.history.replaceState(null, '', `#${id}`)
  }

  return (
    <div className="app-shell-clean">
      <header className="topbar-clean">
        <div className="topbar-brand">
          <span className="topbar-logo">JBM</span>
          <div>
            <strong>LoadIQ</strong>
            <span>Less empty air, fewer trucks</span>
          </div>
        </div>
        <nav className="topbar-nav" aria-label="Main">
          {NAV.map(item => (
            <button
              key={item.id}
              type="button"
              className={`topbar-nav-btn ${activePage === item.id ? 'active' : ''}`}
              aria-current={activePage === item.id ? 'page' : undefined}
              onClick={() => navigate(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>
      <main className={`main-clean ${activePage === 'loadPlanner' ? 'flush' : ''}`}>
        <Suspense fallback={<p className="dk-note">Loading…</p>}>
          <PageComponent onNavigate={navigate} />
        </Suspense>
      </main>
    </div>
  )
}
