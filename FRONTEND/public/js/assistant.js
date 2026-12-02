// Page Assistant : chatbot d'analyse des mesures. L'historique reste dans la page (aucun stockage côté serveur).
import { api } from './api.js';
import { el } from './dom.js';
import { errorMessage } from './messages.js';
import { mountNav } from './nav.js';

const SUGGESTIONS = [
  'Quel est l\'état général de l\'installation ?',
  'Y a-t-il des valeurs anormales sur les dernières 24 h ?',
  'Résume l\'historique de la dernière heure.',
  'Quelles sont les valeurs min et max sur 7 jours ?',
];
const GREETING = 'Bonjour, je peux analyser les mesures de l\'installation : valeur actuelle, historique, valeurs anormales, automates hors ligne. '
  + 'Précisez une variable ou une période (« sur 2 heures », « cette semaine ») pour une réponse plus ciblée.';
const STATUS_REFRESH_MS = 15000;

const $ = (id) => document.getElementById(id);
const history = []; // [{ role, content }] envoyé à chaque question
let busy = false;

function addMessage(role, text, extraClass = '') {
  const who = role === 'user' ? 'Vous' : 'Assistant';
  const bubble = el('div', { className: `chat-msg ${role} ${extraClass}`.trim() }, [
    el('span', { className: 'chat-who', text: who }),
    el('div', { className: 'chat-text', text }), // textContent : jamais de HTML issu du modèle
  ]);
  const log = $('chat-log');
  log.append(bubble);
  log.scrollTop = log.scrollHeight;
  return bubble;
}

function setBusy(value) {
  busy = value;
  $('chat-send').disabled = value;
  $('chat-input').disabled = value;
  if (!value) $('chat-input').focus();
}

async function ask(question) {
  if (busy || !question.trim()) return;
  setBusy(true);
  $('chat-suggestions').hidden = true;
  addMessage('user', question);
  history.push({ role: 'user', content: question });
  $('chat-input').value = '';
  const waiting = addMessage('assistant', 'Analyse des mesures en cours…', 'pending');
  try {
    const { answer } = await api.assistantChat(history);
    waiting.remove();
    addMessage('assistant', answer);
    history.push({ role: 'assistant', content: answer });
  } catch (err) {
    waiting.remove();
    history.pop(); // la question sans réponse ne doit pas polluer le contexte
    addMessage('assistant', err.status === 503
      ? 'L\'assistant est indisponible pour le moment (modèle en cours de téléchargement ou arrêté). Réessayez dans un instant.'
      : errorMessage(err), 'error');
  } finally {
    setBusy(false);
  }
}

function reset() {
  history.length = 0;
  $('chat-log').replaceChildren();
  addMessage('assistant', GREETING);
  $('chat-suggestions').hidden = false;
}

async function refreshStatus() {
  const pill = $('ai-status');
  const dot = pill.querySelector('.dot');
  const text = $('ai-status-text');
  try {
    const s = await api.assistantStatus();
    if (!s.available) { dot.className = 'dot ko'; text.textContent = 'Assistant hors ligne'; }
    else if (!s.modelReady) { dot.className = 'dot warn'; text.textContent = 'Téléchargement du modèle…'; }
    else { dot.className = 'dot ok'; text.textContent = `Prêt (${s.model})`; }
  } catch {
    dot.className = 'dot ko';
    text.textContent = 'Statut indisponible';
  }
}

async function init() {
  await mountNav();
  for (const q of SUGGESTIONS) {
    const b = el('button', { className: 'btn btn-outline-secondary btn-sm', text: q, attrs: { type: 'button' } });
    b.addEventListener('click', () => ask(q));
    $('chat-suggestions').append(b);
  }
  $('chat-form').addEventListener('submit', (e) => { e.preventDefault(); ask($('chat-input').value); });
  $('chat-clear').addEventListener('click', () => { if (!busy) reset(); });
  reset();
  refreshStatus();
  setInterval(() => { if (!document.hidden) refreshStatus(); }, STATUS_REFRESH_MS);
}

init();
