#!/usr/bin/env node
// יצירת משתמש עורך (מודד הגשם) או החלפת סיסמה.
//   npm run user:create -- --remote     (במסד שבענן)
//   npm run user:create -- --local      (במסד המקומי לבדיקות)
//   npm run user:create -- --remote --delete <שם>   (מחיקת משתמש = ביטול גישה)
// הסיסמה לא נשמרת בשום מקום — רק hash מסוג PBKDF2-SHA256.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const where = args.includes('--remote') ? '--remote' : args.includes('--local') ? '--local' : null;
if (!where) { console.error('ציינו --remote (המסד בענן) או --local (מסד מקומי לבדיקות)'); process.exit(1); }
const delIdx = args.indexOf('--delete');

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a); });
  });
}

function runSql(sql) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rain-')), 'user.sql');
  fs.writeFileSync(file, sql, { mode: 0o600 });
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'rain-db', where, `--file=${file}`], { stdio: 'inherit' });
  } finally { fs.rmSync(path.dirname(file), { recursive: true, force: true }); }
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

if (delIdx >= 0) {
  const u = String(args[delIdx + 1] || '').trim().toLowerCase();
  if (!u) { console.error('חסר שם משתמש למחיקה'); process.exit(1); }
  runSql(`DELETE FROM users WHERE username = ${q(u)};`);
  console.log(`המשתמש ${u} נמחק. ההתחברות שלו מבוטלת מיד.`);
  process.exit(0);
}

const username = (await ask('שם משתמש (באנגלית, למשל rain): ')).trim().toLowerCase();
if (!/^[a-z0-9._-]{2,32}$/.test(username)) { console.error('שם משתמש: 2–32 תווים, אותיות אנגליות/ספרות/נקודה/מקף'); process.exit(1); }
const p1 = await ask('סיסמה (לפחות 10 תווים): ', true);
if (p1.length < 10) { console.error('הסיסמה קצרה מדי'); process.exit(1); }
const p2 = await ask('הקלידו שוב את הסיסמה: ', true);
if (p1 !== p2) { console.error('הסיסמאות לא תואמות'); process.exit(1); }

const ITER = 100000; // המקסימום ש-Cloudflare Workers תומך בו ל-PBKDF2
const salt = crypto.randomBytes(16);
const hash = crypto.pbkdf2Sync(p1, salt, ITER, 32, 'sha256');
const stored = `pbkdf2$${ITER}$${salt.toString('base64')}$${hash.toString('base64')}`;
runSql(`INSERT INTO users (username, password_hash, role) VALUES (${q(username)}, ${q(stored)}, 'editor')
ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash;`);
console.log(`\nהמשתמש "${username}" מוכן. אפשר להתחבר דרך "כניסת מודד" באפליקציה.`);
