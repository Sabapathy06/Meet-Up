import React, { useState } from 'react';
import { ChevronRight, Menu, Moon, Sun, X } from 'lucide-react';
import { ConnectMeetLogo } from './BrandLogo';
import { useApp } from '../context/AppContext';
import { PUBLIC_ROUTES, type PublicPageScreen } from '../seo/publicRoutes';
import type { AppScreen } from '../types/connectmeet';

interface PublicPageLayoutProps {
  activeScreen: PublicPageScreen;
  isAuthenticated: boolean;
  onNavigate: (screen: AppScreen) => void;
  showBreadcrumbs?: boolean;
  children: React.ReactNode;
}

const PRIMARY_NAV_ITEMS: Array<{ screen: PublicPageScreen; label: string }> = [
  { screen: 'features', label: 'Features' },
  { screen: 'about', label: 'About' },
  { screen: 'faq', label: 'FAQ' },
  { screen: 'contact', label: 'Contact' },
];

export function PublicLink({
  screen,
  onNavigate,
  className,
  children,
  ariaCurrent,
  onAfterClick,
}: {
  screen: PublicPageScreen;
  onNavigate: (screen: AppScreen) => void;
  className?: string;
  children: React.ReactNode;
  ariaCurrent?: 'page';
  onAfterClick?: () => void;
}) {
  const href = PUBLIC_ROUTES[screen].path;

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(screen);
    onAfterClick?.();
  };

  return (
    <a href={href} onClick={handleClick} className={className} aria-current={ariaCurrent}>
      {children}
    </a>
  );
}

