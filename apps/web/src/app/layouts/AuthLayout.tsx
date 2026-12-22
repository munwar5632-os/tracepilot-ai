import { Bot, ShieldCheck, Zap } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { TracePilotWordmark } from '@/assets/brand/TracePilotLogo';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

/**
 * Original illustrative telemetry waveform artwork (not real monitoring data).
 */
function TelemetryIllustration() {
  return (
    <div
      aria-hidden="true"
      className="relative overflow-hidden rounded-xl border border-white/10 bg-black/25 p-4"
    >
      <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
        <span>Illustrative signal trace</span>
        <span className="inline-flex items-center gap-1.5 text-emerald-400">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Telemetry
        </span>
      </div>
      <svg
        viewBox="0 0 360 96"
        fill="none"
        className="mt-3 h-20 w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <line
          x1="0"
          y1="24"
          x2="360"
          y2="24"
          stroke="rgba(148,163,184,0.12)"
          strokeDasharray="3 4"
        />
        <line
          x1="0"
          y1="54"
          x2="360"
          y2="54"
          stroke="rgba(148,163,184,0.12)"
          strokeDasharray="3 4"
        />
        <line
          x1="0"
          y1="84"
          x2="360"
          y2="84"
          stroke="rgba(148,163,184,0.12)"
          strokeDasharray="3 4"
        />
        <path
          d="M0 64 L48 64 L64 60 L78 68 L94 42 L108 76 L124 22 L140 66 L158 58 L206 58 L224 48 L242 64 L258 34 L274 70 L292 56 L360 56"
          stroke="#34D399"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M0 74 L92 74 L118 52 L142 74 L214 74 L244 40 L268 74 L360 74"
          stroke="#A78BFA"
          strokeOpacity="0.65"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="124" cy="22" r="4" fill="#34D399" />
        <circle cx="244" cy="40" r="3.5" fill="#A78BFA" />
      </svg>
    </div>
  );
}

const HIGHLIGHTS = [
  {
    icon: ShieldCheck,
    title: 'Workspace-isolated security',
    description: 'Scoped role-based access, active session controls, and workspace activity logs.',
  },
  {
    icon: Zap,
    title: 'Organized project environments',
    description: 'Group applications and manage Development, Staging, and Production configs.',
  },
  {
    icon: Bot,
    title: 'Built for reliable workflows',
    description: 'Designed to keep core application workflows dependable as your platform grows.',
  },
];

export function AuthLayout() {
  return (
    <div className="grid min-h-screen bg-canvas text-fg lg:grid-cols-[1.08fr_1fr]">
      {/* Left Brand & Positioning Panel (Desktop only) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border-subtle bg-[#0E1217] p-8 text-slate-100 lg:flex xl:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-emerald-500/8 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-violet-500/10 blur-3xl"
        />

        <div className="relative">
          <Link
            to="/login"
            className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <TracePilotWordmark showTagline className="[&_span]:text-slate-100" />
          </Link>
        </div>

        <div className="relative my-auto max-w-md space-y-6 py-4">
          <div className="space-y-3">
            <h2 className="text-[28px] font-semibold leading-tight tracking-tight text-slate-50 xl:text-[34px]">
              Understand incidents.
              <br />
              <span className="text-emerald-400">Restore reliability.</span>
            </h2>
            <p className="text-[14px] leading-relaxed text-slate-300 xl:text-[15px]">
              Monitor your services, investigate failures and identify probable causes from one
              workspace.
            </p>
          </div>

          <TelemetryIllustration />

          <ul className="space-y-3.5">
            {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-emerald-400">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-medium text-slate-100">{title}</p>
                  <p className="text-[13px] leading-relaxed text-slate-400">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center justify-between text-xs text-slate-500">
          <span>TracePilot AI</span>
          <span>Local-first observability</span>
        </div>
      </aside>

      {/* Right Authentication Form Panel */}
      <div className="flex min-h-screen flex-col bg-canvas">
        <header className="flex h-[64px] items-center justify-between px-4 sm:px-8 lg:justify-end">
          <Link
            to="/login"
            className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint lg:hidden"
          >
            <TracePilotWordmark />
          </Link>
          <ThemeToggle />
        </header>

        <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-4 sm:px-8">
          <div className="w-full max-w-[420px]">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}
