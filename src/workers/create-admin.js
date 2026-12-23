import crypto from 'node:crypto';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { loadHostEnv } from './load-host-env.js';
import { getEnv } from '../lib/env.js';
import { getPrismaClient } from '../lib/db/client.js';
import { hashPassword } from '../lib/auth/session.js';

function promptLine(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    if (!stdin.isTTY) {
      reject(new Error('Interactive TTY is required to enter password securely without echoing'));
      return;
    }
    stdout.write(question);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (ch === '\u0003') {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        reject(new Error('Aborted'));
      } else if (ch === '\u007f' || ch === '\b') {
        if (value.length > 0) value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

export async function main() {
  loadHostEnv();
  getEnv();
  const emailRaw = await promptLine('Admin email: ');
  const email = emailRaw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Invalid email address');
  }
  const password = await promptHidden('Admin password (min 12 chars): ');
  if (password.length < 12) {
    throw new Error('Password must be at least 12 characters');
  }
  const confirm = await promptHidden('Confirm password: ');
  if (password !== confirm) {
    throw new Error('Passwords do not match');
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);
  const prisma = getPrismaClient();
  try {
    await prisma.user.upsert({
      where: { email },
      create: {
        id: crypto.randomUUID(),
        email,
        password_hash: passwordHash,
        role: 'admin',
        created_at: now,
        updated_at: now,
      },
      update: {
        password_hash: passwordHash,
        role: 'admin',
        updated_at: now,
      },
    });
    console.log(`Admin user saved for ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Failed to create admin user');
    process.exitCode = 1;
  });
}
