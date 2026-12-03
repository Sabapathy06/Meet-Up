import { useEffect } from 'react';
import type { AppScreen } from '../types/connectmeet';
import {
  buildStructuredData,
  CANONICAL_ORIGIN,
  isPublicScreen,
  PUBLIC_ROUTES,
} from './publicRoutes';

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertStructuredData(data: Record<string, unknown>): void {
  let script = document.getElementById('meetup-structured-data') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'meetup-structured-data';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

/**
 * Keeps document head metadata, canonical URL, robots directive, and Schema.org JSON-LD
 * synchronized during SPA navigation while preserving the Google site verification tag.
 */
export function useDocumentSeo(screen: AppScreen): void {
  useEffect(() => {
    if (isPublicScreen(screen)) {
      const meta = PUBLIC_ROUTES[screen];
      document.title = meta.title;
      upsertMeta('name', 'description', meta.description);
      upsertMeta('name', 'robots', 'index, follow');
      upsertCanonical(meta.canonicalUrl);
      upsertMeta('property', 'og:url', meta.canonicalUrl);
      upsertMeta('property', 'og:title', meta.title);
      upsertMeta('property', 'og:description', meta.description);
      upsertMeta('name', 'twitter:title', meta.title);
      upsertMeta('name', 'twitter:description', meta.description);
      upsertStructuredData(buildStructuredData(screen));
      return;
    }

    const privateTitles: Partial<Record<AppScreen, string>> = {
      login: 'Sign In – MeetUp',
      register: 'Create Account – MeetUp',
      dashboard: 'Workspace Dashboard – MeetUp',
      'new-meeting': 'Start a New Meeting – MeetUp',
      'join-meeting': 'Join Meeting – MeetUp',
      lobby: 'Pre-Join Lobby – MeetUp',
      'active-meeting': 'Live Meeting – MeetUp',
      schedule: 'Schedule Meetings – MeetUp',
      history: 'Meeting History – MeetUp',
      recordings: 'Meeting Recordings – MeetUp',
      settings: 'Account Settings – MeetUp',
      'meeting-ended': 'Meeting Summary – MeetUp',
    };

    document.title = privateTitles[screen] || 'MeetUp – Online Meetings';
    upsertMeta('name', 'robots', 'noindex, nofollow');
    upsertCanonical(`${CANONICAL_ORIGIN}/`);
  }, [screen]);
}
