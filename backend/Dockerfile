# Immagine minimale per il deploy del backend ParkShare.
# Funziona su qualunque piattaforma che accetti un Dockerfile: Render,
# Railway, Fly.io, un VPS qualsiasi, ecc. Vedi README.md per le istruzioni
# passo-passo su Render (il percorso più semplice per un solo sviluppatore,
# senza bisogno di Docker in locale).

FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY src ./src

ENV PORT=3000
EXPOSE 3000

CMD ["node", "src/server.js"]
