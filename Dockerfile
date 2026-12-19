FROM node:26.13.0-bookworm-slim AS base
WORKDIR /app

FROM base AS build
COPY --chown=node:node package.json package-lock.json .npmrc .nvmrc ./
RUN test "$(node -p process.versions.node)" = "$(cat .nvmrc)" && chown node:node /app
USER node
RUN npm ci --include=dev --no-audit --no-fund
COPY --chown=node:node . .
RUN npm run check && npm run studio:test && npm run studio:build
RUN npm prune --omit=dev --ignore-scripts --offline --no-audit --no-fund

FROM base
ENV NODE_ENV=production HOME=/data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/app/content ./app/content
COPY --from=build /app/public/images ./public/images
COPY --from=build /app/dist/studio ./dist/studio
COPY --from=build /app/studio/login.* ./studio/
COPY --from=build /app/server ./server
RUN rm server/*.test.ts && chmod -R a+rX /app
USER node
CMD ["node", "--env-file=/run/secrets/studio.env", "server/start.ts"]
