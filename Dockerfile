FROM node:20-alpine
WORKDIR /app

# Build tools for better-sqlite3 native compilation
RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && apk del python3 make g++

COPY server.js ./
COPY src ./src
COPY public ./public

RUN mkdir -p /app/data /app/backups \
    && chown -R node:node /app \
    && chmod -R a-w /app/server.js /app/src /app/public

USER node

VOLUME ["/app/data", "/app/backups"]

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
