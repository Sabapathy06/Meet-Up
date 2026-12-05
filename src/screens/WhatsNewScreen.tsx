import React from 'react';
import { ArrowLeft, Eye, EyeOff, Loader2, Sparkles } from 'lucide-react';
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

export function WhatsNewScreen({
  embeddedInWorkspace = false,
  initialTab = 'release-notes',
  onNavigate,
}: WhatsNewScreenProps) {
  const {
    firebaseUser,
    isAdmin,
    isFounder,
    whatsNewEnabled,
    whatsNewUpdating,
    setWhatsNewEnabled,
  } = useApp();

  const canManage = isAdmin || isFounder;
  const isAuthenticated = Boolean(firebaseUser);

  // If navigated directly to roadmap or feature-requests routes, keep those working cleanly
  if (initialTab === 'roadmap') {
    return <RoadmapScreen embeddedInWorkspace={embeddedInWorkspace} onNavigate={onNavigate} />;
  }
  if (initialTab === 'feature-requests') {
    return <FeatureRequestsScreen embeddedInWorkspace={embeddedInWorkspace} onNavigate={onNavigate} />;
  }

  // Regular users only see What's New when the admin has enabled it for an update
  const hiddenForRegularUser = !whatsNewEnabled && !canManage;

  const body = (
    <div
      className={
        embeddedInWorkspace
          ? 'max-w-3xl space-y-6 min-w-0'
          : 'mx-auto max-w-3xl px-4 sm:px-6 pt-10 pb-16 space-y-6 min-w-0'
      }
    >
      {hiddenForRegularUser ? (
        <div className="rounded-2xl surface-card p-8 sm:p-10 text-center space-y-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#2563eb]/15 text-[#2563eb] dark:text-[#93c5fd]">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h1 className="font-display text-xl font-bold text-[#0f2350] dark:text-white">
              No new updates right now
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              This section appears when new MeetUp updates are announced. Check back after the next release.
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'landing')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isAuthenticated ? 'Back to Dashboard' : 'Back to Home'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#0f2350]/10 dark:border-white/10 pb-5">
            <div className="min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0f2350] dark:text-white">
                What&apos;s New
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                Recent MeetUp updates and highlights.
              </p>
            </div>

            {canManage && (
              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    whatsNewEnabled
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-white/8 dark:text-slate-300'
                  }`}
                >
                  {whatsNewEnabled ? (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      Visible to users
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      Hidden from users
                    </>
                  )}
                </span>
                <button
                  type="button"
                  disabled={whatsNewUpdating}
                  onClick={() => void setWhatsNewEnabled(!whatsNewEnabled)}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                    whatsNewEnabled
                      ? 'border border-[#0f2350]/14 dark:border-white/14 bg-white dark:bg-[#131b2e] text-[#0f2350] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1e2942]'
                      : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                  }`}
                >
                  {whatsNewUpdating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {whatsNewEnabled ? 'Hide Section' : 'Show to Users'}
                </button>
              </div>
            )}
          </div>

          <ReleaseNotesScreen
            embeddedInWorkspace
            compactUserView
            onNavigate={onNavigate}
          />
        </>
      )}
    </div>
  );

  if (embeddedInWorkspace) {
    return body;
  }

  return (
    <PublicPageLayout
      activeScreen="whats-new"
      isAuthenticated={isAuthenticated}
      onNavigate={onNavigate}
      showBreadcrumbs
    >
      {body}
    </PublicPageLayout>
  );
}
