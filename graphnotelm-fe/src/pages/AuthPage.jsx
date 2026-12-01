import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { auth, accountApi } from '../api'
import { getSessionPreference } from '../utils/session'
import './AuthPage.css'

export default function AuthPage() {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setSuccess('')
    setLoading(true)
    try {
      const res = mode === 'login'
        ? await auth.login(email, password)
        : await auth.register(username, email, password)
      if (res?.accessToken) {
        localStorage.setItem('token', res.accessToken)
        // Login always mints a short-lived token, so re-apply a stored
        // "never expire" choice before entering the app.
        if (getSessionPreference()) {
          try {
            const session = await accountApi.setSessionPreference(true)
            if (session?.accessToken) localStorage.setItem('token', session.accessToken)
          } catch { /* keep the normal session if it can't be extended */ }
        }
        navigate('/')
      } else if (mode === 'register') {
        setSuccess('Account created! Please log in.')
        setMode('login')
        setUsername('')
        setPassword('')
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const isLogin = mode === 'login'

  return (
    <div className="auth-page">
      <main className="auth-card">
        <div className="auth-brand">
          <span className="auth-logo" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M7 7l10 4M7 7l3 10M17 11l-7 6" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.6" />
              <circle cx="7" cy="7" r="3" fill="currentColor" />
              <circle cx="17" cy="11" r="2.4" fill="currentColor" />
              <circle cx="10" cy="17" r="2.2" fill="currentColor" />
            </svg>
          </span>
          GraphNoteLM
        </div>
        <h1>{isLogin ? 'Welcome back' : 'Create your account'}</h1>
        <p className="auth-sub">{isLogin ? 'Sign in to pick up where you left off.' : 'Notes that link together into a graph you can study from.'}</p>

        <form className="auth-form" onSubmit={handleSubmit}>
          {!isLogin && (
            <div className="form-group">
              <label htmlFor="auth-username">Username</label>
              <input id="auth-username" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required />
            </div>
          )}
          <div className="form-group">
            <label htmlFor="auth-email">Email</label>
            <input id="auth-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" autoFocus required />
          </div>
          <div className="form-group">
            <label htmlFor="auth-password">Password</label>
            <input id="auth-password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={isLogin ? 'current-password' : 'new-password'} required />
          </div>
          {error && <p className="auth-error" role="alert">{error}</p>}
          {success && <p className="auth-success" role="status">{success}</p>}
          <button type="submit" className="btn-submit" disabled={loading}>
            {loading
              ? <span className="auth-spinner" aria-label="Working" />
              : isLogin ? 'Sign in' : 'Create account'
            }
          </button>
        </form>
        <p className="auth-switch">
          {isLogin
            ? <>New here? <button type="button" onClick={() => { setMode('register'); setError('') }}>Create an account</button></>
            : <>Already have an account? <button type="button" onClick={() => { setMode('login'); setError('') }}>Sign in</button></>
          }
        </p>
      </main>
    </div>
  )
}
