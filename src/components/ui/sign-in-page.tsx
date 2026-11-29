import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { ConnectMeetLogo } from '../BrandLogo';

const SIGNIN_BRAND_VISUAL = '/src/assets/images/signin_brand_visual_1795871520685.jpg';

export interface LoginPageProps {
  mode?: 'login' | 'register';
  theme?: 'dark' | 'light';
  loading?: boolean;
  error?: string | null;
  forgotMode?: boolean;
  resetSent?: boolean;
  onToggleTheme?: () => void;
  onBack?: () => void;
  onSwitchMode?: (next: 'login' | 'register') => void;
  onToggleForgotMode?: (next: boolean) => void;
  onSubmitLogin?: (data: { email: string; password: string; rememberMe: boolean }) => void | Promise<void>;
  onSubmitRegister?: (data: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    acceptedTerms: boolean;
  }) => void | Promise<void>;
  onSubmitForgot?: (email: string) => void | Promise<void>;
  onGoogleSignIn?: () => void | Promise<void>;
  onGithubSignIn?: () => void | Promise<void>;
}

export function LoginPage({
  mode = 'login',
  theme = 'light',
  loading = false,
  error = null,
  forgotMode = false,
  resetSent = false,
  onToggleTheme,
  onBack,
  onSwitchMode,
  onToggleForgotMode,
  onSubmitLogin,
  onSubmitRegister,
  onSubmitForgot,
  onGoogleSignIn,
  onGithubSignIn,
}: LoginPageProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
    rememberMe: true,
    acceptedTerms: false,
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotMode) {
      await onSubmitForgot?.(formData.email);
      return;
    }
    if (mode === 'register') {
      await onSubmitRegister?.({
        fullName: formData.fullName,
        email: formData.email,
        password: formData.password,
        confirmPassword: formData.confirmPassword,
        acceptedTerms: formData.acceptedTerms,
      });
      return;
    }
    await onSubmitLogin?.({
      email: formData.email,
      password: formData.password,
      rememberMe: formData.rememberMe,
    });
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-900 via-blue-900 to-slate-800 flex flex-col lg:flex-row">
      {/* Left Panel - Brand Visual Section */}
      <div className="hidden lg:flex lg:flex-1 relative overflow-hidden">
        {/* Back Button */}
        {onBack && (
          <div className="absolute top-6 left-6 z-20">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to home"
              className="w-10 h-10 bg-black/25 backdrop-blur-md border border-white/15 rounded-full flex items-center justify-center hover:bg-black/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <ArrowLeft className="w-5 h-5 text-white" />
            </button>
          </div>
        )}

        {/* Full-bleed Architectural Visual with Resilient Fallback */}
        <div className="absolute inset-0 bg-gradient-to-br from-[#0b1326] via-[#132954] to-[#0f172a]">
          {!imgFailed && (
            <img
              src={SIGNIN_BRAND_VISUAL}
              alt="Meet-Up modern glass conference studio at twilight"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-slate-950/20" />
        </div>

        {/* Bottom Brand Anchor */}
        <div className="relative z-10 mt-auto p-10 max-w-lg text-white">
          <div className="inline-flex items-center gap-2.5 mb-4">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white p-1 shadow-md">
              <img
                src="/meetup-icon.png"
                alt="Meet-Up logo"
                className="h-full w-full object-contain"
              />
            </span>
            <span className="font-display text-xl font-extrabold tracking-tight text-white">
              Meet-Up
            </span>
          </div>
          <p className="font-display text-2xl font-semibold leading-snug text-white/95 text-balance">
            Clear conversations, seamless screen sharing, and focused teamwork in every call.
          </p>
        </div>
      </div>

      {/* Right Panel - Form Section */}
      <div className="flex-1 flex flex-col bg-white dark:bg-[#0b1326] text-gray-900 dark:text-[#dae2fd] min-h-screen">
        {/* Top Utility Bar */}
        <div className="flex items-center justify-between px-6 pt-5 pb-2">
          <div className="flex items-center gap-3 lg:hidden">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to home"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 dark:border-white/12 text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <ConnectMeetLogo size="sm" />
          </div>

          <div className="ml-auto flex items-center gap-2">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 dark:border-white/12 bg-white dark:bg-[#131b2e] text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-[#1d2740] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : (
                  <Moon className="h-4 w-4 text-slate-700" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Centered Form Card Area */}
        <div className="flex-1 flex items-center justify-center px-6 py-6 sm:px-8">
          <div className="w-full max-w-md py-4">
            <div className="mb-8">
              <h1 className="font-display text-3xl font-bold text-gray-900 dark:text-white mb-2 tracking-tight">
                {forgotMode
                  ? 'Reset Password'
                  : mode === 'login'
                    ? 'Welcome Back'
                    : 'Create Account'}
              </h1>

              {forgotMode ? (
                <p className="text-sm text-gray-600 dark:text-slate-400">
                  Enter your email and we&apos;ll send you a reset link.{' '}
                  <button
                    type="button"
                    onClick={() => onToggleForgotMode?.(false)}
                    className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    Back to sign in
                  </button>
                </p>
              ) : mode === 'login' ? (
                <p className="text-sm text-gray-600 dark:text-slate-400">
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => onSwitchMode?.('register')}
                    className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    Sign up
                  </button>
                </p>
              ) : (
                <p className="text-sm text-gray-600 dark:text-slate-400">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => onSwitchMode?.('login')}
                    className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    Sign in
                  </button>
                </p>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 leading-relaxed"
              >
                {error}
              </div>
            )}

            {resetSent && forgotMode && (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>Password reset email sent. Check your inbox and spam folder.</span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Full Name (Sign up mode) */}
              {mode === 'register' && !forgotMode && (
                <div>
                  <label
                    htmlFor="auth-full-name"
                    className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-full-name"
                    type="text"
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleInputChange}
                    placeholder="Alex Rivera"
                    className="w-full px-4 py-3 border border-gray-300 dark:border-white/15 rounded-xl bg-white dark:bg-[#131b2e] text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
                    required
                  />
                </div>
              )}

              {/* Email */}
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="Email Address"
                  className="w-full px-4 py-3 border border-gray-300 dark:border-white/15 rounded-xl bg-white dark:bg-[#131b2e] text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
                  required
                />
              </div>

              {/* Password */}
              {!forgotMode && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      value={formData.password}
                      onChange={handleInputChange}
                      placeholder="Password"
                      className="w-full px-4 py-3 pr-12 border border-gray-300 dark:border-white/15 rounded-xl bg-white dark:bg-[#131b2e] text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 hover:bg-gray-100 dark:hover:bg-white/10 rounded-full transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-5 h-5 text-gray-500 dark:text-slate-400" />
                      ) : (
                        <Eye className="w-5 h-5 text-gray-500 dark:text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Confirm Password (Sign up mode) */}
              {mode === 'register' && !forgotMode && (
                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    value={formData.confirmPassword}
                    onChange={handleInputChange}
                    placeholder="Confirm Password"
                    className="w-full px-4 py-3 border border-gray-300 dark:border-white/15 rounded-xl bg-white dark:bg-[#131b2e] text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
                    required
                  />
                </div>
              )}

              {/* Remember Me + Forgot Password (Login mode) */}
              {mode === 'login' && !forgotMode && (
                <div className="flex items-center justify-between">
                  <label className="flex items-center space-x-2 text-sm text-gray-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      name="rememberMe"
                      checked={formData.rememberMe}
                      onChange={handleInputChange}
                      className="w-4 h-4 text-blue-600 border-gray-300 dark:border-white/20 rounded focus:ring-blue-500"
                    />
                    <span>Remember me</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onToggleForgotMode?.(true)}
                    className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              {/* Terms (Register mode) */}
              {mode === 'register' && !forgotMode && (
                <label className="flex items-start gap-2.5 text-xs text-gray-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    name="acceptedTerms"
                    checked={formData.acceptedTerms}
                    onChange={handleInputChange}
                    className="mt-0.5 w-4 h-4 text-blue-600 border-gray-300 dark:border-white/20 rounded focus:ring-blue-500"
                  />
                  <span>
                    I agree to the Meet-Up Terms of Service and privacy handling for meeting records.
                  </span>
                </label>
              )}

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-black dark:bg-[#2563eb] text-white py-3 px-4 rounded-xl font-medium hover:bg-gray-800 dark:hover:bg-blue-600 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading
                  ? 'Please wait...'
                  : forgotMode
                    ? 'Send Reset Link'
                    : mode === 'login'
                      ? 'Sign In'
                      : 'Create Account'}
              </button>

              {!forgotMode && (
                <>
                  {/* Divider */}
                  <div className="relative my-6">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-gray-300 dark:border-white/12" />
                    </div>
                    <div className="relative flex justify-center text-sm">
                      <span className="px-3 bg-white dark:bg-[#0b1326] text-gray-500 dark:text-slate-400">
                        or
                      </span>
                    </div>
                  </div>

                  {/* Social Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={onGoogleSignIn}
                      className="flex items-center justify-center px-3.5 py-3 border border-gray-300 dark:border-white/15 rounded-xl bg-white dark:bg-[#131b2e] hover:bg-gray-50 dark:hover:bg-[#1c2640] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      <svg className="w-5 h-5 mr-2 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                        />
                      </svg>
                      <span className="text-sm font-medium text-gray-700 dark:text-slate-200">
                        Continue with Google
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={onGithubSignIn}
                      className="flex items-center justify-center px-3.5 py-3 border border-gray-300 dark:border-white/15 rounded-xl bg-white dark:bg-[#131b2e] hover:bg-gray-50 dark:hover:bg-[#1c2640] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      <svg
                        className="w-5 h-5 mr-2 shrink-0 text-[#24292f] dark:text-white"
                        fill="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
                      </svg>
                      <span className="text-sm font-medium text-gray-700 dark:text-slate-200">
                        Continue with GitHub
                      </span>
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
