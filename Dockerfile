# One container, one process: the Faceless Ghost at / and Deploy Baton at /baton (apps/host).
# The app speaks plain HTTP. Put a TLS-terminating proxy in front (the camera needs HTTPS in the browser).
# State is memory inside the process, so run exactly ONE instance of this container.
FROM node:24-slim

# curl and ca-certificates: scripts/build-site.sh fetches the face model. npm and tar come with the image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable

# The image's own non-root user is `node` (uid 1000).
RUN mkdir /app && chown node:node /app
USER node
WORKDIR /app
COPY --chown=node:node . .

# The lockfile is the only source of versions. The sources run as TypeScript directly: there is no build step for them.
RUN corepack pnpm install --frozen-lockfile --prod

# Fetch the face model and the MediaPipe wasm into dist/site once, so they are inside the image and served from our own origin.
RUN bash scripts/build-site.sh && rm -rf dist/.cache

ENV HOST=0.0.0.0 \
    PORT=8080
EXPOSE 8080
CMD ["node", "apps/host/server.ts"]
