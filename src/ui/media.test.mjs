import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaUrls } from './media.js';

test('媒体 URL 保留撤销引用并在移除或卸载时失效', async () => {
  const urls = createMediaUrls();
  const file = new Blob(['media']);
  const url = urls(file);
  assert.equal(urls(file), url);
  urls.retain({ undoData: { file } });
  assert.equal(await (await fetch(url)).text(), 'media');
  urls.retain({});
  await assert.rejects(fetch(url));
  const replacement = urls(file);
  assert.notEqual(replacement, url);
  urls.dispose();
  urls.dispose();
  await assert.rejects(fetch(replacement));
});
