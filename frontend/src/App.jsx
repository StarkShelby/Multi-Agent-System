import { useState } from 'react'
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { Sidebar } from './components/Sidebar'
import { ErrorBoundary } from './components/ErrorBoundary'
import { PageLoadingState } from './components/LoadingState'
import { AuthProvider, useAuth } from './context/AuthContext'
import { AuthPage } from './pages/AuthPage'
import { OAuthCallbackPage } from './pages/OAuthCallbackPage'
import { Dashboard } from './pages/Dashboard'
import { ResearchPage } from './pages/ResearchPage'
import { HistoryPage } from './pages/HistoryPage'
import { SettingsPage } from './pages/SettingsPage'
import { useBackendHealth } from './hooks/useResearch'

function NotFoundPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="rounded-2xl border border-white/[0.08] bg-[#14161c] p-8 text-center max-w-md space-y-4">
        <p className="text-xs font-mono text-indigo-400">404</p>
        <h1 className="text-lg font-semibold text-zinc-100">Page not found</h1>
        <p className="text-sm text-zinc-400">
          The workspace route you requested does not exist.
        </p>
        <Link
          to="/"
          className="inline-flex items-center px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium transition-colors"
        >
          Go to Workspace
        </Link>
      </div>
    </div>
  )
}

function ProtectedShell({ healthProps }) {
  const { user, initializing, isAuthenticated, logout } = useAuth()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 p-8 max-w-4xl mx-auto">
        <PageLoadingState label="Restoring your ResearchFlow session..." />
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  const sharedProps = {
    ...healthProps,
    onOpenSidebar: () => setSidebarOpen(true),
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        healthStatus={healthProps.healthStatus}
        healthData={healthProps.healthData}
        onRefreshHealth={healthProps.onRefreshHealth}
        user={user}
        onLogout={logout}
      />

      <main className="flex-1 min-w-0 flex flex-col">
        <Routes>
          <Route path="/" element={<Dashboard {...sharedProps} />} />
          <Route path="/research/:id" element={<ResearchPage {...sharedProps} />} />
          <Route
            path="/history"
            element={<HistoryPage {...sharedProps} savedOnly={false} />}
          />
          <Route
            path="/saved"
            element={<HistoryPage {...sharedProps} savedOnly={true} />}
          />
          <Route path="/settings" element={<SettingsPage {...sharedProps} />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </div>
  )
}

function AppRoutes() {
  const { status: healthStatus, health: healthData, refresh: refreshHealth } =
    useBackendHealth(30000)

  const healthProps = {
    healthStatus,
    healthData,
    onRefreshHealth: refreshHealth,
  }

  return (
    <Routes>
      <Route path="/login" element={<AuthPage {...healthProps} />} />
      <Route path="/auth/callback" element={<OAuthCallbackPage />} />
      <Route path="/*" element={<ProtectedShell healthProps={healthProps} />} />
    </Routes>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  )
}
