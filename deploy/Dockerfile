# syntax=docker/dockerfile:1
# Image de Grimoire de la Guilde (à construire depuis la racine du dépôt) :
#   docker build -f deploy/Dockerfile -t grimoire-app .
# ou, plus simplement, via deploy/docker-compose.yml (docker compose build).
#
# Node.js 24 LTS « Krypton » (sécurité assurée jusqu'au 30 avril 2028 ; Node 22 s'arrête le 30 avril 2027)
# sur Debian 13 « trixie » (stable). Pour changer : --build-arg NODE_VERSION=26 (ou NODE_VERSION dans .env).
ARG NODE_VERSION=24
ARG DEBIAN_RELEASE=trixie

# ---------------------------------------------------------------- outils de compilation (étapes de construction seulement)
FROM node:${NODE_VERSION}-${DEBIAN_RELEASE}-slim AS toolchain
# npm lance toujours « node-gyp rebuild » pour better-sqlite3 : python3 et make sont nécessaires même quand
# le binaire précompilé (linux-x64, linux-arm64) est utilisé ; g++ sert si une compilation réelle est requise.
# Les en-têtes de Node inclus dans l'image (/usr/local/include/node) évitent un téléchargement depuis nodejs.org.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./

# ---------------------------------------------------------------- dépendances de production uniquement
FROM toolchain AS deps
RUN if [ -f /usr/local/include/node/node.h ]; then export npm_config_nodedir=/usr/local; fi \
 && npm ci --omit=dev --no-audit --no-fund \
 && npm cache clean --force

# ---------------------------------------------------------------- construction du client (esbuild → web/dist)
FROM toolchain AS build
RUN if [ -f /usr/local/include/node/node.h ]; then export npm_config_nodedir=/usr/local; fi \
 && npm ci --no-audit --no-fund
COPY . .
RUN if [ -f scripts/build.mjs ]; then node scripts/build.mjs; \
    else echo "AVERTISSEMENT : scripts/build.mjs absent, client web non construit" >&2; fi \
 && mkdir -p server shared web scripts

# ---------------------------------------------------------------- image finale (sans compilateur ni dépendances de dév)
FROM node:${NODE_VERSION}-${DEBIAN_RELEASE}-slim AS runtime
# tini : PID 1 propre (transmet SIGTERM à Node, ramasse les processus zombies)
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=3000 \
    TRUST_PROXY=1
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/web ./web
COPY --from=build /app/scripts ./scripts
# guides et journaux des versions affichés dans l'appli (/api/docs, /api/help : centre d'aide, nouveautés ; FR et EN)
COPY --from=build /app/docs ./docs
# /data appartient à l'utilisateur non root « node » (uid 1000) ; docker-compose peut imposer un autre uid (APP_UID)
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
# santé : GET /api/health sans curl (fetch natif de Node)
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=3s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/index.js"]

LABEL org.opencontainers.image.title="Grimoire de la Guilde" \
      org.opencontainers.image.description="Plateforme de groupe pour une campagne de jeu de rôle (règles SRD 5.2.1) avec connecteur Claude" \
      org.opencontainers.image.licenses="UNLICENSED"
