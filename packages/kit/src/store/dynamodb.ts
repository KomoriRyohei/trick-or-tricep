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
/**
 * True when the transaction was cancelled because a condition did not hold or another transaction touched the same items:
 * the cases where reading again and deciding again is the right thing. Throttling, validation and size errors are thrown.
 */
const isConflict = (error: unknown): boolean => {
  const e = error as { name?: string; CancellationReasons?: { Code?: string }[] };
  if (e?.name !== "TransactionCanceledException") return false;
  const codes = (e.CancellationReasons ?? []).map((r) => r.Code ?? "None").filter((c) => c !== "None");
  return codes.length > 0 && codes.every((c) => c === "ConditionalCheckFailed" || c === "TransactionConflict");
};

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
        if (isConflict(error)) return "exists";
        throw error;
      }
    },

    async commit(tokenId, plan) {
      const PK = tokenPk(tokenId);
      const revIs = { ConditionExpression: "rev = :expected", ExpressionAttributeValues: { ":expected": plan.expectRev } };
      const items: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]> = [];

      if (plan.next) items.push({ Put: { TableName: table, Item: { PK, SK: "STATE", rev: plan.next.rev, state: JSON.stringify(plan.next) }, ...revIs } });
      else if (plan.expectRev !== null) items.push({ ConditionCheck: { TableName: table, Key: { PK, SK: "STATE" }, ...revIs } });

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
      // App records are updated in place and deleted by a tombstone, so a record's rev only ever goes up.
      const appIs = (expectRev: number | null) =>
        expectRev === null
          ? { ConditionExpression: "attribute_not_exists(PK) OR deleted = :gone", values: { ":gone": true } }
          : { ConditionExpression: "rev = :rev AND attribute_not_exists(deleted)", values: { ":rev": expectRev } };
      for (const w of plan.appWrites) {
        const Key = { PK: `APP#${w.key}`, SK: "APP" };
        const { ConditionExpression, values } = appIs(w.expectRev);
        if ("delete" in w) {
          items.push({ Update: { TableName: table, Key, ConditionExpression, UpdateExpression: "SET rev = rev + :one, deleted = :gone REMOVE #v", ExpressionAttributeNames: { "#v": "value" }, ExpressionAttributeValues: { ...values, ":one": 1, ":gone": true } } });
        } else {
          items.push({ Update: { TableName: table, Key, ConditionExpression, UpdateExpression: "SET rev = if_not_exists(rev, :zero) + :one, #v = :value REMOVE deleted", ExpressionAttributeNames: { "#v": "value" }, ExpressionAttributeValues: { ...values, ":zero": 0, ":one": 1, ":value": JSON.stringify(w.value ?? null) } } });
        }
      }
      for (const c of plan.appChecks) {
        const { ConditionExpression, values } = appIs(c.expectRev);
        items.push({ ConditionCheck: { TableName: table, Key: { PK: `APP#${c.key}`, SK: "APP" }, ConditionExpression, ExpressionAttributeValues: values } });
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

      // No ClientRequestToken: a retry after a conflict is a different transaction, and double commits are
      // already impossible because of the `rev` condition and the idempotency item.
      try {
        await client.send(new TransactWriteCommand({ TransactItems: items }));
        return "ok";
      } catch (error) {
        if (isConflict(error)) return "conflict";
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
        out[key] = hit.Item && !hit.Item.deleted ? { rev: hit.Item.rev as number, value: JSON.parse(hit.Item.value as string) } : null;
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
