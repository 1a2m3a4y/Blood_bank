FROM node:20-alpine
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY services/donor-service ./services/donor-service

RUN npm install --workspace=shared --workspace=services/donor-service --omit=dev

WORKDIR /app/services/donor-service
EXPOSE 3002
CMD ["node", "src/server.js"]
