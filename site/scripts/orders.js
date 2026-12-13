#!/usr/bin/env node
// Consume a single private JSON request on stdin. No keys, links or emails on stdout.
const { readFileSync } = require('node:fs');
const { support } = require('../../api/_lib/support');

(async () => {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const result = await support(input);
    console.log(JSON.stringify(result));
    if (
      result.unresolved ||
      result.accepted === false ||
      (input.action === 'refund' && result.providerStatus !== 'succeeded')
    )
      process.exitCode = 2;
  } catch {
    console.error(
      'Action not confirmed. Check settings, the order, payment and provider history before retrying.',
    );
    process.exitCode = 1;
  }
})();
