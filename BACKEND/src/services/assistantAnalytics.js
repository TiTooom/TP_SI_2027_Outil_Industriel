// Statistiques et détection d'anomalies sur une série de mesures. Fonctions pures : le modèle de langage (petit,
// donc mauvais en calcul) ne reçoit que des résultats déjà calculés ici.

const OUTLIER_THRESHOLD = 4;   // écarts robustes (MAD) au-delà desquels une valeur est jugée anormale
const MAX_ANOMALIES = 5;       // par variable : on garde les plus fortes
const MIN_POINTS = 8;          // en dessous, une détection statistique n'a pas de sens
const FLAT_MIN_POINTS = 30;    // série constante sur au moins ce nombre de mesures = capteur peut-être figé

const round = (n) => Math.round(n * 1000) / 1000;

function median(sorted) {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// measures : [{ ts, value, quality }] en ordre chronologique. Les mesures « bad » (value null) sont comptées à part.
function summarize(measures) {
  const good = measures.filter((m) => m.value !== null && m.quality !== 'bad');
  const summary = { count: measures.length, bad: measures.length - good.length, good: good.length };
  if (good.length === 0) return summary;

  let min = good[0];
  let max = good[0];
  let sum = 0;
  for (const m of good) {
    if (m.value < min.value) min = m;
    if (m.value > max.value) max = m;
    sum += m.value;
  }
  const mean = sum / good.length;
  const variance = good.reduce((acc, m) => acc + (m.value - mean) ** 2, 0) / good.length;
  return {
    ...summary,
    from: measures[0].ts,
    to: measures[measures.length - 1].ts,
    min: round(min.value), minTs: min.ts,
    max: round(max.value), maxTs: max.ts,
    mean: round(mean),
    std: round(Math.sqrt(variance)),
    first: round(good[0].value),
    last: round(good[good.length - 1].value),
  };
}

// Valeurs aberrantes par écart à la médiane en unités de MAD (robuste : l'anomalie ne fausse pas sa propre référence).
// Repli sur l'écart-type quand plus de la moitié des valeurs sont identiques (MAD nul).
function detectOutliers(measures) {
  const good = measures.filter((m) => m.value !== null && m.quality !== 'bad');
  if (good.length < MIN_POINTS) return { outliers: [], flat: false, median: null };

  const sorted = good.map((m) => m.value).sort((a, b) => a - b);
  const med = median(sorted);
  const mad = median(sorted.map((v) => Math.abs(v - med)).sort((a, b) => a - b));
  let scale = 1.4826 * mad;
  if (scale < 1e-9) {
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    scale = Math.sqrt(sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / sorted.length);
  }
  if (scale < 1e-9) {
    return { outliers: [], flat: good.length >= FLAT_MIN_POINTS, median: round(med) };
  }
  const outliers = good
    .map((m) => ({ ts: m.ts, value: round(m.value), deviation: Math.abs(m.value - med) / scale }))
    .filter((o) => o.deviation > OUTLIER_THRESHOLD)
    .sort((a, b) => b.deviation - a.deviation)
    .slice(0, MAX_ANOMALIES)
    .sort((a, b) => (a.ts < b.ts ? -1 : 1))
    .map((o) => ({ ...o, deviation: round(o.deviation) }));
  return { outliers, flat: false, median: round(med) };
}

module.exports = { summarize, detectOutliers, OUTLIER_THRESHOLD };
