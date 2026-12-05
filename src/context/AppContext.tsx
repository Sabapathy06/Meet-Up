import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile as updateFirebaseProfile,
} from 'firebase/auth';
import { api, clearCachedAuthToken } from '../lib/api';
import { auth, githubAuthProvider, googleAuthProvider } from '../lib/firebase';
import {
  normalizeLanguageCode,
  translate,
  type SupportedLanguage,
  type TranslationKey,
} from '../lib/i18n';
import { syncUserProfileToFirestore } from '../lib/roomRealtime';
import type {
  IntegrationsStatus,
  NotificationRecord,
  UserProfile,
  UserSettings,
} from '../types/connectmeet';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: 'info' | 'success' | 'error';
}

interface AppContextValue {
  firebaseUser: User | null;
  authLoading: boolean;
  profile: UserProfile | null;
  settings: UserSettings | null;
  isAdmin: boolean;
  isFounder: boolean;
  founderWelcomeDismissed: boolean;
  dismissFounderWelcome: () => void;
  whatsNewEnabled: boolean;
  whatsNewUpdating: boolean;
  setWhatsNewEnabled: (enabled: boolean) => Promise<void>;
  refreshSiteConfig: () => Promise<void>;
  integrations: IntegrationsStatus | null;
  notifications: NotificationRecord[];
  notificationsLoading: boolean;
  notificationsError: string | null;
  theme: 'dark' | 'light';
  setTheme: (next: 'dark' | 'light') => void;
  toggleTheme: () => void;
  language: SupportedLanguage;
  setLanguage: (next: SupportedLanguage) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  signInWithGoogle: () => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signInWithEmail: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
  registerWithEmail: (fullName: string, email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  applyProfileUpdate: (nextProfile: UserProfile) => void;
  refreshNotifications: () => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  markNotificationRead: (id: number) => Promise<void>;
  deleteNotification: (id: number) => Promise<void>;
  clearAllNotifications: () => Promise<void>;
  toasts: ToastItem[];
  pushToast: (title: string, variant?: ToastItem['variant'], description?: string) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isFounder, setIsFounder] = useState(false);
  const [founderWelcomeDismissed, setFounderWelcomeDismissed] = useState(false);
  const [whatsNewEnabled, setWhatsNewEnabledState] = useState(false);
  const [whatsNewUpdating, setWhatsNewUpdating] = useState(false);
  const [integrations, setIntegrations] = useState<IntegrationsStatus | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('meetup_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'dark';
  });
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    try {
      const saved = localStorage.getItem('meetup_language');
      if (saved) return normalizeLanguageCode(saved);
    } catch {
      // Ignore storage access errors
    }
    return 'en';
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seenNotificationIdsRef = useRef<Set<number>>(new Set());
  const notificationsInitializedRef = useRef(false);

  const pushToast = useCallback(
    (title: string, variant: ToastItem['variant'] = 'info', description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        const filtered = prev.filter(
          (t) => !(t.title === title && t.variant === variant && t.description === description)
        );
        return [...filtered.slice(-3), { id, title, description, variant }];
      });
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyThemeClass = useCallback((next: 'dark' | 'light') => {
    const root = document.documentElement;
    if (next === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('meetup_theme', next);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme, applyThemeClass]);

  const setTheme = useCallback(
    (next: 'dark' | 'light') => {
      setThemeState(next);
      applyThemeClass(next);
      if (auth.currentUser) {
        api.updateSettings({ theme: next }).catch(() => {
          // Non-blocking preference save
        });
      }
    },
    [applyThemeClass]
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  const applyLanguageCode = useCallback((next: SupportedLanguage) => {
    document.documentElement.lang = next;
    try {
      localStorage.setItem('meetup_language', next);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  useEffect(() => {
    applyLanguageCode(language);
  }, [language, applyLanguageCode]);

  const setLanguage = useCallback(
    (nextRaw: SupportedLanguage) => {
      const next = normalizeLanguageCode(nextRaw);
      setLanguageState(next);
      applyLanguageCode(next);
      setSettings((prev) => (prev ? { ...prev, language: next } : prev));
      if (auth.currentUser) {
        api.updateSettings({ language: next }).catch(() => {
          // Non-blocking preference save
        });
      }
    },
    [applyLanguageCode]
  );

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  const applyProfileUpdate = useCallback((nextProfile: UserProfile) => {
    setProfile(nextProfile);
    syncUserProfileToFirestore(nextProfile).catch(() => {});
    if (auth.currentUser && nextProfile.displayName) {
      updateFirebaseProfile(auth.currentUser, {
        displayName: nextProfile.displayName,
      }).catch(() => {});
    }
  }, []);

  const dismissFounderWelcome = useCallback(() => {
    setFounderWelcomeDismissed(true);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const data = await api.getProfile();
      setProfile(data.profile);
      setSettings(data.settings);
      setIsAdmin(Boolean(data.isAdmin));
      setIsFounder(Boolean(data.isFounder));
      if (data.profile) {
        syncUserProfileToFirestore(data.profile).catch(() => {});
      }
      if (data.settings?.theme === 'light' || data.settings?.theme === 'dark') {
        setThemeState(data.settings.theme);
        applyThemeClass(data.settings.theme);
      }
      if (data.settings?.language) {
        const normalizedLang = normalizeLanguageCode(data.settings.language);
        setLanguageState(normalizedLang);
        applyLanguageCode(normalizedLang);
      }
    } catch (error) {
      setIsAdmin(false);
      setIsFounder(false);
      console.error('Profile sync error:', error);
    }
  }, [applyLanguageCode, applyThemeClass]);

  const refreshNotifications = useCallback(async () => {
    if (!auth.currentUser) return;
    setNotificationsLoading(true);
    setNotificationsError(null);
    try {
      const data = await api.listNotifications();
      const nextList = Array.isArray(data.notifications) ? data.notifications : [];
      if (notificationsInitializedRef.current) {
        const newlyArrivedInvites = nextList.filter(
          (n) =>
            !n.isRead &&
            n.notificationType === 'invite' &&
            !seenNotificationIdsRef.current.has(n.id)
        );
        if (newlyArrivedInvites.length > 0) {
          const latest = newlyArrivedInvites[0];
          pushToast(latest.title, 'info', latest.message);
        }
      }
      nextList.forEach((n) => seenNotificationIdsRef.current.add(n.id));
      notificationsInitializedRef.current = true;
      setNotifications(nextList);
    } catch (err) {
      setNotificationsError(
        err instanceof Error ? err.message : 'Unable to load notifications right now.'
      );
    } finally {
      setNotificationsLoading(false);
    }
  }, [pushToast]);

  const markAllNotificationsRead = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      await api.markNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      pushToast(
        'Could not update notifications',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  }, [pushToast]);

  const markNotificationRead = useCallback(
    async (id: number) => {
      if (!auth.currentUser) return;
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      try {
        await api.markNotificationRead(id);
      } catch (err) {
        pushToast(
          'Could not mark notification as read',
          'error',
          err instanceof Error ? err.message : undefined
        );
      }
    },
    [pushToast]
  );

  const deleteNotification = useCallback(
    async (id: number) => {
      if (!auth.currentUser) return;
      const previous = notifications;
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      try {
        await api.deleteNotification(id);
      } catch (err) {
        setNotifications(previous);
        pushToast(
          'Could not dismiss notification',
          'error',
          err instanceof Error ? err.message : undefined
        );
      }
    },
    [notifications, pushToast]
  );

  const clearAllNotifications = useCallback(async () => {
    if (!auth.currentUser || notifications.length === 0) return;
    const previous = notifications;
    setNotifications([]);
    try {
      await api.clearAllNotifications();
    } catch (err) {
      setNotifications(previous);
      pushToast(
        'Could not clear notifications',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  }, [notifications, pushToast]);

  const refreshSiteConfig = useCallback(async () => {
    try {
      const cfg = await api.getSiteConfig();
      setWhatsNewEnabledState(Boolean(cfg?.whatsNewEnabled));
    } catch {
      // Keep current state on transient failure
    }
  }, []);

  const setWhatsNewEnabled = useCallback(
    async (enabled: boolean) => {
      if (whatsNewUpdating) return;
      setWhatsNewUpdating(true);
      const prev = whatsNewEnabled;
      setWhatsNewEnabledState(enabled);
      try {
        const res = await api.updateAdminSiteConfig({ whatsNewEnabled: enabled });
        setWhatsNewEnabledState(Boolean(res.whatsNewEnabled));
        pushToast(
          res.whatsNewEnabled ? "What's New is now visible to users" : "What's New hidden from users",
          'success'
        );
      } catch (err) {
        setWhatsNewEnabledState(prev);
        pushToast(
          'Could not update visibility',
          'error',
          err instanceof Error ? err.message : undefined
        );
      } finally {
        setWhatsNewUpdating(false);
      }
    },
    [whatsNewEnabled, whatsNewUpdating, pushToast]
  );

  useEffect(() => {
    void refreshSiteConfig();
    api
      .getConfigStatus()
      .then(setIntegrations)
      .catch(() => {
        setIntegrations({
          livekit: { configured: false, mode: 'webrtc-fallback' },
          resend: { configured: false },
          gemini: { configured: true },
        });
      });
  }, [refreshSiteConfig]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      // Immediately clear previous account's privilege flags before hydrating the next user
      setIsAdmin(false);
      setIsFounder(false);
      setFounderWelcomeDismissed(false);
      setFirebaseUser(user);
      if (user) {
        seenNotificationIdsRef.current.clear();
        notificationsInitializedRef.current = false;
        await refreshProfile();
        await refreshNotifications();
      } else {
        seenNotificationIdsRef.current.clear();
        notificationsInitializedRef.current = false;
        setProfile(null);
        setSettings(null);
        setNotifications([]);
        setNotificationsError(null);
        setNotificationsLoading(false);
      }
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, [refreshProfile, refreshNotifications]);

  // Live notification sync: poll every 12s while visible and refresh immediately on tab focus
  useEffect(() => {
    if (!firebaseUser) return;
    const pollIfVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void refreshNotifications();
      }
    };
    const intervalId = window.setInterval(pollIfVisible, 12_000);
    const onFocus = () => {
      if (navigator.onLine) {
        void refreshNotifications();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void refreshNotifications();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [firebaseUser, refreshNotifications]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleAuthProvider);
  }, []);

  const signInWithGithub = useCallback(async () => {
    try {
      await signInWithPopup(auth, githubAuthProvider);
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'GitHub sign-in is not enabled in your Firebase project yet. Use Google Sign-In or enable GitHub under Firebase Console → Authentication → Sign-in method.'
        );
      }
      if (code === 'auth/account-exists-with-different-credential') {
        throw new Error(
          'An account already exists with this email using a different sign-in provider. Try signing in with Google or Email instead.'
        );
      }
      throw error;
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string, rememberMe = true) => {
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      ).catch(() => {});
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Email/Password sign-in is disabled in your Firebase project. Use Google Sign-In or enable Email/Password under Firebase Console → Authentication → Sign-in method.'
        );
      }
      throw error;
    }
  }, []);

  const registerWithEmail = useCallback(
    async (fullName: string, email: string, password: string) => {
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (cred.user) {
          await updateFirebaseProfile(cred.user, { displayName: fullName.trim() });
          await sendEmailVerification(cred.user).catch(() => {});
        }
      } catch (error: unknown) {
        const code = (error as { code?: string })?.code || '';
        if (code === 'auth/operation-not-allowed') {
          throw new Error(
            'Email/Password registration is not enabled in Firebase Console yet. Click "Continue with Google" to sign in immediately, or enable Email/Password in Firebase Authentication settings.'
          );
        }
        throw error;
      }
    },
    []
  );

  const requestPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) {
      throw new Error('Please sign in to resend a verification email.');
    }
    await sendEmailVerification(auth.currentUser);
  }, []);

  const logout = useCallback(async () => {
    clearCachedAuthToken();
    try {
      sessionStorage.removeItem('meetup_refresh_leave');
    } catch {
      // Ignore storage access errors
    }
    await signOut(auth);
    setFirebaseUser(null);
    setProfile(null);
    setSettings(null);
    setIsAdmin(false);
    setIsFounder(false);
    setFounderWelcomeDismissed(false);
    setNotifications([]);
    setNotificationsError(null);
    setNotificationsLoading(false);
    pushToast('Signed out of MeetUp', 'info');
  }, [pushToast]);

  return (
    <AppContext.Provider
      value={{
        firebaseUser,
        authLoading,
        profile,
        settings,
        isAdmin,
        isFounder,
        founderWelcomeDismissed,
        dismissFounderWelcome,
        whatsNewEnabled,
        whatsNewUpdating,
        setWhatsNewEnabled,
        refreshSiteConfig,
        integrations,
        notifications,
        notificationsLoading,
        notificationsError,
        theme,
        setTheme,
        toggleTheme,
        language,
        setLanguage,
        t,
        signInWithGoogle,
        signInWithGithub,
        signInWithEmail,
        registerWithEmail,
        requestPasswordReset,
        resendVerificationEmail,
        logout,
        refreshProfile,
        applyProfileUpdate,
        refreshNotifications,
        markAllNotificationsRead,
        markNotificationRead,
        deleteNotification,
        clearAllNotifications,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
