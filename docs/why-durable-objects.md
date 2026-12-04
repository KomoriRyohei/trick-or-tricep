# Why Durable Objects fit this game

Trick or Tricep promises that each of the five places on stage has exactly one holder, and that a place changes hands exactly once when two phones ask for it at the same instant. A Cloudflare Durable Object has the same shape: for one id there is exactly one live object in the world, it handles one event at a time, and its storage is transactional.

So each contest is one Durable Object (`contest:<id>`) with SQLite storage. Every request for that contest, whether it is a claim of a place, a heartbeat, a cheer or the start of a round, goes through that single object. The kit's `decide` function stays pure: it takes the stored state, the request and `now`, and returns the new state. The object reads, decides and writes in one turn, so no lock and no second service is needed.

The same code runs in the Node host ([`apps/host`](../apps/host)) with the kit's memory store. The store contract in [`packages/kit`](../packages/kit) is what keeps the two in step: both stores pass the same contract tests.

What this buys on the free plan: no always-on server, one small object per contest that sleeps when nobody is in the hall, and nothing to clean up afterwards.
