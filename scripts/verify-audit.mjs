import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyAuditChain } from '../server/audit-chain.ts';

const input = process.argv[2];
if (!input) {
  console.error('Usage: npm run audit:verify -- path/to/plumb-audit.json');
  process.exitCode = 2;
} else {
  try {
    const parsed = JSON.parse(readFileSync(resolve(input), 'utf8'));
    const entries = Array.isArray(parsed) ? parsed : parsed.entries;
    const result = verifyAuditChain(entries);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Audit verification failed.');
    process.exitCode = 1;
  }
}
