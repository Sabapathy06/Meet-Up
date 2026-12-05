import type { AppScreen } from '../types/connectmeet';

export const CANONICAL_ORIGIN = 'https://meet-up.ai.studio';
export const SITE_NAME = 'MeetUp';
export const SITE_ALT_NAME = 'MeetUp';
export const OG_IMAGE_URL = `${CANONICAL_ORIGIN}/meetup-icon.png`;

export type PublicPageScreen =
  | 'landing'
  | 'features'
  | 'about'
  | 'faq'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'feedback'
  | 'whats-new'
  | 'feature-requests'
  | 'roadmap'
  | 'release-notes';

export interface FaqItem {
  question: string;
  answer: string;
  category: 'Meetings' | 'Collaboration' | 'AI Assistant' | 'Security' | 'Compatibility';
}

export const MEETUP_FAQS: FaqItem[] = [
  {
    category: 'Meetings',
    question: 'What is MeetUp?',
    answer:
      'MeetUp is an AI-powered video conferencing and real-time collaboration platform for hosting browser-based online meetings. It brings together HD video calls, screen sharing, meeting scheduling, real-time chat, collaborative notes, virtual backgrounds, and an AI meeting assistant in one workspace.',
  },
  {
    category: 'Compatibility',
    question: 'Do participants need to download software to join a MeetUp online meeting?',
    answer:
      'No desktop installation is required. MeetUp runs directly in modern web browsers on desktop and mobile devices using WebRTC and LiveKit SFU media routing, so participants can join using a meeting link or meeting code.',
  },
  {
    category: 'Meetings',
    question: 'How does the pre-join lobby work before entering a video call?',
    answer:
      'Before entering an active meeting room, the pre-join lobby lets you preview your camera, select your microphone, camera, and speaker devices, toggle initial mute or camera state, and configure background blur or virtual backgrounds.',
  },
  {
    category: 'Collaboration',
    question: 'What real-time collaboration tools are available during a meeting?',
    answer:
      'During live online meetings, participants can share their screen or browser tab with audio, exchange real-time chat messages, co-edit categorized shared notes, vote in live polls, submit and upvote Q&A questions, draw on a shared whiteboard, send emoji reactions, raise hands, and join host-managed breakout rooms.',
  },
  {
    category: 'AI Assistant',
    question: 'How do AI meeting summaries and action items work in MeetUp?',
    answer:
      'MeetUp includes a server-side AI meeting assistant and post-meeting summary generator. Using your live captions, meeting chat history, and session notes, MeetUp generates a structured executive summary, key discussion points, decisions made, and prioritized action items with owners, plus optional spoken audio recaps.',
  },
  {
    category: 'Meetings',
    question: 'Can I use background blur and virtual backgrounds on MeetUp?',
    answer:
      'Yes. MeetUp provides real-time browser-based camera effects powered by portrait segmentation, including light, standard, and strong background blur, ten built-in virtual backgrounds, custom background image uploads, soft lighting, edge enhancement, and selectable performance modes.',
  },
  {
    category: 'Security',
    question: 'How does MeetUp protect private meetings and room access?',
    answer:
      'MeetUp verifies user authentication tokens on the server for API routes and protects private meetings with optional salted-hash meeting passcodes, host-controlled waiting rooms with admit and deny controls, mid-call room locking, co-host delegation, and participant microphone and camera permissions.',
  },
  {
    category: 'Meetings',
    question: 'Can I schedule recurring meetings and send invitations?',
    answer:
      'Yes. From the Schedule workspace you can plan upcoming online meetings with date, time, duration, timezone, and daily, weekly, or monthly recurrence options, share direct meeting links, and send email invitations.',
  },
  {
    category: 'Compatibility',
    question: 'Can I stay in a meeting while multitasking in other tabs or apps?',
    answer:
      'Yes. MeetUp supports floating pop-up and Picture-in-Picture call views on supported desktop and mobile browsers so you can keep seeing the active speaker or presentation and access quick mute, camera, and hang-up controls while switching tabs or apps.',
  },
  {
    category: 'Security',
    question: 'Are private meeting rooms and recordings indexed by search engines?',
    answer:
      'No. Only MeetUp’s public informational pages are submitted in the XML sitemap for Google Search. Private dashboards, authentication screens, individual meeting rooms, meeting histories, and recordings require sign-in and are excluded from search indexing.',
  },
];

