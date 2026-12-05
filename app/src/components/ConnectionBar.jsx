import { useEffect, useState } from 'react'
import { api, getConn, serverInfo, setConn } from '../data/api'

// Operator identity + plant token, shared by Planner release, Dock and Results.
export default function ConnectionBar({ onChange, pending = 0 }) {
  const [saved, setSaved] = useState(getConn)
  const [draft, setDraft] = useState(saved)
  const [status, setStatus] = useState('checking')
  const [editing, setEditing] = useState(() => !saved.token || !saved.user)
  const [demo, setDemo] = useState(false)

  useEffect(() => {
    let alive = true
    const check = async () => {
      // Showcase server: sign in automatically so nobody types a token in front of the audience.
      // Re-checked every round, so a server started after the page loads is picked up too.
      const info = await serverInfo()
      if (!alive) return
      if (info.demo) {
        setDemo(true)
        const cur = getConn()
        if (cur.token !== info.demoToken) {
          const next = { token: info.demoToken, user: cur.user || 'Demo user' }
          setConn(next)
          setSaved(next)
          setDraft(next)
          setEditing(false)
          onChange?.(next)
          return // the saved change re-runs this effect
        }
      }
      api.listPlans('released')
        .then(() => alive && setStatus('online'))
        .catch(err => alive && setStatus(err.status === 401 ? 'bad-token' : 'offline'))
    }
    check()
    const t = setInterval(check, 5000)
    return () => { alive = false; clearInterval(t) }
  }, [saved, onChange])

  const save = (e) => {
    e.preventDefault()
    const next = { token: draft.token.trim(), user: draft.user.trim() }
    setConn(next)
    setSaved(next)
    setEditing(false)
    onChange?.(next)
  }

  const label = {
    checking: 'Checking server…',
    online: 'Plant server online',
    offline: 'Offline: scans are queued on this device',
    'bad-token': 'Wrong plant token',
  }[status]

  return (
    <div className={`conn-bar ${status}`} role="status" aria-live="polite">
      <span className="conn-dot" aria-hidden="true" />
      {demo && <span className="conn-demo" title="Simulated pilot data from the demo database">DEMO DATA</span>}
      <span className="conn-label">{label}{pending > 0 ? ` · ${pending} event(s) waiting to sync` : ''}</span>
      {editing ? (
        <form className="conn-form" onSubmit={save}>
          <label>
            <span>Your name</span>
            <input required value={draft.user} maxLength={60} autoComplete="name"
              onChange={e => setDraft(c => ({ ...c, user: e.target.value }))} />
          </label>
          <label>
            <span>Plant token</span>
            <input required type="password" value={draft.token} autoComplete="off"
              onChange={e => setDraft(c => ({ ...c, token: e.target.value }))} />
          </label>
          <button type="submit" className="btn btn-primary btn-sm">Save</button>
        </form>
      ) : (
        <button type="button" className="conn-user" onClick={() => { setDraft(saved); setEditing(true) }}>
          {saved.user || 'Set user'} · change
        </button>
      )}
    </div>
  )
}
