export const CHAT_THREADS = "webchat_threads";
export const CHAT_LIMITS = "webchat_limits";
export const CHAT_MESSAGE_MAX = 2000;
export const CHAT_PAGE_SIZE = 80;

export function parseChatInput(input) {
  const text = typeof input?.text === "string" ? input.text.trim() : "";
  const key = typeof input?.key === "string" ? input.key.toLowerCase() : "";
  if (!text || text.length > CHAT_MESSAGE_MAX || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)) return null;
  return { text, key };
}
