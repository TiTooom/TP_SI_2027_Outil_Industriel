// Client minimal de l'API HTTP d'Ollama (conteneur "ollama", réseau Docker interne uniquement).
class AssistantUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AssistantUnavailableError';
  }
}

function createOllamaClient({ url, model, timeoutS, fetchFn = (...args) => fetch(...args) }) {
  async function call(path, init, timeoutMs) {
    try {
      return await fetchFn(`${url}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
      throw new AssistantUnavailableError(timedOut ? 'timeout' : 'unreachable');
    }
  }

  // available : Ollama répond ; modelReady : le modèle est téléchargé (le premier démarrage le télécharge).
  async function status() {
    try {
      const res = await call('/api/tags', {}, 3000);
      if (!res.ok) return { available: false, modelReady: false, model };
      const { models = [] } = await res.json();
      const modelReady = models.some((m) => m.name === model || m.name === `${model}:latest`);
      return { available: true, modelReady, model };
    } catch {
      return { available: false, modelReady: false, model };
    }
  }

  // messages : [{ role: 'user' | 'assistant', content }] ; renvoie le texte de la réponse.
  async function chat(system, messages) {
    const res = await call('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        keep_alive: '30m',   // garde le modèle en mémoire entre deux questions
        // Température basse : on veut restituer des valeurs, pas inventer. num_ctx couvre données + historique.
        options: { temperature: 0.2, num_ctx: 4096, num_predict: 500 },
        messages: [{ role: 'system', content: system }, ...messages],
      }),
    }, timeoutS * 1000);
    if (!res.ok) throw new AssistantUnavailableError(res.status === 404 ? 'model-missing' : 'error');
    const body = await res.json().catch(() => null);
    const answer = body?.message?.content?.trim();
    if (!answer) throw new AssistantUnavailableError('empty');
    return answer;
  }

  return { status, chat };
}

module.exports = { createOllamaClient, AssistantUnavailableError };
