// Accès des routes de server/routes/help.js (aide intégrée, nouveautés, journal des versions, premiers pas)
export default {
  'GET /help': { attendu: 'compte' },
  'GET /help/news': { attendu: 'compte' },
  'GET /help/changelog': { attendu: 'compte' },
  'GET /campaigns/:cid/first-steps': { attendu: 'membre' },
};
