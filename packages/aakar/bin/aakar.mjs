#!/usr/bin/env node
// Written to run on any Node that can parse it, so that an old one gets a plain message and not a stack trace.
const major = Number(process.versions.node.split('.')[0]);
if (major < 20 || Number.isNaN(major)) {
  console.error(
    `This needs Node 20 or later. You have Node ${process.versions.node}. Get a newer one from nodejs.org.`,
  );
  process.exit(1);
}
const { main } = await import('../lib/cli.mjs');
process.exitCode = await main(process.argv.slice(2));
