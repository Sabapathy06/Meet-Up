import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Shield,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Trophy,
  Unlock,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { auth } from '../lib/firebase';
import { float32ToPcm16Base64, GaplessPcmPlayer } from '../lib/mediaEngine';
import {
  addRoomNote,
  askQuestion,
  closePoll,
  createBreakoutRoom,
  createPoll,
  deleteBreakoutRoom,
  deletePoll,
  deleteQuestion,
  deleteRoomNote,
  hostUpdateParticipant,
  markQuestionAnswered,
  sendRoomChat,
  subscribeBreakoutRooms,
  subscribePolls,
  subscribeQuestions,
  subscribeRoomNotes,
  updateBreakoutRoom,
  updateOwnPresence,
  updateRoomNote,
  votePoll,
  voteQuestion,
} from '../lib/roomRealtime';
import type {
  RoomBreakout,
  RoomChatMessage,
  RoomNote,
  RoomPoll,
  RoomPresence,
  RoomQuestion,
} from '../types/connectmeet';

interface MeetingActivitiesPanelProps {
  meetingId: string;
  meetingTitle: string;
  roomId: string;
  userId: string;
  displayName: string;
  isHost: boolean;
  isHostOrCoHost: boolean;
  currentBreakout: string;
  transcriptText: string;
  chatMessages: RoomChatMessage[];
  participants?: RoomPresence[];
  onBreakoutChange: (roomName: string) => void;
}

type ActivityTab = 'ai' | 'notes' | 'polls' | 'qa' | 'breakouts';
type VoiceUiState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'paused';

function getPollVoterSelection(raw: number | number[] | undefined): number[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'number') return [raw];
  return [];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-3 py-1.5 text-left cursor-pointer group"
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-800 dark:text-slate-200 group-hover:text-slate-950 dark:group-hover:text-white transition-colors">
          {label}
        </p>
        {description && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{description}</p>
        )}
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
          checked ? 'bg-[#2563eb]' : 'bg-slate-300 dark:bg-white/15'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </span>
    </button>
  );
}

