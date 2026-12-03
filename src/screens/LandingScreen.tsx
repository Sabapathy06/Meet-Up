import React, { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Keyboard,
  Lock,
  MessageSquare,
  Mic,
  MonitorUp,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Video,
  Volume2,
  Wand2,
} from 'lucide-react';
import { HERO_CONFERENCE_IMAGE } from '../components/BrandLogo';
import { PublicLink, PublicPageLayout } from '../components/PublicPageLayout';
import { MEETUP_FAQS } from '../seo/publicRoutes';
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

  const homepageFaqs = MEETUP_FAQS.slice(0, 4);

  return (
    <PublicPageLayout
      activeScreen="landing"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
    >
      {/* Hero Split Section */}
      <section className="mx-auto max-w-7xl px-6 pt-12 pb-18 lg:pt-20 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-semibold text-[#0891b2] dark:text-[#b4c5ff] mb-4 tracking-tight">
              MeetUp – AI-Powered Video Conferencing and Real-Time Collaboration Platform
            </p>
            <h1
              className="font-display text-4xl sm:text-5xl lg:text-[52px] font-bold tracking-tight text-[#0f2350] dark:text-white leading-[1.08] mb-6"
              style={{ textWrap: 'balance' }}
            >
              AI-powered video conferencing and online meetings in your browser.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
              Host HD online video meetings with screen sharing, pre-join audio and video controls,
              virtual backgrounds, real-time meeting collaboration, meeting scheduling, and an AI
              meeting assistant for structured summaries and action items.
            </p>

            {/* Primary Action Row */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-6">
              <button
                type="button"
                onClick={handleStartMeeting}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 hover:brightness-105 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Video className="h-4 w-4" aria-hidden="true" />
                Start a Meeting
              </button>

              <form onSubmit={handleJoinSubmit} className="flex flex-1 items-center gap-2">
                <div className="relative flex-1">
                  <Keyboard
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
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
              <span>No desktop downloads required</span>
              <span aria-hidden="true">·</span>
              <span>LiveKit SFU &amp; WebRTC ready</span>
              <span aria-hidden="true">·</span>
              <PublicLink
                screen="features"
                onNavigate={onNavigate}
                className="text-[#2563eb] dark:text-[#b4c5ff] font-semibold hover:underline"
              >
                Explore all features
              </PublicLink>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[300px] lg:min-h-[440px] w-full overflow-hidden rounded-2xl border border-[#0f2350]/10 dark:border-white/10 bg-[#131b2e] shadow-xl shadow-[#0f2350]/12 dark:shadow-none">
              <img
                src={HERO_CONFERENCE_IMAGE}
                alt="MeetUp browser-based video conferencing and real-time collaboration studio"
                width={1200}
                height={800}
                fetchPriority="high"
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#060e20]/88 via-[#060e20]/22 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#b4c5ff] mb-1">
                    Desktop &amp; Mobile Online Meetings
                  </p>
                  <p className="font-display text-lg font-semibold text-white">
                    Adaptive grids, active-speaker spotlight, screen sharing, and floating call
                    controls.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(isAuthenticated ? 'schedule' : 'register')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Schedule a room
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Capabilities Bento Grid */}
      <section
        id="capabilities"
        className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/50 dark:bg-transparent py-20"
      >
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <h2
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-4"
                style={{ textWrap: 'balance' }}
              >
                Built for online video meetings, screen sharing, and live teamwork.
              </h2>
              <p className="text-slate-600 dark:text-slate-300">
                Every core feature in MeetUp runs inside a unified web workspace backed by real
                media routing, persistent meeting records, and responsive desktop and mobile views.
              </p>
            </div>
            <PublicLink
              screen="features"
              onNavigate={onNavigate}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline whitespace-nowrap shrink-0"
            >
              See detailed feature breakdown
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </PublicLink>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 gap-6">
            <article className="md:col-span-3 rounded-2xl surface-card surface-card-interactive p-8">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-5">
                <MonitorUp className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                Online Video Meetings &amp; Screen Sharing
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Switch between responsive gallery grids, active speaker spotlight, and full-screen
                screen sharing with browser tab audio and dedicated slide or video presenter modes.
                Stay connected while multitasking using floating Picture-in-Picture call views.
              </p>
            </article>

            <article className="md:col-span-3 rounded-2xl surface-card surface-card-interactive p-8">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-500/15 text-[#0891b2] dark:text-sky-300 mb-5">
                <Wand2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                Virtual Backgrounds, Camera Effects &amp; Audio Controls
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Test your microphone, camera, and speakers in the pre-join lobby. Apply real-time
                portrait background blur, choose from ten built-in virtual backgrounds or upload
                your own image, and enable soft lighting, edge enhancement, and live captions.
              </p>
            </article>

            <article
              id="collaboration"
              className="md:col-span-3 rounded-2xl surface-card surface-card-interactive p-8"
            >
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#4edea3] mb-5">
                <MessageSquare className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                Real-Time Meeting Collaboration
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Collaborate live inside every meeting with real-time chat, categorized shared notes
                (notes, actions, decisions, follow-ups), live polls with response breakdowns,
                upvoted Q&amp;A, shared whiteboard sketching, emoji reactions, raised hands, and
                host-managed breakout rooms.
              </p>
            </article>

            <article className="md:col-span-3 rounded-2xl surface-card surface-card-interactive p-8">
              <div className="inline-flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-[#2563eb]/15 px-3 py-2.5 mb-5">
                <Sparkles className="h-5 w-5 text-[#2563eb] dark:text-[#60a5fa]" aria-hidden="true" />
                <Volume2 className="h-5 w-5 text-amber-600 dark:text-[#c4b5fd]" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold text-[#0f2350] dark:text-white mb-2">
                AI Meeting Assistant, Summaries &amp; Action Items
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Use the interactive AI meeting assistant in text or voice mode during sessions,
                generate structured AI meeting summaries with key discussion points, decisions, and
                prioritized action items from your captions, chat, and notes, and listen to spoken
                audio recaps afterward.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* How MeetUp Works Workflow */}
      <section className="border-t border-[#0f2350]/8 dark:border-white/8 py-20">
        <div className="mx-auto max-w-7xl px-6">
          <div className="max-w-2xl mb-12">
            <h2
              className="font-display text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-3"
              style={{ textWrap: 'balance' }}
            >
              How MeetUp online meetings work from start to follow-up
            </h2>
            <p className="text-slate-600 dark:text-slate-300">
              Move smoothly from scheduling and pre-join checks into focused collaboration and
              organized post-meeting summaries.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-2xl surface-card p-7">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-4">
                <Calendar className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="font-display text-lg font-semibold text-[#0f2350] dark:text-white mb-2">
                1. Start Instantly or Schedule Ahead
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Create an instant room or schedule one-time and recurring meetings with timezone
                settings, optional passcodes, waiting room controls, and shareable invite links.
              </p>
            </div>

            <div className="rounded-2xl surface-card p-7">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 dark:bg-cyan-500/15 text-[#0891b2] dark:text-cyan-300 mb-4">
                <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="font-display text-lg font-semibold text-[#0f2350] dark:text-white mb-2">
                2. Prepare in the Pre-Join Lobby
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Select your preferred camera, microphone, and speaker devices, preview background
                blur or virtual backgrounds locally, and choose your mute or camera state before
                joining.
              </p>
            </div>

            <div className="rounded-2xl surface-card p-7">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#4edea3] mb-4">
                <Mic className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="font-display text-lg font-semibold text-[#0f2350] dark:text-white mb-2">
                3. Collaborate Live &amp; Capture Summaries
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Share screens, run polls and Q&amp;A, coordinate breakout rooms, and generate
                structured AI meeting summaries and action items saved straight to your meeting
                history.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Security & Host Governance Section */}
      <section
        id="security"
        className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/50 dark:bg-transparent py-20"
      >
        <div className="mx-auto max-w-7xl px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <h2
                className="font-display text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-4"
                style={{ textWrap: 'balance' }}
              >
                Secure meeting access and practical host controls.
              </h2>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
                Protected API endpoints verify signed Firebase ID tokens on the server, optional
                meeting passcodes use salted cryptographic hashing, and hosts retain control over
                room entry and participant media permissions.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'register')}
                  className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors cursor-pointer"
                >
                  {isAuthenticated ? 'Go to Dashboard' : 'Create Your Account'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <PublicLink
                  screen="privacy"
                  onNavigate={onNavigate}
                  className="text-sm font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline"
                >
                  Read Privacy Policy
                </PublicLink>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div className="rounded-2xl surface-card p-6">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#10b981] mb-3.5">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
                  Server-Verified Access
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Room media tokens and AI requests are authenticated and signed strictly on the
                  server without exposing secrets to the browser.
                </p>
              </div>

              <div className="rounded-2xl surface-card p-6">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-3.5">
                  <Lock className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
                  Waiting Room &amp; Lock
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Protect private meetings with hashed passcodes, admit or deny waiting room
                  guests, and lock active rooms mid-session.
                </p>
              </div>

              <div className="rounded-2xl surface-card p-6">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 dark:bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c4b5fd] mb-3.5">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-1.5">
                  Host &amp; Co-Host Governance
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Delegate co-host permissions, manage participant microphone and camera access,
                  toggle screen-sharing rights, or end sessions for everyone.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Common Questions Preview */}
      <section className="border-t border-[#0f2350]/8 dark:border-white/8 py-20">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <h2 className="font-display text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-2">
                Common questions about MeetUp
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                Quick answers about joining online meetings, real-time tools, and AI assistance.
              </p>
            </div>
            <PublicLink
              screen="faq"
              onNavigate={onNavigate}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline whitespace-nowrap shrink-0"
            >
              View all FAQs
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </PublicLink>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {homepageFaqs.map((faq) => (
              <article key={faq.question} className="rounded-2xl surface-card p-6">
                <h3 className="font-display text-base font-semibold text-[#0f2350] dark:text-white mb-2">
                  {faq.question}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {faq.answer}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </PublicPageLayout>
  );
}
