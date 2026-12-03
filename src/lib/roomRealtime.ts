import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  getDocs,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  LiveUserProfile,
  MeetingRecord,
  RoomBreakout,
  RoomChatMessage,
  RoomDoc,
  RoomNote,
  RoomNoteCategory,
  RoomPoll,
  RoomPresence,
  RoomQuestion,
  WaitingRoomRequest,
  WhiteboardStroke,
} from '../types/connectmeet';

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function canUseFirestore(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}

const inFlightRoomEnsure = new Map<string, Promise<void>>();
const inFlightPresenceJoin = new Map<string, Promise<void>>();

/**
 * Sync the authenticated user's public display profile (name, photo URL, default avatar)
 * to Firestore `/users/{uid}` so all active meetings reflect changes in real time.
 */
export async function syncUserProfileToFirestore(profile: {
  id: string;
  fullName: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  defaultAvatar?: string | null;
}): Promise<void> {
  if (!canUseFirestore() || auth.currentUser?.uid !== profile.id) return;
  const ref = doc(db, 'users', profile.id);
  const safeFullName = (profile.fullName?.trim() || 'Meet-Up User').slice(0, 80);
  const safeDisplayName = (profile.displayName?.trim() || safeFullName).slice(0, 80);
  const safeAvatarUrl = (profile.avatarUrl?.trim() || '').slice(0, 500);
  const safeDefaultAvatar = (profile.defaultAvatar?.trim() || '').slice(0, 64);

  try {
    await setDoc(ref, {
      userId: profile.id,
      fullName: safeFullName,
      displayName: safeDisplayName,
      avatarUrl: safeAvatarUrl,
      defaultAvatar: safeDefaultAvatar,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Best-effort real-time sync; PostgreSQL remains the authoritative database
    console.warn('Firestore profile sync skipped:', error instanceof Error ? error.message : error);
  }
}

/**
 * Subscribe in real time to `/users/{uid}` docs for a bounded list of active meeting participants.
 * Uses direct document listeners (`get` permission) without ever listing the `/users` collection.
 */
export function subscribeUserProfiles(
  userIds: string[],
  onUpdate: (profiles: Record<string, LiveUserProfile>) => void
): () => void {
  if (!canUseFirestore()) {
    onUpdate({});
    return () => {};
  }
  const uniqueIds = Array.from(new Set(userIds.filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))));
  if (uniqueIds.length === 0) {
    onUpdate({});
    return () => {};
  }

  const state: Record<string, LiveUserProfile> = {};
  const emit = () => {
    onUpdate({ ...state });
  };

  const unsubscribers = uniqueIds.map((uid) =>
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          state[uid] = snap.data() as LiveUserProfile;
        } else {
          delete state[uid];
        }
        emit();
      },
      () => {
        // Ignore transient permission/network glitches for individual profile docs
      }
    )
  );

  return () => {
    unsubscribers.forEach((unsub) => unsub());
  };
}