export interface PublicRouteMeta {
  screen: PublicPageScreen;
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
  breadcrumbName: string;
  h1: string;
  noscriptSummary: string;
  noscriptBullets: string[];
  sitemapPriority: string;
  sitemapChangefreq: 'weekly' | 'monthly';
}

export const PUBLIC_ROUTES: Record<PublicPageScreen, PublicRouteMeta> = {
  landing: {
    screen: 'landing',
    path: '/',
    canonicalUrl: `${CANONICAL_ORIGIN}/`,
    title: 'MeetUp – AI-Powered Video Conferencing & Online Meetings',
    description:
      'MeetUp is an AI-powered video conferencing and collaboration platform for online meetings, screen sharing, real-time communication, meeting scheduling and intelligent AI meeting assistance.',
    breadcrumbName: 'Home',
    h1: 'MeetUp – AI-Powered Video Conferencing and Real-Time Collaboration Platform',
    noscriptSummary:
      'MeetUp is an AI-powered video conferencing and real-time collaboration platform for online meetings, screen sharing, secure room controls, meeting scheduling, virtual backgrounds, and AI meeting summaries.',
    noscriptBullets: [
      'Browser-based HD online video meetings with adaptive gallery and speaker spotlight layouts',
      'Secure meeting access with server-verified authentication, passcodes, waiting rooms, and room lock',
      'Screen sharing with presentation modes and real-time audio and video controls',
      'Real-time chat, shared meeting notes, live polls, Q&A, whiteboard, and breakout rooms',
      'Meeting scheduling with recurring rules, email invitations, and organized meeting history',
      'AI meeting assistant, structured AI meeting summaries, action items, and spoken recaps',
      'Camera effects, portrait background blur, and custom virtual backgrounds',
    ],
    sitemapPriority: '1.0',
    sitemapChangefreq: 'weekly',
  },
  features: {
    screen: 'features',
    path: '/features',
    canonicalUrl: `${CANONICAL_ORIGIN}/features`,
    title: 'Features – MeetUp Video Conferencing & AI Meeting Platform',
    description:
      'Explore MeetUp features: HD online video meetings, screen sharing, secure host controls, virtual backgrounds, meeting scheduling, real-time collaboration, and AI summaries.',
    breadcrumbName: 'Features',
    h1: 'MeetUp Video Conferencing & Real-Time Collaboration Features',
    noscriptSummary:
      'Explore the complete set of implemented features in MeetUp: HD online video meetings, secure waiting rooms and passcodes, screen sharing, live chat, polls, Q&A, whiteboard, breakout rooms, meeting scheduling, camera effects, and AI meeting summaries.',
    noscriptBullets: [
      'Online Video Meetings: LiveKit SFU and WebRTC media routing, gallery and speaker spotlight views, floating pop-up call screen',
      'Pre-Join Lobby & Audio/Video Controls: Device selection, camera preview, live captions, mute and camera controls',
      'Screen Sharing: Share screens, windows, or browser tabs with presenter modes',
      'Real-Time Collaboration: In-meeting chat, shared notes, live polls, upvoted Q&A, whiteboard, reactions, and breakout rooms',
      'Secure Meeting Access: Waiting rooms, hashed passcodes, room lock, co-host controls, and participant media governance',
      'AI Meeting Assistant: Live voice and text co-pilot, structured meeting summaries, action items, and spoken audio recaps',
      'Virtual Backgrounds & Camera Effects: Real-time portrait blur, 10 built-in backgrounds, custom image uploads, and soft lighting',
    ],
    sitemapPriority: '0.9',
    sitemapChangefreq: 'weekly',
  },
  about: {
    screen: 'about',
    path: '/about',
    canonicalUrl: `${CANONICAL_ORIGIN}/about`,
    title: 'About MeetUp – Online Video Conferencing & Collaboration',
    description:
      'Learn about MeetUp, a browser-based AI-powered video conferencing and real-time collaboration platform built for focused online meetings and clear follow-through.',
    breadcrumbName: 'About',
    h1: 'About MeetUp – Built for Focused Online Video Meetings',
    noscriptSummary:
      'MeetUp is an AI-powered video conferencing and real-time collaboration platform designed to help teams host browser-based online meetings, collaborate in real time, and turn discussions into clear summaries and action items.',
    noscriptBullets: [
      'Browser-first video conferencing with no desktop downloads required',
      'Unified workspace for instant meetings, scheduled sessions, chat archives, and recordings',
      'Server-verified authentication and host-controlled room security',
      'Practical AI meeting assistance grounded in actual session captions, notes, and chat',
    ],
    sitemapPriority: '0.8',
    sitemapChangefreq: 'monthly',
  },
  faq: {
    screen: 'faq',
    path: '/faq',
    canonicalUrl: `${CANONICAL_ORIGIN}/faq`,
    title: 'FAQ – MeetUp Online Meetings, Screen Sharing & AI Assistant',
    description:
      'Find answers to common questions about MeetUp online video meetings, browser compatibility, screen sharing, virtual backgrounds, security controls, and AI summaries.',
    breadcrumbName: 'FAQ',
    h1: 'Frequently Asked Questions About MeetUp',
    noscriptSummary:
      'Answers to common questions about hosting and joining online video meetings on MeetUp, browser support, screen sharing, virtual backgrounds, waiting room security, scheduling, and AI meeting summaries.',
    noscriptBullets: MEETUP_FAQS.slice(0, 6).map((item) => `${item.question} ${item.answer}`),
    sitemapPriority: '0.8',
    sitemapChangefreq: 'weekly',
  },
  contact: {
    screen: 'contact',
    path: '/contact',
    canonicalUrl: `${CANONICAL_ORIGIN}/contact`,
    title: 'Contact MeetUp – Support, Feedback & Platform Inquiries',
    description:
      'Contact the MeetUp team for product questions, technical support, accessibility feedback, or security inquiries regarding the MeetUp video conferencing platform.',
    breadcrumbName: 'Contact',
    h1: 'Contact MeetUp Support & Feedback',
    noscriptSummary:
      'Reach out to MeetUp with technical questions, feature feedback, privacy inquiries, or support requests for the MeetUp online video conferencing platform.',
    noscriptBullets: [
      'Submit a support or product inquiry directly through the MeetUp contact form',
      'Review instant troubleshooting answers in the MeetUp FAQ',
      'Explore all platform capabilities on the MeetUp Features page',
    ],
    sitemapPriority: '0.7',
    sitemapChangefreq: 'monthly',
  },
  privacy: {
    screen: 'privacy',
    path: '/privacy',
    canonicalUrl: `${CANONICAL_ORIGIN}/privacy`,
    title: 'Privacy Policy – MeetUp Video Conferencing Platform',
    description:
      'Read the MeetUp Privacy Policy to understand how account data, meeting records, chat messages, camera effects, and AI summary requests are handled and protected.',
    breadcrumbName: 'Privacy Policy',
    h1: 'MeetUp Privacy Policy',
    noscriptSummary:
      'Learn how MeetUp handles account profile information, meeting metadata, real-time media streams, local camera effects processing, AI meeting summary context, and access controls.',
    noscriptBullets: [
      'Account authentication is handled via Firebase Authentication with server-verified ID tokens',
      'Camera effects and virtual backgrounds process video frames locally in your browser',
      'Meeting passcodes are stored using salted cryptographic hashing',
      'AI summaries are generated only when requested using session captions, chat, or notes',
    ],
    sitemapPriority: '0.5',
    sitemapChangefreq: 'monthly',
  },
  terms: {
    screen: 'terms',
    path: '/terms',
    canonicalUrl: `${CANONICAL_ORIGIN}/terms`,
    title: 'Terms of Service – MeetUp Online Meetings Platform',
    description:
      'Review the MeetUp Terms of Service covering account responsibilities, acceptable use for online video meetings, host controls, recording consent, and AI assistance.',
    breadcrumbName: 'Terms of Service',
    h1: 'MeetUp Terms of Service',
    noscriptSummary:
      'Terms governing use of the MeetUp video conferencing and real-time collaboration platform, including account security, lawful meeting conduct, recording consent responsibilities, and AI-generated summary review.',
    noscriptBullets: [
      'Users are responsible for maintaining the security of their account credentials and meeting passcodes',
      'Hosts must obtain appropriate participant consent before recording meetings or generating transcripts',
      'AI-generated meeting summaries and action items should be reviewed by participants for accuracy',
    ],
    sitemapPriority: '0.5',
    sitemapChangefreq: 'monthly',
  },
  feedback: {
    screen: 'feedback',
    path: '/feedback',
    canonicalUrl: `${CANONICAL_ORIGIN}/feedback`,
    title: 'Feedback Center – Share Ideas & Report Issues | MeetUp',
    description:
      'Submit feedback, report bugs, suggest UI/UX improvements, or share product ideas directly with the MeetUp team.',
    breadcrumbName: 'Feedback Center',
    h1: 'MeetUp Feedback Center',
    noscriptSummary:
      'Share product feedback, report bugs with screenshots, suggest improvements, and track status updates in the MeetUp Feedback Center.',
    noscriptBullets: [
      'Submit categorized feedback, bug reports, UI/UX suggestions, and performance reports',
      'Optional star ratings, screenshot attachments, device metadata, and anonymous submission mode',
      'Track status updates and team responses on your submissions',
    ],
    sitemapPriority: '0.7',
    sitemapChangefreq: 'weekly',
  },
  'feature-requests': {
    screen: 'feature-requests',
    path: '/feature-requests',
    canonicalUrl: `${CANONICAL_ORIGIN}/feature-requests`,
    title: 'Feature Requests & Community Voting – MeetUp',
    description:
      'Suggest new MeetUp features, vote on community ideas, and track what is under review, planned, in development, and released.',
    breadcrumbName: 'Feature Requests',
    h1: 'MeetUp Feature Requests & Community Voting',
    noscriptSummary:
      'Propose new capabilities for MeetUp online meetings and vote on community-requested features.',
    noscriptBullets: [
      'Suggest new features across meetings, AI assistant, scheduling, collaboration, and mobile',
      'Upvote community ideas with one vote per user',
      'Filter by popularity, recency, and live delivery status',
    ],
    sitemapPriority: '0.7',
    sitemapChangefreq: 'weekly',
  },
  roadmap: {
    screen: 'roadmap',
    path: '/roadmap',
    canonicalUrl: `${CANONICAL_ORIGIN}/roadmap`,
    title: 'Product Roadmap – What Is Coming Next | MeetUp',
    description:
      'Explore the MeetUp Product Roadmap to see released capabilities, features in progress, planned milestones, and ideas under exploration.',
    breadcrumbName: 'Product Roadmap',
    h1: 'MeetUp Product Roadmap',
    noscriptSummary:
      'Transparent overview of MeetUp capabilities currently released, in testing, in progress, planned, and being explored.',
    noscriptBullets: [
      'Track released features, active engineering work, and upcoming milestones',
      'Vote on linked community feature requests directly from the roadmap',
    ],
    sitemapPriority: '0.8',
    sitemapChangefreq: 'weekly',
  },
  'release-notes': {
    screen: 'release-notes',
    path: '/release-notes',
    canonicalUrl: `${CANONICAL_ORIGIN}/release-notes`,
    title: 'Release Notes & Product Updates – MeetUp',
    description:
      'Read the latest MeetUp release notes, version history, new features, performance improvements, bug fixes, and announcements.',
    breadcrumbName: 'Release Notes',
    h1: 'MeetUp Release Notes & Announcements',
    noscriptSummary:
      'Versioned changelog of MeetUp new features, platform improvements, bug fixes, and announcements.',
    noscriptBullets: [
      'Browse versioned MeetUp releases in chronological order',
      'Review new features, improvements, bug fixes, and product announcements',
    ],
    sitemapPriority: '0.7',
    sitemapChangefreq: 'weekly',
  },
  'whats-new': {
    screen: 'whats-new',
    path: '/whats-new',
    canonicalUrl: `${CANONICAL_ORIGIN}/whats-new`,
    title: "What's New – Release Notes, Roadmap & Feature Requests | MeetUp",
    description:
      'Explore MeetUp release notes, upcoming product roadmap milestones, and community feature requests in one unified hub.',
    breadcrumbName: "What's New",
    h1: "What's New in MeetUp",
    noscriptSummary:
      'Follow MeetUp product updates, release notes, upcoming roadmap milestones, and community feature requests.',
    noscriptBullets: [
      'Browse versioned release notes and recent platform improvements',
      'Track upcoming milestones on the transparent Product Roadmap',
      'Suggest and vote on community feature requests',
    ],
    sitemapPriority: '0.8',
    sitemapChangefreq: 'weekly',
  },
};

