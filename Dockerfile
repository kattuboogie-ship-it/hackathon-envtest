FROM node:22-bookworm-slim AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_FILE=/data/taskboard.db
WORKDIR /app/server
COPY server/package*.json ./
# better-sqlite3 ships a prebuilt binary; skipping scripts avoids compiling it (the slim image has no compiler)
RUN npm ci --omit=dev --ignore-scripts
COPY server/src ./src
COPY --from=client /app/client/dist /app/client/dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/index.js"]
