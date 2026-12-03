# One container, one process: Bone Classic at / and Deploy Baton at /baton (apps/host).
# The app speaks plain HTTP. Put a TLS-terminating proxy in front (the microphone needs HTTPS in the browser).
# State is memory inside the process, so run exactly ONE instance of this container.
# There is no AI judge off Cloudflare: the house judge scores the shouts here.
FROM node:24-slim

# corepack comes with the image's Node; npm and tar too.
RUN corepack enable

# The image's own non-root user is `node` (uid 1000).
RUN mkdir /app && chown node:node /app
USER node
WORKDIR /app
COPY --chown=node:node . .

# The lockfile is the only source of versions. The sources run as TypeScript directly: there is no build step for them.
RUN corepack pnpm install --frozen-lockfile --prod

ENV HOST=0.0.0.0 \
    PORT=8080
EXPOSE 8080
CMD ["node", "apps/host/server.ts"]
