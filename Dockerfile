# CharTech en Docker (para la VPS o una netbook con Linux)
FROM node:24-alpine
RUN apk add --no-cache tzdata
ENV TZ=America/Argentina/Buenos_Aires NODE_ENV=production DATA_DIR=/data PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
