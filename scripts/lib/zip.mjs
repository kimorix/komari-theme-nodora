import zlib from "node:zlib";

// ZIP 文件格式里的固定值（APPNOTE 4.3 / 4.4）。
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_OF_DIRECTORY_SIGNATURE = 0x06054b50;
const ZIP_VERSION = 20;
const UTF8_FLAG = 0x0800;
const DEFLATE_METHOD = 8;
/** 所有文件统一写成 1980-01-01：同样的内容打出来的包逐字节相同。 */
const DOS_EPOCH_DATE = 0x0021;

/** 本地文件头与中央目录共用的一段：版本、标志、压缩方式、时间、校验与大小、文件名长度。 */
function writeSharedFields(buffer, start, entry) {
  buffer.writeUInt16LE(ZIP_VERSION, start);
  buffer.writeUInt16LE(UTF8_FLAG, start + 2);
  buffer.writeUInt16LE(DEFLATE_METHOD, start + 4);
  buffer.writeUInt16LE(0, start + 6);
  buffer.writeUInt16LE(DOS_EPOCH_DATE, start + 8);
  buffer.writeUInt32LE(entry.crc, start + 10);
  buffer.writeUInt32LE(entry.body.length, start + 14);
  buffer.writeUInt32LE(entry.size, start + 18);
  buffer.writeUInt16LE(entry.name.length, start + 22);
}

function localHeader(entry) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(LOCAL_HEADER_SIGNATURE, 0);
  writeSharedFields(header, 4, entry);
  return header;
}

function centralHeader(entry) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(CENTRAL_HEADER_SIGNATURE, 0);
  header.writeUInt16LE(ZIP_VERSION, 4);
  writeSharedFields(header, 6, entry);
  header.writeUInt32LE(entry.offset, 42);
  return header;
}

function endOfDirectory(count, size, offset) {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(END_OF_DIRECTORY_SIGNATURE, 0);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size, 12);
  record.writeUInt32LE(offset, 16);
  return record;
}

/** 把 [{ path, data }] 打成 ZIP。路径统一用正斜杠。 */
export function createZip(files) {
  const parts = [];
  const entries = [];
  let offset = 0;
  const push = (buffer) => {
    parts.push(buffer);
    offset += buffer.length;
  };
  for (const file of files) {
    const entry = {
      name: Buffer.from(file.path.replace(/\\/g, "/"), "utf8"),
      body: zlib.deflateRawSync(file.data, { level: 9 }),
      crc: zlib.crc32(file.data),
      size: file.data.length,
      offset,
    };
    entries.push(entry);
    push(localHeader(entry));
    push(entry.name);
    push(entry.body);
  }
  const directoryStart = offset;
  for (const entry of entries) {
    push(centralHeader(entry));
    push(entry.name);
  }
  push(endOfDirectory(entries.length, offset - directoryStart, directoryStart));
  return Buffer.concat(parts);
}
