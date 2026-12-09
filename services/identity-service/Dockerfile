FROM node:20-alpine
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY services/identity-service ./services/identity-service

RUN npm install --workspace=shared --workspace=services/identity-service --omit=dev

WORKDIR /app/services/identity-service
EXPOSE 3001
CMD ["node", "src/server.js"]
