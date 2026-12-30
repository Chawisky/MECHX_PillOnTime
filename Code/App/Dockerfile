# Image de production du distributeur (voir DEPLOIEMENT.md).
# Construit l'interface React, puis lance le serveur Node qui la sert avec l'API et les WebSockets.

FROM node:22-alpine
WORKDIR /app

# 1. Dépendances (couche mise en cache tant que les package.json ne changent pas)
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci

# 2. Code, compilation de l'interface, puis on retire les outils de développement
COPY shared shared
COPY backend backend
COPY frontend frontend
RUN npm run build && npm prune --omit=dev

# 3. Réglages par défaut pour l'hébergeur (les secrets se mettent dans son tableau de bord, jamais ici)
ENV NODE_ENV=production \
    PORT=3000 \
    TZ=Europe/Paris \
    DEVICE_MODE=ws \
    TRUST_PROXY=1 \
    DATA_FILE=/data/db.json

# /data doit être un disque persistant, sinon les données sont perdues à chaque mise à jour.
# Il se monte chez l'hébergeur (Railway : « Attach volume »), ou avec « docker run -v ».
# (Pas d'instruction VOLUME ici : Railway la refuse.)
EXPOSE 3000
# PORT peut être imposé par l'hébergeur : le contrôle de santé suit
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- "http://localhost:${PORT:-3000}/api/health" || exit 1
CMD ["node", "backend/src/server.js"]
