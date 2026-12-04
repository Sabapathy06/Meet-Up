import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, RotateCcw, Send, Sparkles, X, Zap } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';

type RolePreset = 'meeting_coach' | 'agenda_planner' | 'tech_support';
type SpeedMode = 'balanced' | 'fast';

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
}

interface GeminiChatDrawerProps {
  open: boolean;
  onClose: () => void;
}

const ROLE_OPTIONS: Array<{ id: RolePreset; label: string; description: string }> = [
  {
    id: 'meeting_coach',
    label: 'Meeting Assistant',
    description: 'Prep talking points, follow-up emails, and team discussions.',
  },
  {
    id: 'agenda_planner',
    label: 'Agenda Planner',
    description: 'Structure time-boxed agendas and clear action items.',
  },
  {
    id: 'tech_support',
    label: 'Quick Helper',
    description: 'Fast answers for hosting, scheduling, and presenting audio.',
  },
];

const STARTER_PROMPTS: Record<RolePreset, string[]> = {
  meeting_coach: [
    'Draft a short follow-up email after a product review call',
    'Suggest 5 icebreaker questions for a remote engineering team',
    'How should I structure a 15-minute client kickoff meeting?',
  ],
  agenda_planner: [
    'Create a 30-minute sprint planning agenda for 6 people',
    'Turn these topics into a timed agenda: roadmap, Q3 risks, hiring',
    'Write an action-item checklist template for weekly standups',
  ],
  tech_support: [
    'How do I share a browser tab with audio in MeetUp?',
    'Checklist to test camera and mic before an important call',
    'Best practices for presenting video smoothly on screen share',
  ],
};

export function GeminiChatDrawer({ open, onClose }: GeminiChatDrawerProps) {
  const { settings } = useApp();
  const [rolePreset, setRolePreset] = useState<RolePreset>(
    settings?.aiPreferences?.defaultAssistantRole || 'meeting_coach'
  );
  const [speedMode, setSpeedMode] = useState<SpeedMode>(
    settings?.aiPreferences?.defaultAssistantSpeed || 'balanced'
  );
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (settings?.aiPreferences?.defaultAssistantRole) {
      setRolePreset(settings.aiPreferences.defaultAssistantRole);
    }
    if (settings?.aiPreferences?.defaultAssistantSpeed) {
      setSpeedMode(settings.aiPreferences.defaultAssistantSpeed);
    }
  }, [
    settings?.aiPreferences?.defaultAssistantRole,
    settings?.aiPreferences?.defaultAssistantSpeed,
  ]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    if (window.innerWidth < 768) {
      document.body.style.overflow = 'hidden';
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
      window.clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  if (!open) return null;

  const activeRole = ROLE_OPTIONS.find((r) => r.id === rolePreset) || ROLE_OPTIONS[0];

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    setError(null);
    if (!overrideText) setInput('');

    const historySnapshot = messages.map((m) => ({ role: m.role, text: m.text }));
    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userTurn]);
    setSending(true);

    try {
      const res = await api.sendAiChat({
        history: historySnapshot,
        message: text,
        rolePreset,
        speedMode,
      });

      const modelTurn: ChatTurn = {
        id: `m_${Date.now()}`,
        role: 'model',
        text: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, modelTurn]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach MeetUp Assistant.');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex justify-end" role="dialog" aria-modal="true" aria-label="MeetUp AI Assistant">
      <div
        className="fixed inset-0 bg-[#0f2350]/25 dark:bg-black/55 backdrop-blur-xs"
        onClick={onClose}
      />

      <aside
        aria-label="MeetUp AI Assistant"
        className="relative z-10 flex h-dvh w-full max-w-md flex-col border-l border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#0e162a] text-[#0f2350] dark:text-[#dae2fd] shadow-2xl pb-[env(safe-area-inset-bottom)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#0f2350]/8 dark:border-white/8 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2563eb]/12 dark:bg-[#2563eb]/20 text-[#2563eb] dark:text-[#b4c5ff] shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-[#0f2350] dark:text-white truncate">
                MeetUp Assistant
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {activeRole.label}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                title="Clear conversation"
                aria-label="Clear conversation"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close assistant"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Role & Speed Controls */}
        <div className="border-b border-[#0f2350]/8 dark:border-white/8 px-5 py-3 space-y-2.5 bg-[#f8fafd] dark:bg-[#0b1326]/60">
          <div className="flex items-center gap-1 rounded-lg bg-[#edf2f9] dark:bg-[#131b2e] p-1">
            {ROLE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRolePreset(opt.id)}
                className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                  rolePreset === opt.id
                    ? 'bg-white dark:bg-[#2563eb] text-[#0f2350] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0f2350] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 truncate">
              {activeRole.description}
            </span>
            <div className="inline-flex items-center gap-1 rounded-md bg-[#edf2f9] dark:bg-[#131b2e] p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setSpeedMode('balanced')}
                className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  speedMode === 'balanced'
                    ? 'bg-white dark:bg-[#1d2740] text-[#0f2350] dark:text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Balanced
              </button>
              <button
                type="button"
                onClick={() => setSpeedMode('fast')}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  speedMode === 'fast'
                    ? 'bg-white dark:bg-[#1d2740] text-[#0f2350] dark:text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Zap className="h-3 w-3" />
                Fast
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Conversation Thread */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="py-6 space-y-4">
              <div className="flex items-start gap-3 rounded-2xl border border-[#0f2350]/8 dark:border-white/8 bg-[#f8fafd] dark:bg-[#131b2e]/70 p-4">
                <Bot className="h-5 w-5 text-[#2563eb] dark:text-[#b4c5ff] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <p className="font-semibold text-[#0f2350] dark:text-white mb-1">
                    Ready to help with your meetings
                  </p>
                  <p>
                    Ask follow-up questions across a full conversation—plan agendas, polish notes,
                    or troubleshoot your setup.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Try asking
                </p>
                {STARTER_PROMPTS[rolePreset].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="w-full text-left rounded-xl border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] px-3.5 py-2.5 text-xs text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb]/40 hover:bg-blue-50/40 dark:hover:bg-[#1a2540] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#2563eb] text-white rounded-br-md'
                      : 'bg-[#f1f5fb] dark:bg-[#131b2e] text-[#0f2350] dark:text-slate-100 border border-[#0f2350]/8 dark:border-white/8 rounded-bl-md'
                  }`}
                >
                  {msg.text}
                </div>
                <span className="mt-1 px-1 text-[11px] text-slate-400 tabular-nums">
                  {msg.role === 'user' ? 'You' : activeRole.label} · {msg.timestamp}
                </span>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-start">
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#0f2350]/8 dark:border-white/8 bg-[#f1f5fb] dark:bg-[#131b2e] px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
                <span>Thinking...</span>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          <div ref={threadEndRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="border-t border-[#0f2350]/8 dark:border-white/8 p-4 bg-white dark:bg-[#0e162a]"
        >
          <div className="flex items-end gap-2 rounded-2xl border border-[#0f2350]/12 dark:border-white/12 bg-[#f8fafd] dark:bg-[#131b2e] p-2 focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-[#2563eb]/20">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask MeetUp Assistant anything..."
              className="flex-1 resize-none bg-transparent px-2 py-1 text-sm text-[#0f2350] dark:text-white placeholder:text-slate-400 focus:outline-none max-h-32"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2563eb] text-white hover:bg-[#1d4ed8] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