export function MeetingActivitiesPanel({
  meetingTitle,
  roomId,
  userId,
  displayName,
  isHost,
  isHostOrCoHost,
  currentBreakout,
  participants = [],
  onBreakoutChange,
}: MeetingActivitiesPanelProps) {
  const { pushToast } = useApp();
  const [subTab, setSubTab] = useState<ActivityTab>('ai');

  // 1. AI Live Voice Co-Pilot (voice-only status visualizer)
  const [voiceState, setVoiceState] = useState<VoiceUiState>('idle');
  const [liveVoice, setLiveVoice] = useState<'Zephyr' | 'Kore' | 'Puck' | 'Fenrir' | 'Charon'>('Zephyr');
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const voiceMutedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playerRef = useRef<GaplessPcmPlayer | null>(null);
  const speakingTimerRef = useRef<number | null>(null);

  // 2. Clean Collaborative Meeting Notes
  const [notes, setNotes] = useState<RoomNote[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [noteSearch, setNoteSearch] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteBody, setEditingNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [copiedAllNotes, setCopiedAllNotes] = useState(false);
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);

  // 3. Professional Polls with Clickable Voter Breakdown
  const [polls, setPolls] = useState<RoomPoll[]>([]);
  const [pollFilter, setPollFilter] = useState<'active' | 'closed'>('active');
  const [showPollComposer, setShowPollComposer] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollAllowMultiple, setPollAllowMultiple] = useState(false);
  const [pollAnonymous, setPollAnonymous] = useState(false);
  const [pollHideUntilVoted, setPollHideUntilVoted] = useState(false);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [expandedResponsesPollId, setExpandedResponsesPollId] = useState<string | null>(null);

  // 4. Q&A (Thumbs Up & Thumbs Down)
  const [questions, setQuestions] = useState<RoomQuestion[]>([]);
  const [questionInput, setQuestionInput] = useState('');
  const [qaFilter, setQaFilter] = useState<'all' | 'open' | 'answered'>('all');

  // 5. Host-Managed Breakout Rooms
  const [breakoutRooms, setBreakoutRooms] = useState<RoomBreakout[]>([]);
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  useEffect(() => {
    const u1 = subscribePolls(roomId, setPolls);
    const u2 = subscribeQuestions(roomId, setQuestions);
    const u3 = subscribeRoomNotes(roomId, setNotes);
    const u4 = subscribeBreakoutRooms(roomId, setBreakoutRooms);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [roomId]);

  // Keep local breakout room valid if host closes or deletes the room we're in
  useEffect(() => {
    if (!currentBreakout || currentBreakout === 'main') return;
    const match = breakoutRooms.find((r) => r.id === currentBreakout);
    if (!match || !match.isOpen) {
      updateOwnPresence(roomId, userId, { breakoutRoom: 'main' }).catch(() => {});
      onBreakoutChange('main');
    }
  }, [breakoutRooms, currentBreakout, onBreakoutChange, roomId, userId]);

  useEffect(() => {
    voiceMutedRef.current = voiceMuted;
    if (voiceState === 'listening' && voiceMuted) {
      setVoiceState('paused');
      setVoiceLevel(0);
    } else if (voiceState === 'paused' && !voiceMuted) {
      setVoiceState('listening');
    }
  }, [voiceMuted, voiceState]);

  const stopLiveVoice = () => {
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    try {
      processorRef.current?.disconnect();
      inputCtxRef.current?.close().catch(() => {});
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      wsRef.current?.close();
      playerRef.current?.close();
    } catch {
      // Ignore cleanup errors
    }
    processorRef.current = null;
    inputCtxRef.current = null;
    micStreamRef.current = null;
    wsRef.current = null;
    playerRef.current = null;
    setVoiceState('idle');
    setVoiceMuted(false);
    setVoiceLevel(0);
  };

  useEffect(() => {
    return () => stopLiveVoice();
  }, []);

  const startLiveVoice = async () => {
    if (!auth.currentUser) return;
    setVoiceState('connecting');
    setVoiceMuted(false);
    voiceMutedRef.current = false;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/ai-live?token=${encodeURIComponent(idToken)}&title=${encodeURIComponent(meetingTitle)}&voice=${liveVoice}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      const player = new GaplessPcmPlayer();
      playerRef.current = player;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const inputCtx = new AudioCtx({ sampleRate: 16000 });
      inputCtxRef.current = inputCtx;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      ws.onopen = () => {
        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      processor.onaudioprocess = (ev) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (voiceMutedRef.current) {
          setVoiceLevel(0);
          return;
        }
        const samples = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i += 4) {
          sumSq += samples[i] * samples[i];
        }
        const rms = Math.sqrt(sumSq / (samples.length / 4));
        setVoiceLevel(Math.min(1, rms * 6));
        const base64 = float32ToPcm16Base64(samples);
        ws.send(JSON.stringify({ audio: base64 }));
      };

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as {
          status?: string;
          audio?: string;
          interrupted?: boolean;
          error?: string;
        };
        if (msg.status === 'connected') {
          setVoiceState('listening');
        }
        if (msg.audio) {
          player.enqueue(msg.audio);
          setVoiceState('speaking');
          if (speakingTimerRef.current !== null) {
            window.clearTimeout(speakingTimerRef.current);
          }
          speakingTimerRef.current = window.setTimeout(() => {
            setVoiceState((curr) =>
              curr === 'speaking' ? (voiceMutedRef.current ? 'paused' : 'listening') : curr
            );
          }, 850);
        }
        if (msg.interrupted) {
          player.interrupt();
          setVoiceState(voiceMutedRef.current ? 'paused' : 'listening');
        }
        if (msg.error) {
          pushToast('Voice co-pilot error', 'error', msg.error);
          stopLiveVoice();
        }
      };

      ws.onerror = () => {
        pushToast('Voice co-pilot connection interrupted', 'error');
        stopLiveVoice();
      };

      ws.onclose = () => {
        setVoiceState('idle');
        setVoiceLevel(0);
      };
    } catch (err) {
      pushToast(
        'Could not start voice co-pilot',
        'error',
        err instanceof Error ? err.message : undefined
      );
      stopLiveVoice();
    }
  };

  // Notes handlers (pure meeting notes — clean, editable, exportable)
  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim() || savingNote) return;
    setSavingNote(true);
    try {
      await addRoomNote(roomId, userId, displayName, 'note', noteInput);
      setNoteInput('');
    } finally {
      setSavingNote(false);
    }
  };

  const handleStartEditNote = (note: RoomNote) => {
    setEditingNoteId(note.id);
    setEditingNoteBody(note.body);
  };

  const handleSaveEditNote = async (noteId: string) => {
    if (!editingNoteBody.trim()) return;
    await updateRoomNote(roomId, noteId, editingNoteBody);
    setEditingNoteId(null);
    setEditingNoteBody('');
    pushToast('Note updated', 'success');
  };

  const handleCopySingleNote = async (note: RoomNote) => {
    await navigator.clipboard.writeText(note.body).catch(() => {});
    setCopiedNoteId(note.id);
    window.setTimeout(() => {
      setCopiedNoteId((curr) => (curr === note.id ? null : curr));
    }, 1500);
  };

  const filteredNotes = useMemo(() => {
    const q = noteSearch.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) => n.body.toLowerCase().includes(q) || n.authorName.toLowerCase().includes(q)
    );
  }, [notes, noteSearch]);

  const formatNotesMarkdown = () => {
    const lines = [
      `# ${meetingTitle} — Meeting Notes`,
      `Saved ${new Date().toLocaleString()}`,
      '',
      ...notes
        .slice()
        .reverse()
        .map((n) => {
          const time = n.createdAt.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          return `- ${n.body}\n  — ${n.authorName}, ${time}`;
        }),
    ];
    return lines.join('\n');
  };

  const handleCopyAllNotes = async () => {
    if (notes.length === 0) return;
    await navigator.clipboard.writeText(formatNotesMarkdown()).catch(() => {});
    setCopiedAllNotes(true);
    pushToast('All notes copied', 'success');
    window.setTimeout(() => setCopiedAllNotes(false), 1800);
  };

  const handleExportNotes = () => {
    if (notes.length === 0) return;
    const blob = new Blob([formatNotesMarkdown()], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meetingTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'meeting'}-notes.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Resolve participant display name for poll voters
  const participantNameMap = useMemo(() => {
    const map: Record<string, string> = { [userId]: displayName };
    participants.forEach((p) => {
      if (p.userId && p.displayName) {
        map[p.userId] = p.displayName;
      }
    });
    return map;
  }, [participants, userId, displayName]);

  const resolveVoterName = (poll: RoomPoll, uid: string): string => {
    const baseName = poll.voterNames?.[uid] || participantNameMap[uid] || 'Participant';
    return uid === userId ? `${baseName} (You)` : baseName;
  };

  // Poll handlers
  const handleAddPollOption = () => {
    if (pollOptions.length >= 6) return;
    setPollOptions((prev) => [...prev, '']);
  };

  const handleRemovePollOption = (idx: number) => {
    if (pollOptions.length <= 2) return;
    setPollOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || cleanOpts.length < 2) {
      pushToast('Enter a question and at least 2 options', 'error');
      return;
    }
    setCreatingPoll(true);
    try {
      await createPoll(roomId, userId, displayName, pollQuestion, cleanOpts, {
        allowMultiple: pollAllowMultiple,
        isAnonymous: pollAnonymous,
        hideResultsUntilVoted: pollHideUntilVoted,
      });
      setPollQuestion('');
      setPollOptions(['', '']);
      setPollAllowMultiple(false);
      setPollAnonymous(false);
      setPollHideUntilVoted(false);
      setShowPollComposer(false);
      setPollFilter('active');
      pushToast('Poll published', 'success');
    } finally {
      setCreatingPoll(false);
    }
  };

  const handleSharePollResults = async (poll: RoomPoll) => {
    if (!isHost) return;
    const voters = Object.keys(poll.votes || {});
    const totalVoters = voters.length;
    const stats = poll.options.map((label, idx) => {
      const count = voters.filter((uid) =>
        getPollVoterSelection(poll.votes?.[uid]).includes(idx)
      ).length;
      return { label, count, idx };
    });
    const totalSelections = stats.reduce((acc, s) => acc + s.count, 0);
    const denom = poll.allowMultiple ? Math.max(1, totalSelections) : Math.max(1, totalVoters);
    const maxCount = Math.max(0, ...stats.map((s) => s.count));

    const formatLine = (s: { label: string; count: number }) => {
      const pct = totalVoters > 0 ? Math.round((s.count / denom) * 100) : 0;
      const voteWord = s.count === 1 ? 'vote' : 'votes';
      return `${s.label} — ${s.count} ${voteWord} (${pct}%)`;
    };

    const winners = maxCount > 0 ? stats.filter((s) => s.count === maxCount) : [];
    const losers = stats
      .filter((s) => !(maxCount > 0 && s.count === maxCount))
      .sort((a, b) => b.count - a.count || a.idx - b.idx);

    const lines: string[] = [
      `Poll Results: ${poll.question}`,
      `Total Responses: ${totalVoters}`,
    ];

    if (winners.length > 0) {
      lines.push('');
      lines.push(winners.length > 1 ? 'Winning (Tied):' : 'Winning:');
      winners.forEach((w) => lines.push(`• ${formatLine(w)}`));
    }

    if (losers.length > 0) {
      lines.push('');
      lines.push('Losing:');
      losers.forEach((l) => lines.push(`• ${formatLine(l)}`));
    }

    await sendRoomChat(roomId, userId, displayName, lines.join('\n'), 'text');
    pushToast('Poll results shared to chat', 'success');
  };

  const activePollsCount = useMemo(() => polls.filter((p) => !p.isClosed).length, [polls]);
  const closedPollsCount = useMemo(() => polls.filter((p) => p.isClosed).length, [polls]);
  const displayedPolls = useMemo(
    () => polls.filter((p) => (pollFilter === 'active' ? !p.isClosed : p.isClosed)),
    [polls, pollFilter]
  );

  // Q&A handlers
  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionInput.trim()) return;
    await askQuestion(roomId, userId, displayName, questionInput);
    setQuestionInput('');
  };

  const openQuestionsCount = useMemo(() => questions.filter((q) => !q.answered).length, [questions]);
  const sortedFilteredQuestions = useMemo(() => {
    return questions
      .filter((q) => {
        if (qaFilter === 'open') return !q.answered;
        if (qaFilter === 'answered') return q.answered;
        return true;
      })
      .slice()
      .sort((a, b) => {
        if (a.answered !== b.answered) return a.answered ? 1 : -1;
        const scoreA = (a.upvoterIds?.length || 0) - (a.downvoterIds?.length || 0);
        const scoreB = (b.upvoterIds?.length || 0) - (b.downvoterIds?.length || 0);
        return scoreB - scoreA;
      });
  }, [questions, qaFilter]);

  // Breakout Room handlers (Host-only creation & management)
  const handleCreateBreakout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isHostOrCoHost || !newRoomName.trim()) return;
    setCreatingRoom(true);
    try {
      await createBreakoutRoom(roomId, userId, newRoomName, newRoomDesc);
      setNewRoomName('');
      setNewRoomDesc('');
      setShowCreateRoom(false);
      pushToast('Breakout room created', 'success');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleToggleBreakoutOpen = async (room: RoomBreakout) => {
    if (!isHostOrCoHost) return;
    const nextOpen = !room.isOpen;
    await updateBreakoutRoom(roomId, room.id, { isOpen: nextOpen });
    if (!nextOpen) {
      const inside = participants.filter((p) => p.breakoutRoom === room.id);
      await Promise.all(
        inside.map((p) => hostUpdateParticipant(roomId, p.userId, { breakoutRoom: 'main' }).catch(() => {}))
      );
      if (currentBreakout === room.id) {
        onBreakoutChange('main');
      }
    }
    pushToast(nextOpen ? `${room.name} opened` : `${room.name} closed`, 'info');
  };

  const handleDeleteBreakout = async (room: RoomBreakout) => {
    if (!isHostOrCoHost) return;
    const inside = participants.filter((p) => p.breakoutRoom === room.id);
    await Promise.all(
      inside.map((p) => hostUpdateParticipant(roomId, p.userId, { breakoutRoom: 'main' }).catch(() => {}))
    );
    await deleteBreakoutRoom(roomId, room.id);
    if (currentBreakout === room.id) {
      onBreakoutChange('main');
    }
    pushToast(`Deleted ${room.name}`, 'info');
  };

  const handleRecallAllToMain = async () => {
    if (!isHostOrCoHost) return;
    const away = participants.filter((p) => p.breakoutRoom && p.breakoutRoom !== 'main');
    await Promise.all(
      away.map((p) => hostUpdateParticipant(roomId, p.userId, { breakoutRoom: 'main' }).catch(() => {}))
    );
    if (currentBreakout !== 'main') {
      await updateOwnPresence(roomId, userId, { breakoutRoom: 'main' });
      onBreakoutChange('main');
    }
    pushToast('Returned everyone to Main Room', 'info');
  };

  const handleSwitchBreakout = async (roomKey: string, label: string) => {
    await updateOwnPresence(roomId, userId, { breakoutRoom: roomKey });
    onBreakoutChange(roomKey);
    pushToast(`Switched to ${label}`, 'info');
  };

  const participantsByRoom = useMemo(() => {
    const map: Record<string, RoomPresence[]> = { main: [] };
    breakoutRooms.forEach((r) => {
      map[r.id] = [];
    });
    participants.forEach((p) => {
      const key = p.breakoutRoom && map[p.breakoutRoom] ? p.breakoutRoom : 'main';
      map[key].push(p);
    });
    return map;
  }, [participants, breakoutRooms]);

  const anyInBreakout = useMemo(
    () => participants.some((p) => p.breakoutRoom && p.breakoutRoom !== 'main'),
    [participants]
  );

  const liveActive = voiceState !== 'idle';

  return (
    <div className="flex flex-col h-full">
      {/* Sub-navigation bar */}
      <div className="grid grid-cols-5 gap-1 p-2 border-b border-slate-200 dark:border-white/8">
        {(
          [
            ['ai', 'AI', Sparkles, 0],
            ['notes', 'Notes', FileText, notes.length],
            ['polls', 'Polls', BarChart3, activePollsCount],
            ['qa', 'Q&A', HelpCircle, openQuestionsCount],
            ['breakouts', 'Rooms', Layers, breakoutRooms.filter((r) => r.isOpen).length],
          ] as Array<[ActivityTab, string, React.ComponentType<{ className?: string }>, number]>
        ).map(([id, label, Icon, badgeCount]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`relative flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium transition-colors cursor-pointer ${
              subTab === id
                ? 'bg-[#2563eb]/15 text-[#2563eb] dark:text-[#b4c5ff]'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">{label}</span>
            {badgeCount > 0 && subTab !== id && (
              <span className="absolute top-1.5 right-2 h-1.5 w-1.5 rounded-full bg-[#2563eb]" />
            )}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 1. AI VOICE CO-PILOT (CLEAN VOICE-ONLY ASSISTANT) */}
        {subTab === 'ai' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#7c3aed]/25 bg-gradient-to-b from-[#7c3aed]/10 to-[#2563eb]/6 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    MeetUp AI Voice Assistant
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Real-time hands-free voice assistant
                  </p>
                </div>
                <select
                  value={liveVoice}
                  disabled={liveActive}
                  onChange={(e) => setLiveVoice(e.target.value as typeof liveVoice)}
                  aria-label="Co-pilot voice"
                  className="rounded-lg border border-slate-300 dark:border-white/12 bg-white dark:bg-[#0b1326] px-2.5 py-1.5 text-xs text-slate-800 dark:text-white disabled:opacity-50"
                >
                  <option value="Zephyr">Zephyr</option>
                  <option value="Kore">Kore</option>
                  <option value="Puck">Puck</option>
                  <option value="Fenrir">Fenrir</option>
                  <option value="Charon">Charon</option>
                </select>
              </div>

              {/* Voice Status Visualizer */}
              {liveActive ? (
                <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-900/95 dark:bg-[#090f20]/85 px-4 py-6 flex flex-col items-center justify-center gap-3.5 text-center">
                  <div className="relative flex items-center justify-center h-16 w-16">
                    {voiceState === 'listening' && (
                      <span
                        className="absolute inset-0 rounded-full bg-[#2563eb]/30 animate-ping"
                        style={{ animationDuration: '2s' }}
                      />
                    )}
                    {voiceState === 'speaking' && (
                      <span
                        className="absolute inset-0 rounded-full bg-[#7c3aed]/35 animate-ping"
                        style={{ animationDuration: '1.4s' }}
                      />
                    )}
                    <div
                      className={`relative z-10 flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition-transform duration-150 ${
                        voiceState === 'speaking'
                          ? 'bg-gradient-to-br from-[#7c3aed] to-[#2563eb] shadow-purple-500/35'
                          : voiceState === 'paused'
                            ? 'bg-slate-700'
                            : 'bg-gradient-to-br from-[#2563eb] to-[#06b6d4] shadow-blue-500/30'
                      }`}
                      style={{
                        transform:
                          voiceState === 'listening'
                            ? `scale(${1 + voiceLevel * 0.16})`
                            : voiceState === 'speaking'
                              ? 'scale(1.08)'
                              : 'scale(1)',
                      }}
                    >
                      {voiceState === 'connecting' ? (
                        <Loader2 className="h-5 w-5 text-white animate-spin" />
                      ) : voiceState === 'speaking' ? (
                        <Volume2 className="h-5 w-5 text-white" />
                      ) : voiceState === 'paused' ? (
                        <MicOff className="h-5 w-5 text-slate-300" />
                      ) : (
                        <Mic className="h-5 w-5 text-white" />
                      )}
                    </div>
                  </div>

                  {/* Animated equalizer bars */}
                  <div className="flex items-end justify-center gap-1 h-6" aria-hidden="true">
                    {[0.45, 0.8, 1, 0.7, 0.95, 0.65, 0.4].map((weight, idx) => {
                      const heightPct =
                        voiceState === 'speaking'
                          ? Math.round(35 + ((idx % 3) * 22 + 30) * weight)
                          : voiceState === 'listening'
                            ? Math.round(20 + Math.max(0.18, voiceLevel) * 80 * weight)
                            : 18;
                      return (
                        <span
                          key={idx}
                          className={`w-1 rounded-full transition-all duration-150 ${
                            voiceState === 'speaking'
                              ? 'bg-[#c084fc] animate-pulse'
                              : voiceState === 'listening'
                                ? 'bg-[#60a5fa]'
                                : 'bg-slate-600'
                          }`}
                          style={{ height: `${Math.min(100, heightPct)}%` }}
                        />
                      );
                    })}
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-white">
                      {voiceState === 'connecting'
                        ? 'Connecting voice...'
                        : voiceState === 'speaking'
                          ? 'MeetUp AI Assistant is speaking...'
                          : voiceState === 'paused'
                            ? 'Voice paused'
                            : 'Listening...'}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {voiceState === 'speaking'
                        ? 'Speak anytime to interrupt'
                        : voiceState === 'paused'
                          ? 'Unmute to continue speaking'
                          : `Voice: ${liveVoice} · Speak naturally`}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200/80 dark:border-white/8 bg-white/70 dark:bg-[#090f20]/45 px-4 py-5 text-center space-y-2">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#2563eb]/12 text-[#2563eb] dark:text-[#93c5fd]">
                    <Mic className="h-5 w-5" />
                  </div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    Ready to listen
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Start a live voice session to ask questions or brainstorm hands-free during your call.
                  </p>
                </div>
              )}

              {/* Action Controls */}
              {liveActive ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={voiceState === 'connecting'}
                    onClick={() => setVoiceMuted((m) => !m)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                      voiceMuted
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        : 'border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/10'
                    }`}
                  >
                    {voiceMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    {voiceMuted ? 'Resume Mic' : 'Pause Mic'}
                  </button>
                  <button
                    type="button"
                    onClick={stopLiveVoice}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#ef4444] hover:bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    End Voice
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={startLiveVoice}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2563eb] to-[#7c3aed] hover:brightness-110 px-4 py-2.5 text-xs font-semibold text-white transition-all cursor-pointer"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Start Live Voice Conversation
                </button>
              )}
            </div>
          </div>
        )}

        {/* 2. CLEAN COLLABORATIVE MEETING NOTES */}
        {subTab === 'notes' && (
          <div className="space-y-4">
            {/* Header & Utility Actions */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Meeting Notes
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {notes.length === 0
                    ? 'Shared live with everyone in the call'
                    : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} · Synced live`}
                </p>
              </div>
              {notes.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyAllNotes}
                    title="Copy all notes"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {copiedAllNotes ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={handleExportNotes}
                    title="Download notes as Markdown"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3 w-3" />
                    Export
                  </button>
                </div>
              )}
            </div>

            {/* Clean Note Composer */}
            <form
              onSubmit={handleAddNote}
              className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0d162c] p-3 space-y-2.5 focus-within:border-[#2563eb] transition-colors"
            >
              <textarea
                rows={3}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleAddNote(e);
                  }
                }}
                maxLength={1500}
                placeholder="Write a meeting note..."
                className="w-full bg-transparent text-[13px] leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none"
              />
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/6">
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Enter to save · Shift+Enter for new line
                </span>
                <button
                  type="submit"
                  disabled={!noteInput.trim() || savingNote}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] hover:bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Note
                </button>
              </div>
            </form>

            {/* Quick Search when multiple notes exist */}
            {notes.length >= 3 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={noteSearch}
                  onChange={(e) => setNoteSearch(e.target.value)}
                  placeholder="Search notes..."
                  className="w-full rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0d162c] pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                />
                {noteSearch && (
                  <button
                    type="button"
                    onClick={() => setNoteSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Notes List */}
            {notes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/12 px-5 py-10 text-center space-y-2">
                <FileText className="h-6 w-6 mx-auto text-slate-400 dark:text-slate-500" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  No notes yet
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[220px] mx-auto leading-relaxed">
                  Jot down key takeaways and meeting notes here. Everyone in the room sees updates in real time.
                </p>
              </div>
            ) : filteredNotes.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-white/8 px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No notes match &ldquo;{noteSearch}&rdquo;.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredNotes.map((note) => {
                  const canManage = isHostOrCoHost || note.authorId === userId;
                  const isEditing = editingNoteId === note.id;
                  return (
                    <div
                      key={note.id}
                      className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0d162c] p-3.5 space-y-2.5 transition-colors hover:border-slate-300 dark:hover:border-white/18"
                    >
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <textarea
                            rows={3}
                            value={editingNoteBody}
                            onChange={(e) => setEditingNoteBody(e.target.value)}
                            maxLength={1500}
                            autoFocus
                            className="w-full rounded-lg border border-[#2563eb]/50 bg-slate-50 dark:bg-[#091022] px-2.5 py-2 text-[13px] leading-relaxed text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none resize-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(null);
                                setEditingNoteBody('');
                              }}
                              className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!editingNoteBody.trim()}
                              onClick={() => handleSaveEditNote(note.id)}
                              className="rounded-lg bg-[#2563eb] hover:bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="text-[13px] whitespace-pre-wrap break-words leading-relaxed text-slate-900 dark:text-slate-100">
                            {note.body}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/6">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                              {note.authorId === userId ? `${note.authorName} (You)` : note.authorName} ·{' '}
                              {note.createdAt.toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCopySingleNote(note)}
                                title="Copy note"
                                aria-label="Copy note"
                                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer"
                              >
                                {copiedNoteId === note.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditNote(note)}
                                    title="Edit note"
                                    aria-label="Edit note"
                                    className="p-1 rounded-md text-slate-400 hover:text-[#2563eb] dark:hover:text-[#93c5fd] hover:bg-slate-100 dark:hover:bg-white/8 transition-colors cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteRoomNote(roomId, note.id)}
                                    title="Delete note"
                                    aria-label="Delete note"
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 3. PROFESSIONAL LIVE POLLS */}
        {subTab === 'polls' && (
          <div className="space-y-4">
            {/* Header row: Segmented Filter + Create Poll */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-white/[0.05] p-0.5 border border-slate-200 dark:border-white/8">
                <button
                  type="button"
                  onClick={() => setPollFilter('active')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    pollFilter === 'active'
                      ? 'bg-white dark:bg-[#2563eb] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Active ({activePollsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setPollFilter('closed')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    pollFilter === 'closed'
                      ? 'bg-white dark:bg-[#2563eb] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Closed ({closedPollsCount})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowPollComposer((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] hover:bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {showPollComposer ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {showPollComposer ? 'Close' : 'New Poll'}
              </button>
            </div>

            {/* Structured Poll Builder */}
            {showPollComposer && (
              <form
                onSubmit={handleCreatePoll}
                className="rounded-xl border border-[#2563eb]/35 bg-white dark:bg-[#0d162c] p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Create Poll
                  </h4>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {pollOptions.length} of 6 options
                  </span>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Question
                  </label>
                  <input
                    type="text"
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="Ask participants a question..."
                    maxLength={300}
                    className="w-full rounded-lg border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Options
                    </label>
                    {pollOptions.length < 6 && (
                      <button
                        type="button"
                        onClick={handleAddPollOption}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] dark:text-[#93c5fd] hover:underline cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        Add option
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 dark:bg-white/8 text-[11px] font-semibold text-slate-500 dark:text-slate-300 tabular-nums">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) =>
                            setPollOptions((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                          placeholder={`Option ${idx + 1}`}
                          maxLength={120}
                          className="flex-1 rounded-lg border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#091022] px-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                        />
                        {pollOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePollOption(idx)}
                            aria-label={`Remove option ${idx + 1}`}
                            className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Clean Switch Settings */}
                <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-white/8">
                  <ToggleSwitch
                    checked={pollAllowMultiple}
                    onChange={setPollAllowMultiple}
                    label="Allow multiple selections"
                  />
                  <ToggleSwitch
                    checked={pollAnonymous}
                    onChange={setPollAnonymous}
                    label="Anonymous voting"
                    description="Hide voter names from responses"
                  />
                  <ToggleSwitch
                    checked={pollHideUntilVoted}
                    onChange={setPollHideUntilVoted}
                    label="Hide results until voted"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowPollComposer(false)}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-white/12 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingPoll}
                    className="flex-1 rounded-lg bg-[#2563eb] hover:bg-blue-600 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {creatingPoll ? 'Publishing...' : 'Launch Poll'}
                  </button>
                </div>
              </form>
            )}

            {/* Poll List */}
            {displayedPolls.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/12 px-5 py-10 text-center space-y-2">
                <BarChart3 className="h-6 w-6 mx-auto text-slate-400 dark:text-slate-500" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {pollFilter === 'active' ? 'No active polls' : 'No closed polls'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[220px] mx-auto leading-relaxed">
                  {pollFilter === 'active'
                    ? 'Create a poll to collect quick, structured votes from everyone in the call.'
                    : 'Ended polls and their final vote breakdown will appear here.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {displayedPolls.map((poll) => {
                  const voterIds = Object.keys(poll.votes || {});
                  const totalVoters = voterIds.length;
                  const mySelections = getPollVoterSelection(poll.votes?.[userId]);
                  const hasVoted = mySelections.length > 0;
                  const canManage = isHostOrCoHost || poll.creatorId === userId;
                  const showResults =
                    !poll.hideResultsUntilVoted || hasVoted || poll.isClosed || canManage;

                  const optionVoters = poll.options.map((_, idx) =>
                    voterIds.filter((uid) =>
                      getPollVoterSelection(poll.votes?.[uid]).includes(idx)
                    )
                  );
                  const optionCounts = optionVoters.map((list) => list.length);
                  const maxCount = Math.max(0, ...optionCounts);
                  const totalSelections = optionCounts.reduce((acc, n) => acc + n, 0);
                  const isResponsesOpen = expandedResponsesPollId === poll.id;
                  const canInspectVoters = !poll.isAnonymous && totalVoters > 0 && showResults;

                  return (
                    <div
                      key={poll.id}
                      className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0d162c] p-4 space-y-3.5"
                    >
                      {/* Clean Poll Header (Zero pulsing pills) */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <h4 className="text-[13.5px] font-semibold text-slate-900 dark:text-white leading-snug break-words">
                            {poll.question}
                          </h4>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span
                              className={`font-semibold ${
                                poll.isClosed
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {poll.isClosed ? 'Closed' : 'Live'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">By {poll.creatorName}</span>
                            {poll.allowMultiple && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Multiple choice</span>
                              </>
                            )}
                            {poll.isAnonymous && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Anonymous</span>
                              </>
                            )}
                          </div>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => deletePoll(roomId, poll.id)}
                            title="Delete poll"
                            aria-label="Delete poll"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Clean Poll Options with Dedicated Progress Bars */}
                      <div className="space-y-2">
                        {poll.options.map((opt, idx) => {
                          const count = optionCounts[idx];
                          const denom = poll.allowMultiple
                            ? Math.max(1, totalSelections)
                            : Math.max(1, totalVoters);
                          const pct = totalVoters > 0 ? Math.round((count / denom) * 100) : 0;
                          const selected = mySelections.includes(idx);
                          const isWinner = showResults && maxCount > 0 && count === maxCount;

                          return (
                            <button
                              key={idx}
                              type="button"
                              disabled={poll.isClosed}
                              onClick={() =>
                                votePoll(
                                  roomId,
                                  poll.id,
                                  poll.votes || {},
                                  userId,
                                  idx,
                                  Boolean(poll.allowMultiple),
                                  {
                                    voterName: displayName,
                                    currentVoterNames: poll.voterNames,
                                    isAnonymous: Boolean(poll.isAnonymous),
                                  }
                                )
                              }
                              className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors cursor-pointer disabled:cursor-default space-y-2 ${
                                selected
                                  ? 'border-[#2563eb] bg-[#2563eb]/[0.07] dark:bg-[#2563eb]/12'
                                  : isWinner && poll.isClosed
                                    ? 'border-emerald-500/45 bg-emerald-500/[0.06]'
                                    : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] hover:border-slate-300 dark:hover:border-white/20'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className={`flex h-4 w-4 shrink-0 items-center justify-center border transition-colors ${
                                      poll.allowMultiple ? 'rounded-[4px]' : 'rounded-full'
                                    } ${
                                      selected
                                        ? 'border-[#2563eb] bg-[#2563eb] text-white'
                                        : 'border-slate-400/70 dark:border-white/25'
                                    }`}
                                  >
                                    {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                                  </span>
                                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 break-words leading-snug">
                                    {opt}
                                  </span>
                                  {isWinner && (
                                    <Trophy
                                      className={`h-3 w-3 shrink-0 ${
                                        poll.isClosed ? 'text-amber-400' : 'text-amber-400/80'
                                      }`}
                                      aria-label="Leading option"
                                    />
                                  )}
                                </div>
                                {showResults && (
                                  <div className="shrink-0 flex items-baseline gap-1.5 font-mono tabular-nums">
                                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                                      {pct}%
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                      ({count})
                                    </span>
                                  </div>
                                )}
                              </div>

                              {showResults && (
                                <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-white/8 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      isWinner && poll.isClosed
                                        ? 'bg-emerald-500'
                                        : selected
                                          ? 'bg-[#2563eb]'
                                          : isWinner
                                            ? 'bg-[#3b82f6]/80'
                                            : 'bg-slate-400/50 dark:bg-slate-500/50'
                                    }`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {/* Poll Footer: Clickable Responses + Share / End Poll */}
                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-white/8 text-[11px]">
                        {canInspectVoters ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedResponsesPollId((curr) =>
                                curr === poll.id ? null : poll.id
                              )
                            }
                            aria-expanded={isResponsesOpen}
                            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 -ml-2 font-medium transition-colors cursor-pointer tabular-nums ${
                              isResponsesOpen
                                ? 'bg-[#2563eb]/12 text-[#2563eb] dark:text-[#93c5fd]'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            <Users className="h-3.5 w-3.5" />
                            <span>
                              {totalVoters} {totalVoters === 1 ? 'response' : 'responses'}
                            </span>
                            <ChevronDown
                              className={`h-3 w-3 transition-transform duration-200 ${
                                isResponsesOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {totalVoters} {totalVoters === 1 ? 'response' : 'responses'}
                            {poll.isAnonymous && totalVoters > 0
                              ? ' · Anonymous'
                              : !showResults
                                ? ' · Vote to view'
                                : ''}
                          </span>
                        )}

                        <div className="flex items-center gap-3 shrink-0">
                          {isHost && showResults && totalVoters > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSharePollResults(poll)}
                              title="Share results to meeting chat"
                              className="inline-flex items-center gap-1 font-medium text-[#2563eb] dark:text-[#93c5fd] hover:underline cursor-pointer whitespace-nowrap"
                            >
                              <Share2 className="h-3 w-3" />
                              Share
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => closePoll(roomId, poll.id, !poll.isClosed)}
                              className={`font-semibold hover:underline cursor-pointer whitespace-nowrap ${
                                poll.isClosed
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {poll.isClosed ? 'Reopen' : 'End Poll'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Expandable Voter Breakdown (Shown on Clicking "X responses") */}
                      {isResponsesOpen && canInspectVoters && (
                        <div className="pt-3 border-t border-slate-200 dark:border-white/8 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                              Voter Breakdown
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedResponsesPollId(null)}
                              className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              Hide
                            </button>
                          </div>

                          <div className="space-y-2">
                            {poll.options.map((opt, idx) => {
                              const votersForOpt = optionVoters[idx];
                              return (
                                <div key={idx} className="space-y-1">
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                      {opt}
                                    </span>
                                    <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                      {votersForOpt.length}{' '}
                                      {votersForOpt.length === 1 ? 'vote' : 'votes'}
                                    </span>
                                  </div>
                                  {votersForOpt.length === 0 ? (
                                    <p className="text-[11px] text-slate-400 dark:text-slate-500 pl-1">
                                      No votes
                                    </p>
                                  ) : (
                                    <div className="space-y-1 pl-1">
                                      {votersForOpt.map((uid) => {
                                        const voterLabel = resolveVoterName(poll, uid);
                                        return (
                                          <div
                                            key={uid}
                                            className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300"
                                          >
                                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2563eb]/15 text-[10px] font-semibold text-[#2563eb] dark:text-[#93c5fd]">
                                              {getInitials(voterLabel.replace(/\s*\(You\)$/, ''))}
                                            </span>
                                            <span className="truncate">{voterLabel}</span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 4. LIVE Q&A WITH THUMBS UP & THUMBS DOWN */}
        {subTab === 'qa' && (
          <div className="space-y-3.5">
            <form onSubmit={handleAskQuestion} className="flex gap-2">
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                placeholder="Ask a question..."
                className="flex-1 rounded-full border border-slate-300 dark:border-white/12 bg-white dark:bg-[#0b1326]/70 px-3.5 py-2 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!questionInput.trim()}
                className="rounded-full bg-[#2563eb] hover:bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                Ask
              </button>
            </form>

            <div className="flex items-center gap-1">
              {(['all', 'open', 'answered'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setQaFilter(f)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize cursor-pointer ${
                    qaFilter === f
                      ? 'bg-[#2563eb]/15 text-[#2563eb] dark:text-[#b4c5ff]'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {sortedFilteredQuestions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/12 px-4 py-8 text-center">
                <HelpCircle className="h-6 w-6 mx-auto text-slate-400 mb-2" />
                <p className="text-xs text-slate-500">No questions submitted yet.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {sortedFilteredQuestions.map((q) => {
                  const upvoters = q.upvoterIds || [];
                  const downvoters = q.downvoterIds || [];
                  const upvoted = upvoters.includes(userId);
                  const downvoted = downvoters.includes(userId);
                  const canManage = isHostOrCoHost || q.authorId === userId;
                  return (
                    <div
                      key={q.id}
                      className={`rounded-xl border p-3 space-y-2.5 ${
                        q.answered
                          ? 'border-emerald-500/30 bg-emerald-500/5'
                          : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0d162c]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-slate-900 dark:text-white leading-relaxed">
                          {q.text}
                        </p>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => deleteQuestion(roomId, q.id)}
                            aria-label="Delete question"
                            className="p-0.5 text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="truncate">{q.authorName}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              voteQuestion(roomId, q.id, upvoters, downvoters, userId, 'up')
                            }
                            aria-label="Thumbs up"
                            title="Thumbs up"
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition-colors cursor-pointer ${
                              upvoted
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <ThumbsUp className="h-3 w-3" />
                            <span className="tabular-nums">{upvoters.length}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              voteQuestion(roomId, q.id, upvoters, downvoters, userId, 'down')
                            }
                            aria-label="Thumbs down"
                            title="Thumbs down"
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition-colors cursor-pointer ${
                              downvoted
                                ? 'border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                                : 'border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <ThumbsDown className="h-3 w-3" />
                            <span className="tabular-nums">{downvoters.length}</span>
                          </button>

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => markQuestionAnswered(roomId, q.id, !q.answered)}
                              className={`ml-1 font-medium cursor-pointer ${
                                q.answered
                                  ? 'text-emerald-500'
                                  : 'hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {q.answered ? 'Answered' : 'Answer'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 5. HOST-MANAGED BREAKOUT ROOMS (MAIN ROOM FIRST, HOST CREATES ON DEMAND) */}
        {subTab === 'breakouts' && (
          <div className="space-y-3.5">
            {/* Header & Host Action Bar */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                <Shield className="h-3.5 w-3.5 text-[#2563eb]" />
                <span>Meeting Rooms</span>
              </div>
              {isHostOrCoHost && (
                <div className="flex items-center gap-1.5">
                  {anyInBreakout && (
                    <button
                      type="button"
                      onClick={handleRecallAllToMain}
                      title="Return everyone to Main Room"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Recall All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCreateRoom((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] hover:bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    {showCreateRoom ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                    {showCreateRoom ? 'Cancel' : 'New Room'}
                  </button>
                </div>
              )}
            </div>

            {/* Host-only Create Room Form */}
            {isHostOrCoHost && showCreateRoom && (
              <form
                onSubmit={handleCreateBreakout}
                className="rounded-xl border border-[#2563eb]/30 bg-white dark:bg-[#0d162c] p-3 space-y-2.5"
              >
                <input
                  type="text"
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="Room name (e.g. Breakout Room 1)"
                  maxLength={80}
                  className="w-full rounded-lg border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#091022] px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                />
                <input
                  type="text"
                  value={newRoomDesc}
                  onChange={(e) => setNewRoomDesc(e.target.value)}
                  placeholder="Optional topic or purpose..."
                  maxLength={200}
                  className="w-full rounded-lg border border-slate-300 dark:border-white/12 bg-slate-50 dark:bg-[#091022] px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-[#2563eb] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={creatingRoom || !newRoomName.trim()}
                  className="w-full rounded-lg bg-[#2563eb] hover:bg-blue-600 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  {creatingRoom ? 'Creating...' : 'Create Breakout Room'}
                </button>
              </form>
            )}

            {/* Main Room (Always present first) */}
            <div className="space-y-2">
              {(() => {
                const inMain = (currentBreakout || 'main') === 'main';
                const mainMembers = participantsByRoom.main || [];
                return (
                  <div
                    className={`rounded-xl border p-3.5 space-y-2 ${
                      inMain
                        ? 'border-[#2563eb] bg-[#2563eb]/10'
                        : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0d162c]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            Main Room
                          </p>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            <Users className="h-3 w-3" />
                            {mainMembers.length}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Primary meeting floor
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={inMain}
                        onClick={() => handleSwitchBreakout('main', 'Main Room')}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold shrink-0 ${
                          inMain
                            ? 'bg-[#2563eb] text-white cursor-default'
                            : 'border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:border-[#2563eb] cursor-pointer'
                        }`}
                      >
                        {inMain ? 'Current' : 'Return'}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Host-created Breakout Rooms */}
              {breakoutRooms.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/12 px-4 py-6 text-center">
                  <Layers className="h-5 w-5 mx-auto text-slate-400 mb-1.5" />
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    {isHostOrCoHost
                      ? 'No breakout rooms created yet'
                      : 'No breakout rooms active'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {isHostOrCoHost
                      ? 'Click "New Room" above whenever you want to create breakout rooms.'
                      : 'Only the host can create and open breakout rooms.'}
                  </p>
                </div>
              ) : (
                breakoutRooms.map((room) => {
                  const active = currentBreakout === room.id;
                  const membersInRoom = participantsByRoom[room.id] || [];
                  const canJoinRoom = room.isOpen || isHostOrCoHost;
                  return (
                    <div
                      key={room.id}
                      className={`rounded-xl border p-3.5 space-y-2.5 ${
                        active
                          ? 'border-[#7c3aed] bg-[#7c3aed]/12'
                          : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0d162c]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {room.name}
                            </p>
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              <Users className="h-3 w-3" />
                              {membersInRoom.length}
                            </span>
                            {!room.isOpen && (
                              <span className="text-[11px] font-semibold text-amber-500">
                                · Closed
                              </span>
                            )}
                          </div>
                          {room.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {room.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isHostOrCoHost && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleBreakoutOpen(room)}
                                title={room.isOpen ? 'Close room' : 'Open room'}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                              >
                                {room.isOpen ? (
                                  <Unlock className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <Lock className="h-3.5 w-3.5 text-amber-500" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBreakout(room)}
                                title="Delete room"
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {canJoinRoom && (
                            <button
                              type="button"
                              disabled={active}
                              onClick={() => handleSwitchBreakout(room.id, room.name)}
                              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                                active
                                  ? 'bg-[#7c3aed] text-white cursor-default'
                                  : 'border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:border-[#7c3aed] cursor-pointer'
                              }`}
                            >
                              {active ? 'Joined' : 'Join'}
                            </button>
                          )}
                        </div>
                      </div>

                      {membersInRoom.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/70 dark:border-white/8">
                          {membersInRoom.map((m) => (
                            <span
                              key={m.userId}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-white/8 px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-300"
                            >
                              {m.displayName}
                              {isHostOrCoHost && m.userId !== userId && (
                                <button
                                  type="button"
                                  title="Move back to Main Room"
                                  onClick={() =>
                                    hostUpdateParticipant(roomId, m.userId, {
                                      breakoutRoom: 'main',
                                    })
                                  }
                                  className="text-slate-400 hover:text-rose-400 cursor-pointer"
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
