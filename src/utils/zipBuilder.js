/**
 * STORE-mode ZIP archive builder.
 */

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[i] = c >>> 0;
    }
    return table;
})();

/**
 * Compute CRC-32 checksum for a Uint8Array.
 * @param {Uint8Array} bytes
 * @returns {number} Unsigned 32-bit CRC-32
 */
export function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Convert a Date to DOS time and date fields.
 * @param {Date} date
 * @returns {{ dosTime: number, dosDate: number }}
 */
function toDosDateTime(date) {
    const year = Math.max(1980, date.getFullYear());
    const dosTime =
        ((date.getHours() & 0x1f) << 11) |
        ((date.getMinutes() & 0x3f) << 5) |
        ((date.getSeconds() >> 1) & 0x1f);
    const dosDate =
        (((year - 1980) & 0x7f) << 9) |
        (((date.getMonth() + 1) & 0x0f) << 5) |
        (date.getDate() & 0x1f);
    return { dosTime, dosDate };
}

/**
 * Normalize and sanitize a filename for flat storage inside a ZIP archive.
 * @param {string} filename
 * @returns {string}
 */
export function sanitizeArchiveFilename(filename) {
    if (typeof filename !== 'string') {
        return 'image.png';
    }

    const segments = filename
        .split(/[/\\]+/)
        .filter((seg) => seg !== '' && seg !== '.' && seg !== '..')
        .map((seg) =>
            Array.from(seg, (ch) => (ch.charCodeAt(0) < 32 ? '_' : ch))
                .join('')
                .replace(/[<>:"/\\|?*]/g, '_')
                .trim()
        )
        .filter((seg) => seg !== '' && seg !== '.' && seg !== '..');

    if (segments.length === 0) {
        return 'image.png';
    }

    return segments.join('_');
}

/**
 * Ensure every filename in the archive is unique so no entry overwrites another.
 * @param {string} filename
 * @param {Set<string>} usedNames
 * @returns {string}
 */
export function getUniqueArchiveFilename(filename, usedNames) {
    const sanitized = sanitizeArchiveFilename(filename);
    if (!usedNames.has(sanitized.toLowerCase())) {
        usedNames.add(sanitized.toLowerCase());
        return sanitized;
    }

    const dotIndex = sanitized.lastIndexOf('.');
    const base = dotIndex > 0 ? sanitized.slice(0, dotIndex) : sanitized;
    const ext = dotIndex > 0 ? sanitized.slice(dotIndex) : '';

    let counter = 1;
    let candidate = `${base} (${counter})${ext}`;
    while (usedNames.has(candidate.toLowerCase())) {
        counter++;
        candidate = `${base} (${counter})${ext}`;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
}

/**
 * Build a ZIP Blob from an array of `{ filename, blob }` entries.
 * @param {Array<{ filename: string, blob: Blob }>} entries
 * @returns {Promise<Blob>}
 */
export async function createZipBlob(entries) {
    const encoder = new TextEncoder();
    const { dosTime, dosDate } = toDosDateTime(new Date());
    const usedNames = new Set();

    const parts = [];
    const centralDirRecords = [];
    let offset = 0;

    for (const entry of entries) {
        const archiveName = getUniqueArchiveFilename(entry.filename, usedNames);
        const nameBytes = encoder.encode(archiveName);
        const buffer = await entry.blob.arrayBuffer();
        const dataBytes = new Uint8Array(buffer);
        const size = dataBytes.length;
        const checksum = crc32(dataBytes);

        const localHeader = new ArrayBuffer(30 + nameBytes.length);
        const lv = new DataView(localHeader);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true);
        lv.setUint16(8, 0, true);
        lv.setUint16(10, dosTime, true);
        lv.setUint16(12, dosDate, true);
        lv.setUint32(14, checksum, true);
        lv.setUint32(18, size, true);
        lv.setUint32(22, size, true);
        lv.setUint16(26, nameBytes.length, true);
        lv.setUint16(28, 0, true);
        new Uint8Array(localHeader, 30).set(nameBytes);

        parts.push(localHeader, entry.blob);

        const cdHeader = new ArrayBuffer(46 + nameBytes.length);
        const cv = new DataView(cdHeader);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, dosTime, true);
        cv.setUint16(14, dosDate, true);
        cv.setUint32(16, checksum, true);
        cv.setUint32(20, size, true);
        cv.setUint32(24, size, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        new Uint8Array(cdHeader, 46).set(nameBytes);

        centralDirRecords.push(cdHeader);
        offset += localHeader.byteLength + size;
    }

    const cdOffset = offset;
    let cdSize = 0;
    for (const record of centralDirRecords) {
        parts.push(record);
        cdSize += record.byteLength;
    }

    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdOffset, true);
    ev.setUint16(20, 0, true);
    parts.push(eocd);

    return new Blob(parts, { type: 'application/zip' });
}