export const PUBLIC_ROUTE_LIST: PublicRouteMeta[] = [
  PUBLIC_ROUTES.landing,
  PUBLIC_ROUTES.features,
  PUBLIC_ROUTES.about,
  PUBLIC_ROUTES['whats-new'],
  PUBLIC_ROUTES.roadmap,
  PUBLIC_ROUTES['feature-requests'],
  PUBLIC_ROUTES['release-notes'],
  PUBLIC_ROUTES.feedback,
  PUBLIC_ROUTES.faq,
  PUBLIC_ROUTES.contact,
  PUBLIC_ROUTES.privacy,
  PUBLIC_ROUTES.terms,
];

const PATH_TO_PUBLIC_SCREEN = new Map<string, PublicPageScreen>(
  PUBLIC_ROUTE_LIST.map((route) => [route.path, route.screen])
);

export function normalizePathname(pathname: string): string {
  const withoutQuery = pathname.split('?')[0].split('#')[0];
  if (!withoutQuery || withoutQuery === '/') return '/';
  return withoutQuery.replace(/\/+$/, '').toLowerCase() || '/';
}

export function getPublicScreenFromPath(pathname: string): PublicPageScreen | null {
  const normalized = normalizePathname(pathname);
  return PATH_TO_PUBLIC_SCREEN.get(normalized) ?? null;
}

