// Garde de périmètre : l'assistant ne répond qu'aux questions sur l'installation supervisée et sur l'utilisation du site.
// Le filtre est déterministe (aucun appel au modèle) : une question hors sujet est refusée instantanément, et un petit
// modèle ne peut pas être « convaincu » d'en traiter une, quelle que soit la formulation.
const normalize = (s) => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Racines de mots (sans accents) du domaine : mesures et procédé, état de l'installation, usage du site.
const DOMAIN = new RegExp([
  'temperatur', 'pression', 'debit', 'niveau', 'valeur', 'mesure', 'donnee', 'capteur', 'sonde', 'releve',
  'automate', '\\bplc\\b', 'modbus', 'simulateur', 'registre', 'variable',
  'installation', 'usine', 'process', 'procede', 'machine', 'equipement', 'pompe', 'cuve', '\\bfour\\b', 'ligne',
  'historique', 'tendance', 'evolution', 'courbe', 'graphique', 'moyenne', '\\bmin\\b', '\\bmax\\b', 'minimum', 'maximum',
  'anomal', 'aberrant', 'anormal', 'alerte', 'alarme', 'defaut', 'panne', 'hors ligne', 'en ligne', 'fige', 'bloque', 'stable',
  'seuil', '\\betat\\b', 'statut', 'supervis', 'unite', 'periode', 'derniere', 'depuis',
  'tableau de bord', 'dashboard', 'configuration', 'export', '\\bcsv\\b', 'administration', '\\broles?\\b', 'droits?\\b',
  'equipe', 'compte', 'mot de passe',
].join('|'));

const GREETING = /^(bonjour|bonsoir|salut|hello|coucou|merci|ok|d'accord)\b/;
const MAX_FOLLOWUP_WORDS = 6;

const wordCount = (s) => s.trim().split(/\s+/).length;

// names : noms des variables et des automates (une question peut les citer sans aucun mot du domaine).
function matches(text, names) {
  const q = normalize(text);
  return DOMAIN.test(q) || names.some((n) => n.length >= 3 && q.includes(n));
}

// previous : message d'opérateur précédent (ou null). Une relance courte (« et hier ? ») hérite du sujet précédent.
function classify(question, previous, names) {
  const normalizedNames = names.map(normalize);
  if (matches(question, normalizedNames)) return 'in-scope';
  if (GREETING.test(normalize(question).trim()) && wordCount(question) <= 4) return 'greeting';
  if (previous && wordCount(question) <= MAX_FOLLOWUP_WORDS && matches(previous, normalizedNames)) return 'in-scope';
  return 'off-topic';
}

const OFF_TOPIC_REPLY = 'Je ne peux répondre qu\'aux questions sur l\'installation supervisée et sur l\'utilisation de ce site : '
  + 'valeurs actuelles, historique, valeurs anormales, état des automates, export, configuration. Reformulez votre question dans ce cadre.';

const GREETING_REPLY = 'Bonjour. Je peux analyser les mesures de l\'installation (valeur actuelle, historique, valeurs anormales, '
  + 'automates hors ligne) et vous aider à utiliser le site. Que souhaitez-vous savoir ?';

module.exports = { classify, OFF_TOPIC_REPLY, GREETING_REPLY };
