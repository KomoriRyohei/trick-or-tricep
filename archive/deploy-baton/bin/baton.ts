#!/usr/bin/env node
import { run } from "../src/cli.ts";

const result = await run(process.argv.slice(2), process.env);
if (result.out) process.stdout.write(result.out);
if (result.err) process.stderr.write(result.err);
process.exitCode = result.code;
