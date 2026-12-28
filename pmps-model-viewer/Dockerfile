FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY server ./server
ENV HOST=0.0.0.0
ENV PORT=8866
ENV MODEL_DIR=/app/model-resources
EXPOSE 8866
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8866/ || exit 1
CMD ["node", "server/resource-server.mjs"]
