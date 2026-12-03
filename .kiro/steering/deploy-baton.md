---
inclusion: always
---
# Deploy Baton: one right to deploy

Only one party may deploy to a target at a time. The baton for a target (a token id such as `deploy:web`) says who. You are `kiro-agent`.

- Before anything that deploys or releases (a deploy script, a release, a change to production), call `baton_take` for the target.
- Continue only if the answer is `received` or `already-holding`. Keep the fence number it gives you, and give it to the deploy if the deploy takes one.
- If the answer is `queued` or `lost`, stop. Tell the user who holds the baton (the answer names the holder) and wait for the user.
- When you are finished, or if the work fails, call `baton_release`. If the user names the next person, call `baton_pass` to that person instead.
- Never deploy without holding the baton. Never use the shell, the `baton` command, or the server's address directly to take, pass, or get around it.
- If a tool says the server cannot be reached, stop and tell the user. Do not deploy.
