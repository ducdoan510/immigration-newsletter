import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = path.resolve(__dirname, '../../data');
const targetDir = path.resolve(__dirname, '../public/data');

if (!fs.existsSync(sourceDir)) {
  console.warn(`[sync-data] Source directory not found at ${sourceDir}`);
  process.exit(0);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(targetDir, { recursive: true });
fs.cpSync(sourceDir, targetDir, { recursive: true });
console.log(`[sync-data] Synced ${sourceDir} -> ${targetDir}`);
