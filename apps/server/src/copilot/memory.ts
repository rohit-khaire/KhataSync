import { emptyDraft, type Draft, type VoiceLang } from '@khatasync/shared';
import { newId } from '../db/client';

export interface CopilotTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  lang: VoiceLang;
  timestamp: number;
  toolsUsed?: string[];
  outOfScope?: boolean;
}

export interface CopilotSession {
  sessionId: string;
  merchantId: string;
  lang: VoiceLang;
  messages: CopilotTurn[];
  draft: Draft;
  activeCustomerId?: string;
  activeCustomerName?: string;
  updatedAt: number;
}

const MAX_MESSAGES = 24;
const MAX_SESSIONS = 200;

/**
 * In-memory conversational session store for the current merchant session.
 * Keeps multi-turn context, active billing draft, and referenced customer across turns.
 */
export class SessionMemoryStore {
  private readonly sessions = new Map<string, CopilotSession>();

  private key(merchantId: string, sessionId: string) {
    return `${merchantId}:${sessionId}`;
  }

  getOrCreate(merchantId: string, sessionId?: string, lang: VoiceLang = 'hinglish'): CopilotSession {
    const id = sessionId?.trim() || newId('ses');
    const k = this.key(merchantId, id);
    const existing = this.sessions.get(k);
    if (existing) {
      // Refresh insertion order for simple LRU eviction.
      this.sessions.delete(k);
      this.sessions.set(k, existing);
      return existing;
    }
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest) this.sessions.delete(oldest);
    }
    const created: CopilotSession = {
      sessionId: id,
      merchantId,
      lang,
      messages: [],
      draft: emptyDraft(),
      updatedAt: Date.now(),
    };
    this.sessions.set(k, created);
    return created;
  }

  appendTurn(session: CopilotSession, turn: Omit<CopilotTurn, 'id'>): CopilotTurn {
    const entry: CopilotTurn = { id: newId('msg'), ...turn };
    session.messages.push(entry);
    if (session.messages.length > MAX_MESSAGES) {
      session.messages = session.messages.slice(-MAX_MESSAGES);
    }
    session.updatedAt = turn.timestamp;
    return entry;
  }

  clear(merchantId: string, sessionId: string): CopilotSession {
    const k = this.key(merchantId, sessionId);
    const prevLang = this.sessions.get(k)?.lang ?? 'hinglish';
    this.sessions.delete(k);
    return this.getOrCreate(merchantId, sessionId, prevLang);
  }
}
