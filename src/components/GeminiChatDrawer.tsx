import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  Copy,
  ListChecks,
  Loader2,
  Mail,
  Mic,
  MicOff,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import type { ScheduledMeetingRecord } from '../types/connectmeet';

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

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionResultEvent {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#0f2350] dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[#0f2350]/8 dark:bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-[#1d4ed8] dark:text-[#93c5fd]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

function FormattedAssistantMessage({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; content: string; marker?: string }> = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    if (isOrdered) {
      blocks.push(
        <ol key={`${keyPrefix}-ol`} className="space-y-1.5 pl-4 list-decimal">
          {listItems.map((item, i) => (
            <li key={i} className="leading-relaxed">
              {renderInlineFormatting(item.content)}
            </li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul key={`${keyPrefix}-ul`} className="space-y-1.5">
          {listItems.map((item, i) => (
            <li key={i} className="flex items-start gap-2 leading-relaxed">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#2563eb] dark:bg-[#93c5fd] shrink-0" />
              <span className="min-w-0">{renderInlineFormatting(item.content)}</span>
            </li>
          ))}
        </ul>
      );
    }
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList(`empty-${idx}`);
      return;
    }

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      flushList(`h-${idx}`);
      blocks.push(
        <p
          key={`h-${idx}`}
          className="font-display text-xs font-bold uppercase tracking-wide text-[#1d4ed8] dark:text-[#93c5fd] pt-1"
        >
          {renderInlineFormatting(headingMatch[1])}
        </p>
      );
      return;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) {
        flushList(`sw-${idx}`);
      }
      listItems.push({ ordered: false, content: bulletMatch[1] });
      return;
    }

    const orderedMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) {
        flushList(`sw-${idx}`);
      }
      listItems.push({ ordered: true, marker: orderedMatch[1], content: orderedMatch[2] });
      return;
    }

    flushList(`p-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInlineFormatting(trimmed)}
      </p>
    );
  });

  flushList('end');

  return <div className="space-y-2">{blocks}</div>;
}

const STARTER_PROMPTS = [
  'Create a 30-minute sprint planning agenda with time allocations',
  'Draft a concise follow-up email after a client project kickoff',
  'Turn rough meeting notes into action items with owners and priorities',
];

export function GeminiChatDrawer({ open, onClose }: GeminiChatDrawerProps) {
  const { profile, settings, pushToast } = useApp();
  const speedMode = settings?.aiPreferences?.defaultAssistantSpeed || 'balanced';

  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedThread, setCopiedThread] = useState(false);
  const [upcomingMeetings, setUpcomingMeetings] = useState<ScheduledMeetingRecord[]>([]);
  const [isDictating, setIsDictating] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  // Lazily fetch upcoming meetings when drawer opens so MeetUp AI Assistant can help prep & invite
  useEffect(() => {
    if (!open) return;
    let active = true;
    api
      .listSchedules()
      .then((res) => {
        if (!active) return;
        const now = Date.now();
        const upcoming = (res.schedules || [])
          .filter(
            (s) =>
              s.status === 'scheduled' &&
              new Date(s.scheduledAt).getTime() >= now - 15 * 60_000
          )
          .sort(
            (a, b) =>
              new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()
          )
          .slice(0, 5);
        setUpcomingMeetings(upcoming);
      })
      .catch(() => {
        // Non-fatal: assistant works without upcoming schedule context
      });
    return () => {
      active = false;
    };
  }, [open]);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input, open]);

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
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setIsDictating(false);
    };
  }, [open, onClose]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  if (!open) return null;

  const personalMeetingCode = profile?.personalMeetingCode || '';
  const personalMeetingLink =
    personalMeetingCode && typeof window !== 'undefined'
      ? `${window.location.origin}/?join=${personalMeetingCode}`
      : '';

  const buildWorkspaceContext = () => ({
    personalMeetingCode: personalMeetingCode || undefined,
    personalMeetingLink: personalMeetingLink || undefined,
    upcomingMeetings:
      upcomingMeetings.length > 0
        ? upcomingMeetings.map((m) => ({
            title: m.title,
            scheduledAt: new Date(m.scheduledAt).toLocaleString([], {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }),
          }))
        : undefined,
  });

  const handleSend = async (
    overrideText?: string,
    overrideHistory?: Array<{ role: 'user' | 'model'; text: string }>
  ) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    setError(null);
    if (!overrideText) setInput('');

    const historySnapshot =
      overrideHistory ?? messages.map((m) => ({ role: m.role, text: m.text }));

    if (!overrideHistory) {
      const userTurn: ChatTurn = {
        id: `u_${Date.now()}`,
        role: 'user',
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, userTurn]);
    }

    setSending(true);
    try {
      const res = await api.sendAiChat({
        history: historySnapshot,
        message: text,
        speedMode,
        workspaceContext: buildWorkspaceContext(),
      });

      const modelTurn: ChatTurn = {
        id: `m_${Date.now()}`,
        role: 'model',
        text: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, modelTurn]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach MeetUp AI Assistant.');
    } finally {
      setSending(false);
    }
  };

  const handleRegenerateLast = () => {
    if (sending || messages.length < 2) return;
    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role !== 'model') return;
    const prevUser = messages[messages.length - 2];
    if (!prevUser || prevUser.role !== 'user') return;

    const historyBeforeUser = messages.slice(0, -2).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => prev.slice(0, -1));
    void handleSend(prevUser.text, historyBeforeUser);
  };

  const handleCopyMessage = async (msg: ChatTurn) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === msg.id ? null : current));
      }, 1800);
    } catch {
      pushToast('Copy failed', 'error', 'Clipboard access is unavailable in this browser.');
    }
  };

  const handleCopyConversation = async () => {
    if (messages.length === 0) return;
    const transcript = messages
      .map((m) => `${m.role === 'user' ? 'You' : 'MeetUp AI Assistant'}: ${m.text}`)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(transcript);
      setCopiedThread(true);
      window.setTimeout(() => setCopiedThread(false), 1800);
    } catch {
      pushToast('Copy failed', 'error', 'Clipboard access is unavailable in this browser.');
    }
  };

  const toggleDictation = () => {
    if (isDictating) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setIsDictating(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    try {
      const recognition = new Ctor();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onresult = (event) => {
        let spoken = '';
        for (let i = 0; i < event.results.length; i += 1) {
          spoken += event.results[i][0]?.transcript || '';
        }
        const trimmed = spoken.trim();
        if (trimmed) {
          setInput((prev) => (prev.trim() ? `${prev.trim()} ${trimmed}` : trimmed));
          inputRef.current?.focus();
        }
      };
      recognition.onerror = () => setIsDictating(false);
      recognition.onend = () => setIsDictating(false);
      recognitionRef.current = recognition;
      setIsDictating(true);
      recognition.start();
    } catch {
      setIsDictating(false);
    }
  };

  const prefillPrompt = (template: string) => {
    setInput(template);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(template.length, template.length);
      }
    });
  };

  const quickTools = [
    {
      id: 'agenda',
      label: 'Agenda',
      icon: ListChecks,
      onClick: () => prefillPrompt('Build a 30-minute timed agenda for: '),
    },
    {
      id: 'invite',
      label: 'Invite',
      icon: Calendar,
      onClick: () =>
        personalMeetingLink
          ? void handleSend(
              'Draft a short, friendly meeting invite message I can paste into chat or email, including my personal MeetUp room link.'
            )
          : prefillPrompt('Draft a short meeting invite message for: '),
    },
    {
      id: 'followup',
      label: 'Follow-up',
      icon: Mail,
      onClick: () => prefillPrompt('Write a clear follow-up email from these notes:\n'),
    },
    {
      id: 'tasks',
      label: 'Notes → Tasks',
      icon: CheckSquare,
      onClick: () =>
        prefillPrompt('Extract action items with owners and priorities from these notes:\n'),
    },
    {
      id: 'troubleshoot',
      label: 'Call Fix',
      icon: Wrench,
      onClick: () =>
        void handleSend(
          'Give me a quick step-by-step checklist to fix microphone, camera, or screen-share audio issues in MeetUp.'
        ),
    },
  ];

  const nextMeeting = upcomingMeetings[0];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="MeetUp AI Assistant"
    >
      <div
        className="fixed inset-0 bg-[#0f2350]/25 dark:bg-black/55 backdrop-blur-xs"
        onClick={onClose}
      />

      <aside
        aria-label="MeetUp AI Assistant"
        className="relative z-10 flex h-dvh w-full max-w-md flex-col border-l border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#0e162a] text-[#0f2350] dark:text-[#dae2fd] shadow-2xl pb-[env(safe-area-inset-bottom)]"
      >
        {/* Clean Single-Brand Header */}
        <div className="flex items-center justify-between border-b border-[#0f2350]/8 dark:border-white/8 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2563eb] text-white shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-[#0f2350] dark:text-white truncate">
                MeetUp AI Assistant
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Your built-in meeting companion
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyConversation()}
                  title="Copy conversation"
                  aria-label="Copy conversation"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
                >
                  {copiedThread ? (
                    <Check className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setError(null);
                  }}
                  title="New chat"
                  aria-label="New chat"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close MeetUp AI Assistant"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#0f2350] dark:hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Conversation Thread */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="py-4 space-y-5">
              <div className="rounded-2xl border border-[#0f2350]/8 dark:border-white/8 bg-[#f8fafd] dark:bg-[#131b2e]/70 p-4 space-y-1.5">
                <p className="text-sm font-semibold text-[#0f2350] dark:text-white">
                  Hi{profile?.fullName ? `, ${profile.fullName.split(' ')[0]}` : ''}! How can I help with your meetings?
                </p>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Plan agendas, draft invites with your room link, turn notes into tasks, write follow-ups, or troubleshoot calls.
                </p>
              </div>

              {nextMeeting && (
                <button
                  type="button"
                  onClick={() =>
                    void handleSend(
                      `Help me prepare a concise agenda and 3 key questions for my upcoming meeting "${nextMeeting.title}".`
                    )
                  }
                  className="w-full text-left rounded-xl border border-[#2563eb]/25 bg-blue-50/50 dark:bg-[#2563eb]/12 px-4 py-3 hover:border-[#2563eb]/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-[#2563eb] dark:text-[#93c5fd]">
                    <Calendar className="h-3.5 w-3.5 shrink-0" />
                    <span>Prep for your next meeting</span>
                  </div>
                  <p className="text-xs font-semibold text-[#0f2350] dark:text-white mt-1 truncate">
                    {nextMeeting.title}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {new Date(nextMeeting.scheduledAt).toLocaleString([], {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </button>
              )}

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Try asking
                </p>
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="w-full text-left rounded-xl border border-[#0f2350]/10 dark:border-white/10 bg-white dark:bg-[#131b2e] px-3.5 py-2.5 text-xs text-[#0f2350] dark:text-slate-200 hover:border-[#2563eb]/45 hover:bg-blue-50/40 dark:hover:bg-[#1a2540] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isLastModel = msg.role === 'model' && idx === messages.length - 1;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-[#2563eb] text-white rounded-br-md whitespace-pre-wrap leading-relaxed'
                        : 'bg-[#f1f5fb] dark:bg-[#131b2e] text-[#0f2350] dark:text-slate-100 border border-[#0f2350]/8 dark:border-white/8 rounded-bl-md'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      msg.text
                    ) : (
                      <FormattedAssistantMessage text={msg.text} />
                    )}
                  </div>

                  <div className="mt-1.5 px-1 flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                    <span>
                      {msg.role === 'user' ? 'You' : 'MeetUp AI Assistant'} · {msg.timestamp}
                    </span>
                    {msg.role === 'model' && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-[#0f2350] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer"
                          aria-label="Copy response"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        {isLastModel && !sending && (
                          <button
                            type="button"
                            onClick={handleRegenerateLast}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-[#0f2350] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer"
                            aria-label="Regenerate response"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-start">
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#0f2350]/8 dark:border-white/8 bg-[#f1f5fb] dark:bg-[#131b2e] px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
                <span>MeetUp AI Assistant is thinking...</span>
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

        {/* Quick Tools + Polished Single-Border Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="border-t border-[#0f2350]/8 dark:border-white/8 px-4 pt-3 pb-4 bg-white dark:bg-[#0e162a] space-y-2.5"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {quickTools.map(({ id, label, icon: Icon, onClick }) => (
              <button
                key={id}
                type="button"
                disabled={sending}
                onClick={onClick}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f2350]/10 dark:border-white/10 bg-[#f8fafd] dark:bg-[#131b2e] px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-[#2563eb]/45 hover:text-[#1d4ed8] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <Icon className="h-3 w-3 text-[#2563eb] dark:text-[#93c5fd] shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-end gap-2 rounded-2xl border border-[#0f2350]/14 dark:border-white/12 bg-[#f8fafd] dark:bg-[#131b2e] px-3 py-2 transition-colors focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-[#2563eb]/20">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask MeetUp AI Assistant..."
              aria-label="Message MeetUp AI Assistant"
              className="flex-1 resize-none border-0 bg-transparent py-1.5 text-sm leading-relaxed text-[#0f2350] dark:text-white placeholder:text-slate-400 outline-none focus:outline-none focus-visible:outline-none ring-0 focus:ring-0 max-h-32"
            />
            {speechSupported && (
              <button
                type="button"
                onClick={toggleDictation}
                disabled={sending}
                title={isDictating ? 'Stop voice input' : 'Voice input'}
                aria-label={isDictating ? 'Stop voice input' : 'Dictate with microphone'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  isDictating
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-[#0f2350] dark:hover:text-white'
                }`}
              >
                {isDictating ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2563eb] text-white hover:bg-[#1d4ed8] transition-colors disabled:opacity-45 cursor-pointer"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
