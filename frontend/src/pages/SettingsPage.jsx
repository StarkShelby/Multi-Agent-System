import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Database, KeyRound, RefreshCw, Server, Shield, Sliders, User, XCircle } from 'lucide-react'
import { Header } from '../components/Header'
import { API_BASE_URL } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { usePreferences } from '../hooks/useResearch'

function EnvRow({ label, configured }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-white/[0.05] last:border-b-0">
      <span className="text-xs font-mono text-zinc-300">{label}</span>
      {configured ? (
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Configured
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
          <XCircle className="w-3.5 h-3.5" />
          Not set
        </span>
      )}
    </div>
  )
}

export function SettingsPage({
  healthStatus,
  healthData,
  onOpenSidebar,
  onRefreshHealth,
}) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { preferences, updatePreferences } = usePreferences()
  const env = healthData?.environment || {}
  const authProviders = healthData?.auth_providers || {}

  return (
    <div className="min-h-full flex flex-col">
      <Header
        title="Settings & Diagnostics"
        description="Inspect backend connectivity, environment readiness, and workspace preferences."
        healthStatus={healthStatus}
        onOpenSidebar={onOpenSidebar}
        onNewResearch={() => navigate('/')}
        onRefreshHealth={onRefreshHealth}
      />

      <div className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Backend Status */}
        <section className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Server className="w-4 h-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                API Connection Diagnostics
              </h2>
            </div>
            <button
              type="button"
              onClick={onRefreshHealth}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-check</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] p-3.5">
              <span className="text-zinc-500 block">Target Endpoint</span>
              <span className="font-mono text-zinc-200 mt-1 block truncate">
                {API_BASE_URL || 'Vite Proxy (/api -> :8000)'}
              </span>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] p-3.5">
              <span className="text-zinc-500 block">API Status</span>
              <span className="text-zinc-200 font-medium capitalize mt-1 block">
                {healthStatus}
              </span>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] p-3.5">
              <span className="text-zinc-500 inline-flex items-center gap-1">
                <Database className="w-3 h-3" /> SQLite Persistence
              </span>
              <span className="text-zinc-200 font-medium capitalize mt-1 block">
                {healthData?.database || 'Unavailable'}
              </span>
            </div>
          </div>
        </section>

        {/* Account Summary */}
        {user && (
          <section className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2.5">
              <User className="w-4 h-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Signed-In Account
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] p-3.5">
                <span className="text-zinc-500 block">Name</span>
                <span className="text-zinc-100 font-medium mt-1 block truncate">
                  {user.name}
                </span>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] p-3.5">
                <span className="text-zinc-500 block">Email</span>
                <span className="text-zinc-100 font-mono mt-1 block truncate">
                  {user.email}
                </span>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] p-3.5">
                <span className="text-zinc-500 block">Auth Method</span>
                <span className="text-zinc-100 uppercase font-mono mt-1 block">
                  {user.auth_provider || 'otp'} {user.email_verified ? '• Verified' : ''}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Provider Key Readiness */}
        <section className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5 sm:p-6 space-y-3">
          <div className="flex items-center gap-2.5">
            <Shield className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Backend Environment &amp; Auth Providers
            </h2>
          </div>
          <p className="text-xs text-zinc-400">
            Keys are read solely by the Python backend from `.env`. Only configuration status is reported here—secrets are never exposed to the browser.
          </p>

          {healthStatus === 'connected' ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] px-4 py-1">
                <EnvRow label="TAVILY_API_KEY (Search Agent)" configured={Boolean(env.tavily_configured)} />
                <EnvRow label="GROQ_API_KEY (Primary LLM)" configured={Boolean(env.groq_configured)} />
                <EnvRow label="OPENAI_API_KEY (Optional)" configured={Boolean(env.openai_configured)} />
                <EnvRow label="MISTRAL_API_KEY (Optional)" configured={Boolean(env.mistral_configured)} />
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] px-4 py-1">
                <div className="flex items-center justify-between py-2.5 border-b border-white/[0.05]">
                  <span className="text-xs font-mono text-zinc-300 inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                    Email OTP Delivery
                  </span>
                  <span className="text-xs text-emerald-300 font-mono">
                    {authProviders?.otp?.delivery === 'email'
                      ? 'SMTP Configured'
                      : 'Dev Console Preview'}
                  </span>
                </div>
                <EnvRow
                  label="Google OAuth (GOOGLE_CLIENT_ID / SECRET)"
                  configured={Boolean(env.google_oauth_configured)}
                />
                <EnvRow
                  label="GitHub OAuth (GITHUB_CLIENT_ID / SECRET)"
                  configured={Boolean(env.github_oauth_configured)}
                />
              </div>
            </div>
          ) : (
            <p className="text-xs text-amber-300">
              Connect the backend server to inspect environment key readiness.
            </p>
          )}
        </section>

        {/* Client Preferences */}
        <section className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Workspace Preferences
            </h2>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pref-timeout" className="font-medium text-zinc-200">
                Default Stage Timeout
              </label>
              <span className="font-mono text-indigo-300">
                {preferences.defaultStageTimeout}s
              </span>
            </div>
            <input
              id="pref-timeout"
              type="range"
              min={30}
              max={300}
              step={15}
              value={preferences.defaultStageTimeout}
              onChange={(e) =>
                updatePreferences({ defaultStageTimeout: Number(e.target.value) })
              }
              className="w-full accent-indigo-500 cursor-pointer"
            />
            <p className="text-[11px] text-zinc-500">
              Default per-agent execution timeout sent when launching new research tasks.
            </p>
          </div>

          <label className="flex items-center justify-between gap-4 pt-2 border-t border-white/[0.06] cursor-pointer">
            <div>
              <span className="text-xs font-medium text-zinc-200 block">
                Auto-expand agent outputs
              </span>
              <span className="text-[11px] text-zinc-500">
                Automatically reveal raw agent outputs as each stage finishes.
              </span>
            </div>
            <input
              type="checkbox"
              checked={preferences.autoExpandAgentOutputs}
              onChange={(e) =>
                updatePreferences({ autoExpandAgentOutputs: e.target.checked })
              }
              className="w-4 h-4 rounded accent-indigo-500 cursor-pointer"
            />
          </label>
        </section>
      </div>
    </div>
  )
}
