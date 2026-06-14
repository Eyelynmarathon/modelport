FROM node:24-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY config ./config
COPY public ./public
COPY scripts ./scripts

RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/app/data \
    PROVIDERS_FILE=/app/config/providers.json \
    PUBLIC_DIR=/app/public

EXPOSE 3000
VOLUME ["/app/data"]

CMD ["node", "src/index.js"]
