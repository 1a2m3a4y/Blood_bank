FROM node:20-alpine
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY services/request-service ./services/request-service

RUN npm install --workspace=shared --workspace=services/request-service --omit=dev

WORKDIR /app/services/request-service
EXPOSE 3004
CMD ["node", "src/server.js"]
