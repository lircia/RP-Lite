const PROBE_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

type Picture = { bytes: Uint8Array; mime: string };

function be32(data: Uint8Array, offset: number) {
  return ((data[offset] << 24) | (data[offset + 1] << 16) | (data[offset + 2] << 8) | data[offset + 3]) >>> 0;
}

function le32(data: Uint8Array, offset: number) {
  return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)) >>> 0;
}

function synchsafe(data: Uint8Array, offset: number) {
  return (data[offset] & 0x7f) * 0x200000 + (data[offset + 1] & 0x7f) * 0x4000 + (data[offset + 2] & 0x7f) * 0x80 + (data[offset + 3] & 0x7f);
}

function ascii(data: Uint8Array, offset: number, length: number) {
  let value = "";
  const end = Math.min(data.length, offset + length);
  for (let pointer = offset; pointer < end; pointer += 0x8000) {
    value += String.fromCharCode(...data.subarray(pointer, Math.min(end, pointer + 0x8000)));
  }
  return value;
}

function image(data: Uint8Array, mime = "") {
  if (!data.length || data.length > MAX_IMAGE_BYTES) return undefined;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { bytes: data, mime: "image/jpeg" };
  if (data[0] === 0x89 && ascii(data, 1, 3) === "PNG") return { bytes: data, mime: "image/png" };
  if (ascii(data, 0, 3) === "GIF") return { bytes: data, mime: "image/gif" };
  if (ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 4) === "WEBP") return { bytes: data, mime: "image/webp" };
  return mime.startsWith("image/") ? { bytes: data, mime } : undefined;
}

function flacPicture(data: Uint8Array, offset: number): Picture | undefined {
  if (offset + 8 > data.length) return undefined;
  let pointer = offset + 4;
  const mimeLength = be32(data, pointer);
  pointer += 4;
  if (!mimeLength || mimeLength > 128 || pointer + mimeLength + 4 > data.length) return undefined;
  const mime = ascii(data, pointer, mimeLength).toLowerCase();
  pointer += mimeLength;
  const descriptionLength = be32(data, pointer);
  pointer += 4 + descriptionLength + 16;
  if (pointer + 4 > data.length) return undefined;
  const length = be32(data, pointer);
  pointer += 4;
  if (!length || pointer + length > data.length) return undefined;
  return image(data.slice(pointer, pointer + length), mime);
}

function flacCover(data: Uint8Array) {
  if (ascii(data, 0, 4) !== "fLaC") return undefined;
  let pointer = 4;
  while (pointer + 4 <= data.length) {
    const header = data[pointer];
    const length = (data[pointer + 1] << 16) | (data[pointer + 2] << 8) | data[pointer + 3];
    pointer += 4;
    if ((header & 0x7f) === 6) return flacPicture(data, pointer);
    pointer += length;
    if (header & 0x80) break;
  }
  return undefined;
}

function id3Cover(data: Uint8Array) {
  if (ascii(data, 0, 3) !== "ID3" || data.length < 14) return undefined;
  const version = data[3];
  const tagSize = synchsafe(data, 6);
  let pointer = 10 + (data[5] & 0x40 ? 4 + synchsafe(data, 10) : 0);
  const end = Math.min(data.length, 10 + tagSize);
  while (pointer + (version === 2 ? 6 : 10) <= end) {
    const id = ascii(data, pointer, version === 2 ? 3 : 4);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    let size: number;
    let header = version === 2 ? 6 : 10;
    if (version === 2) size = (data[pointer + 3] << 16) | (data[pointer + 4] << 8) | data[pointer + 5];
    else if (version === 4) size = synchsafe(data, pointer + 4);
    else size = be32(data, pointer + 4);
    if (!size || pointer + header + size > end) break;
    if (id === "APIC" || id === "PIC") {
      const payload = data.subarray(pointer + header, pointer + header + size);
      const encoding = payload[0];
      let cursor = 1;
      let mime = "image/jpeg";
      if (id === "PIC") {
        mime = ascii(payload, 1, 3).toLowerCase().replace("jpg", "jpeg");
        mime = "image/" + mime;
        cursor = 4;
      } else {
        const mimeEnd = payload.indexOf(0, cursor);
        if (mimeEnd < 0) return undefined;
        mime = ascii(payload, cursor, mimeEnd - cursor).toLowerCase();
        cursor = mimeEnd + 1;
      }
      cursor += 1;
      if (encoding === 1 || encoding === 2) {
        while (cursor + 1 < payload.length && (payload[cursor] || payload[cursor + 1])) cursor += 2;
        cursor += 2;
      } else {
        const descriptionEnd = payload.indexOf(0, cursor);
        if (descriptionEnd < 0) return undefined;
        cursor = descriptionEnd + 1;
      }
      return image(payload.slice(cursor), mime);
    }
    pointer += header + size;
  }
  return undefined;
}

