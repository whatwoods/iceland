// 上传前按文件内容核对像素。WebP 缩略图有透明度时通常先写 VP8X，
// JPEG 的尺寸前可能有 EXIF、缩略图或色彩配置，按段读到第一帧。
export function imageSize(b, file) {
  const fail = () => { throw Error(file + ' 无法读出图片尺寸'); };
  const str = (a, n) => b.toString('latin1', a, a+n);
  function dimensions(w, h) {
    if (!(w && h)) fail();
    if (Math.max(w, h) >= 10000) throw Error(file + ' 有一边不小于 10000 像素，Toy 不收');
    return [w, h];
  }
  if (/\.png$/i.test(file)) {
    if (b.length < 24 || str(0,8) !== '\x89PNG\r\n\x1a\n' || str(12,4) !== 'IHDR') fail();
    return dimensions(b.readUInt32BE(16), b.readUInt32BE(20));
  }
  if (/\.webp$/i.test(file)) {
    if (b.length < 25 || str(0,4) !== 'RIFF' || str(8,4) !== 'WEBP' || b.readUInt32LE(4)+8 > b.length) fail();
    if (str(12,4) === 'VP8L' && b[20] === 0x2f) {
      const packed = b.readUInt32LE(21);
      return dimensions(1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff));
    }
    if (b.length < 30) fail();
    if (str(12,4) === 'VP8X') return dimensions(1+b.readUIntLE(24,3), 1+b.readUIntLE(27,3));
    if (str(12,4) === 'VP8 ' && str(23,3) === '\x9d\x01\x2a')
      return dimensions(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
    fail();
  }
  if (/\.jpe?g$/i.test(file) && b[0] === 255 && b[1] === 216) {
    let i = 2;
    while (i + 3 < b.length && b[i] === 255) {
      while (b[i] === 255) i++;
      const tag = b[i++];
      if (tag === 0xda || tag === 0xd9 || i+2 > b.length) fail();
      if (tag === 1 || (tag >= 0xd0 && tag <= 0xd7)) continue;
      const len = b.readUInt16BE(i);
      if (len < 2 || i+len > b.length) fail();
      if (tag >= 0xc0 && tag <= 0xcf && tag !== 0xc4 && tag !== 0xc8 && tag !== 0xcc && len >= 8)
        return dimensions(b.readUInt16BE(i+5), b.readUInt16BE(i+3));
      i += len;
    }
  }
  fail();
}
