const { Router } = require('express');
const asyncHandler = require('./asyncHandler');
const { validateChat } = require('../validation/assistant');
const { AssistantUnavailableError } = require('../services/ollamaClient');

// Un CPU fait tourner une génération à la fois : au-delà, on refuse plutôt que d'empiler des requêtes de plusieurs secondes.
const MAX_IN_FLIGHT = 2;

function createAssistantRouter({ assistantService }) {
  const router = Router();
  let inFlight = 0;

  router.get('/status', asyncHandler(async (req, res) => {
    res.json(await assistantService.status());
  }));

  router.post('/chat', asyncHandler(async (req, res) => {
    const { value, error } = validateChat(req.body);
    if (error) return res.status(400).json({ error });
    if (inFlight >= MAX_IN_FLIGHT) {
      res.set('Retry-After', '5');
      return res.status(429).json({ error: 'Assistant busy, retry in a few seconds' });
    }
    inFlight += 1;
    try {
      res.json(await assistantService.answer(value));
    } catch (err) {
      // 503 : le reste de l'application fonctionne, seul l'assistant est indisponible (détail technique non renvoyé).
      if (err instanceof AssistantUnavailableError) {
        return res.status(503).json({ error: `Assistant unavailable (${err.message})` });
      }
      throw err;
    } finally {
      inFlight -= 1;
    }
  }));

  return router;
}

module.exports = { createAssistantRouter };
