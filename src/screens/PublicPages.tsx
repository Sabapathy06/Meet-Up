import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Code2,
  Compass,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  Lightbulb,
  Linkedin,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  MonitorUp,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Upload,
  Users,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { FounderBadge } from '../components/FounderBadge';
import { PublicLink, PublicPageLayout } from '../components/PublicPageLayout';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { MEETUP_FAQS, type FaqItem } from '../seo/publicRoutes';
import type { AppScreen, CreatorProfileData } from '../types/connectmeet';

interface PublicPageProps {
  isAuthenticated: boolean;
  onNavigate: (screen: AppScreen) => void;
}

/* -------------------------------------------------------------------------- */
/*  /features                                                                 */
/* -------------------------------------------------------------------------- */
export function FeaturesPage({ isAuthenticated, onNavigate }: PublicPageProps) {
  const featureGroups = [
    {
      id: 'online-video-meetings',
      icon: Video,
      accent: 'bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa]',
      title: 'Online Video Meetings & Adaptive Layouts',
      summary:
        'Start instant video meetings or join via meeting code directly in your browser without desktop downloads.',
      bullets: [
        'LiveKit SFU and WebRTC media routing for desktop and mobile browsers',
        'Switch between responsive gallery grid and active speaker spotlight layouts',
        'Active-speaker visual indicators and real-time connection quality feedback',
        'Floating pop-up and Picture-in-Picture call view for multitasking across tabs or mobile apps',
      ],
    },
    {
      id: 'audio-video-controls',
      icon: SlidersHorizontal,
      accent: 'bg-cyan-50 dark:bg-cyan-500/15 text-[#0891b2] dark:text-cyan-300',
      title: 'Pre-Join Lobby & Audio/Video Controls',
      summary:
        'Check your appearance, sound, and privacy preferences before stepping into a live meeting room.',
      bullets: [
        'Live camera preview with microphone, camera, and speaker device selection',
        'Configurable auto-mute and auto-camera-off join defaults in account settings',
        'One-click in-call microphone mute, camera toggle, and live captions',
        'Saved user preferences for default layout and presenter mode',
      ],
    },
    {
      id: 'screen-sharing',
      icon: MonitorUp,
      accent: 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
      title: 'Screen Sharing & Presentation Modes',
      summary:
        'Present decks, code, documents, or browser tabs clearly while keeping participants connected.',
      bullets: [
        'Share your entire screen, an application window, or a browser tab with tab audio',
        'Dedicated presenter modes tailored for slide decks and video playback',
        'Automatic stage focus when a participant begins presenting',
        'Host permission toggle to enable or restrict participant screen sharing',
      ],
    },
    {
      id: 'real-time-collaboration',
      icon: MessageSquare,
      accent: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-[#4edea3]',
      title: 'Real-Time Meeting Collaboration Toolkit',
      summary:
        'Keep discussions structured and interactive without switching between separate tools.',
      bullets: [
        'In-meeting text chat synchronized in real time and preserved in meeting history',
        'Shared collaborative notes organized by note, action, decision, and follow-up tags',
        'Live polls with single- or multi-choice voting, anonymous mode, and result breakdowns',
        'Upvoted Q&A queue, collaborative whiteboard, emoji reactions, raised hands, and breakout rooms',
      ],
    },
    {
      id: 'secure-meeting-access',
      icon: ShieldCheck,
      accent: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
      title: 'Secure Meeting Access & Host Governance',
      summary:
        'Control who enters your online meeting rooms and manage live participation smoothly.',
      bullets: [
        'Server-verified Firebase Authentication ID tokens on protected API routes',
        'Optional meeting passcodes stored using salted cryptographic hashing',
        'Waiting room queue allowing hosts and co-hosts to admit or deny guests',
        'Mid-call room lock, co-host delegation, mute/camera requests, participant removal, and end-for-all',
      ],
    },
    {
      id: 'meeting-scheduling',
      icon: Calendar,
      accent: 'bg-violet-50 dark:bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c4b5fd]',
      title: 'Meeting Scheduling, Invites & History',
      summary:
        'Plan upcoming sessions in advance and keep past meeting records organized in one dashboard.',
      bullets: [
        'Schedule meetings with date, start time, duration, timezone, and daily/weekly/monthly recurrence',
        'Shareable invite links, personal meeting codes, and email invitation support',
        'Searchable meeting history with attendance counts, duration, and saved AI summaries',
        'Dedicated recordings library for managing host-initiated meeting recordings',
      ],
    },
    {
      id: 'ai-meeting-assistant',
      icon: Sparkles,
      accent: 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300',
      title: 'AI Meeting Assistant, Summaries & Action Items',
      summary:
        'Capture key takeaways and follow-ups grounded strictly in your meeting context.',
      bullets: [
        'Interactive AI meeting assistant supporting chat and live voice co-pilot roles',
        'Structured AI meeting summaries generated from live captions, meeting chat, and session notes',
        'Automatic extraction of key discussion points, decisions made, and prioritized action items',
        'Optional single- or dual-voice spoken audio recaps for reviewing missed sessions',
      ],
    },
    {
      id: 'virtual-backgrounds',
      icon: Wand2,
      accent: 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300',
      title: 'Virtual Backgrounds & Camera Effects',
      summary:
        'Stay camera-ready from any workspace with real-time browser-side portrait segmentation.',
      bullets: [
        'Three portrait background blur levels: light, standard, and strong',
        'Ten built-in virtual backgrounds including office, studio, library, nature, and gradient scenes',
        'Upload your own custom background images directly from your device',
        'Soft lighting, edge enhancement, background color correction, and selectable quality modes',
      ],
    },
  ];

  return (
    <PublicPageLayout
      activeScreen="features"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      <section className="mx-auto max-w-7xl px-6 pt-12 pb-14 lg:pt-16">
        <div className="max-w-3xl">
          <p className="text-sm font-semibold text-[#0891b2] dark:text-[#b4c5ff] mb-3">
            Platform Capabilities
          </p>
          <h1
            className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#0f2350] dark:text-white leading-[1.1] mb-5"
            style={{ textWrap: 'balance' }}
          >
            MeetUp Video Conferencing &amp; Real-Time Collaboration Features
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed mb-8">
            MeetUp brings browser-based online video meetings, screen sharing, host security
            controls, virtual backgrounds, scheduling, and AI meeting summaries into a single web
            application designed for desktop and mobile teams.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'new-meeting' : 'register')}
              className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors cursor-pointer"
            >
              {isAuthenticated ? 'Start a New Meeting' : 'Get Started with MeetUp'}
              <ArrowRight className="h-4 w-4" />
            </button>
            <PublicLink
              screen="faq"
              onNavigate={onNavigate}
              className="inline-flex items-center gap-2 rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-5 py-3 text-sm font-semibold text-[#0f2350] dark:text-white hover:bg-[#edf2f9] dark:hover:bg-[#1d2740] transition-colors"
            >
              Read Common Questions
            </PublicLink>
          </div>
        </div>
      </section>

      <section className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/50 dark:bg-transparent py-16">
        <div className="mx-auto max-w-7xl px-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {featureGroups.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.id}
                  id={feature.id}
                  className="rounded-2xl surface-card p-7 sm:p-8 flex flex-col"
                >
                  <div
                    className={`inline-flex h-11 w-11 items-center justify-center rounded-xl mb-5 ${feature.accent}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
                    {feature.title}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-5">
                    {feature.summary}
                  </p>
                  <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 mt-auto">
                    {feature.bullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="h-4 w-4 text-emerald-600 dark:text-[#4edea3] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="border-t border-[#0f2350]/8 dark:border-white/8 py-16">
        <div className="mx-auto max-w-5xl px-6 text-center">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0f2350] dark:text-white mb-3">
            Ready to host your next online meeting?
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl mx-auto mb-7">
            Launch a browser-based MeetUp room in seconds, test your microphone and virtual
            background in the pre-join lobby, and invite teammates with a link or meeting code.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'login')}
              className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
            >
              {isAuthenticated ? 'Open Workspace' : 'Start a Meeting'}
              <ArrowRight className="h-4 w-4" />
            </button>
            <PublicLink
              screen="about"
              onNavigate={onNavigate}
              className="rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-5 py-3 text-sm font-semibold text-[#0f2350] dark:text-white hover:bg-[#edf2f9] dark:hover:bg-[#1d2740] transition-colors"
            >
              Learn About MeetUp
            </PublicLink>
          </div>
        </div>
      </section>
    </PublicPageLayout>
  );
}

/* -------------------------------------------------------------------------- */
/*  /about                                                                    */
/* -------------------------------------------------------------------------- */
const FALLBACK_CREATOR: CreatorProfileData = {
  fullName: 'Sabapathy S S',
  designation: 'Founder & Creator of MeetUp',
  photoUrl: null,
  shortBio:
    'Founder and creator behind MeetUp, focused on building fast, accessible browser-based video conferencing and real-time collaboration tools.',
  technicalInterests: [
    'Real-Time Video & WebRTC',
    'AI-Assisted Collaboration',
    'Full-Stack Web Engineering',
    'Responsive Interface Design',
  ],
  visionText:
    'Building an approachable, browser-first meeting platform where video calls, live collaboration, and structured follow-through work together without unnecessary complexity.',
  creatorMessage:
    'MeetUp was created with the vision of making online meetings more accessible, collaborative and intelligent. My goal is to build a platform where people can connect, communicate and work together seamlessly.',
  portfolioUrl: 'https://sabapathy-s-s-portfolio-ia9mzggnr.vercel.app',
  linkedinUrl: 'https://www.linkedin.com/in/sabapathy-s-s-130516315/',
  updatedAt: '',
};

export function AboutPage({ isAuthenticated, onNavigate }: PublicPageProps) {
  const { isAdmin, pushToast } = useApp();
  const [creator, setCreator] = useState<CreatorProfileData>(FALLBACK_CREATOR);
  const [editingCreator, setEditingCreator] = useState(false);
  const [draft, setDraft] = useState({
    fullName: FALLBACK_CREATOR.fullName,
    designation: FALLBACK_CREATOR.designation,
    shortBio: FALLBACK_CREATOR.shortBio,
    technicalInterests: FALLBACK_CREATOR.technicalInterests.join(', '),
    visionText: FALLBACK_CREATOR.visionText,
    creatorMessage: FALLBACK_CREATOR.creatorMessage,
    portfolioUrl: FALLBACK_CREATOR.portfolioUrl,
    linkedinUrl: FALLBACK_CREATOR.linkedinUrl,
    photoUrl: FALLBACK_CREATOR.photoUrl || '',
  });
  const [savingCreator, setSavingCreator] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getCreatorProfile()
      .then((res) => {
        if (active && res.creator) {
          setCreator(res.creator);
        }
      })
      .catch(() => {
        // Keep verified default profile if request fails
      });
    return () => {
      active = false;
    };
  }, []);

  const openCreatorEditor = () => {
    setDraft({
      fullName: creator.fullName,
      designation: creator.designation,
      shortBio: creator.shortBio,
      technicalInterests: creator.technicalInterests.join(', '),
      visionText: creator.visionText,
      creatorMessage: creator.creatorMessage,
      portfolioUrl: creator.portfolioUrl,
      linkedinUrl: creator.linkedinUrl,
      photoUrl: creator.photoUrl || '',
    });
    setEditingCreator(true);
  };

  const handleCreatorPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const res = await api.uploadCreatorPhoto(file);
      setCreator(res.creator);
      setDraft((prev) => ({ ...prev, photoUrl: res.photoUrl }));
      pushToast('Creator photo updated', 'success');
    } catch (err: unknown) {
      pushToast('Upload failed', 'error', err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSaveCreator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCreator) return;
    setSavingCreator(true);
    try {
      const res = await api.updateCreatorProfile({
        fullName: draft.fullName.trim(),
        designation: draft.designation.trim(),
        shortBio: draft.shortBio.trim(),
        technicalInterests: draft.technicalInterests
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        visionText: draft.visionText.trim(),
        creatorMessage: draft.creatorMessage.trim(),
        portfolioUrl: draft.portfolioUrl.trim(),
        linkedinUrl: draft.linkedinUrl.trim(),
        photoUrl: draft.photoUrl.trim() || null,
      });
      setCreator(res.creator);
      setEditingCreator(false);
      pushToast('Creator profile saved', 'success');
    } catch (err: unknown) {
      pushToast('Save failed', 'error', err instanceof Error ? err.message : 'Unable to save creator profile.');
    } finally {
      setSavingCreator(false);
    }
  };

  const capabilities = [
    {
      icon: Video,
      title: 'HD Video Meetings',
      description:
        'Host browser-based video meetings powered by WebRTC and LiveKit SFU with adaptive gallery and active speaker spotlight views.',
    },
    {
      icon: MonitorUp,
      title: 'Screen Sharing',
      description:
        'Present screens, application windows, or browser tabs with tab audio and dedicated presentation focus modes.',
    },
    {
      icon: Calendar,
      title: 'Meeting Scheduling',
      description:
        'Schedule upcoming and recurring meetings with timezone support, direct invite links, email notifications, and reminders.',
    },
    {
      icon: Users,
      title: 'Real-Time Collaboration',
      description:
        'Collaborate live inside the room with chat, categorized shared notes, live polls, upvoted Q&A, whiteboard, reactions, and breakout rooms.',
    },
    {
      icon: Sparkles,
      title: 'AI-Powered Meeting Assistance',
      description:
        'Use the interactive AI assistant and post-meeting summary generator to capture executive summaries, decisions, and action items.',
    },
    {
      icon: Wand2,
      title: 'Virtual Backgrounds & Camera Effects',
      description:
        'Apply browser-side portrait background blur, built-in virtual scenes, or custom uploaded backgrounds where supported.',
    },
  ];

  const techHighlights = [
    {
      icon: Code2,
      title: 'Browser-First Real-Time Media',
      description:
        'Designed to work directly in modern desktop and mobile browsers without requiring native installers, paired with pre-join audio/video checks and Picture-in-Picture multitasking.',
    },
    {
      icon: Lock,
      title: 'Server-Verified Security Architecture',
      description:
        'Protected APIs verify signed Firebase Authentication tokens on the server, while hosts safeguard meetings with salted-hash passcodes, waiting rooms, room locks, and media permissions.',
    },
    {
      icon: Mic,
      title: 'Grounded Meeting Intelligence',
      description:
        'AI summaries, action items, and optional spoken audio recaps are generated on demand strictly from your actual session captions, notes, and chat context.',
    },
  ];

  const initials = creator.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <PublicPageLayout
      activeScreen="about"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      {/* 1. Hero — What is MeetUp? */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-14 lg:pt-16">
        <p className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-[#2563eb] dark:text-[#93c5fd] mb-3">
          About MeetUp
        </p>
        <h1
          className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#0f2350] dark:text-white leading-[1.1] mb-6 max-w-4xl"
          style={{ textWrap: 'balance' }}
        >
          Accessible, collaborative, and intelligent online meetings in your browser.
        </h1>
        <div className="max-w-3xl space-y-4 text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            <strong className="text-[#0f2350] dark:text-white">MeetUp</strong> is an AI-powered
            video conferencing and real-time collaboration platform built for modern browser-based
            communication. Whether you are leading a quick team check-in, sharing slides across
            time zones, or organizing a structured workshop, MeetUp brings live video, room
            collaboration, scheduling, and AI-assisted follow-through into one unified workspace.
          </p>
        </div>

        {/* Vision & Mission */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-10">
          <article className="rounded-2xl surface-card p-6 sm:p-7">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#93c5fd] mb-4">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2">
              Our Vision
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              To make high-quality online meetings effortless to join, deeply collaborative during
              the conversation, and genuinely useful afterward — without bloated downloads or
              fragmented toolchains.
            </p>
          </article>

          <article className="rounded-2xl surface-card p-6 sm:p-7">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 mb-4">
              <Target className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2">
              Our Mission
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Deliver reliable browser-first video conferencing, practical host security controls,
              and grounded AI meeting assistance that helps teams turn every discussion into clear
              decisions and actionable next steps.
            </p>
          </article>
        </div>
      </section>

      {/* 2. Key Platform Capabilities */}
      <section className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/50 dark:bg-transparent py-14 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl mb-8">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0891b2] dark:text-[#93c5fd] mb-2">
              Key Platform Capabilities
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0f2350] dark:text-white">
              What MeetUp Delivers Today
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {capabilities.map((cap) => {
              const Icon = cap.icon;
              return (
                <article key={cap.title} className="rounded-2xl surface-card p-6">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-4">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0f2350] dark:text-white mb-2">
                    {cap.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {cap.description}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Why MeetUp Was Created + Technology & Innovation */}
      <section className="border-t border-[#0f2350]/8 dark:border-white/8 py-14 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-10">
          <div className="rounded-2xl surface-card p-6 sm:p-8">
            <h2 className="font-display text-2xl font-bold text-[#0f2350] dark:text-white mb-3">
              Why MeetUp Was Created
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-4xl">
              Too many online meetings force people to jump between a video app, a separate chat
              channel, a note-taking document, and manual follow-up emails. MeetUp was created to
              bring the complete meeting lifecycle — from pre-join audio/video setup and secure
              live collaboration to post-meeting summaries and organized history — into one clean,
              responsive web application that works smoothly on both desktop and mobile browsers.
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0891b2] dark:text-[#93c5fd] mb-2">
              Technology &amp; Innovation
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0f2350] dark:text-white mb-6">
              Engineered for Clarity, Speed &amp; Control
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {techHighlights.map((item) => {
                const Icon = item.icon;
                return (
                  <article key={item.title} className="rounded-2xl surface-card p-6">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-white/8 text-[#2563eb] dark:text-[#93c5fd] mb-4">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="font-display text-base font-bold text-[#0f2350] dark:text-white mb-2">
                      {item.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.description}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Meet the Creator Section (Verified Profile Only — Configurable by Admin) */}
      <section
        id="meet-the-creator"
        className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/50 dark:bg-transparent py-14 sm:py-16"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#2563eb] dark:text-[#93c5fd] mb-2">
                Meet the Creator
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0f2350] dark:text-white">
                Built with Care for Seamless Communication
              </h2>
            </div>

            {isAdmin && (
              <button
                type="button"
                onClick={openCreatorEditor}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-3.5 py-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Creator Profile
              </button>
            )}
          </div>

          <div className="rounded-3xl surface-card p-6 sm:p-9 lg:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Portrait & Links Column */}
              <div className="lg:col-span-4 flex flex-col items-center lg:items-start text-center lg:text-left">
                <div className="relative h-28 w-28 sm:h-32 sm:w-32 rounded-3xl overflow-hidden border border-[#0f2350]/12 dark:border-white/15 bg-gradient-to-br from-[#2563eb] via-[#1d4ed8] to-[#0891b2] flex items-center justify-center shadow-lg shadow-blue-900/15 mb-5">
                  {creator.photoUrl ? (
                    <img
                      src={creator.photoUrl}
                      alt={creator.fullName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-3xl font-extrabold text-white tracking-tight">
                      {initials || 'SS'}
                    </span>
                  )}
                </div>

                <h3 className="font-display text-2xl font-bold text-[#0f2350] dark:text-white">
                  {creator.fullName}
                </h3>
                <div className="mt-2 flex flex-wrap items-center justify-center lg:justify-start gap-2">
                  <FounderBadge variant="profile" size="sm" label="Founder & Creator" />
                </div>
                <p className="text-sm font-medium text-[#2563eb] dark:text-[#93c5fd] mt-1.5">
                  {creator.designation}
                </p>

                <div className="flex flex-wrap justify-center lg:justify-start gap-2.5 mt-5 w-full">
                  <a
                    href={creator.portfolioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors"
                  >
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    Portfolio
                    <ExternalLink className="h-3 w-3 opacity-80" aria-hidden="true" />
                  </a>
                  <a
                    href={creator.linkedinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full border border-[#0f2350]/15 dark:border-white/15 bg-white dark:bg-[#0d1527] px-4 py-2.5 text-xs font-semibold text-[#0f2350] dark:text-slate-100 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors"
                  >
                    <Linkedin className="h-3.5 w-3.5 text-[#0a66c2] dark:text-[#60a5fa]" aria-hidden="true" />
                    LinkedIn
                    <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
                  </a>
                </div>
              </div>

              {/* Bio, Message & Technical Interests Column */}
              <div className="lg:col-span-8 space-y-6">
                <blockquote className="rounded-2xl border-l-4 border-[#2563eb] bg-blue-50/60 dark:bg-[#2563eb]/12 px-5 py-4 text-sm sm:text-base text-[#0f2350] dark:text-slate-100 leading-relaxed italic">
                  “{creator.creatorMessage}”
                </blockquote>

                {creator.shortBio && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                      About the Creator
                    </h4>
                    <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                      {creator.shortBio}
                    </p>
                  </div>
                )}

                {creator.visionText && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                      Product Vision
                    </h4>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {creator.visionText}
                    </p>
                  </div>
                )}

                {creator.technicalInterests.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Focus &amp; Technical Interests
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {creator.technicalInterests.map((interest) => (
                        <span
                          key={interest}
                          className="rounded-lg border border-[#0f2350]/10 dark:border-white/12 bg-slate-50 dark:bg-[#0d1527] px-3 py-1.5 text-xs font-medium text-[#0f2350] dark:text-slate-200"
                        >
                          {interest}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Admin-only Inline Profile Editor */}
            {isAdmin && editingCreator && (
              <form
                onSubmit={handleSaveCreator}
                className="mt-8 pt-6 border-t border-[#0f2350]/10 dark:border-white/10 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-base font-bold text-[#0f2350] dark:text-white">
                    Configure Creator Profile (Admin Only)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setEditingCreator(false)}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleCreatorPhotoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#0f2350]/15 dark:border-white/15 bg-white dark:bg-[#0d1527] px-3.5 py-2 text-xs font-semibold text-[#0f2350] dark:text-slate-200 cursor-pointer"
                  >
                    {uploadingPhoto ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Upload Creator Photo
                  </button>
                  <input
                    type="url"
                    value={draft.photoUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, photoUrl: e.target.value }))}
                    placeholder="Or paste HTTPS photo URL (optional)"
                    className="flex-1 min-w-[220px] rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={draft.fullName}
                      onChange={(e) => setDraft((d) => ({ ...d, fullName: e.target.value }))}
                      className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                      Role / Designation
                    </label>
                    <input
                      type="text"
                      required
                      value={draft.designation}
                      onChange={(e) => setDraft((d) => ({ ...d, designation: e.target.value }))}
                      className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-sm text-[#0f2350] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                      Portfolio URL (HTTPS)
                    </label>
                    <input
                      type="url"
                      required
                      value={draft.portfolioUrl}
                      onChange={(e) => setDraft((d) => ({ ...d, portfolioUrl: e.target.value }))}
                      className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                      LinkedIn URL (HTTPS)
                    </label>
                    <input
                      type="url"
                      required
                      value={draft.linkedinUrl}
                      onChange={(e) => setDraft((d) => ({ ...d, linkedinUrl: e.target.value }))}
                      className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                    Short Introduction / Bio
                  </label>
                  <textarea
                    rows={2}
                    value={draft.shortBio}
                    onChange={(e) => setDraft((d) => ({ ...d, shortBio: e.target.value }))}
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                    Technical Interests (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={draft.technicalInterests}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, technicalInterests: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                    Product Vision / Motivation
                  </label>
                  <textarea
                    rows={2}
                    value={draft.visionText}
                    onChange={(e) => setDraft((d) => ({ ...d, visionText: e.target.value }))}
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1">
                    Creator Message
                  </label>
                  <textarea
                    rows={2}
                    value={draft.creatorMessage}
                    onChange={(e) => setDraft((d) => ({ ...d, creatorMessage: e.target.value }))}
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3 py-2 text-xs text-[#0f2350] dark:text-white"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCreator(false)}
                    className="rounded-xl border border-[#0f2350]/12 dark:border-white/12 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingCreator}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 cursor-pointer"
                  >
                    {savingCreator && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Save Profile
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* 5. Community, Feedback & Support Links */}
      <section className="border-t border-[#0f2350]/8 dark:border-white/8 py-14 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="rounded-2xl surface-card p-7 sm:p-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="font-display text-2xl font-bold text-[#0f2350] dark:text-white mb-2">
                Explore, vote, and share your thoughts
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Follow our public roadmap, suggest features, read recent release notes, or submit
                feedback directly through the MeetUp Feedback Center.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <PublicLink
                screen="feedback"
                onNavigate={onNavigate}
                className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] transition-colors"
              >
                <MessageSquarePlus className="h-4 w-4" />
                Feedback Center
              </PublicLink>
              <PublicLink
                screen="roadmap"
                onNavigate={onNavigate}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-4 py-2.5 text-sm font-semibold text-[#0f2350] dark:text-white hover:bg-[#edf2f9] dark:hover:bg-[#1d2740] transition-colors"
              >
                Product Roadmap
              </PublicLink>
              <PublicLink
                screen="feature-requests"
                onNavigate={onNavigate}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-4 py-2.5 text-sm font-semibold text-[#0f2350] dark:text-white hover:bg-[#edf2f9] dark:hover:bg-[#1d2740] transition-colors"
              >
                <Lightbulb className="h-4 w-4" />
                Feature Voting
              </PublicLink>
              <PublicLink
                screen="contact"
                onNavigate={onNavigate}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-4 py-2.5 text-sm font-semibold text-[#0f2350] dark:text-white hover:bg-[#edf2f9] dark:hover:bg-[#1d2740] transition-colors"
              >
                Contact Support
              </PublicLink>
            </div>
          </div>
        </div>
      </section>
    </PublicPageLayout>
  );
}

/* -------------------------------------------------------------------------- */
/*  /faq                                                                      */
/* -------------------------------------------------------------------------- */
export function FaqPage({ isAuthenticated, onNavigate }: PublicPageProps) {
  const categories: Array<'All' | FaqItem['category']> = [
    'All',
    'Meetings',
    'Collaboration',
    'AI Assistant',
    'Security',
    'Compatibility',
  ];
  const [selectedCategory, setSelectedCategory] = useState<'All' | FaqItem['category']>('All');

  const visibleFaqs =
    selectedCategory === 'All'
      ? MEETUP_FAQS
      : MEETUP_FAQS.filter((item) => item.category === selectedCategory);

  return (
    <PublicPageLayout
      activeScreen="faq"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      <section className="mx-auto max-w-4xl px-6 pt-12 pb-10 lg:pt-16">
        <p className="text-sm font-semibold text-[#0891b2] dark:text-[#b4c5ff] mb-3">
          Help &amp; Documentation
        </p>
        <h1
          className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#0f2350] dark:text-white leading-[1.1] mb-5"
          style={{ textWrap: 'balance' }}
        >
          Frequently Asked Questions About MeetUp
        </h1>
        <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed mb-8">
          Straightforward answers about hosting MeetUp online meetings, browser compatibility,
          screen sharing, virtual backgrounds, security controls, and AI meeting summaries.
        </p>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter FAQ by category">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2563eb] text-white'
                    : 'border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] text-slate-700 dark:text-slate-300 hover:bg-[#edf2f9] dark:hover:bg-[#1d2740]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-6 pb-16">
        <div className="space-y-4">
          {visibleFaqs.map((faq, idx) => (
            <details
              key={faq.question}
              open={idx < 3}
              className="group rounded-2xl surface-card p-6 open:ring-1 open:ring-[#2563eb]/25"
            >
              <summary className="flex items-start justify-between gap-4 cursor-pointer list-none">
                <div>
                  <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-[#0891b2] dark:text-[#93c5fd] mb-1">
                    {faq.category}
                  </span>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#0f2350] dark:text-white">
                    {faq.question}
                  </h2>
                </div>
                <ChevronDown
                  className="h-5 w-5 text-slate-400 shrink-0 mt-1 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <p className="mt-3.5 pt-3.5 border-t border-[#0f2350]/8 dark:border-white/8 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {faq.answer}
              </p>
            </details>
          ))}
        </div>

        <div className="mt-10 rounded-2xl surface-card p-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div className="flex items-start gap-3.5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] shrink-0">
              <HelpCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0f2350] dark:text-white">
                Still have a question?
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                Send a message through our Contact page or browse the full Features overview.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <PublicLink
              screen="contact"
              onNavigate={onNavigate}
              className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] transition-colors"
            >
              Contact Support
            </PublicLink>
            <PublicLink
              screen="features"
              onNavigate={onNavigate}
              className="rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-5 py-2.5 text-sm font-semibold text-[#0f2350] dark:text-white hover:bg-[#edf2f9] dark:hover:bg-[#1d2740] transition-colors"
            >
              View Features
            </PublicLink>
          </div>
        </div>
      </section>
    </PublicPageLayout>
  );
}

/* -------------------------------------------------------------------------- */
/*  /contact                                                                  */
/* -------------------------------------------------------------------------- */
export function ContactPage({ isAuthenticated, onNavigate }: PublicPageProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('General Question');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !email.trim() || message.trim().length < 10) {
      setError('Please enter your name, a valid email address, and a message of at least 10 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          topic,
          message: message.trim(),
        }),
      });
      const data = (await res.json()) as { referenceId?: string; error?: string };
      if (!res.ok) {
        setError(data.error || 'Unable to submit your message right now. Please try again.');
        return;
      }
      setSubmittedRef(data.referenceId || 'RECEIVED');
      setName('');
      setEmail('');
      setMessage('');
    } catch {
      setError('Network error while sending your message. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicPageLayout
      activeScreen="contact"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      <section className="mx-auto max-w-5xl px-6 pt-12 pb-16 lg:pt-16">
        <div className="max-w-2xl mb-10">
          <p className="text-sm font-semibold text-[#0891b2] dark:text-[#b4c5ff] mb-3">
            Contact MeetUp
          </p>
          <h1
            className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#0f2350] dark:text-white leading-[1.1] mb-4"
            style={{ textWrap: 'balance' }}
          >
            Support, Product Feedback &amp; Platform Inquiries
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            Have a question about MeetUp video conferencing, reporting a technical issue, or
            sharing feedback on online meeting features? Send a note using the form below.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 rounded-2xl surface-card p-7 sm:p-8">
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-5">
              Send a Message
            </h2>

            {submittedRef ? (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/80 dark:bg-emerald-950/40 p-6">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-semibold text-emerald-950 dark:text-emerald-100">
                      Inquiry received
                    </h3>
                    <p className="text-sm text-emerald-900/80 dark:text-emerald-200/85 mt-1 leading-relaxed">
                      Thank you for contacting MeetUp. Your message has been recorded under
                      reference <span className="font-mono font-semibold">{submittedRef}</span>.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSubmittedRef(null)}
                      className="mt-4 text-xs font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline cursor-pointer"
                    >
                      Send another message
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5"
                    >
                      Your Name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="contact-email"
                      className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      required
                      maxLength={120}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="contact-topic"
                    className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5"
                  >
                    Topic
                  </label>
                  <select
                    id="contact-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25"
                  >
                    <option value="General Question">General Question</option>
                    <option value="Technical Support">Technical Support</option>
                    <option value="Feature Feedback">Feature Feedback</option>
                    <option value="Privacy & Security">Privacy &amp; Security</option>
                    <option value="Accessibility">Accessibility</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="contact-message"
                    className="block text-xs font-semibold text-[#0f2350] dark:text-slate-200 mb-1.5"
                  >
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    required
                    rows={5}
                    maxLength={2000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share details about your question, browser or device, or feedback..."
                    className="w-full rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#0d1527] px-3.5 py-2.5 text-sm text-[#0f2350] dark:text-white focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25"
                  />
                </div>

                {error && (
                  <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {submitting ? 'Sending...' : 'Submit Inquiry'}
                </button>
              </form>
            )}
          </div>

          <aside className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl surface-card p-6 border border-[#2563eb]/20">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-3.5">
                <MessageSquarePlus className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="font-display text-lg font-bold text-[#0f2350] dark:text-white mb-2">
                Submit Tracked Product Feedback
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
                Reporting a bug with a screenshot or suggesting a feature? Use the dedicated MeetUp
                Feedback Center to receive a Reference ID and follow status updates.
              </p>
              <div className="flex flex-wrap gap-2">
                <PublicLink
                  screen="feedback"
                  onNavigate={onNavigate}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors"
                >
                  Open Feedback Center
                  <ArrowRight className="h-3.5 w-3.5" />
                </PublicLink>
                <PublicLink
                  screen="feature-requests"
                  onNavigate={onNavigate}
                  className="rounded-full border border-[#0f2350]/14 dark:border-white/15 bg-white dark:bg-[#131b2e] px-3.5 py-2 text-xs font-semibold text-[#0f2350] dark:text-white hover:bg-[#edf2f9] dark:hover:bg-[#1d2740] transition-colors"
                >
                  Feature Voting
                </PublicLink>
              </div>
            </div>

            <div className="rounded-2xl surface-card p-6">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#60a5fa] mb-3.5">
                <Mail className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="font-display text-lg font-bold text-[#0f2350] dark:text-white mb-2">
                Helpful Resources Before Writing
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
                For quick answers about joining meetings, camera permissions, screen sharing,
                waiting rooms, or AI meeting summaries, explore our public guides:
              </p>
              <ul className="space-y-2.5 text-sm font-medium">
                <li>
                  <PublicLink
                    screen="faq"
                    onNavigate={onNavigate}
                    className="text-[#2563eb] dark:text-[#93c5fd] hover:underline"
                  >
                    Frequently Asked Questions →
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="roadmap"
                    onNavigate={onNavigate}
                    className="text-[#2563eb] dark:text-[#93c5fd] hover:underline"
                  >
                    Product Roadmap &amp; Upcoming Releases →
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="features"
                    onNavigate={onNavigate}
                    className="text-[#2563eb] dark:text-[#93c5fd] hover:underline"
                  >
                    MeetUp Features Overview →
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="privacy"
                    onNavigate={onNavigate}
                    className="text-[#2563eb] dark:text-[#93c5fd] hover:underline"
                  >
                    Privacy Policy &amp; Data Handling →
                  </PublicLink>
                </li>
              </ul>
            </div>

            <div className="rounded-2xl surface-card p-6">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 mb-3.5">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="font-display text-lg font-bold text-[#0f2350] dark:text-white mb-2">
                Reporting a Technical Issue
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                When reporting an audio, video, or screen-sharing issue, please include your
                browser name, operating system (desktop or mobile), and the steps that triggered
                the behavior so we can investigate accurately.
              </p>
            </div>
          </aside>
        </div>
      </section>
    </PublicPageLayout>
  );
}

/* -------------------------------------------------------------------------- */
/*  /privacy                                                                  */
/* -------------------------------------------------------------------------- */
export function PrivacyPage({ isAuthenticated, onNavigate }: PublicPageProps) {
  return (
    <PublicPageLayout
      activeScreen="privacy"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      <article className="mx-auto max-w-4xl px-6 pt-12 pb-16 lg:pt-16">
        <p className="text-sm font-semibold text-[#0891b2] dark:text-[#b4c5ff] mb-3">Legal</p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-3">
          MeetUp Privacy Policy
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-8">
          Last updated: November 30, 2026
        </p>

        <div className="space-y-8 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              1. Overview
            </h2>
            <p>
              This Privacy Policy explains how MeetUp collects, processes, and protects information
              when you visit our public website or sign in to host and join online video meetings.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              2. Account &amp; Profile Information
            </h2>
            <p>
              When you create an account or sign in using Firebase Authentication, MeetUp stores
              your basic profile details (such as display name, email address, optional username,
              bio, avatar selection, and saved audio, video, notification, and theme preferences) to
              operate your meeting workspace.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              3. Online Meetings, Media Streams &amp; Camera Effects
            </h2>
            <p>
              Live audio, video, and screen-sharing streams are transmitted for real-time call
              participation using WebRTC and LiveKit media routing. Portrait background blur,
              virtual backgrounds, and lighting adjustments run locally inside your browser using
              on-device computer vision processing before video frames are shared to the room.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              4. Meeting Records, Chat &amp; AI Assistance
            </h2>
            <p>
              Meeting titles, schedules, attendance history, in-meeting chat messages, and
              host-initiated recordings are stored to power your Workspace Dashboard, History, and
              Recordings views. When you explicitly request an AI meeting summary, AI assistant
              reply, or spoken audio recap, only the relevant prompt or meeting context (such as
              captions, chat messages, or notes) is sent to the server-side AI service to generate
              your response.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              5. Security Controls &amp; Access Restrictions
            </h2>
            <p>
              Protected API endpoints validate signed Firebase ID tokens on the server. Optional
              meeting passcodes are stored using salted cryptographic hashing rather than plain
              text. Hosts can further restrict room access with waiting rooms, room locks, and
              participant audio or camera controls.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              6. Your Controls &amp; Contact
            </h2>
            <p>
              You can update your profile information, change privacy defaults (such as auto-mute or
              waiting room by default), or delete recordings you own directly in your MeetUp
              workspace settings. For privacy questions, please reach out via our{' '}
              <PublicLink
                screen="contact"
                onNavigate={onNavigate}
                className="text-[#2563eb] dark:text-[#93c5fd] font-medium hover:underline"
              >
                Contact page
              </PublicLink>
              .
            </p>
          </section>
        </div>
      </article>
    </PublicPageLayout>
  );
}

/* -------------------------------------------------------------------------- */
/*  /terms                                                                    */
/* -------------------------------------------------------------------------- */
export function TermsPage({ isAuthenticated, onNavigate }: PublicPageProps) {
  return (
    <PublicPageLayout
      activeScreen="terms"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      <article className="mx-auto max-w-4xl px-6 pt-12 pb-16 lg:pt-16">
        <p className="text-sm font-semibold text-[#0891b2] dark:text-[#b4c5ff] mb-3">Legal</p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0f2350] dark:text-white mb-3">
          MeetUp Terms of Service
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-8">
          Last updated: November 30, 2026
        </p>

        <div className="space-y-8 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              1. Acceptance of Terms
            </h2>
            <p>
              By accessing or using the MeetUp video conferencing and real-time collaboration
              platform, you agree to follow these Terms of Service and applicable laws when hosting
              or joining online meetings.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              2. Accounts &amp; Meeting Access
            </h2>
            <p>
              You are responsible for safeguarding your login credentials, meeting links, and
              optional passcodes. Hosts are responsible for managing waiting room admissions, room
              locks, and participant permissions within meetings they create.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              3. Acceptable Use
            </h2>
            <p>
              You agree not to use MeetUp to transmit unlawful, harmful, abusive, or infringing
              content, attempt unauthorized access to private meeting rooms or server APIs, or
              disrupt service availability for other participants.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              4. Recording &amp; Transcription Consent
            </h2>
            <p>
              Before recording a meeting, enabling live captions for summaries, or sharing session
              recaps, hosts and participants must comply with applicable recording-consent laws and
              inform attendees in the meeting.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              5. AI Meeting Assistant &amp; Summaries
            </h2>
            <p>
              AI-generated meeting summaries, action items, spoken recaps, and assistant responses are
              provided as productivity aids based on your supplied session context. Participants
              should review AI outputs for accuracy before relying on them for formal or legal
              decisions.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-[#0f2350] dark:text-white mb-2.5">
              6. Questions
            </h2>
            <p>
              For questions about these Terms of Service or our{' '}
              <PublicLink
                screen="privacy"
                onNavigate={onNavigate}
                className="text-[#2563eb] dark:text-[#93c5fd] font-medium hover:underline"
              >
                Privacy Policy
              </PublicLink>
              , please contact us via the{' '}
              <PublicLink
                screen="contact"
                onNavigate={onNavigate}
                className="text-[#2563eb] dark:text-[#93c5fd] font-medium hover:underline"
              >
                Contact page
              </PublicLink>
              .
            </p>
          </section>
        </div>
      </article>
    </PublicPageLayout>
  );
}
