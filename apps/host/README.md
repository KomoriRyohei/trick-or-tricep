# @one-baton/host

One Node process that serves both samples:

| Path | Served by |
|---|---|
| `GET /healthz` | the host itself: `200 ok` |
| `/baton`, `/baton/...` | Deploy Baton, with the prefix removed (`/baton/api/take` is its `/api/take`) |
| everything else | Bone Classic (`/`, `/api/*`, `/src/*`), with the house judge only: there is no AI off Cloudflare |

```
corepack pnpm --filter @one-baton/host dev      # http://127.0.0.1:8080
HOST=0.0.0.0 PORT=8080 node server.ts           # what the container runs
BATON_URL=http://localhost:8080/baton node ../deploy-baton/bin/baton.ts status deploy:web
```

`HOST` defaults to `127.0.0.1` and `PORT` to `8080`.

Play the hall without a microphone or a camera: open `http://127.0.0.1:8080/` and share the link it makes, or `http://127.0.0.1:8080/?c=test1234&role=stage&pose=auto&acc=80` for a simulated athlete and `http://127.0.0.1:8080/?c=test1234&role=seat&say=Nice%20wings!%20Hollow%20bones%2C%20zero%20percent%20body!&loud=80&for=1` for one typed cheer.

## Run exactly one instance

The state of both samples is memory inside this process. A second instance would be a second, separate set of arenas and batons, and a restart empties the state. Do not scale it out, and do not let two overlap during a deploy.

## HTTPS

The host speaks plain HTTP and has no TLS code. The browser needs HTTPS before it opens the microphone, so put a TLS-terminating proxy in front, send it to port 8080, and use `/healthz` as the health check.

## Image

`docker build -t one-baton .` from the repository root builds it. It runs as the non-root user `node`. (The archived ghost's face model is no longer fetched into the image.)
