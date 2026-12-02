// Construit, pour une question d'opérateur, le texte de données fourni au modèle : état des automates, valeurs
// actuelles, statistiques et anomalies sur la période demandée. Lecture seule, via les repositories existants.
const { summarize, detectOutliers } = require('./assistantAnalytics');
const { roundValue } = require('./roundValue');

const HOUR_MS = 3600 * 1000;
const DEFAULT_WINDOW_MS = 24 * HOUR_MS;
const MAX_WINDOW_MS = 7 * 24 * HOUR_MS;   // même plafond que GET /variables/:id/measures
const SAMPLES_PER_VARIABLE = 3000;
const MAX_VARIABLES = 25;                 // le contexte du modèle est petit (4096 jetons)
const CONCURRENCY = 4;

const normalize = (s) => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

const UNITS = [
  { re: /^(min|mn|minutes?)$/, ms: 60 * 1000 },
  { re: /^(h|hr|heures?)$/, ms: HOUR_MS },
  { re: /^(j|jours?)$/, ms: 24 * HOUR_MS },
  { re: /^(semaines?|sem)$/, ms: 7 * 24 * HOUR_MS },
];

// « 2 heures », « 30 min », « 3 jours », « dernière heure », « cette semaine »... Défaut : 24 h.
function parseWindow(question) {
  const q = normalize(question);
  const m = q.match(/(\d+(?:[.,]\d+)?)\s*(min|mn|minutes?|h|hr|heures?|j|jours?|semaines?|sem)\b/);
  let ms = DEFAULT_WINDOW_MS;
  if (m) {
    const unit = UNITS.find((u) => u.re.test(m[2]));
    ms = Number(m[1].replace(',', '.')) * unit.ms;
  } else if (/\bsemaine/.test(q)) {
    ms = 7 * 24 * HOUR_MS;
  } else if (/\bheure\b/.test(q)) {
    ms = HOUR_MS;
  } else if (/\bminute/.test(q)) {
    ms = 10 * 60 * 1000;
  }
  return Math.min(Math.max(ms, 60 * 1000), MAX_WINDOW_MS);
}

function describeWindow(ms) {
  if (ms < HOUR_MS) return `${Math.round(ms / 60000)} min`;
  if (ms < 48 * HOUR_MS) return `${Math.round((ms / HOUR_MS) * 10) / 10} h`;
  return `${Math.round(ms / (24 * HOUR_MS))} jours`;
}

// Variables citées dans la question : le nom complet, ou chaque mot significatif (>= 4 lettres) du nom.
function mentioned(question, variables) {
  const q = normalize(question);
  return variables.filter((v) => {
    const name = normalize(v.name);
    if (q.includes(name)) return true;
    const words = name.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    return words.length > 0 && words.every((w) => q.includes(w));
  });
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

function createContextBuilder({ plcRepo, variableRepo, measureRepo, poller, timeZone, now = () => new Date() }) {
  const fmtTime = (iso) => new Intl.DateTimeFormat('fr-FR', {
    timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(new Date(iso));
  const unitOf = (v) => (v.unit ? ` ${v.unit}` : '');
  const num = (n, v) => `${n}${unitOf(v)}`;

  async function analyse(variable, from, to) {
    const raw = await measureRepo.findRange(variable.id, from, to, SAMPLES_PER_VARIABLE);
    const measures = raw.map((m) => ({ ...m, value: roundValue(m.value, variable) }));
    return { summary: summarize(measures), outliers: detectOutliers(measures) };
  }

  function describe(variable, plcName, latest, { summary, outliers }, detailed) {
    const head = `- ${variable.name} (${plcName})`;
    const current = !latest ? 'aucune mesure'
      : latest.quality === 'bad' || latest.value === null ? `mesure invalide à ${fmtTime(latest.ts)}`
        : `${num(latest.value, variable)} à ${fmtTime(latest.ts)}`;
    const lines = [];
    if (summary.good === 0) {
      lines.push(`${head} : valeur actuelle ${current} ; aucune mesure valide sur la période.`);
      return lines;
    }
    const stats = `min ${num(summary.min, variable)} (${fmtTime(summary.minTs)}), max ${num(summary.max, variable)} `
      + `(${fmtTime(summary.maxTs)}), moyenne ${num(summary.mean, variable)}`;
    const quality = `${summary.count} mesures du ${fmtTime(summary.from)} au ${fmtTime(summary.to)}, ${summary.bad} invalide(s)`;
    const flags = [];
    if (outliers.outliers.length) flags.push(`${outliers.outliers.length} valeur(s) anormale(s)`);
    if (outliers.flat) flags.push('valeur figée (capteur bloqué ?)');
    lines.push(`${head} : valeur actuelle ${current} ; ${stats} ; ${quality}${flags.length ? ` ; ALERTE : ${flags.join(', ')}` : ''}.`);
    if (detailed || outliers.outliers.length) {
      for (const o of outliers.outliers) {
        lines.push(`    anomalie : ${num(o.value, variable)} à ${fmtTime(o.ts)} (médiane habituelle ${num(outliers.median, variable)})`);
      }
    }
    return lines;
  }

  // Renvoie { text, windowMs, variableCount }.
  async function build(question) {
    const windowMs = parseWindow(question);
    const to = now();
    const from = new Date(to.getTime() - windowMs);

    const [plcs, allVariables, latest] = await Promise.all([
      plcRepo.list(), variableRepo.list(), measureRepo.findLatestOfActiveVariables(),
    ]);
    const plcName = new Map(plcs.map((p) => [p.id, p.name]));
    const latestById = new Map(latest.map((m) => [m.variable_id, m]));
    const active = allVariables.filter((v) => v.enabled);

    // Variables citées d'abord (détail complet), puis les autres jusqu'au plafond.
    const asked = mentioned(question, active);
    const askedIds = new Set(asked.map((v) => v.id));
    const rest = active.filter((v) => !askedIds.has(v.id));
    const selected = [...asked, ...rest].slice(0, MAX_VARIABLES);
    const omitted = active.length - selected.length;

    const results = await mapLimit(selected, CONCURRENCY, (v) => analyse(v, from, to));

    const plcLines = plcs.map((p) => {
      const state = !p.enabled ? 'désactivé' : poller.getPlcState(p.id).state === 'online' ? 'en ligne'
        : poller.getPlcState(p.id).state === 'offline' ? 'HORS LIGNE' : 'état inconnu';
      return `- ${p.name} : ${state}`;
    });
    const varLines = selected.flatMap((v, i) => describe(v, plcName.get(v.plc_id) ?? '?', latestById.get(v.id), results[i], askedIds.has(v.id)));

    const text = [
      `Date et heure actuelles : ${fmtTime(to.toISOString())} (fuseau ${timeZone}).`,
      `Période analysée : les ${describeWindow(windowMs)} précédant cet instant.`,
      '',
      'AUTOMATES :',
      ...(plcLines.length ? plcLines : ['- aucun']),
      '',
      'VARIABLES :',
      ...(varLines.length ? varLines : ['- aucune variable active']),
      ...(omitted > 0 ? [`(${omitted} variable(s) supplémentaire(s) non détaillée(s))`] : []),
    ].join('\n');

    return { text, windowMs, variableCount: selected.length };
  }

  return { build };
}

module.exports = { createContextBuilder, parseWindow, mentioned, describeWindow };
