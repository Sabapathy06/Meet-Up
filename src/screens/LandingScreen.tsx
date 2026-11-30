import React, { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Keyboard,
  Lock,
  Mic,
  MonitorUp,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Video,
  Volume2,
} from 'lucide-react';
import { ConnectMeetLogo, HERO_CONFERENCE_IMAGE } from '../components/BrandLogo';
import { useApp } from '../context/AppContext';
import type { AppScreen } from '../types/connectmeet';

interface LandingScreenProps {
  isAuthenticated: boolean;
  onNavigate: (screen: AppScreen) => void;
  onQuickJoinCode: (code: string) => void;
}

export function LandingScreen({
  isAuthenticated,
  onNavigate,
  onQuickJoinCode,
}: LandingScreenProps) {
  const { theme, toggleTheme } = useApp();
  const [joinInput, setJoinInput] = useState('');

  const handleStartMeeting = () => {
    if (isAuthenticated) {
      onNavigate('new-meeting');
    } else {
      onNavigate('login');
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinInput.trim();
    if (!cleaned) {
      onNavigate(isAuthenticated ? 'join-meeting' : 'login');
      return;
    }
    onQuickJoinCode(cleaned);
  };

  return (
    <div className="min-h-screen meetup-canvas text-[#0f2350] dark:text-[#dae2fd] flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#0f2350]/8 dark:border-white/8 bg-white/80 dark:bg-[#0b1326]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-3.5">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] rounded-lg"
          >
            <ConnectMeetLogo />
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#capabilities"
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#collaboration"
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Collaboration
            </a>
            <a
              href="#security"
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'login')}
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuthenticated ? 'Dashboard' : 'Sign in'}
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'login')}
              className="rounded-full bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563eb]"
            >
              {isAuthenticated ? 'Open Workspace' : 'Start Meeting'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split Section */}
        <section className="mx-auto max-w-7xl px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-semibold text-[#0891b2] dark:text-[#b4c5ff] mb-4 tracking-tight">
                AI-Powered Video Conferencing · Online Meetings · Real-Time Collaboration
              </p>
              <h1
                className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-tight text-[#0f2350] dark:text-white leading-[1.08] mb-6"
                style={{ textWrap: 'balance' }}
              >
                MeetUp: AI-powered online video meetings for decisive teams.
              </h1>
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
                Host HD online video meetings with screen sharing, camera effects and virtual
                backgrounds, real-time chat and collaboration, meeting scheduling, and an
                intelligent AI meeting assistant for summaries and action items.
              </p>

              {/* Primary Action Row */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-6">
                <button
                  type="button"
                  onClick={handleStartMeeting}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 hover:brightness-105 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Video className="h-4 w-4" />
                  Start a Meeting
                </button>

                <form onSubmit={handleJoinSubmit} className="flex flex-1 items-center gap-2">
                  <div className="relative flex-1">
                    <Keyboard className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value)}
                      placeholder="Enter meeting code or link"
                      aria-label="Meeting code or link"
                      className="w-full rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] pl-10 pr-4 py-3 text-sm text-[#0f2350] dark:text-white placeholder:text-slate-400 shadow-2xs dark:shadow-none focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-full border border-[#0f2350]/12 dark:border-white/15 bg-white dark:bg-[#171f33] px-5 py-3 text-sm font-semibold text-[#0f2350] dark:text-white shadow-2xs dark:shadow-none hover:bg-[#edf2f9] dark:hover:bg-[#222a3d] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Join
                  </button>
                </form>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                <span>No downloads required</span>
                <span aria-hidden="true">·</span>
                <span>LiveKit SFU & WebRTC ready</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('register')}
                  className="text-[#2563eb] dark:text-[#b4c5ff] font-semibold hover:underline cursor-pointer"
                >
                  Create a free account
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[320px] lg:min-h-[440px] w-full overflow-hidden rounded-2xl border border-[#0f2350]/10 dark:border-white/10 bg-[#131b2e] shadow-xl shadow-[#0f2350]/12 dark:shadow-none">
                <img
                  src={HERO_CONFERENCE_IMAGE}
                  alt="Meet-Up executive collaboration studio"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#060e20]/85 via-[#060e20]/20 to-transparent" />
                <div className="absolute bottom-6 left-6 right-6 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[#b4c5ff] mb-1">
                      Luminous Immersion Interface
                    </p>
                    <p className="font-display text-lg font-semibold text-white">
                      Adaptive grids, active-speaker rings, and floating frosted controls.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(isAuthenticated ? 'schedule' : 'register')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Schedule a room
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Asymmetric Bento Grid */}
        <section
          id="capabilities"
          className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/50 dark:bg-transparent py-20"
        >
          <div className="mx-auto max-w-7xl px-6">
            <div className="max-w-2xl mb-12">
              <h2
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-4"
                style={{ textWrap: 'balance' }}
              >
                Everything required for live meetings, zero clutter.
              </h2>
              <p className="text-slate-600 dark:text-slate-300">
                Built around real browser media streams, PostgreSQL meeting records, and instant
                room synchronization across desktop and mobile viewports.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-6 gap-6">
              <div className="md:col-span-4 rounded-2xl surface-card surface-card-interactive p-8">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-5">
                  <MonitorUp className="h-5 w-5" />
                </div>
                <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                  01. Online Video Meetings, Screen Sharing &amp; Virtual Backgrounds
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Switch smoothly between responsive participant grids, speaker spotlight, and
                  full-screen screen sharing with tab audio. Enhance every call with studio camera
                  effects and virtual backgrounds, portrait blur, and pre-join device checks.
                </p>
              </div>

              <div className="md:col-span-2 rounded-2xl surface-card surface-card-interactive p-8">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-50 dark:bg-[#7c3aed]/15 text-[#0891b2] dark:text-[#c4b5fd] mb-5">
                  <Users className="h-5 w-5" />
                </div>
                <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                  02. Host Controls
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Admit guests from waiting rooms, lock active sessions, assign co-hosts, manage
                  participant audio and camera permissions, or end the meeting for everyone.
                </p>
              </div>

              <div
                id="collaboration"
                className="md:col-span-3 rounded-2xl surface-card surface-card-interactive p-8"
              >
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#4edea3] mb-5">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                  03. Real-Time Chat &amp; Collaboration Toolkit
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Engage teams during online meetings with real-time chat, shared meeting notes,
                  live polls with response breakdowns, upvoted Q&amp;A, emoji reactions, raised
                  hands, and host-managed breakout rooms.
                </p>
              </div>

              <div className="md:col-span-3 rounded-2xl surface-card surface-card-interactive p-8">
                <div className="inline-flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-[#2563eb]/15 px-3 py-2.5 mb-5">
                  <Mic className="h-5 w-5 text-[#2563eb] dark:text-[#60a5fa]" />
                  <Volume2 className="h-5 w-5 text-amber-600 dark:text-[#c4b5fd]" />
                </div>
                <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                  04. AI Meeting Assistant, Summaries &amp; Action Items
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Use the built-in AI meeting assistant and live voice co-pilot during calls,
                  automatically generate AI meeting summaries and structured meeting action items,
                  and listen to spoken recaps in your meeting history.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Security & Scheduling Proof Section */}
        <section
          id="security"
          className="border-t border-[#0f2350]/8 dark:border-white/8 py-20"
        >
          <div className="mx-auto max-w-7xl px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5">
                <h2
                  className="font-display text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-4"
                  style={{ textWrap: 'balance' }}
                >
                  Built with verified identity and strict room governance.
                </h2>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
                  Every API route verifies signed Firebase ID tokens on the server, meeting
                  passcodes use salted cryptographic hashing, and real-time room access is enforced
                  by strict database security rules.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'register')}
                  className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors cursor-pointer"
                >
                  {isAuthenticated ? 'Go to Dashboard' : 'Create Your Account'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
                <div className="rounded-2xl surface-card p-6">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#10b981] mb-3.5">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
                    Server-Verified Access
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Private secrets and room tokens are minted strictly on the server—never exposed
                    to the browser.
                  </p>
                </div>

                <div className="rounded-2xl surface-card p-6">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-3.5">
                    <Lock className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
                    Waiting Room & Lock
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Restrict sensitive rooms with passcodes, require host admission, or lock entry
                    mid-call.
                  </p>
                </div>

                <div className="rounded-2xl surface-card p-6">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 dark:bg-[#7c3aed]/15 text-[#0891b2] dark:text-[#c4b5fd] mb-3.5">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
                    Meeting Scheduling
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Schedule upcoming online meetings, send calendar and email invitations, and
                    keep chat archives and meeting histories organized.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/70 dark:bg-transparent py-10">
        <div className="mx-auto max-w-7xl px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-600 dark:text-slate-400">
          <ConnectMeetLogo size="sm" />
          <div className="flex flex-wrap items-center justify-center gap-6">
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onNavigate('register')}
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
            >
              Register
            </button>
            <button
              type="button"
              onClick={handleStartMeeting}
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
            >
              Start a Meeting
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-3 py-1 text-xs font-medium text-[#0f2350] dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  Light mode
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-[#0f2350]" />
                  Dark mode
                </>
              )}
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            © {new Date().getFullYear()} Meet-Up
          </p>
        </div>
      </footer>
    </div>
  );
}
