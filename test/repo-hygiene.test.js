import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const internalDocsPath = new URL('../docs/superpowers', import.meta.url);
const gitignorePath = new URL('../.gitignore', import.meta.url);

async function pathExists(url) {
  try {
    await access(url);
    return true;
  } catch {
    return false;
  }
}

test('public repository does not keep internal superpowers docs', async () => {
  assert.equal(await pathExists(internalDocsPath), false);
});

test('public repository includes a gitignore for local and extension artifacts', async () => {
  const gitignore = await readFile(gitignorePath, 'utf8');

  assert.match(gitignore, /node_modules\//);
  assert.match(gitignore, /coverage\//);
  assert.match(gitignore, /\.DS_Store/);
  assert.match(gitignore, /Thumbs\.db/);
});
