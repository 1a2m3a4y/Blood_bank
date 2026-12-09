FROM node:20-alpine
WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY gateway ./gateway

RUN npm install --workspace=shared --workspace=gateway --omit=dev

WORKDIR /app/gateway
EXPOSE 3000
CMD ["node", "src/index.js"]
