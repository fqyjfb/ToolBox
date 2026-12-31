/**
 * ip2region v4 xdb 离线查询器（零第三方依赖）。
 *
 * 算法与官方 ip2region.js@3.2.2（Apache-2.0 OR MIT）的 Searcher 保持一致：
 * 256x256 向量索引定位段索引区间，再对段索引做二分查找，最后读取区域字符串。
 * 仅支持 xdb v3 / IPv4（ip2region_v4.xdb 的实际格式）；其它版本直接返回空串由调用方降级。
 */
const fs = require('fs');

const HEADER_INFO_LENGTH = 256;
const VECTOR_INDEX_COLS = 256;
const VECTOR_INDEX_SIZE = 8;
const IPV4_INDEX_SIZE = 14;
const XDB_STRUCTURE_30 = 3;
const XDB_IPV4_ID = 4;

const parseIPv4 = (ip) => {
  const parts = String(ip).split('.', 4);
  if (parts.length !== 4) return null;
  const bytes = Buffer.alloc(4);
  for (let i = 0; i < 4; i++) {
    const n = Number(parts[i]);
    if (!Number.isInteger(n) || n < 0 || n > 255 || String(n) !== parts[i]) return null;
    bytes[i] = n;
  }
  return bytes;
};

// xdb 段索引中的 IP 以小端存储，输入按大端解析，逐字节反向比较
const compareIPv4WithIndex = (ipBytes, buff, offset) => {
  let j = offset + ipBytes.length - 1;
  for (let i = 0; i < ipBytes.length; i++, j--) {
    const a = ipBytes[i];
    const b = buff[j];
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
};

/**
 * @param {string} dbPath xdb 文件路径
 * @returns {{ search: (ip: string) => string, close: () => void }}
 */
const createXdbReader = (dbPath) => {
  const fd = fs.openSync(dbPath, 'r');
  try {
    const header = Buffer.alloc(HEADER_INFO_LENGTH);
    if (fs.readSync(fd, header, 0, HEADER_INFO_LENGTH, 0) !== HEADER_INFO_LENGTH) {
      throw new Error('incomplete xdb header');
    }
    const version = header.readUInt16LE(0);
    const ipVersion = header.readUInt16LE(16);
    if (version !== XDB_STRUCTURE_30 || ipVersion !== XDB_IPV4_ID) {
      throw new Error(`unsupported xdb format: version=${version}, ipVersion=${ipVersion}`);
    }
    const vectorBytes = VECTOR_INDEX_COLS * VECTOR_INDEX_COLS * VECTOR_INDEX_SIZE;
    const vectorIndex = Buffer.alloc(vectorBytes);
    if (fs.readSync(fd, vectorIndex, 0, vectorBytes, HEADER_INFO_LENGTH) !== vectorBytes) {
      throw new Error('incomplete xdb vector index');
    }

    const readAt = (offset, length) => {
      const buff = Buffer.alloc(length);
      if (fs.readSync(fd, buff, 0, length, offset) !== length) {
        throw new Error('incomplete xdb read');
      }
      return buff;
    };

    return {
      search(ip) {
        const ipBytes = parseIPv4(ip);
        if (!ipBytes) return '';
        const idx = ipBytes[0] * VECTOR_INDEX_COLS * VECTOR_INDEX_SIZE + ipBytes[1] * VECTOR_INDEX_SIZE;
        const sPtr = vectorIndex.readUInt32LE(idx);
        const ePtr = vectorIndex.readUInt32LE(idx + 4);
        if (sPtr === 0 || ePtr === 0) return '';

        const segment = Buffer.alloc(IPV4_INDEX_SIZE);
        let dLen = 0;
        let dPtr = 0;
        let l = 0;
        let h = (ePtr - sPtr) / IPV4_INDEX_SIZE;
        while (l <= h) {
          const m = (l + h) >> 1;
          const p = sPtr + m * IPV4_INDEX_SIZE;
          if (fs.readSync(fd, segment, 0, IPV4_INDEX_SIZE, p) !== IPV4_INDEX_SIZE) {
            throw new Error('incomplete xdb segment');
          }
          const cmpStart = compareIPv4WithIndex(ipBytes, segment, 0);
          if (cmpStart < 0) {
            h = m - 1;
          } else if (compareIPv4WithIndex(ipBytes, segment, 4) > 0) {
            l = m + 1;
          } else {
            dLen = segment.readUInt16LE(8);
            dPtr = segment.readUInt32LE(10);
            break;
          }
        }
        if (dLen === 0) return '';
        return readAt(dPtr, dLen).toString('utf8');
      },
      close() {
        fs.closeSync(fd);
      },
    };
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
};

module.exports = { createXdbReader };
