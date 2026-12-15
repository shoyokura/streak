// Turn a password into the ADMIN_PASSWORD secret: a salted PBKDF2-SHA256 hash.
// The password itself is never stored anywhere.
//   node scripts/hash-password.mjs 'your password' | npx wrangler secret put ADMIN_PASSWORD
import { pbkdf2Sync, randomBytes } from 'node:crypto';
const pw = process.argv[2];
if (!pw) { console.error("usage: node scripts/hash-password.mjs 'password'"); process.exit(1); }
const ITER = 100000; // the most Cloudflare Workers allow for PBKDF2
const salt = randomBytes(16);
const hash = pbkdf2Sync(pw, salt, ITER, 32, 'sha256');
process.stdout.write(`pbkdf2:${ITER}:${salt.toString('base64')}:${hash.toString('base64')}`);
