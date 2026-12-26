FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY src ./src
COPY public ./public
COPY scripts ./scripts
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./
COPY src ./src
COPY --from=build /app/public ./public
COPY migrations ./migrations
COPY deploy/supabase-ca.crt /app/deploy/supabase-ca.crt

# The video converter, deployed on its own with fly.video.toml. The site's image does not include it.
FROM runtime AS video
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
USER node
EXPOSE 8080
CMD ["node", "build/start-video-worker.mjs"]

FROM runtime
USER node
EXPOSE 3000
CMD ["node", "build/start.mjs"]
