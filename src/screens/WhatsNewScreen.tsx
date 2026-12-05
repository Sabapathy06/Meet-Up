import React, { useEffect, useState } from 'react';
import { Compass, Lightbulb, Sparkles } from 'lucide-react';
import { PublicPageLayout } from '../components/PublicPageLayout';
import { useApp } from '../context/AppContext';
import {
  FeatureRequestsScreen,
  ReleaseNotesScreen,
  RoadmapScreen,
} from './CommunityProductScreens';
import type { AppScreen } from '../types/connectmeet';

export type WhatsNewTab = 'release-notes' | 'roadmap' | 'feature-requests';

interface WhatsNewScreenProps {
  embeddedInWorkspace?: boolean;
  initialTab?: WhatsNewTab;
  onNavigate: (screen: AppScreen) => void;
}

const TABS: Array<{
  id: WhatsNewTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'release-notes', label: 'Release Notes', icon: Sparkles },
  { id: 'roadmap', label: 'Product Roadmap', icon: Compass },
  { id: 'feature-requests', label: 'Feature Requests', icon: Lightbulb },
];

export function WhatsNewScreen({
  embeddedInWorkspace = false,
  initialTab = 'release-notes',
  onNavigate,
}: WhatsNewScreenProps) {
  const { firebaseUser } = useApp();
  const [activeTab, setActiveTab] = useState<WhatsNewTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const body = (
    <div className={embeddedInWorkspace ? 'space-y-6 min-w-0' : 'mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-16 space-y-6 min-w-0'}>
      {/* Clean Header & Unified Sub-Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#0f2350]/10 dark:border-white/10 pb-5">
        <div className="min-w-0">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white">
            What&apos;s New in MeetUp
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Follow product releases, upcoming roadmap milestones, and community feature requests in one place.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="What's New sections"
          className="inline-flex items-center gap-1 rounded-xl bg-slate-100/90 dark:bg-[#0e162a] p-1 border border-[#0f2350]/8 dark:border-white/8 overflow-x-auto max-w-full shrink-0"
        >
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
                  active
                    ? 'bg-white dark:bg-[#1a2540] text-[#0f2350] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0f2350] dark:hover:text-white'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-[#2563eb] dark:text-[#93c5fd]' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Tab Content (embedded mode avoids duplicate PublicPageLayout wrappers) */}
      <div className="min-w-0">
        {activeTab === 'release-notes' && (
          <ReleaseNotesScreen embeddedInWorkspace onNavigate={onNavigate} />
        )}
        {activeTab === 'roadmap' && (
          <RoadmapScreen embeddedInWorkspace onNavigate={onNavigate} />
        )}
        {activeTab === 'feature-requests' && (
          <FeatureRequestsScreen embeddedInWorkspace onNavigate={onNavigate} />
        )}
      </div>
    </div>
  );

  if (embeddedInWorkspace) {
    return body;
  }

  return (
    <PublicPageLayout
      activeScreen="whats-new"
      isAuthenticated={Boolean(firebaseUser)}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      {body}
    </PublicPageLayout>
  );
}
