FROM node:20-alpine
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY services/inventory-service ./services/inventory-service

RUN npm install --workspace=shared --workspace=services/inventory-service --omit=dev

WORKDIR /app/services/inventory-service
EXPOSE 3003
CMD ["node", "src/server.js"]
