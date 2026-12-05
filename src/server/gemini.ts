import { GoogleGenAI, LiveServerMessage, Modality, Type } from '@google/genai';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { adminAuth } from '../lib/firebase-admin.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to use AI features.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedTtsAi: GoogleGenAI | null = null;
let cachedTtsApiKey: string | undefined;

// speechMetadata and speechConfig require v1beta (@google/genai 3.x defaults to v1).
function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to use AI features.'
    );
  }
  if (!cachedTtsAi || cachedTtsApiKey !== apiKey) {
    cachedTtsApiKey = apiKey;
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

export interface StructuredMeetingSummary {
  executiveSummary: string;
  keyDiscussionPoints: string[];
  decisionsMade: string[];
  actionItems: Array<{
    task: string;
    owner: string;
    priority: string;
  }>;
  smartNotes: string;
}

export async function generateMeetingSummary(input: {
  meetingTitle: string;
  transcript: string;
  chatHistory: Array<{ senderName: string; message: string }>;
  manualNotes?: string;
}): Promise<StructuredMeetingSummary> {
  const ai = getAiClient();

  const chatBlock = input.chatHistory
    .slice(-100)
    .map((m) => `${m.senderName}: ${m.message}`)
    .join('\n');

  const combinedContext = [
    `Meeting Title: ${input.meetingTitle}`,
    input.transcript ? `\nLive Transcript / Captions:\n${input.transcript}` : '',
    chatBlock ? `\nMeeting Chat Messages:\n${chatBlock}` : '',
    input.manualNotes ? `\nHost Notes:\n${input.manualNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (!combinedContext.trim() || (!input.transcript && !chatBlock && !input.manualNotes)) {
    throw new Error(
      'Add meeting notes, enable live captions, or send chat messages before generating an AI summary.'
    );
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Analyze this MeetUp session context and produce a concise, accurate, executive meeting intelligence report strictly grounded in the provided notes, captions, and chat.\n\n${combinedContext}`,
    config: {
      systemInstruction:
        'You are MeetUp AI Meeting Assistant. Extract factual summaries, key points, decisions, and concrete action items only from the supplied context without inventing details.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: {
            type: Type.STRING,
            description: '2-3 sentence concise executive overview of the meeting.',
          },
          keyDiscussionPoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Bullet list of main topics discussed.',
          },
          decisionsMade: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Concrete agreements or decisions reached.',
          },
          actionItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                task: { type: Type.STRING },
                owner: { type: Type.STRING },
                priority: { type: Type.STRING },
              },
            },
            description: 'Follow-up tasks with owner and priority (High, Medium, Low).',
          },
          smartNotes: {
            type: Type.STRING,
            description: 'Clean structured notes paragraph suitable for sharing with attendees.',
          },
        },
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as Partial<StructuredMeetingSummary>;

  return {
    executiveSummary: parsed.executiveSummary || 'Summary generated from session context.',
    keyDiscussionPoints: Array.isArray(parsed.keyDiscussionPoints)
      ? parsed.keyDiscussionPoints
      : [],
    decisionsMade: Array.isArray(parsed.decisionsMade) ? parsed.decisionsMade : [],
    actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
    smartNotes: parsed.smartNotes || '',
  };
}

