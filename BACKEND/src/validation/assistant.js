// Validation du corps de POST /api/assistant/chat : { messages: [{ role, content }] }.
const MAX_MESSAGES = 20;
const MAX_CONTENT = 1000;

function validateChat(body) {
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    return { error: `messages must be an array of 1 to ${MAX_MESSAGES} items` };
  }
  const clean = [];
  for (const m of messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return { error: 'role must be "user" or "assistant"' };
    if (typeof m.content !== 'string' || m.content.trim() === '' || m.content.length > MAX_CONTENT) {
      return { error: `content must be a non-empty string of at most ${MAX_CONTENT} characters` };
    }
    clean.push({ role: m.role, content: m.content.trim() });
  }
  if (clean[clean.length - 1].role !== 'user') return { error: 'the last message must come from the user' };
  return { value: clean };
}

module.exports = { validateChat, MAX_CONTENT };