export function isPublicScreen(screen: AppScreen): screen is PublicPageScreen {
  return screen in PUBLIC_ROUTES;
}

export function buildStructuredData(screen: PublicPageScreen): Record<string, unknown> {
  const meta = PUBLIC_ROUTES[screen];

  const organizationNode = {
    '@type': 'Organization',
    '@id': `${CANONICAL_ORIGIN}/#organization`,
    name: SITE_NAME,
    alternateName: SITE_ALT_NAME,
    url: `${CANONICAL_ORIGIN}/`,
    logo: {
      '@type': 'ImageObject',
      url: OG_IMAGE_URL,
    },
  };

  const webSiteNode = {
    '@type': 'WebSite',
    '@id': `${CANONICAL_ORIGIN}/#website`,
    url: `${CANONICAL_ORIGIN}/`,
    name: SITE_NAME,
    alternateName: SITE_ALT_NAME,
    description: PUBLIC_ROUTES.landing.description,
    publisher: {
      '@id': `${CANONICAL_ORIGIN}/#organization`,
    },
    inLanguage: 'en',
  };

  const softwareAppNode = {
    '@type': 'SoftwareApplication',
    '@id': `${CANONICAL_ORIGIN}/#software`,
    name: SITE_NAME,
    alternateName: SITE_ALT_NAME,
    url: `${CANONICAL_ORIGIN}/`,
    applicationCategory: 'CommunicationApplication',
    operatingSystem: 'Web, Windows, macOS, Android, iOS',
    description: PUBLIC_ROUTES.landing.description,
    publisher: {
      '@id': `${CANONICAL_ORIGIN}/#organization`,
    },
    featureList: [
      'Online video meetings',
      'Secure meeting access with waiting rooms and passcodes',
      'Pre-join audio and video device controls',
      'Screen sharing with presentation modes',
      'Meeting scheduling and email invitations',
      'Real-time chat, shared notes, live polls, Q&A, whiteboard, and breakout rooms',
      'AI meeting assistant, structured summaries, and action items',
      'Camera effects, background blur, and virtual backgrounds',
    ],
  };

  const graph: Array<Record<string, unknown>> = [organizationNode, webSiteNode];

  if (screen === 'landing' || screen === 'features') {
    graph.push(softwareAppNode);
  }

  const pageType =
    screen === 'about'
      ? 'AboutPage'
      : screen === 'contact'
        ? 'ContactPage'
        : screen === 'faq'
          ? 'FAQPage'
          : 'WebPage';

  const pageNode: Record<string, unknown> = {
    '@type': pageType,
    '@id': `${meta.canonicalUrl}#webpage`,
    url: meta.canonicalUrl,
    name: meta.title,
    description: meta.description,
    isPartOf: {
      '@id': `${CANONICAL_ORIGIN}/#website`,
    },
    about: {
      '@id': `${CANONICAL_ORIGIN}/#software`,
    },
    inLanguage: 'en',
  };

  if (screen === 'faq') {
    pageNode.mainEntity = MEETUP_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    }));
  }

  if (screen !== 'landing') {
    const breadcrumbNode = {
      '@type': 'BreadcrumbList',
      '@id': `${meta.canonicalUrl}#breadcrumb`,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: `${CANONICAL_ORIGIN}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: meta.breadcrumbName,
          item: meta.canonicalUrl,
        },
      ],
    };
    pageNode.breadcrumb = { '@id': `${meta.canonicalUrl}#breadcrumb` };
    graph.push(pageNode, breadcrumbNode);
  } else {
    graph.push(pageNode);
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
