import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, unlink, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';

function revision(bytes) {
  return '"' + createHash('sha256').update(bytes).digest('hex') + '"';
}

export function workspaceFile(file) {
  let pending = Promise.resolve();

  async function read() {
    try {
      const body = await readFile(file);
      return {body, etag: revision(body)};
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function replace(text, expected) {
    const existing = await read();
    if ((existing?.etag ?? null) !== expected) return null;
    await mkdir(dirname(file), {recursive: true});
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, text, {encoding: 'utf8', flag: 'wx', mode: 0o600});
      await rename(temporary, file);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
    return revision(text);
  }

  return {
    read,
    write(text, expected) {
      const result = pending.then(() => replace(text, expected));
      pending = result.catch(() => {});
      return result;
    }
  };
}
