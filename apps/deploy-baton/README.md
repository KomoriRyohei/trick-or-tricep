# Deploy Baton

One right to deploy per target, held by one party at a time. Only the holder deploys. When the holder is done, they pass it to a named teammate.

This is sample 2 of One Baton Kit. It uses the same kit as the Faceless Ghost with `policy: "directed"` (hand over by naming the next holder), a hold time of 10 minutes (a setting, see "The holder's lease"), and a delivery lease of 10 minutes. It runs locally (the server below; its state is in memory) and on the public Worker (`apps/edge`, one Durable Object per baton, state kept in the object's storage). `/baton` is a read-only board: the holder, the fence, the time left on the hold and the queue, re-read every 10 seconds (add `?token=deploy:api` for another target). A target nobody has taken yet shows as free until someone takes it. `/baton?token=demo:loop` is a demo target that always moves: on the public site, three simulated callers (`ana`, `ci:web`, `kiro-agent`) take, queue, pass and sometimes let a 20-second hold run out, with the real baton operations, while someone watches. `deploy:web` is the real target, and nobody can take or pass a `demo:*` token (403 `demo-token`). On a local server `demo:loop` stays free. The board never takes or passes: in the open playground a name is a label, not an account, which is why the public board only reads. A server with team tokens on keeps each team's batons apart and takes the name from a signed token: see "Use it with your team in 10 minutes".

## Run it

Needs Node 24 and, once, `corepack pnpm install` at the repository root.

```sh
node server.ts              # 127.0.0.1:5180 (PORT=5181 node server.ts for another port)
```

The CLI needs only Node 24. It does not import the kit (only `baton token issue` does, and it loads the kit when it runs), so it also runs where the workspace is not installed:

```sh
export BATON_URL=http://127.0.0.1:5180    # the default
export BATON_AS=alice                     # or pass --as alice

node bin/baton.ts take deploy:web         # exit 0 if you hold it (and prints your fence), 1 if you are only queued
node bin/baton.ts status deploy:web
node bin/baton.ts check deploy:web --fence 4   # exit 0 only if you hold it now and 4 is the current fence
node bin/baton.ts pass deploy:web @bob    # the holder names the next holder
node bin/baton.ts pass deploy:web         # or just lets go (see "Letting go" below)
```

| Command | Output | Exit |
|---|---|---|
| `take` and you hold it | `received (fence N)` or `already holding (fence N)` | 0 |
| `take` and someone else holds it | `queued (N)` | 1 |
| `take` repeated after the token has moved on (an old `received` that is no longer true) | `lost: held by <name>` (`lost: hold of <name> expired` after an expiry) | 1 |
| `check --fence N`, you hold it now and N is current | `current (fence N)` | 0 |
| `check --fence N`, anything else | `stale: held by <name>, fence <current>` (`stale: hold of <name> expired, fence N` after an expiry) | 1 |
| `pass` done | `passed to <name>` | 0 |
| `pass` with no name, someone is in the queue | `passed to <name>` (the head of the queue) | 0 |
| `pass` with no name, nobody is waiting | `released` | 0 |
| `take` by the caller who released the token, while it is still released | `lost: you released it` | 1 |
| `pass` refused (`not-holder`, `self-pass`, `no-such-token`, ...) | `refused: <reason>` | 1 |
| `status` | holder, state, fence, time held, time left, queue | 0 (1 if no such token) |
| wrong arguments, no name, server unreachable | the reason | 2 |

The first `take` of an unknown token creates it, and the taker holds it. A holder who was handed the token by name confirms it with `take`. After the hold time (10 minutes by default) a held token is **expired**: the holder no longer holds it, the head of the queue takes it on its next `take`, and with an empty queue the first caller takes it. After 10 minutes anyone can take a delivery that was not confirmed.

### The holder's lease

If the holder dies (a crashed agent, a killed CI job) and neither passes nor releases within the hold time, the right moves on. Nothing runs on a timer: the expiry is judged when the next request arrives, so there is never a moment with no holder.

Set the hold time with `holdMs` (`createBaton({ now, holdMs })`, `startServer({ holdMs })`, `startHost({ holdMs })`), or for the server process with the environment variable `BATON_HOLD_MS`: whole milliseconds, at least 1000. Anything else stops the server at start (exit 2, with a message).

```sh
BATON_HOLD_MS=120000 node server.ts       # a 2-minute hold time
```

After an expiry:

| Who | Asks | Answer |
|---|---|---|
| anyone | `status` | `holder: agent (held, expired)`, `left: 0m 0s`, the queue |
| the old holder | `check --fence <old>` | `stale: hold of agent expired, fence 0` (exit 1) |
| the old holder | `take` | `lost: hold of agent expired` (exit 1) |
| the old holder | `pass` or `pass @name` | `refused: not-holder` (exit 1) |
| the head of the queue (or anyone, if the queue is empty) | `take` | `received (fence 1)`, one higher than the old holder's |

A queued job does not receive the token by itself: it receives it on its next `take`, as a polling CI job does. After that, the old holder's fence is stale to `check` and to the guard. An agent must re-check its fence right before the irreversible step, because its hold can expire while it works.

Demo, with its own server and a short hold time (no Kiro needed):

```sh
./scripts/demo-lease-expiry.sh        # 8 seconds; ./scripts/demo-lease-expiry.sh 5 for 5 seconds
```

### Letting go

`baton pass <token>` with no name is for a holder who does not know who is next, such as a CI job. Only the holder can do it.

- If someone is in the queue, the token goes to the one at the head, as a delivery, exactly like a named pass.
- If nobody is waiting, the token is **released**. The caller is still the holder on record (a token never has no holder), but the next caller to take it receives it at once, with no waiting for any limit.

A caller who released the token cannot take it back while it is still released: their `take` exits 1 with `lost: you released it`, because someone else may receive it at any moment. Once another caller has held it, they can take it like anyone. So a job that releases at the end should use a name of its own for each run, such as `ci:web-<run id>` in the example below.

### Keys

Every `take` and `pass` carries an idempotency key, so sending the same request twice never takes or queues twice. `--key` or `BATON_KEY` sets it. In GitHub Actions it defaults to a key derived from `GITHUB_RUN_ID` and, when it is set, `GITHUB_RUN_ATTEMPT`. Otherwise each run of the command makes a random one, and a failed connection is retried with that same key.

A repeated `take` is judged against the token as it is now. If its first answer was `received` and the token has since moved on, you get `lost`, never a fence: a number that now belongs to another holder is not handed out twice.

## In GitHub Actions

The runner needs Node 24 and a copy of this repository for the action and the CLI. The server must be reachable from the runner (the local server `server.ts` serves only `127.0.0.1`, so it fits a self-hosted runner on the same machine; a hosted runner can use the public Worker's address as `BATON_URL`, with the limits below).

```yaml
name: deploy-web
on: workflow_dispatch
env:
  BATON_URL: http://127.0.0.1:5180
  BATON_AS: ci:web-${{ github.run_id }}   # one name per run: a name that released the token cannot take it back
jobs:
  deploy:
    runs-on: self-hosted
    steps:
      - uses: actions/checkout@v4
        with: { repository: your-org/one-baton-kit, path: .baton }
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - name: Take the baton (fails the job unless this job holds it)
        id: baton
        uses: ./.baton/apps/deploy-baton/action
        with:
          token: deploy:web
          as: ${{ env.BATON_AS }}
          url: ${{ env.BATON_URL }}
      - name: Deploy, with the fence
        env:
          FENCE: ${{ steps.baton.outputs.fence }}
        run: |
          node .baton/apps/deploy-baton/bin/baton.ts check deploy:web --fence "$FENCE"   # still the holder, right before acting
          ./deploy.sh --fence "$FENCE"                                                   # the target keeps a guard (see Fencing)
      - name: Let go of it, even if the deploy failed
        if: always()
        run: node .baton/apps/deploy-baton/bin/baton.ts pass deploy:web
```

The last step names nobody, so the workflow does not hard-code the next holder. If someone is waiting they get the token, and otherwise it is released for the next `take`. To hand it to a particular person instead, write `pass deploy:web @alice`.

If the job does not hold the token, the `take` step exits non-zero, the job fails, and `./deploy.sh` never runs. The action exposes the fence as its output `fence` (the CLI writes `fence=<n>` to `GITHUB_OUTPUT`). The action does not set a key. The CLI derives it from `GITHUB_RUN_ID` and `GITHUB_RUN_ATTEMPT`.

**Re-running a job.** A re-run keeps the same `GITHUB_RUN_ID` and gets a new `GITHUB_RUN_ATTEMPT`, so it sends a new key and is decided afresh. A job that was queued, and has since been passed the token, gets through on the re-run. One attempt keeps one key, so it never takes or queues twice, and a re-run does not either: the kit queues a name once and answers `already holding` to the holder.

## Demo for a split-terminal video

Start the server in a third terminal (or before recording), then run the same two commands in two terminals. They wait for the same instant and send their `take` together.

```sh
AT=$(( ($(date +%s) + 5) * 1000 ))                                  # 5 seconds from now; use the same value in both terminals
node demo/race.ts --as alice --at $AT --token deploy:demo-1       # terminal 1
node demo/race.ts --as bob   --at $AT --token deploy:demo-1       # terminal 2
```

Exactly one prints `alice: received (fence 0)` (or `bob: received (fence 0)`; fence 0 because the token is new) and the other prints `bob: queued (1)`. Use a new `--token` for each take, or restart the server, because the first take of a token creates it.

## Fencing: refusing a holder who lost the baton

Every right to deploy comes with a number, its **fence**. It is the kit's hop version: it goes up by one each time the right changes hands, and at no other time. The first holder has fence 0. `take` prints it, `status` shows it, and the GitHub action exposes it as the output `fence`.

A holder who lost the baton (the hold time passed and someone else took it, or it was passed on) still holds an older number. The deploy target keeps a guard that accepts a number only if it is not lower than the highest it has accepted (`src/fence.ts`, `acceptFence`). `demo/deploy.ts` is a small example of a target. Try it, with the server running:

```sh
node bin/baton.ts take  deploy:fence --as alice              # received (fence 0)
node bin/baton.ts pass  deploy:fence @bob --as alice
node bin/baton.ts take  deploy:fence --as bob                # received (fence 1)
node demo/deploy.ts --target web --fence 1                   # deployed web with fence 1   (bob)
node demo/deploy.ts --target web --fence 0                   # refused: stale fence 0 (highest accepted 1)   (alice, late)
node bin/baton.ts check deploy:fence --as alice --fence 0    # stale: held by bob, fence 1   (exit 1)
```

The guard keeps its highest number in `dist/deploy-baton/<target>.fence` (not committed). Delete that file to start again.

What this does and does not give you:

- The guard rejects an old number only **after a newer number has reached the target**. If the old holder acts before the new holder's first action arrives, the target has nothing higher to compare with. So the deploy should also run `baton check` right before it acts (the workflow above does). A small window between the check and the act remains.
- The target's "read the highest, compare, write the highest" must be atomic. `demo/deploy.ts` is single-process and does not do that.
- With the memory store, the numbers start again at 0 when the server restarts. A guard that has seen higher numbers then rejects every new one until its file is deleted. It fails safe. A durable store keeps the numbers.

## Use it with your team in 10 minutes

A server with **team tokens** turns names into something a caller cannot just type. Each person, CI job and agent gets a signed token. The server reads the name and the team from the token, never from the request, and keeps every team's batons apart: team `acme`'s `deploy:web` and team `zeta`'s `deploy:web` are two different batons. The sample below uses your own free Cloudflare account. Nothing here creates an AWS resource.

You need Node 24, a Cloudflare account, and a clone of this repository.

**1. Deploy the Worker to your account** (the public demo of this repository is not involved).

```sh
corepack pnpm install
./scripts/build-site.sh                  # once: the ghost's face model; the Worker serves both samples
cd apps/edge
corepack pnpm exec wrangler login
corepack pnpm deploy                     # builds dist/edge, then wrangler deploy
```

It prints your address, `https://one-baton-kit.<your-subdomain>.workers.dev` (the name is `name` in `apps/edge/wrangler.jsonc`; change it if you like). Deploy Baton is at `/baton`.

**2. Set the secret.** One long random string. Keep a copy in your password manager: you need it again to issue tokens.

```sh
openssl rand -hex 32                                          # copy the output
corepack pnpm exec wrangler secret put BATON_AUTH_SECRETS     # paste it
```

From now on a request **with** a token acts in its team, and a request **without** one acts in the open playground (below). To rotate later, put the new secret first: `new,old`. Old tokens keep working until you remove `old`.

**3. Issue tokens**, offline, on the admin's machine. The command needs only the secret, not the server.

```sh
export BATON_AUTH_SECRETS=<the secret>
node apps/deploy-baton/bin/baton.ts token issue --team acme --name ana        --kind person --days 30
node apps/deploy-baton/bin/baton.ts token issue --team acme --name ci:web     --kind ci     --days 90 --scope deploy:
node apps/deploy-baton/bin/baton.ts token issue --team acme --name kiro-agent --kind agent  --days 30 --scope deploy:
```

Each prints the token once on stdout (`obk_v1....`). `--scope deploy:` limits a token to token ids that start with `deploy:`. `baton token inspect <token>` shows what a token says, without any secret (it does not check the signature). The team is yours to choose (`a-z`, `0-9`, `_`, `-`; `playground` is taken).

**4. Put each token where its owner runs.**

- A person: `export BATON_URL=https://one-baton-kit.<you>.workers.dev/baton` and `export BATON_TOKEN=obk_v1...` in the shell (or `--token-file ~/.config/baton/token`, with the file readable only by you). Then `baton take deploy:web` needs no `--as`: the name is the token's. `--as` is allowed only if it matches.
- The CI job: a repository secret, for example `BATON_TOKEN_CI`, used as the action's `auth-token` (below).
- The agent: in the Kiro MCP config (`.kiro/settings/mcp.json`, or your user-level `~/.kiro/settings/mcp.json`), set `BATON_URL` to the same address with `/baton`, and `"BATON_TOKEN": "${BATON_TOKEN_KIRO}"` under `env`. Kiro expands `${NAME}` from its own environment, and only for variables you have approved in its settings ("Mcp Approved Env Vars", see [Kiro's MCP configuration](https://kiro.dev/docs/mcp/configuration/)). The token must be of kind `agent`, and the name `kiro-agent` in `BATON_AS` may stay (it must match the token). Never put a token itself in a file that is committed.

**5. The deploy step.**

```yaml
      - name: Take the baton (fails the job unless this job holds it)
        id: baton
        uses: ./.baton/apps/deploy-baton/action
        with:
          token: deploy:web
          url: https://one-baton-kit.<you>.workers.dev/baton
          auth-token: ${{ secrets.BATON_TOKEN_CI }}
      - name: Deploy, with the fence
        env:
          FENCE: ${{ steps.baton.outputs.fence }}
          BATON_URL: https://one-baton-kit.<you>.workers.dev/baton
          BATON_TOKEN: ${{ secrets.BATON_TOKEN_CI }}
        run: |
          node .baton/apps/deploy-baton/bin/baton.ts check deploy:web --fence "$FENCE"
          ./deploy.sh --fence "$FENCE"
```

The board at `/baton` has a small "Team token" field. Paste a token there to read your team's baton: the page shows the team and, in words, whether each name is a person, a CI job or an agent. The token stays in that tab's memory: not in the address, not stored, gone on reload.

**What a request with and without a token does.** The `Authorization: Bearer <token>` header decides, and nothing else. With a token: the team's namespace, or a `401` (a bad, forged or expired token, with the reason) or a `403` (the token's scope does not cover the target, or `as` is not the token's name). A bad token never falls back to the playground. Without a token: the playground, the namespace of the fixed public team `playground`, where token ids are as they always were (`deploy:web`, `demo:loop`) and names are labels anyone can type. With team tokens on, a tokenless request whose token id contains `/` is refused (`400`), because `/` is what separates a team from its ids.

**Two things to know before you rely on it.**

- **A missing secret is not an error.** A job whose token secret is empty or unset sends no header, so it acts in the playground: it takes the playground's `deploy:web`, not your team's, and nothing stops it. Check that the repository secret exists. A server that should have no open playground needs a switch this version does not have.
- **A fixed name cannot take back what it released.** With a token the caller's name is the token's name, always. A caller that releases the baton with nobody waiting stays the holder on record in the state `released`, and its own next `take` answers `lost: you released it` until another name has held it (the rule of "Letting go" above; it was harmless when a CI job used a new name for every run). So a pipeline whose only user is one CI token cannot take, release and take again by itself. Until that is decided, have the pipeline end with a named pass (`baton pass deploy:web @ana`), or let a second token (another name) take in between.

## Limits

- **In the open playground a name is a label, not a login.** Anyone who can reach the server can claim any name. With team tokens on, a request that carries a token is different: the name and the team come from a signed token. Tokens are **bearer secrets**: whoever has the string is that caller, so keep them in a secret store, never in the repository or a log. There are still **no user accounts and no single sign-on**, and **no revocation of one token**: let it expire (`--days`), or rotate the secret to cancel every token signed with the old one.
- A token's name is a team-local label. Two tokens with the same name in one team are the same participant, and the board shows the kind of the most recent one.
- On the local Node server the state is in memory and vanishes when the server stops. On the public Worker it is kept in a Durable Object and survives a restart.
- The server logs the command, the token, the name and the answer. It does not log addresses, User-Agent strings or keys.

## Tests

```sh
corepack pnpm --filter @one-baton/deploy-baton test       # PBT_RUNS=2000 for more runs
```