function oggCover(data: Uint8Array) {
  let pointer = 0;
  let packet: Uint8Array[] = [];
  while (pointer + 27 <= data.length && ascii(data, pointer, 4) === "OggS") {
    const segments = data[pointer + 26];
    if (pointer + 27 + segments > data.length) break;
    const table = pointer + 27;
    let payload = table + segments;
    let packetSize = 0;
    for (let index = 0; index < segments; index += 1) {
      const length = data[table + index];
      if (payload + length > data.length) return undefined;
      packet.push(data.slice(payload, payload + length));
      packetSize += length;
      payload += length;
      if (length < 255) {
        const combined = new Uint8Array(packetSize);
        let cursor = 0;
        for (const part of packet) { combined.set(part, cursor); cursor += part.length; }
        const found = vorbisCover(combined);
        if (found) return found;
        packet = [];
        packetSize = 0;
      }
    }
    pointer = payload;
  }
  return undefined;
}

function vorbisCover(packet: Uint8Array) {
  let pointer = 0;
  if (ascii(packet, 0, 8) === "OpusTags") pointer = 8;
  else if (packet[0] === 3 && ascii(packet, 1, 6) === "vorbis") pointer = 7;
  else return undefined;
  if (pointer + 8 > packet.length) return undefined;
  const vendorLength = le32(packet, pointer);
  pointer += 4 + vendorLength;
  if (pointer + 4 > packet.length) return undefined;
  const comments = le32(packet, pointer);
  pointer += 4;
  for (let index = 0; index < comments && pointer + 4 <= packet.length; index += 1) {
    const length = le32(packet, pointer);
    pointer += 4;
    if (pointer + length > packet.length) break;
    const comment = ascii(packet, pointer, length);
    pointer += length;
    const prefix = "METADATA_BLOCK_PICTURE=";
    if (!comment.startsWith(prefix)) continue;
    try {
      const binary = atob(comment.slice(prefix.length));
      const pictureData = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      return flacPicture(pictureData, 0);
    } catch { return undefined; }
  }
  return undefined;
}

function mp4Cover(data: Uint8Array) {
  const text = ascii(data, 0, Math.min(data.length, 2 * PROBE_BYTES));
  let pointer = text.indexOf("covr");
  while (pointer >= 0) {
    let child = pointer + 4;
    while (child + 8 <= data.length) {
      let size = be32(data, child);
      const type = ascii(data, child + 4, 4);
      if (size < 8 || child + size > data.length) break;
      if (type === "data" && size > 16) return image(data.slice(child + 16, child + size));
      if (size === 1 && child + 16 <= data.length) size = Number(BigInt(be32(data, child + 8)) << 32n | BigInt(be32(data, child + 12)));
      if (size < 8) break;
      child += size;
    }
    pointer = text.indexOf("covr", pointer + 4);
  }
  return undefined;
}

function findCover(data: Uint8Array) {
  return id3Cover(data) ?? flacCover(data) ?? oggCover(data) ?? mp4Cover(data);
}

async function readAtMost(response: Response, limit: number) {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < limit) {
    const { value, done } = await reader.read();
    if (done) break;
    const part = value.subarray(0, Math.min(value.length, limit - total));
    chunks.push(part);
    total += part.length;
    if (part.length < value.length) break;
  }
  if (total >= limit) await reader.cancel().catch(() => {});
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

async function probe(url: string, range: string) {
  const response = await fetch(url, {
    headers: { Range: range },
    credentials: "omit",
    referrerPolicy: "no-referrer"
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return undefined;
  }
  return findCover(await readAtMost(response, PROBE_BYTES));
}

export async function extractAudioCover(url: string): Promise<Blob | undefined> {
  try {
    let picture = await probe(url, `bytes=0-${PROBE_BYTES - 1}`);
    if (!picture) picture = await probe(url, `bytes=-${PROBE_BYTES}`);
    if (!picture) return undefined;
    const bytes = picture.bytes.buffer.slice(picture.bytes.byteOffset, picture.bytes.byteOffset + picture.bytes.byteLength) as ArrayBuffer;
    return new Blob([bytes], { type: picture.mime });
  } catch {
    return undefined;
  }
}
