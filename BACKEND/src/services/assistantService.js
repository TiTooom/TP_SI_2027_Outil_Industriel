// Assistant d'analyse : données calculées côté serveur + modèle de langage qui les reformule pour l'opérateur.
const { createContextBuilder } = require('./assistantContext');
const { createOllamaClient } = require('./ollamaClient');
const { classify, OFF_TOPIC_REPLY, GREETING_REPLY } = require('./assistantScope');

const HISTORY_TURNS = 6;   // messages d'historique conservés : le contexte du petit modèle est limité

const SYSTEM_PROMPT = `Tu es l'assistant du site « Supervision Process », un outil de supervision d'automates industriels (Modbus TCP) utilisé par les opérateurs d'une installation.
Le site relève des mesures (température, pression, débit, niveau...) à intervalles réguliers, les enregistre et les affiche. Il comporte les pages :
- Tableau de bord : une carte et un graphique par variable, en temps réel ; tableaux personnels ou d'équipe.
- Configuration : ajouter ou modifier les automates et les variables (ingénieur ou administrateur).
- Export : télécharger l'historique en CSV sur une plage de dates (31 jours maximum).
- Administration : comptes et équipes (administrateur).
Rôles : lecteur, technicien (peut envoyer une valeur à l'automate), ingénieur (configure), administrateur.

Ton rôle : aider l'opérateur à comprendre l'état de l'installation (valeur actuelle, historique, valeurs anormales, automates hors ligne) et à utiliser le site.
Règles :
- Réponds en français, de façon courte et claire (quelques phrases ou une courte liste).
- Pour les mesures, appuie-toi UNIQUEMENT sur les DONNÉES ci-dessous, qui viennent de la base. N'invente jamais une valeur, une heure, un seuil ou une cause.
- Si la réponse n'est pas dans les données, dis-le simplement et indique ce qui manque (autre période, autre variable).
- Cite toujours la valeur avec son unité et l'heure. Les anomalies et les statistiques sont déjà calculées : recopie-les, ne recalcule pas.
- Une ALERTE ou un automate HORS LIGNE doit être signalé en premier.
- Aucun seuil de sécurité n'est défini sur ce site : n'en cite jamais.
- Tu ne peux pas piloter l'installation : tu lis et tu expliques.
- Si la question ne concerne ni l'installation ni l'usage du site, réponds uniquement : « Je ne peux répondre qu'aux questions sur l'installation et sur ce site. »`;

function createAssistantService({ plcRepo, variableRepo, measureRepo, poller, env, ollama }) {
  const client = ollama ?? createOllamaClient({ url: env.ollamaUrl, model: env.ollamaModel, timeoutS: env.assistantTimeoutS });
  const context = createContextBuilder({ plcRepo, variableRepo, measureRepo, poller, timeZone: env.exportTz });

  // Noms des variables et des automates : une question peut les citer sans autre mot du domaine.
  async function knownNames() {
    const [plcs, variables] = await Promise.all([plcRepo.list(), variableRepo.list()]);
    return [...plcs.map((p) => p.name), ...variables.map((v) => v.name)];
  }

  return {
    status: () => client.status(),

    // messages : validés par la route (le dernier est la question de l'opérateur).
    async answer(messages) {
      const history = messages.slice(-HISTORY_TURNS);
      const question = history[history.length - 1].content;
      const previous = history.slice(0, -1).reverse().find((m) => m.role === 'user')?.content ?? null;

      // Hors sujet ou salutation : réponse immédiate, sans interroger la base ni le modèle.
      const scope = classify(question, previous, await knownNames());
      if (scope === 'off-topic') return { answer: OFF_TOPIC_REPLY, window_ms: null, variables: 0, in_scope: false };
      if (scope === 'greeting') return { answer: GREETING_REPLY, window_ms: null, variables: 0, in_scope: true };

      const ctx = await context.build(question);
      const answer = await client.chat(`${SYSTEM_PROMPT}\n\nDONNÉES :\n${ctx.text}`, history);
      return { answer, window_ms: ctx.windowMs, variables: ctx.variableCount, in_scope: true };
    },
  };
}

module.exports = { createAssistantService, SYSTEM_PROMPT };
