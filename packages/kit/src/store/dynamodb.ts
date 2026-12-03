import { createHash } from "node:crypto";
import { DeleteCommand, GetCommand, QueryCommand, TransactWriteCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { AppItem, Hop, Outcome, TokenState, Waiter } from "../core/types.ts";
import type { BatonStore, Loaded } from "./types.ts";

export interface DynamoStoreOptions {
  client: DynamoDBDocumentClient;
  /** Single table with string keys `PK` and `SK`, and TTL on the attribute `ttl`. */
  table: string;
  /** How long idempotency records are kept. Default 48 hours (the spec asks for at least 24). */
  idempotencyTtlSeconds?: number;
}

/*
 * Items (single table):
 *   TOKEN#<id>  STATE                 rev, state (JSON)
 *   TOKEN#<id>  HOP#<version, 10 digits>   hop (JSON)            append-only
 *   TOKEN#<id>  WAIT#<seq, 12 digits>      waiter (JSON)         the queue, in order
 *   TOKEN#<id>  MEMBER#<participant>       seq                   "is in the queue" marker
 *   TOKEN#<id>  NOTICE#<version>           hop (JSON)            arrival not announced yet
 *   IDEM#<id>#<key>  IDEM             requestHash, outcome (JSON), ttl
 *   APP#<key>   APP                   rev, value (JSON)
 *
 * Values the kit does not need to query are stored as JSON strings, so any payload shape survives the round trip.
 */
const pad = (n: number, width: number) => String(n).padStart(width, "0");
const tokenPk = (id: string) => `TOKEN#${id}`;
const isCancelled = (error: unknown) => (error as { name?: string })?.name === "TransactionCanceledException";

/**
 * DynamoDB store. One `commit` is one `TransactWriteItems`: every condition holds and every item is written, or nothing is.
 * The main condition is `rev = :expected` on the STATE item; the others guard the same facts a second time.
 */
export function dynamoStore(options: DynamoStoreOptions): BatonStore {
  const { client, table } = options;
  const ttlSeconds = options.idempotencyTtlSeconds ?? 48 * 3600;
  const notExists = "attribute_not_exists(PK)";

  const queryPrefix = async (pk: string, prefix: string, after?: string) => {
    const items: Record<string, unknown>[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const page = await client.send(
        new QueryCommand({
          TableName: table,
          ConsistentRead: true,
          KeyConditionExpression: after ? "PK = :pk AND SK BETWEEN :after AND :end" : "PK = :pk AND begins_with(SK, :prefix)",
          ExpressionAttributeValues: after ? { ":pk": pk, ":after": after, ":end": `${prefix}￿` } : { ":pk": pk, ":prefix": prefix },
          ExclusiveStartKey: start,
        }),
      );
      items.push(...(page.Items ?? []));
      start = page.LastEvaluatedKey;
    } while (start);
    return items;
  };

  return {
    async load(tokenId): Promise<Loaded | null> {
      // STATE first, then the queue. If the queue changed in between, `rev` changed too and the commit will conflict.
      const state = await client.send(new GetCommand({ TableName: table, Key: { PK: tokenPk(tokenId), SK: "STATE" }, ConsistentRead: true }));
      if (!state.Item) return null;
      const waiters = await queryPrefix(tokenPk(tokenId), "WAIT#");
      return { state: JSON.parse(state.Item.state as string) as TokenState, queue: waiters.map((w) => JSON.parse(w.waiter as string) as Waiter) };
    },

    async create(state, genesis) {
      const PK = tokenPk(state.tokenId);
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: table, Item: { PK, SK: "STATE", rev: state.rev, state: JSON.stringify(state) }, ConditionExpression: notExists } },
              { Put: { TableName: table, Item: { PK, SK: `HOP#${pad(genesis.version, 10)}`, hop: JSON.stringify(genesis) }, ConditionExpression: notExists } },
            ],
          }),
        );
        return "ok";
      } catch (error) {
        if (isCancelled(error)) return "exists";
        throw error;
      }
    },

    async commit(tokenId, plan) {
      const PK = tokenPk(tokenId);
      const revIs = { ConditionExpression: "rev = :expected", ExpressionAttributeValues: { ":expected": plan.expectRev } };
      const items: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]> = [];

      if (plan.next) items.push({ Put: { TableName: table, Item: { PK, SK: "STATE", rev: plan.next.rev, state: JSON.stringify(plan.next) }, ...revIs } });
      else items.push({ ConditionCheck: { TableName: table, Key: { PK, SK: "STATE" }, ...revIs } });

      if (plan.appendHop) {
        const hop = JSON.stringify(plan.appendHop);
        items.push({ Put: { TableName: table, Item: { PK, SK: `HOP#${pad(plan.appendHop.version, 10)}`, hop }, ConditionExpression: notExists } });
        // Transactional outbox: the notice is written with the hop, and deleted once the arrival has been announced.
        items.push({ Put: { TableName: table, Item: { PK, SK: `NOTICE#${pad(plan.appendHop.version, 10)}`, hop } } });
      }
      if (plan.dequeue) {
        const exists = "attribute_exists(PK)";
        items.push({ Delete: { TableName: table, Key: { PK, SK: `WAIT#${pad(plan.dequeue.seq, 12)}` }, ConditionExpression: exists } });
        items.push({ Delete: { TableName: table, Key: { PK, SK: `MEMBER#${plan.dequeue.participant}` }, ConditionExpression: exists } });
      }
      if (plan.enqueue) {
        items.push({ Put: { TableName: table, Item: { PK, SK: `WAIT#${pad(plan.enqueue.seq, 12)}`, waiter: JSON.stringify(plan.enqueue) }, ConditionExpression: notExists } });
        items.push({ Put: { TableName: table, Item: { PK, SK: `MEMBER#${plan.enqueue.participant}`, seq: plan.enqueue.seq }, ConditionExpression: notExists } });
      }
      for (const w of plan.appWrites) {
        const Key = { PK: `APP#${w.key}`, SK: "APP" };
        const condition =
          w.expectRev === null ? { ConditionExpression: notExists } : { ConditionExpression: "rev = :rev", ExpressionAttributeValues: { ":rev": w.expectRev } };
        if ("delete" in w) items.push({ Delete: { TableName: table, Key, ...condition } });
        else items.push({ Put: { TableName: table, Item: { ...Key, rev: (w.expectRev ?? 0) + 1, value: JSON.stringify(w.value ?? null) }, ...condition } });
      }
      items.push({
        Put: {
          TableName: table,
          Item: {
            PK: `IDEM#${tokenId}#${plan.idempotency.key}`,
            SK: "IDEM",
            requestHash: plan.idempotency.requestHash,
            outcome: JSON.stringify(plan.idempotency.outcome),
            ttl: Math.floor(Date.now() / 1000) + ttlSeconds,
          },
          ConditionExpression: notExists,
        },
      });

      // The request token covers the SDK's own resends of this exact attempt. It includes `expectRev`
      // because a retry after a conflict is a different transaction and must not reuse the token.
      const ClientRequestToken = createHash("sha256").update(`${tokenId}\n${plan.idempotency.key}\n${plan.expectRev}`).digest("hex").slice(0, 36);
      try {
        await client.send(new TransactWriteCommand({ TransactItems: items, ClientRequestToken }));
        return "ok";
      } catch (error) {
        if (isCancelled(error)) return "conflict";
        throw error;
      }
    },

    async getIdempotency(tokenId, key) {
      const hit = await client.send(new GetCommand({ TableName: table, Key: { PK: `IDEM#${tokenId}#${key}`, SK: "IDEM" }, ConsistentRead: true }));
      return hit.Item ? { requestHash: hit.Item.requestHash as string, outcome: JSON.parse(hit.Item.outcome as string) as Outcome } : null;
    },

    async hops(tokenId, opts = {}) {
      const after = opts.after === undefined ? undefined : `HOP#${pad(opts.after, 10)}\u0000`;
      const items = await queryPrefix(tokenPk(tokenId), "HOP#", after);
      const all = items.map((i) => JSON.parse(i.hop as string) as Hop);
      return opts.limit === undefined ? all : all.slice(0, opts.limit);
    },

    async getApp(keys) {
      const out: Record<string, AppItem | null> = {};
      for (const key of keys) {
        const hit = await client.send(new GetCommand({ TableName: table, Key: { PK: `APP#${key}`, SK: "APP" }, ConsistentRead: true }));
        out[key] = hit.Item ? { rev: hit.Item.rev as number, value: JSON.parse(hit.Item.value as string) } : null;
      }
      return out;
    },

    async pendingNotices(tokenId) {
      return (await queryPrefix(tokenPk(tokenId), "NOTICE#")).map((i) => JSON.parse(i.hop as string) as Hop);
    },

    async ackNotice(tokenId, version) {
      await client.send(new DeleteCommand({ TableName: table, Key: { PK: tokenPk(tokenId), SK: `NOTICE#${pad(version, 10)}` } }));
    },
  };
}
