import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, parseBackup, restoreBackup } from './backup.js';
import { createWorkspaceStore } from './store.js';

const contact = extra => ({
  id: 'person',
  self: '我',
  target: '对方',
  messages: [{ sender: '对方', text: '你好', timestamp: '2026-02-25 12:00:00' }],
  ...extra
});
const stateOf = patch => ({ ...createWorkspaceStore().getSnapshot(), ...patch });
const viaJson = record => parseBackup(JSON.stringify(record));
const bytesOf = async file => [...new Uint8Array(await file.arrayBuffer())];

test('avatars and media files survive a round trip byte for byte', async () => {
  const file = new File([new Uint8Array([0, 255, 13, 42])], 'avatar.jpg', { type: 'image/jpeg', lastModified: 123 }),
    record = await buildBackup(
      stateOf({ contacts: [contact({ targetAvatarFile: file, mediaAssets: [{ file }], sessionPhoto: 'data:,x' })] })
    ),
    [restored] = restoreBackup(viaJson(record)).contacts;
  assert.equal(restored.targetAvatarFile.name, 'avatar.jpg');
  assert.equal(restored.targetAvatarFile.type, 'image/jpeg');
  assert.deepEqual(await bytesOf(restored.targetAvatarFile), [0, 255, 13, 42]);
  assert.deepEqual(await bytesOf(restored.mediaAssets[0].file), [0, 255, 13, 42]);
  assert.equal(restored.sessionPhoto, 'data:,x');
});

test('a media-free backup keeps corrections and the self profile without binary copies', async () => {
  const file = new File(['private-image'], 'photo.jpg', { type: 'image/jpeg' }),
    corrections = [{ kind: 'question', key: 'k', excluded: true, at: 123 }],
    source = contact({
      selfAvatarFile: file,
      targetAvatarData: 'data:image/jpeg;base64,AAAA',
      interactionCorrections: corrections
    });
  source.messages[0].attachments = [{ kind: 'image', file, fileName: 'photo.jpg' }];
  const record = await buildBackup(stateOf({ contacts: [source], selfProfile: { samples: [{ text: '好呀' }] } }), {
      includeMedia: false
    }),
    [copy] = record.state.contacts;
  assert.equal(copy.selfAvatarFile, null);
  assert.equal(copy.targetAvatarData, null);
  assert.equal(copy.messages[0].attachments[0].file, null);
  assert.equal(copy.messages[0].attachments[0].fileName, 'photo.jpg');
  assert.deepEqual(copy.interactionCorrections, corrections);
  assert.equal(restoreBackup(viaJson(record)).selfProfile.samples[0].text, '好呀');
});

test('unknown fields from a newer version are kept; authorization and unsafe keys are not', async () => {
  const text =
      '{"format":"relationship-notes-backup","version":1,"state":{"contacts":[],"goals":[],"future":{"on":true},"sharedContactId":"private","__proto__":{"polluted":1}}}',
    restored = restoreBackup(parseBackup(text));
  assert.deepEqual(restored.persistenceExtensions.future, { on: true });
  assert.equal(restored.persistenceExtensions.sharedContactId, undefined);
  assert.equal(restored.polluted, undefined);
  const again = await buildBackup(stateOf(restored));
  assert.equal(again.schemaVersion, 2);
  assert.deepEqual(again.state.future, { on: true });
  assert.equal(again.state.sharedContactId, undefined);
});

test('foreign formats, duplicated contacts and malformed messages are rejected', () => {
  const backup = (state, extra) => ({ format: 'relationship-notes-backup', version: 1, state, ...extra });
  for (const record of [
    backup({ contacts: [], goals: [] }, { format: 'other' }),
    backup({ contacts: [], goals: [] }, { version: 2 }),
    backup({ contacts: [] }),
    backup({ contacts: [contact(), contact()], goals: [] }),
    backup({ contacts: [contact({ messages: [{ sender: '我' }] })], goals: [] }),
    backup({ contacts: [contact({ self: 1 })], goals: [] })
  ])
    assert.throws(() => viaJson(record));
});
