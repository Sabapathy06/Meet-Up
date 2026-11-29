import React, { useState } from 'react';
import { LoginPage } from '../components/ui/sign-in-page';
import { useApp } from '../context/AppContext';
import type { AppScreen } from '../types/connectmeet';

interface AuthScreenProps {
  mode: 'login' | 'register';
  onNavigate: (screen: AppScreen) => void;
  onAuthenticated: () => void;
}

export function AuthScreens({ mode, onNavigate, onAuthenticated }: AuthScreenProps) {
  const {
    theme,
    toggleTheme,
    signInWithGoogle,
    signInWithGithub,
    signInWithEmail,
    registerWithEmail,
    requestPasswordReset,
    pushToast,
  } = useApp();

  const [forgotMode, setForgotMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      pushToast('Signed in with Google', 'success');
      onAuthenticated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGithub = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGithub();
      pushToast('Signed in with GitHub', 'success');
      onAuthenticated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'GitHub sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (data: { email: string; password: string; rememberMe: boolean }) => {
    setError(null);
    if (!data.email.trim() || !data.password) {
      setError('Email and password are required.');
      return;
    }
    setLoading(true);
    try {
      await signInWithEmail(data.email, data.password, data.rememberMe);
      pushToast('Welcome back to Meet-Up', 'success');
      onAuthenticated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (data: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    acceptedTerms: boolean;
  }) => {
    setError(null);
    if (!data.fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!data.email.trim() || !data.password) {
      setError('Email and password are required.');
      return;
    }
    if (data.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (data.password !== data.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!data.acceptedTerms) {
      setError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }
    setLoading(true);
    try {
      await registerWithEmail(data.fullName, data.email, data.password);
      pushToast(
        'Account created',
        'success',
        'Verification email sent—check your inbox to confirm your address.'
      );
      onAuthenticated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (email: string) => {
    setError(null);
    if (!email.trim()) {
      setError('Enter your account email to receive a reset link.');
      return;
    }
    setLoading(true);
    try {
      await requestPasswordReset(email);
      setResetSent(true);
      pushToast('Password reset link sent', 'success');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginPage
      mode={mode}
      theme={theme}
      loading={loading}
      error={error}
      forgotMode={forgotMode}
      resetSent={resetSent}
      onToggleTheme={toggleTheme}
      onBack={() => onNavigate('landing')}
      onSwitchMode={(next) => {
        setError(null);
        setForgotMode(false);
        setResetSent(false);
        onNavigate(next);
      }}
      onToggleForgotMode={(next) => {
        setForgotMode(next);
        setError(null);
        setResetSent(false);
      }}
      onSubmitLogin={handleLogin}
      onSubmitRegister={handleRegister}
      onSubmitForgot={handleForgot}
      onGoogleSignIn={handleGoogle}
      onGithubSignIn={handleGithub}
    />
  );
}
