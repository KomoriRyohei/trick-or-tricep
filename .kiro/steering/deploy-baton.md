---
inclusion: always
---
# Deploy Baton: one right to deploy

Only one party may deploy to a target at a time. The baton for a target (a token id such as `deploy:web`) says who. You are `kiro-agent`, and with a team token that is the name in the token you were given: the tools send it, you never choose it. Do not look for, read or use any other credential.

- Before anything that deploys or releases (a deploy script, a release, a change to production), call `baton_take` for the target.
- Continue only if the answer is `received` or `already-holding`. Keep the fence number it gives you, and give it to the deploy if the deploy takes one.
- If the answer is `queued` or `lost`, stop. Tell the user who holds the baton (the answer names the holder) and wait for the user.
- Your hold can expire (10 minutes by default). Right before the irreversible step, re-check the fence: call `baton_take` again (or `baton_status`) and continue only on `already-holding` with the same fence. If it says `lost` or the status says `expired`, stop: the right has moved on, even if nothing told you.
- When you are finished, or if the work fails, call `baton_release`. If the user names the next person, call `baton_pass` to that person instead. After an expiry these are refused with `not-holder`: tell the user.
- Never deploy without holding the baton. Never use the shell, the `baton` command, or the server's address directly to take, pass, or get around it.
- If a tool says the server cannot be reached, stop and tell the user. Do not deploy.
