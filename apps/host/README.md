# @one-baton/host

One Node process that serves both samples:

| Path | Served by |
|---|---|
| `GET /healthz` | the host itself: `200 ok` |
| `/baton`, `/baton/...` | Deploy Baton, with the prefix removed (`/baton/api/take` is its `/api/take`) |
| everything else | the Faceless Ghost (`/`, `/api/*`, `/src/*`, `/mediapipe/*`, `/models/*`) |

```
corepack pnpm --filter @one-baton/host dev      # http://127.0.0.1:8080
HOST=0.0.0.0 PORT=8080 node server.ts           # what the container runs
BATON_URL=http://localhost:8080/baton node ../deploy-baton/bin/baton.ts status deploy:web
```

`HOST` defaults to `127.0.0.1` and `PORT` to `8080`.

## Run exactly one instance

The state of both samples is memory inside this process. A second instance would be a second, separate ghost and a second set of batons, and a restart empties the state. Do not scale it out, and do not let two overlap during a deploy.

## HTTPS

The host speaks plain HTTP and has no TLS code. The browser needs HTTPS before it opens the camera, so put a TLS-terminating proxy in front, send it to port 8080, and use `/healthz` as the health check.

## Image

`docker build -t one-baton .` from the repository root builds it (the face model and the MediaPipe wasm are fetched into the image by `scripts/build-site.sh`). It runs as the non-root user `node`.