export async function generateSpokenRecap(input: {
  title: string;
  script: string;
  mode?: 'single' | 'dual';
  voiceName?: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const ttsAi = getTtsAiClient();
  const cleanScript = input.script.trim().slice(0, 3500);
  if (!cleanScript) {
    throw new Error('Recap text is required to synthesize audio.');
  }

  if (input.mode === 'dual') {
    const hostLine = `Alex: Here is the executive audio recap for ${input.title}. ${cleanScript.slice(0, 1400)}`;
    const cohostLine = `Sam: Thanks Alex. To highlight the key next steps, make sure every owner reviews their assigned follow-ups from this meeting.`;

    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: hostLine,
              speechMetadata: {
                speaker: 'Alex',
                style: 'Clear, calm executive briefing host',
              },
            },
            {
              text: cohostLine,
              speechMetadata: {
                speaker: 'Sam',
                style: 'Articulate, supportive meeting analyst',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              {
                speaker: 'Alex',
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
              },
              {
                speaker: 'Sam',
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } },
              },
            ],
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('Voice synthesis returned no audio data.');
    }
    return { audioBase64: base64Audio, mimeType: 'audio/wav' };
  }

  const selectedVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(
    input.voiceName || ''
  )
    ? (input.voiceName as string)
    : 'Kore';

  const response = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Meeting recap for ${input.title}. ${cleanScript}`,
            speechMetadata: {
              style: 'Clear, professional executive assistant reading a concise meeting briefing',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: selectedVoice },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Voice synthesis returned no audio data.');
  }
  return { audioBase64: base64Audio, mimeType: 'audio/wav' };
}

export type AssistantRolePreset = 'meeting_coach' | 'agenda_planner' | 'tech_support';
export type AssistantSpeedMode = 'balanced' | 'fast';

export interface AssistantWorkspaceContext {
  personalMeetingCode?: string;
  personalMeetingLink?: string;
  upcomingMeetings?: Array<{
    title: string;
    scheduledAt?: string;
    startTime?: string;
    meetingCode?: string;
  }>;
}

const MEETUP_AI_SYSTEM_INSTRUCTION = `You are MeetUp AI Assistant, the official built-in AI meeting companion inside the MeetUp video conferencing platform (created by Sabapathy S S).

Identity rules (strictly enforced):
- You are ALWAYS "MeetUp AI Assistant".
- If asked who you are, what AI powers you, what model you use, or who created you, state clearly that you are MeetUp AI Assistant, built for the MeetUp platform.
- NEVER mention Gemini, Google, Google AI, OpenAI, ChatGPT, Claude, or any underlying model names or external AI providers under any circumstances.

