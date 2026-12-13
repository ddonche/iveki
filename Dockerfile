FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY src ./src
COPY public ./public
COPY scripts ./scripts
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./
COPY src ./src
COPY --from=build /app/public ./public
COPY migrations ./migrations
COPY deploy/supabase-ca.crt /app/deploy/supabase-ca.crt
USER node
EXPOSE 3000
CMD ["node", "build/start.mjs"]
