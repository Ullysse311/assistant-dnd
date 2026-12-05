// Lance le serveur sur les données de démo (npm run start:demo), sous Linux comme sous Windows
// (la syntaxe « DATA_DIR=… node … » des scripts npm ne marche pas dans l'invite de commandes de Windows).
process.env.DATA_DIR ||= './data-demo';
await import('../server/index.js');
