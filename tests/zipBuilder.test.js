import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, sanitizeArchiveFilename, getUniqueArchiveFilename, createZipBlob } from '../src/utils/zipBuilder.js';

test('crc32 matches standard IEEE 802.3 vector', () => {
    const bytes = new TextEncoder().encode('123456789');
    assert.equal(crc32(bytes), 0xcbf43926);
});

test('sanitizeArchiveFilename strips path traversal and unsafe characters', () => {
    assert.equal(sanitizeArchiveFilename('../outside 12:34:56 PRDR_1.png'), 'outside 12_34_56 PRDR_1.png');
    assert.equal(sanitizeArchiveFilename('..\\..\\evil.png'), 'evil.png');
    assert.equal(sanitizeArchiveFilename('/abs/path/../../photo.png'), 'abs_path_photo.png');
    assert.equal(sanitizeArchiveFilename('../..'), 'image.png');
    assert.equal(sanitizeArchiveFilename('2025-01-01 12.00.00 PRDR31155361589_1.png'), '2025-01-01 12.00.00 PRDR31155361589_1.png');
});

test('getUniqueArchiveFilename deduplicates collisions without losing entries', () => {
    const used = new Set();
    assert.equal(getUniqueArchiveFilename('photo.png', used), 'photo.png');
    assert.equal(getUniqueArchiveFilename('photo.png', used), 'photo (1).png');
    assert.equal(getUniqueArchiveFilename('Photo.png', used), 'Photo (2).png');
    assert.equal(used.size, 3);
});

test('createZipBlob packages 200 entries including duplicate names into a valid ZIP', async () => {
    const entries = Array.from({ length: 200 }, (_, i) => ({
        filename: i === 0 ? '../outside 12:34:56 PRDR_0.png' : (i < 3 ? 'duplicate.png' : `2025-01-01 12.00.${String(i).padStart(2, '0')} PRDR_${i}.png`),
        blob: new Blob([`png-data-${i}`], { type: 'image/png' })
    }));

    const zipBlob = await createZipBlob(entries);
    assert.equal(zipBlob.type, 'application/zip');

    const bytes = new Uint8Array(await zipBlob.arrayBuffer());
    const view = new DataView(bytes.buffer);

    // Verify End of Central Directory signature and entry count = 200
    const eocdOffset = bytes.length - 22;
    assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
    assert.equal(view.getUint16(eocdOffset + 8, true), 200);
    assert.equal(view.getUint16(eocdOffset + 10, true), 200);
});
