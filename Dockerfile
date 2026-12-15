FROM node:20-alpine
WORKDIR /app

# Build tools for better-sqlite3 native compilation
RUN apk add --no-cache python3 make g++

COPY package.json ./
RUN npm install --omit=dev && apk del python3 make g++

COPY server.js ./
COPY src ./src
COPY public ./public

RUN mkdir -p /app/data /app/backups && chown -R node:node /app
USER node

VOLUME ["/app/data", "/app/backups"]

EXPOSE 3000
CMD ["npm", "start"]
