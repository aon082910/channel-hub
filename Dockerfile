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
# va-driver-all: the graphics card drivers that HW_ENCODER=vaapi needs; ffmpeg only recommends them.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg va-driver-all gosu \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/public ./server/public
COPY --from=build /app/node_modules ./node_modules

ENV NODE_ENV=production \
    PORT=8085 \
    DATA_DIR=/config \
    PUID=99 \
    PGID=100

VOLUME ["/config", "/media"]
EXPOSE 8085

COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod 755 /entrypoint.sh

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8085/lineup_status.json').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/entrypoint.sh"]
CMD ["node", "server/dist/index.js"]
