# Deploy Baton

One right to deploy per target, held by one party at a time. Only the holder deploys. When the holder is done, they pass it to a named teammate.

This is sample 2 of One Baton Kit. It uses the same kit as the Faceless Ghost with `policy: "directed"` (hand over by naming the next holder), a hold limit of 30 minutes, and a delivery lease of 10 minutes. Everything runs on localhost, and the state is in memory.

## Run it

Needs Node 24 and, once, `corepack pnpm install` at the repository root.

```sh
node server.ts              # 127.0.0.1:5180 (PORT=5181 node server.ts for another port)
```

The CLI needs only Node 24. It does not import the kit, so it also runs where the workspace is not installed:

```sh
export BATON_URL=http://127.0.0.1:5180    # the default
export BATON_AS=alice                     # or pass --as alice

node bin/baton.ts take deploy:web         # exit 0 if you hold it, 1 if you are only queued
node bin/baton.ts status deploy:web
node bin/baton.ts pass deploy:web @bob    # the holder names the next holder
```

| Command | Output | Exit |
|---|---|---|
| `take` and you hold it | `received` or `already holding` | 0 |
| `take` and someone else holds it | `queued (N)` | 1 |
| `take` answered `received`, but the token has since moved on | `lost: held by <name>` | 1 |
| `pass` done | `passed to <name>` | 0 |
| `pass` refused (`not-holder`, `self-pass`, `no-such-token`, ...) | `refused: <reason>` | 1 |
| `status` | holder, state, time held, time left, queue | 0 (1 if no such token) |
| wrong arguments, no name, server unreachable | the reason | 2 |

The first `take` of an unknown token creates it, and the taker holds it. A holder who was handed the token by name confirms it with `take`. After 30 minutes the head of the queue can take a held token (a newcomer is queued first and takes it on the next `take`). After 10 minutes anyone can take a delivery that was not confirmed.

### Keys

Every `take` and `pass` carries an idempotency key, so sending the same request twice never takes or queues twice. `--key` or `BATON_KEY` sets it. In GitHub Actions it defaults to a key derived from `GITHUB_RUN_ID`, so re-running a job does not take or queue twice. Otherwise each run of the command makes a random one, and a failed connection is retried with that same key.

## In GitHub Actions

The runner needs Node 24 and a copy of this repository for the action and the CLI. The server must be reachable from the runner (the sample serves only `127.0.0.1`, so it fits a self-hosted runner on the same machine).

```yaml
name: deploy-web
on: workflow_dispatch
env:
  BATON_URL: http://127.0.0.1:5180
  BATON_AS: ci:web
jobs:
  deploy:
    runs-on: self-hosted
    steps:
      - uses: actions/checkout@v4
        with: { repository: your-org/curse-baton, path: .baton }
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - name: Take the baton (fails the job unless this job holds it)
        uses: ./.baton/apps/deploy-baton/action
        with:
          token: deploy:web
          as: ci:web
          url: ${{ env.BATON_URL }}
      - run: ./deploy.sh
      - name: Pass it on, even if the deploy failed
        if: always()
        run: node .baton/apps/deploy-baton/bin/baton.ts pass deploy:web @alice
```

If the job does not hold the token, the `take` step exits non-zero, the job fails, and `./deploy.sh` never runs. The action does not set a key. The CLI derives it from `GITHUB_RUN_ID`.

One thing to know: a re-run of a job uses the same `GITHUB_RUN_ID`, so it sends the same key and gets the first answer back. If that answer was `queued (1)`, the re-run says `queued (1)` again even if the token has since been passed to this job. Start a new run instead, or give the step `--key` with a new value.

## Demo for a split-terminal video

Start the server in a third terminal (or before recording), then run the same two commands in two terminals. They wait for the same instant and send their `take` together.

```sh
AT=$(( ($(date +%s) + 5) * 1000 ))                                  # 5 seconds from now; use the same value in both terminals
node demo/race.ts --as alice --at $AT --token deploy:demo-1       # terminal 1
node demo/race.ts --as bob   --at $AT --token deploy:demo-1       # terminal 2
```

Exactly one prints `alice: received` (or `bob: received`) and the other prints `bob: queued (1)`. Use a new `--token` for each take, or restart the server, because the first take of a token creates it.

## Limits

- A name is a label, not a login. Anyone who can reach the server can claim any name. That is fine for a demo on `127.0.0.1`, and not for anything else.
- The state is in memory and vanishes when the server stops.
- The server logs the command, the token, the name and the answer. It does not log addresses, User-Agent strings or keys.

## Tests

```sh
corepack pnpm --filter @one-baton/deploy-baton test       # PBT_RUNS=2000 for more runs
```