export function PublicPageLayout({
  activeScreen,
  isAuthenticated,
  onNavigate,
  showBreadcrumbs = false,
  children,
}: PublicPageLayoutProps) {
  const { theme, toggleTheme } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentRoute = PUBLIC_ROUTES[activeScreen];

  return (
    <div className="min-h-screen meetup-canvas text-[#0f2350] dark:text-[#dae2fd] flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#2563eb] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-[#0f2350]/8 dark:border-white/8 bg-white/85 dark:bg-[#0b1326]/88 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-6 py-3.5">
          <PublicLink
            screen="landing"
            onNavigate={onNavigate}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] rounded-lg"
            ariaCurrent={activeScreen === 'landing' ? 'page' : undefined}
          >
            <ConnectMeetLogo />
          </PublicLink>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = activeScreen === item.screen;
              return (
                <PublicLink
                  key={item.screen}
                  screen={item.screen}
                  onNavigate={onNavigate}
                  ariaCurrent={isActive ? 'page' : undefined}
                  className={`transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-[#2563eb] dark:text-[#93c5fd] font-semibold'
                      : 'hover:text-[#0f2350] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </PublicLink>
              );
            })}
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'login')}
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuthenticated ? 'Dashboard' : 'Sign in'}
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'login')}
              className="rounded-full bg-[#2563eb] px-4 sm:px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563eb]"
            >
              {isAuthenticated ? 'Open Workspace' : 'Start Meeting'}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-public-nav"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex md:hidden h-10 w-10 items-center justify-center rounded-xl border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] text-[#0f2350] dark:text-slate-200 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="mobile-public-nav"
            aria-label="Mobile navigation"
            className="md:hidden border-t border-[#0f2350]/8 dark:border-white/8 bg-white/95 dark:bg-[#0b1326]/98 px-6 py-4"
          >
            <div className="flex flex-col gap-3 text-sm font-medium">
              <PublicLink
                screen="landing"
                onNavigate={onNavigate}
                onAfterClick={() => setMobileMenuOpen(false)}
                ariaCurrent={activeScreen === 'landing' ? 'page' : undefined}
                className={`py-1.5 ${
                  activeScreen === 'landing'
                    ? 'text-[#2563eb] dark:text-[#93c5fd] font-semibold'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                Home
              </PublicLink>
              {PRIMARY_NAV_ITEMS.map((item) => {
                const isActive = activeScreen === item.screen;
                return (
                  <PublicLink
                    key={item.screen}
                    screen={item.screen}
                    onNavigate={onNavigate}
                    onAfterClick={() => setMobileMenuOpen(false)}
                    ariaCurrent={isActive ? 'page' : undefined}
                    className={`py-1.5 ${
                      isActive
                        ? 'text-[#2563eb] dark:text-[#93c5fd] font-semibold'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </PublicLink>
                );
              })}
              <div className="pt-2 mt-1 border-t border-[#0f2350]/8 dark:border-white/8 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate(isAuthenticated ? 'dashboard' : 'login');
                  }}
                  className="text-left text-[#2563eb] dark:text-[#93c5fd] font-semibold py-1 cursor-pointer"
                >
                  {isAuthenticated ? 'Go to Dashboard' : 'Sign in to MeetUp'}
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/12 dark:border-white/12 px-3 py-1 text-xs font-medium text-[#0f2350] dark:text-slate-200 cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun className="h-3.5 w-3.5 text-amber-400" />
                      Light
                    </>
                  ) : (
                    <>
                      <Moon className="h-3.5 w-3.5 text-[#0f2350]" />
                      Dark
                    </>
                  )}
                </button>
              </div>
            </div>
          </nav>
        )}
      </header>

      {showBreadcrumbs && activeScreen !== 'landing' && (
        <div className="border-b border-[#0f2350]/6 dark:border-white/6 bg-white/50 dark:bg-[#0d162b]/60">
          <nav
            aria-label="Breadcrumb"
            className="mx-auto max-w-7xl px-6 py-2.5 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400"
          >
            <PublicLink
              screen="landing"
              onNavigate={onNavigate}
              className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
            >
              Home
            </PublicLink>
            <ChevronRight className="h-3.5 w-3.5 opacity-60 shrink-0" aria-hidden="true" />
            <span className="font-medium text-[#0f2350] dark:text-slate-200" aria-current="page">
              {currentRoute.breadcrumbName}
            </span>
          </nav>
        </div>
      )}

      <main id="main-content" className="flex-1">
        {children}
      </main>

      <footer className="border-t border-[#0f2350]/8 dark:border-white/8 bg-white/75 dark:bg-[#091020] py-12">
        <div className="mx-auto max-w-7xl px-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-10 border-b border-[#0f2350]/8 dark:border-white/8">
            <div className="md:col-span-5">
              <PublicLink screen="landing" onNavigate={onNavigate} className="inline-block mb-3">
                <ConnectMeetLogo size="sm" />
              </PublicLink>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-sm">
                MeetUp – AI-Powered Video Conferencing and Real-Time Collaboration Platform for
                browser-based online meetings, screen sharing, scheduling, and AI summaries.
              </p>
            </div>

            <div className="md:col-span-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#0f2350] dark:text-slate-200 mb-3">
                Platform
              </h2>
              <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-400">
                <li>
                  <PublicLink
                    screen="landing"
                    onNavigate={onNavigate}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
                  >
                    Home
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="features"
                    onNavigate={onNavigate}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
                  >
                    Features
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="about"
                    onNavigate={onNavigate}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
                  >
                    About MeetUp
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="faq"
                    onNavigate={onNavigate}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
                  >
                    FAQ
                  </PublicLink>
                </li>
              </ul>
            </div>

            <div className="md:col-span-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#0f2350] dark:text-slate-200 mb-3">
                Get Started
              </h2>
              <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate(isAuthenticated ? 'new-meeting' : 'login')}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Start a Meeting
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate(isAuthenticated ? 'join-meeting' : 'login')}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Join a Meeting
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate(isAuthenticated ? 'schedule' : 'register')}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Schedule a Room
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'register')}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    {isAuthenticated ? 'Workspace Dashboard' : 'Create Account'}
                  </button>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#0f2350] dark:text-slate-200 mb-3">
                Support &amp; Legal
              </h2>
              <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-400">
                <li>
                  <PublicLink
                    screen="contact"
                    onNavigate={onNavigate}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
                  >
                    Contact &amp; Support
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="privacy"
                    onNavigate={onNavigate}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
                  >
                    Privacy Policy
                  </PublicLink>
                </li>
                <li>
                  <PublicLink
                    screen="terms"
                    onNavigate={onNavigate}
                    className="hover:text-[#0f2350] dark:hover:text-white transition-colors"
                  >
                    Terms of Service
                  </PublicLink>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
            <p>© {new Date().getFullYear()} MeetUp. Browser-based video conferencing and real-time collaboration.</p>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#0f2350]/12 dark:border-white/12 bg-white dark:bg-[#131b2e] px-3 py-1.5 text-xs font-medium text-[#0f2350] dark:text-slate-200 hover:bg-[#edf2f9] dark:hover:bg-[#1e2942] transition-colors cursor-pointer"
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
        </div>
      </footer>
    </div>
  );
}
