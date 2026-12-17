import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import AuthProvider from './hooks/AuthProvider'
import App from './App'
import ErrorBoundary from './components/ui/ErrorBoundary'
import { watchErrors } from './lib/errorReport'
import './index.css'

// Remove the authenticated API cache left by earlier versions.
window.caches?.delete('supabase-cache').catch(() => {})
watchErrors()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ErrorBoundary>
  </StrictMode>
)