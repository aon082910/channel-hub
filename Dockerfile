FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
RUN npm install --workspaces --include-workspace-root
COPY server server
COPY web web
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/public ./server/public
COPY --from=build /app/node_modules ./node_modules

ENV NODE_ENV=production \
    PORT=8085 \
    DATA_DIR=/config

VOLUME ["/config", "/media"]
EXPOSE 8085

CMD ["node", "server/dist/index.js"]
