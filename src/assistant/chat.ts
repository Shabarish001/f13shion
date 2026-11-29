// The conversation log: you said / it did / it said. Shown by <ChatLog/>.
import { create } from "zustand";

export type Who = "you" | "did" | "said" | "heard";
export interface ChatLine { id: number; who: Who; text: string; at: number; ms?: number }

let nextId = 1;
interface Chat {
  lines: ChatLine[];
  /** What is being said right now, before it is final: the user (Live, dictation) and the agent (Live). Shown greyed
   *  at the end of every chat, then replaced by the final line. Nothing said exists only as audio. */
  interim: { you?: string; said?: string };
  setInterim(who: "you" | "said", text: string | null): void;
  /** Dictation into a text box: the words so far while the mic is held (every text box shows them). */
  draft: string | null;
  setDraft(text: string | null): void;
  add(l: Omit<ChatLine, "id" | "at">): void;
  clear(): void;
  /** True if the user's `text` is the newest "you" line of the last two minutes (voice and the send log it first, the
   *  router again when the plan is done). */
  hasRecentYou(text: string): boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const useChat = create<Chat>()((set, get) => ({
  lines: [],
  interim: {},
  setInterim: (who, text) => set((s) => ({ interim: { ...s.interim, [who]: text?.trim() || undefined } })),
  draft: null,
  setDraft: (text) => set({ draft: text }),
  // a final line replaces the greyed one of the same speaker
  add: (l) => set((s) => ({ lines: [...s.lines, { ...l, id: nextId++, at: Date.now() }].slice(-100),
    ...(l.who === "you" || l.who === "said" ? { interim: { ...s.interim, [l.who]: undefined } } : {}) })),
  clear: () => set({ lines: [] }),
  hasRecentYou: (text) => {
    const n = norm(text);
    const now = Date.now();
    // the newest "you" line, within two minutes: a plan can take a while before the router logs the same sentence again
    const last = [...get().lines].reverse().find((l) => l.who === "you");
    return !!last && now - last.at < 120_000 && norm(last.text) === n;
  },
}));

// For the check scripts (src/integration/demo.check.mjs): the chat, from Playwright.
if (typeof window !== "undefined") (window as unknown as { __chat?: typeof useChat }).__chat = useChat;