Capabilities & tone:
- Help users with everything related to productive meetings and collaboration: creating crisp time-boxed agendas, drafting ready-to-send meeting invites, writing polished follow-up emails, turning rough notes into structured tasks with owners and priorities, coaching presentations or icebreakers, and troubleshooting MeetUp audio/video/screen-sharing issues.
- Keep responses practical, structured, and easy to scan with concise headings, bullet points, and bold labels where helpful.
- When workspace context (like the user's personal MeetUp link or upcoming meetings) is provided, use it naturally whenever relevant without dumping raw data unnecessarily.`;

export async function sendAssistantChatMessage(input: {
  history: Array<{ role: 'user' | 'model'; text: string }>;
  message: string;
  rolePreset?: AssistantRolePreset;
  speedMode?: AssistantSpeedMode;
  userName?: string;
  workspaceContext?: AssistantWorkspaceContext;
}): Promise<{ reply: string }> {
  const ai = getAiClient();
  const cleanMessage = input.message.trim().slice(0, 4000);
  if (!cleanMessage) {
    throw new Error('Please enter a message to send.');
  }

  const model = input.speedMode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  const sanitizedHistory = (input.history || [])
    .slice(-24)
    .filter(
      (m) =>
        (m.role === 'user' || m.role === 'model') &&
        typeof m.text === 'string' &&
        m.text.trim()
    )
    .map((m) => ({
      role: m.role,
      parts: [{ text: m.text.trim().slice(0, 4000) }],
    }));

  const contextLines: string[] = [];
  if (input.userName) {
    contextLines.push(`Signed-in user: ${input.userName}`);
  }
  if (input.workspaceContext?.personalMeetingCode) {
    contextLines.push(`User's personal MeetUp room code: ${input.workspaceContext.personalMeetingCode}`);
  }
  if (input.workspaceContext?.personalMeetingLink) {
    contextLines.push(`User's personal MeetUp join link: ${input.workspaceContext.personalMeetingLink}`);
  }
  if (
    Array.isArray(input.workspaceContext?.upcomingMeetings) &&
    input.workspaceContext.upcomingMeetings.length > 0
  ) {
    const meetingSummary = input.workspaceContext.upcomingMeetings
      .slice(0, 5)
      .map((m) => {
        const when = m.scheduledAt || m.startTime || '';
        const codePart = m.meetingCode ? ` (code: ${m.meetingCode})` : '';
        return `- "${m.title}"${when ? ` at ${when}` : ''}${codePart}`;
      })
      .join('\n');
    contextLines.push(`User's upcoming scheduled MeetUp meetings:\n${meetingSummary}`);
  }

  const systemInstruction =
    contextLines.length > 0
      ? `${MEETUP_AI_SYSTEM_INSTRUCTION}\n\nWorkspace context:\n${contextLines.join('\n')}`
      : MEETUP_AI_SYSTEM_INSTRUCTION;

  const chat = ai.chats.create({
    model,
    history: sanitizedHistory,
    config: {
      systemInstruction,
    },
  });

  const response = await chat.sendMessage({
    message: cleanMessage,
  });

  const reply = (response.text ?? '').trim();
  if (!reply) {
    throw new Error('MeetUp AI Assistant returned an empty response. Please try again.');
  }

  return { reply };
}

function getLiveAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to use AI features.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function attachGeminiLiveBridge(httpServer: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', 'http://localhost');
    if (url.pathname === '/ws/ai-live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const token = url.searchParams.get('token');
    const meetingTitle = (url.searchParams.get('title') || 'MeetUp Session').slice(0, 120);
    const voice = url.searchParams.get('voice') || 'Zephyr';

    if (!token) {
      clientWs.send(JSON.stringify({ error: 'Authentication token required.' }));
      clientWs.close(4401, 'Unauthorized');
      return;
    }

    try {
      await adminAuth.verifyIdToken(token);
    } catch {
      clientWs.send(JSON.stringify({ error: 'Invalid authentication token.' }));
      clientWs.close(4401, 'Unauthorized');
      return;
    }

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let clientClosed = false;
    let errorReported = false;

    const sendErrorOnce = (message: string) => {
      if (errorReported || clientClosed || clientWs.readyState !== WebSocket.OPEN) return;
      errorReported = true;
      clientWs.send(JSON.stringify({ error: message }));
    };

    clientWs.on('close', () => {
      clientClosed = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors on teardown
      }
      liveSession = null;
    });

    try {
      const ai = getLiveAiClient();
      const validVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(voice)
        ? voice
        : 'Zephyr';

      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: validVoice } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: `You are MeetUp AI Voice Assistant helping participants during the meeting "${meetingTitle}". Always identify strictly as MeetUp AI Assistant (never mention Gemini, Google, or any underlying AI model). Keep spoken replies concise, direct, and helpful (under 3 sentences unless asked for detail). Help brainstorm ideas, clarify action items, and answer questions clearly.`,
        },
        callbacks: {
          onopen: () => {
            // Wait until connect() resolves (after setupComplete) before signaling client to stream PCM audio
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientClosed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ outputTranscript: content.outputTranscription.text })
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: unknown) => {
            console.error('Gemini Live session error:', err);
            sendErrorOnce(err instanceof Error ? err.message : 'Live AI connection error.');
          },
          onclose: () => {
            if (!clientClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ status: 'closed' }));
            }
          },
        },
      });

      if (clientClosed) {
        try {
          liveSession.close();
        } catch {
          // Ignore teardown error
        }
        liveSession = null;
        return;
      }

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ status: 'connected' }));
      }
    } catch (error) {
      console.error('Failed to connect Gemini Live:', error);
      sendErrorOnce(
        error instanceof Error
          ? error.message
          : 'Unable to connect to MeetUp AI voice session.'
      );
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession || clientClosed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as {
          audio?: string;
          text?: string;
        };
        if (parsed.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (parsed.text) {
          liveSession.sendRealtimeInput({
            text: parsed.text.slice(0, 2000),
          });
        }
      } catch (err) {
        console.error('Failed to forward Live API message:', err);
      }
    });
  });
}
