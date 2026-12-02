// Valeurs brutes simulées : bruit à mémoire (retour lent vers la moyenne) + deux ondulations lentes de périodes
// non multiples + bruit fin, bornées à la plage du contrat (voir README.md). Les phases sont tirées au hasard à
// chaque démarrage : la courbe ne repasse jamais deux fois par la même suite de valeurs.
// Rarement, un pic bref (valeur aberrante) est injecté pour que l'assistant ait des anomalies à signaler.
const SIGNALS = [
  { address: 0, min: 150, max: 350, periodS: 120 }, // température (x0.1 °C)
  { address: 1, min: 100, max: 400, periodS: 90 }, // pression (x0.01 bar)
  { address: 2, min: 100, max: 900, periodS: 150 }, // débit (x0.1 m3/h)
  { address: 3, min: 200, max: 900, periodS: 200 }, // niveau (x0.1 %)
];

// Probabilité par seconde et par signal : un pic environ toutes les 2 h 30 pour chacun, soit un toutes les 40 min
// environ sur l'ensemble des quatre mesures.
const SPIKE_PROBABILITY = 1 / 9000;
const SPIKE_SECONDS = [4, 10]; // assez long pour être vu par une variable relevée toutes les 5 s
const OU_PULL = 0.02; // force de rappel vers la moyenne, par seconde

const randomBetween = (rng, [low, high]) => low + rng() * (high - low);
// Loi normale (Box-Muller) : un bruit gaussien est plus naturel qu'un bruit uniforme.
const gaussian = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

// Un signal par adresse, avec son état. next() est appelé une fois par seconde et renvoie l'entier brut.
// rng : fonction [0, 1[ (Math.random par défaut), injectable pour figer l'aléa en test.
function createSignal({ min, max, periodS }, rng = Math.random) {
  const mid = (min + max) / 2;
  const range = max - min;
  const phases = [rng() * 2 * Math.PI, rng() * 2 * Math.PI];
  const periods = [periodS * (0.8 + rng() * 0.4), periodS * (2.1 + rng() * 0.6)];
  const clamp = (v) => Math.round(Math.min(max, Math.max(min, v)));
  let drift = 0;
  let t = 0;
  let spike = null; // { left, value }

  return {
    next() {
      t += 1;
      drift += -OU_PULL * drift + 0.009 * range * gaussian(rng);
      const waves = 0.07 * range * Math.sin((2 * Math.PI * t) / periods[0] + phases[0])
        + 0.05 * range * Math.sin((2 * Math.PI * t) / periods[1] + phases[1]);
      const normal = mid + drift + waves + 0.008 * range * gaussian(rng);

      if (spike) {
        spike.left -= 1;
        if (spike.left <= 0) spike = null;
        else return clamp(spike.value + 0.01 * range * gaussian(rng));
      }
      if (rng() < SPIKE_PROBABILITY) {
        const sign = rng() < 0.5 ? -1 : 1;
        spike = { left: Math.round(randomBetween(rng, SPIKE_SECONDS)), value: mid + sign * randomBetween(rng, [0.38, 0.48]) * range };
      }
      return clamp(spike ? spike.value : normal);
    },
  };
}

// Valeurs que l'application peut écrire : registres holding jamais recalculés, et sorties TOR (coils).
// Elles servent à démontrer l'écriture vers l'automate : la valeur écrite est relue telle quelle.
const SETPOINTS = [
  { address: 10, initial: 250 }, // consigne de température (x0.1 °C) : 25,0 °C
  { address: 11, initial: 200 }, // consigne de pression (x0.01 bar) : 2,00 bar
];
const COIL_COUNT = 4; // coil 0 : marche pompe ; tous à 0 (arrêt) au démarrage
const REGISTER_COUNT = 16; // adresses 0 à 15 ; celles qui ne servent à rien lisent 0, comme un vrai automate

module.exports = { SIGNALS, SETPOINTS, COIL_COUNT, REGISTER_COUNT, createSignal };