export async function ensureFirestoreRoom(meeting: MeetingRecord): Promise<void> {
  if (!canUseFirestore() || !auth.currentUser) return;
  if (meeting.hostId !== auth.currentUser.uid) return;
  if (meeting.status === 'ended') return;

  const roomId = meeting.roomName;
  const existingPromise = inFlightRoomEnsure.get(roomId);
  if (existingPromise) return existingPromise;

  const path = `rooms/${roomId}`;
  const ref = doc(db, 'rooms', roomId);
  const safeTitle = (meeting.title?.trim() || 'Meet-Up Meeting').slice(0, 140);
  const rawCode = meeting.meetingCode?.trim() || roomId;
  const safeMeetingCode = (rawCode.length >= 3 ? rawCode : roomId).slice(0, 32);

  const task = (async () => {
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          tx.set(ref, {
            roomId,
            meetingCode: safeMeetingCode,
            title: safeTitle,
            hostId: meeting.hostId,
            coHostIds: [],
            status: 'active',
            isLocked: Boolean(meeting.isLocked),
            isPrivate: Boolean(meeting.isPrivate),
            allowChat: meeting.allowChat !== false,
            allowScreenShare: meeting.allowScreenShare !== false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      inFlightRoomEnsure.delete(roomId);
    }
  })();

  inFlightRoomEnsure.set(roomId, task);
  return task;
}

export function subscribeRoom(roomId: string, onUpdate: (room: RoomDoc | null) => void) {
  if (!canUseFirestore()) {
    onUpdate(null);
    return () => {};
  }
  const path = `rooms/${roomId}`;
  return onSnapshot(
    doc(db, 'rooms', roomId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(snap.data() as RoomDoc);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function updateFirestoreRoom(
  roomId: string,
  updates: Partial<
    Pick<
      RoomDoc,
      'title' | 'hostId' | 'coHostIds' | 'status' | 'isLocked' | 'isPrivate' | 'allowChat' | 'allowScreenShare' | 'activeSpeakerId'
    >
  >
): Promise<boolean> {
  if (!canUseFirestore()) return false;
  const path = `rooms/${roomId}`;
  const ref = doc(db, 'rooms', roomId);
  try {
    let applied = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists() || snap.data()?.status !== 'active') {
        return;
      }
      const existingData = snap.data() as Record<string, unknown>;
      const patch: Record<string, unknown> = {
        ...updates,
        updatedAt: serverTimestamp(),
      };
      // Backfill isPrivate on legacy rooms if absent and not explicitly passed
      if (existingData.isPrivate === undefined && patch.isPrivate === undefined) {
        patch.isPrivate = false;
      }
      tx.update(ref, patch);
      applied = true;
    });
    return applied;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function joinRoomPresence(input: {
  roomId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  defaultAvatar?: string | null;
  role: 'host' | 'co_host' | 'participant';
  isMuted: boolean;
  cameraEnabled: boolean;
  isScreenSharing?: boolean;
  qualityMode?: RoomPresence['qualityMode'];
}) {
  if (!canUseFirestore() || auth.currentUser?.uid !== input.userId) return;

  const key = `${input.roomId}:${input.userId}`;
  const existingPromise = inFlightPresenceJoin.get(key);
  if (existingPromise) return existingPromise;

  const path = `rooms/${input.roomId}/presence/${input.userId}`;
  const roomRef = doc(db, 'rooms', input.roomId);
  const presenceRef = doc(db, 'rooms', input.roomId, 'presence', input.userId);
  const safeDisplayName = (input.displayName.trim() || 'Participant').slice(0, 80);

  const task = (async () => {
    try {
      await runTransaction(db, async (tx) => {
        const roomSnap = await tx.get(roomRef);
        if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') {
          return;
        }

        const existingSnap = await tx.get(presenceRef);
        if (existingSnap.exists()) {
          const existingData = existingSnap.data() as Partial<RoomPresence>;
          if (existingData.kicked) {
            return;
          }
          // Preserve immutable fields (joinedAt, role, kicked) so Firestore update rules always pass
          const updatePayload: Record<string, unknown> = {
            displayName: safeDisplayName,
            avatarUrl: input.avatarUrl ? input.avatarUrl.slice(0, 500) : '',
            defaultAvatar: input.defaultAvatar ? input.defaultAvatar.slice(0, 64) : '',
            isMuted: input.isMuted,
            cameraEnabled: input.cameraEnabled,
            isScreenSharing: Boolean(input.isScreenSharing),
            handRaised: false,
            muteRequested: false,
            cameraOffRequested: false,
            stopScreenShareRequested: false,
            ...(input.qualityMode ? { qualityMode: input.qualityMode } : {}),
            updatedAt: serverTimestamp(),
          };
          tx.update(presenceRef, updatePayload);
          return;
        }

        const payload: Record<string, unknown> = {
          roomId: input.roomId,
          userId: input.userId,
          displayName: safeDisplayName,
          avatarUrl: input.avatarUrl ? input.avatarUrl.slice(0, 500) : '',
          defaultAvatar: input.defaultAvatar ? input.defaultAvatar.slice(0, 64) : '',
          role: input.role,
          isMuted: input.isMuted,
          cameraEnabled: input.cameraEnabled,
          isScreenSharing: Boolean(input.isScreenSharing),
          handRaised: false,
          kicked: false,
          muteRequested: false,
          cameraOffRequested: false,
          stopScreenShareRequested: false,
          ...(input.qualityMode ? { qualityMode: input.qualityMode } : {}),
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(presenceRef, payload);
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      inFlightPresenceJoin.delete(key);
    }
  })();

  inFlightPresenceJoin.set(key, task);
  return task;
}

export async function updateOwnPresence(
  roomId: string,
  userId: string,
  updates: Partial<
    Pick<
      RoomPresence,
      | 'displayName'
      | 'avatarUrl'
      | 'defaultAvatar'
      | 'isMuted'
      | 'cameraEnabled'
      | 'isScreenSharing'
      | 'handRaised'
      | 'reaction'
      | 'reactionAt'
      | 'breakoutRoom'
      | 'muteRequested'
      | 'cameraOffRequested'
      | 'stopScreenShareRequested'
      | 'qualityMode'
    >
  >
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== userId) return;
  const path = `rooms/${roomId}/presence/${userId}`;
  const roomRef = doc(db, 'rooms', roomId);
  const presenceRef = doc(db, 'rooms', roomId, 'presence', userId);
  try {
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') {
        return;
      }
      const presenceSnap = await tx.get(presenceRef);
      if (!presenceSnap.exists()) {
        return;
      }
      tx.update(presenceRef, {
        ...updates,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function hostUpdateParticipant(
  roomId: string,
  targetUserId: string,
  updates: Partial<
    Pick<
      RoomPresence,
      | 'role'
      | 'kicked'
      | 'muteRequested'
      | 'cameraOffRequested'
      | 'stopScreenShareRequested'
      | 'micAllowed'
      | 'cameraAllowed'
      | 'screenShareAllowed'
      | 'breakoutRoom'
    >
  >
) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/presence/${targetUserId}`;
  const roomRef = doc(db, 'rooms', roomId);
  const presenceRef = doc(db, 'rooms', roomId, 'presence', targetUserId);
  try {
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') {
        return;
      }
      const presenceSnap = await tx.get(presenceRef);
      if (!presenceSnap.exists()) {
        return;
      }
      tx.update(presenceRef, {
        ...updates,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function heartbeatOwnPresence(roomId: string, userId: string) {
  if (!canUseFirestore() || auth.currentUser?.uid !== userId) return;
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'presence', userId), {
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort heartbeat; main session heartbeat also runs on backend
  }
}

export async function leaveRoomPresence(roomId: string, userId: string) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/presence/${userId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'presence', userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeOrphanedPresence(roomId: string, targetUserId: string) {
  if (!canUseFirestore()) return;
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'presence', targetUserId));
  } catch {
    // Only host/co-host or self can delete presence per firestore.rules; ignore permission errors on non-hosts
  }
}

export function subscribePresence(roomId: string, onUpdate: (list: RoomPresence[]) => void) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const path = `rooms/${roomId}/presence`;
  const q = query(collection(db, 'rooms', roomId, 'presence'), where('roomId', '==', roomId));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as RoomPresence));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function sendRoomChat(
  roomId: string,
  senderId: string,
  senderName: string,
  body: string,
  messageType: 'text' | 'system' | 'ai_note' = 'text'
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== senderId) return;
  const cleanBody = body.trim().slice(0, 2000);
  if (!cleanBody) return;
  const messageId = makeDocId('msg');
  const path = `rooms/${roomId}/messages/${messageId}`;
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', roomId));
    if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
    await setDoc(doc(db, 'rooms', roomId, 'messages', messageId), {
      roomId,
      senderId,
      senderName: (senderName.trim() || 'Participant').slice(0, 80),
      body: cleanBody,
      messageType,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeRoomMessages(
  roomId: string,
  onUpdate: (messages: RoomChatMessage[]) => void
) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const path = `rooms/${roomId}/messages`;
  const q = query(
    collection(db, 'rooms', roomId, 'messages'),
    where('roomId', '==', roomId),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => {
          const data = d.data() as {
            roomId: string;
            senderId: string;
            senderName: string;
            body: string;
            messageType: 'text' | 'system' | 'ai_note';
            createdAt?: { toDate?: () => Date };
          };
          return {
            id: d.id,
            roomId: data.roomId,
            senderId: data.senderId,
            senderName: data.senderName,
            body: data.body,
            messageType: data.messageType,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(),
          };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function requestWaitingRoomEntry(
  roomId: string,
  hostId: string,
  userId: string,
  displayName: string
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== userId) return;
  const roomRef = doc(db, 'rooms', roomId);
  const reqRef = doc(db, 'rooms', roomId, 'waiting_room', userId);
  try {
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
      const existingReq = await tx.get(reqRef);
      if (existingReq.exists()) {
        const currentStatus = existingReq.data()?.status;
        if (currentStatus === 'pending' || currentStatus === 'admitted') return;
      }
      tx.set(reqRef, {
        roomId,
        hostId: String(roomSnap.data()?.hostId || hostId),
        userId,
        displayName: (displayName.trim() || 'Participant').slice(0, 80),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-fatal: server-authoritative /api/meetings/:id/waiting-room handles delivery
  }
}

export async function resolveWaitingRoomRequest(
  roomId: string,
  userId: string,
  status: 'admitted' | 'denied'
) {
  if (!canUseFirestore()) return;
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'waiting_room', userId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: server-authoritative /api/meetings/:id/waiting-room/:targetUserId resolves admission
  }
}

export function subscribeWaitingRoom(
  roomId: string,
  hostId: string,
  onUpdate: (requests: WaitingRoomRequest[]) => void
) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const q = query(
    collection(db, 'rooms', roomId, 'waiting_room'),
    where('hostId', '==', hostId)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WaitingRoomRequest, 'id'>),
        }))
      );
    },
    () => {
      // Non-fatal: server-authoritative waiting room polling feeds host and co-hosts
    }
  );
}

export function subscribeOwnWaitingStatus(
  roomId: string,
  userId: string,
  onUpdate: (req: WaitingRoomRequest | null) => void
) {
  if (!canUseFirestore()) {
    onUpdate(null);
    return () => {};
  }
  const path = `rooms/${roomId}/waiting_room/${userId}`;
  return onSnapshot(
    doc(db, 'rooms', roomId, 'waiting_room', userId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate({ id: snap.id, ...(snap.data() as Omit<WaitingRoomRequest, 'id'>) });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

// Polls
export async function createPoll(
  roomId: string,
  creatorId: string,
  creatorName: string,
  question: string,
  options: string[],
  settings?: {
    allowMultiple?: boolean;
    isAnonymous?: boolean;
    hideResultsUntilVoted?: boolean;
  }
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== creatorId) return;
  const pollId = makeDocId('poll');
  const path = `rooms/${roomId}/polls/${pollId}`;
  const cleanOptions = options.map((o) => o.trim().slice(0, 120)).filter(Boolean).slice(0, 6);
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', roomId));
    if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
    await setDoc(doc(db, 'rooms', roomId, 'polls', pollId), {
      roomId,
      creatorId,
      creatorName: (creatorName.trim() || 'Participant').slice(0, 80),
      question: question.trim().slice(0, 300),
      options: cleanOptions,
      votes: {},
      voterNames: {},
      allowMultiple: Boolean(settings?.allowMultiple),
      isAnonymous: Boolean(settings?.isAnonymous),
      hideResultsUntilVoted: Boolean(settings?.hideResultsUntilVoted),
      isClosed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function votePoll(
  roomId: string,
  pollId: string,
  currentVotes: Record<string, number | number[]>,
  userId: string,
  optionIndex: number,
  allowMultiple = false,
  options?: {
    voterName?: string;
    currentVoterNames?: Record<string, string>;
    isAnonymous?: boolean;
  }
) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/polls/${pollId}`;
  const prev = currentVotes[userId];
  let nextValue: number | number[];

  if (allowMultiple) {
    const prevList = Array.isArray(prev) ? prev : typeof prev === 'number' ? [prev] : [];
    nextValue = prevList.includes(optionIndex)
      ? prevList.filter((idx) => idx !== optionIndex)
      : [...prevList, optionIndex].sort((a, b) => a - b);
  } else {
    nextValue = optionIndex;
  }

  const nextVotes: Record<string, number | number[]> = { ...currentVotes };
  const removedVote = Array.isArray(nextValue) && nextValue.length === 0;
  if (removedVote) {
    delete nextVotes[userId];
  } else {
    nextVotes[userId] = nextValue;
  }

  const updatePayload: Record<string, unknown> = {
    votes: nextVotes,
    updatedAt: serverTimestamp(),
  };

  if (!options?.isAnonymous) {
    const nextVoterNames: Record<string, string> = { ...(options?.currentVoterNames || {}) };
    if (removedVote) {
      delete nextVoterNames[userId];
    } else if (options?.voterName?.trim()) {
      nextVoterNames[userId] = options.voterName.trim().slice(0, 80);
    }
    updatePayload.voterNames = nextVoterNames;
  }

  try {
    await updateDoc(doc(db, 'rooms', roomId, 'polls', pollId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function closePoll(roomId: string, pollId: string, isClosed = true) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/polls/${pollId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'polls', pollId), {
      isClosed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePoll(roomId: string, pollId: string) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/polls/${pollId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'polls', pollId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePolls(roomId: string, onUpdate: (polls: RoomPoll[]) => void) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const path = `rooms/${roomId}/polls`;
  const q = query(
    collection(db, 'rooms', roomId, 'polls'),
    where('roomId', '==', roomId),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RoomPoll, 'id'>) })));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// Q&A (Thumbs Up & Thumbs Down)
export async function askQuestion(
  roomId: string,
  authorId: string,
  authorName: string,
  text: string
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== authorId) return;
  const qId = makeDocId('qa');
  const path = `rooms/${roomId}/questions/${qId}`;
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', roomId));
    if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
    await setDoc(doc(db, 'rooms', roomId, 'questions', qId), {
      roomId,
      authorId,
      authorName: (authorName.trim() || 'Participant').slice(0, 80),
      text: text.trim().slice(0, 600),
      upvoterIds: [],
      downvoterIds: [],
      answered: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function voteQuestion(
  roomId: string,
  questionId: string,
  currentUpvoters: string[],
  currentDownvoters: string[],
  userId: string,
  vote: 'up' | 'down'
) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/questions/${questionId}`;
  const isUp = currentUpvoters.includes(userId);
  const isDown = currentDownvoters.includes(userId);

  let nextUp = currentUpvoters.filter((u) => u !== userId);
  let nextDown = currentDownvoters.filter((u) => u !== userId);

  if (vote === 'up' && !isUp) {
    nextUp = [...nextUp, userId].slice(0, 50);
  } else if (vote === 'down' && !isDown) {
    nextDown = [...nextDown, userId].slice(0, 50);
  }

  try {
    await updateDoc(doc(db, 'rooms', roomId, 'questions', questionId), {
      upvoterIds: nextUp,
      downvoterIds: nextDown,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleUpvoteQuestion(
  roomId: string,
  questionId: string,
  currentUpvoters: string[],
  userId: string
) {
  return voteQuestion(roomId, questionId, currentUpvoters, [], userId, 'up');
}

export async function markQuestionAnswered(roomId: string, questionId: string, answered: boolean) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/questions/${questionId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'questions', questionId), {
      answered,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteQuestion(roomId: string, questionId: string) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/questions/${questionId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'questions', questionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeQuestions(roomId: string, onUpdate: (list: RoomQuestion[]) => void) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const path = `rooms/${roomId}/questions`;
  const q = query(
    collection(db, 'rooms', roomId, 'questions'),
    where('roomId', '==', roomId),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => {
          const data = d.data() as Omit<RoomQuestion, 'id'>;
          return {
            id: d.id,
            ...data,
            upvoterIds: Array.isArray(data.upvoterIds) ? data.upvoterIds : [],
            downvoterIds: Array.isArray(data.downvoterIds) ? data.downvoterIds : [],
          };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// Collaborative Meeting Notes
export async function addRoomNote(
  roomId: string,
  authorId: string,
  authorName: string,
  category: RoomNoteCategory,
  body: string
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== authorId) return;
  const cleanBody = body.trim().slice(0, 1500);
  if (!cleanBody) return;
  const noteId = makeDocId('note');
  const path = `rooms/${roomId}/notes/${noteId}`;
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', roomId));
    if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
    await setDoc(doc(db, 'rooms', roomId, 'notes', noteId), {
      roomId,
      authorId,
      authorName: (authorName.trim() || 'Participant').slice(0, 80),
      category,
      body: cleanBody,
      completed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRoomNote(roomId: string, noteId: string, body: string) {
  if (!canUseFirestore()) return;
  const cleanBody = body.trim().slice(0, 1500);
  if (!cleanBody) return;
  const path = `rooms/${roomId}/notes/${noteId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'notes', noteId), {
      body: cleanBody,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleRoomNoteCompleted(roomId: string, noteId: string, completed: boolean) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/notes/${noteId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'notes', noteId), {
      completed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRoomNote(roomId: string, noteId: string) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'notes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeRoomNotes(roomId: string, onUpdate: (notes: RoomNote[]) => void) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const path = `rooms/${roomId}/notes`;
  const q = query(
    collection(db, 'rooms', roomId, 'notes'),
    where('roomId', '==', roomId),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => {
          const data = d.data() as {
            roomId: string;
            authorId: string;
            authorName: string;
            category: RoomNoteCategory;
            body: string;
            completed: boolean;
            createdAt?: { toDate?: () => Date };
          };
          return {
            id: d.id,
            roomId: data.roomId,
            authorId: data.authorId,
            authorName: data.authorName,
            category: data.category || 'note',
            body: data.body,
            completed: Boolean(data.completed),
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(),
          };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// Host-Managed Breakout Rooms
export async function createBreakoutRoom(
  roomId: string,
  creatorId: string,
  name: string,
  description = ''
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== creatorId) return;
  const cleanName = name.trim().slice(0, 80);
  if (!cleanName) return;
  const breakoutId = makeDocId('br');
  const path = `rooms/${roomId}/breakout_rooms/${breakoutId}`;
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', roomId));
    if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
    await setDoc(doc(db, 'rooms', roomId, 'breakout_rooms', breakoutId), {
      roomId,
      creatorId,
      name: cleanName,
      description: description.trim().slice(0, 200),
      isOpen: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBreakoutRoom(
  roomId: string,
  breakoutId: string,
  updates: Partial<Pick<RoomBreakout, 'name' | 'description' | 'isOpen'>>
) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/breakout_rooms/${breakoutId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'breakout_rooms', breakoutId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBreakoutRoom(roomId: string, breakoutId: string) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/breakout_rooms/${breakoutId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'breakout_rooms', breakoutId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeBreakoutRooms(
  roomId: string,
  onUpdate: (rooms: RoomBreakout[]) => void
) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const path = `rooms/${roomId}/breakout_rooms`;
  const q = query(
    collection(db, 'rooms', roomId, 'breakout_rooms'),
    where('roomId', '==', roomId),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<RoomBreakout, 'id'>),
        }))
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// Collaborative Whiteboard
export async function addWhiteboardStroke(
  roomId: string,
  authorId: string,
  color: string,
  width: number,
  points: number[]
) {
  if (!canUseFirestore() || auth.currentUser?.uid !== authorId || points.length < 2) return;
  const strokeId = makeDocId('wb');
  const path = `rooms/${roomId}/whiteboard/${strokeId}`;
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', roomId));
    if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
    await setDoc(doc(db, 'rooms', roomId, 'whiteboard', strokeId), {
      roomId,
      authorId,
      color: color.slice(0, 24),
      width: Math.min(32, Math.max(1, width)),
      points: points.slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearWhiteboard(roomId: string) {
  if (!canUseFirestore()) return;
  const path = `rooms/${roomId}/whiteboard`;
  try {
    const q = query(collection(db, 'rooms', roomId, 'whiteboard'), where('roomId', '==', roomId));
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeWhiteboard(roomId: string, onUpdate: (strokes: WhiteboardStroke[]) => void) {
  if (!canUseFirestore()) {
    onUpdate([]);
    return () => {};
  }
  const path = `rooms/${roomId}/whiteboard`;
  const q = query(
    collection(db, 'rooms', roomId, 'whiteboard'),
    where('roomId', '==', roomId),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WhiteboardStroke, 'id'>) })));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// WebRTC Fallback Signaling
export async function sendWebRtcSignal(input: {
  roomId: string;
  fromUserId: string;
  toUserId: string;
  signalType: 'offer' | 'answer' | 'ice';
  payload: string;
}) {
  if (!canUseFirestore() || auth.currentUser?.uid !== input.fromUserId) return;
  const signalId = makeDocId('sig');
  const path = `rooms/${input.roomId}/signals/${signalId}`;
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', input.roomId));
    if (!roomSnap.exists() || roomSnap.data()?.status !== 'active') return;
    await setDoc(doc(db, 'rooms', input.roomId, 'signals', signalId), {
      roomId: input.roomId,
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      signalType: input.signalType,
      payload: input.payload.slice(0, 24000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeIncomingWebRtcSignals(
  roomId: string,
  userId: string,
  onSignal: (signal: {
    id: string;
    fromUserId: string;
    signalType: 'offer' | 'answer' | 'ice';
    payload: string;
  }) => void
) {
  if (!canUseFirestore()) {
    return () => {};
  }
  const path = `rooms/${roomId}/signals`;
  const q = query(
    collection(db, 'rooms', roomId, 'signals'),
    where('roomId', '==', roomId),
    where('toUserId', '==', userId)
  );
  const seen = new Set<string>();
  return onSnapshot(
    q,
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type === 'added' && !seen.has(change.doc.id)) {
          seen.add(change.doc.id);
          const data = change.doc.data() as {
            fromUserId: string;
            signalType: 'offer' | 'answer' | 'ice';
            payload: string;
          };
          onSignal({ id: change.doc.id, ...data });
          deleteDoc(change.doc.ref).catch(() => {});
        }
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
