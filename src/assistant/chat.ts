// The conversation log: you said / it did / it said. Shown by <ChatLog/>.
import { create } from "zustand";

export type Who = "you" | "did" | "said" | "heard";
export interface ChatLine { id: number; who: Who; text: string; at: number; ms?: number }

let nextId = 1;
interface Chat {
  lines: ChatLine[];
  add(l: Omit<ChatLine, "id" | "at">): void;
  clear(): void;
  /** True if the user's `text` was logged in the last 8 seconds (voice logs it first, the router again). */
  hasRecentYou(text: string): boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const useChat = create<Chat>()((set, get) => ({
  lines: [],
  add: (l) => set((s) => ({ lines: [...s.lines, { ...l, id: nextId++, at: Date.now() }].slice(-100) })),
  clear: () => set({ lines: [] }),
  hasRecentYou: (text) => {
    const n = norm(text);
    const now = Date.now();
    return get().lines.some((l) => l.who === "you" && now - l.at < 8_000 && norm(l.text) === n);
  },
}));
