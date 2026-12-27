export interface TarFile {
  path: string;
  bytes: Uint8Array<ArrayBuffer>;
}

const encoder = new TextEncoder();

function header(name: Uint8Array, size: number, seconds: number, type: "0" | "x") {
  const block = new Uint8Array(512);
  const text = (value: string, offset: number) => block.set(encoder.encode(value), offset);
  const octal = (value: number, offset: number, width: number) =>
    text(value.toString(8).padStart(width - 1, "0"), offset);
  block.set(name.subarray(0, 100));
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(seconds, 136, 12);
  text(type, 156);
  text("ustar\0" + "00", 257);
  // The checksum counts its own field as spaces.
  block.fill(32, 148, 156);
  octal(block.reduce((sum, byte) => sum + byte, 0), 148, 7);
  block[154] = 0;
  return block;
}

const padding = (size: number) => new Uint8Array((512 - size % 512) % 512);

// The length prefix of a pax record includes its own digits.
function paxPath(path: string) {
  const record = " path=" + path + "\n";
  const size = encoder.encode(record).length;
  let length = size;
  while (length !== size + String(length).length) length = size + String(length).length;
  return encoder.encode(length + record);
}

async function* blocks(files: AsyncIterable<TarFile>, seconds: number) {
  for await (const { path, bytes } of files) {
    const name = encoder.encode(path);
    // Plain headers hold 100 bytes and don't declare an encoding.
    if (name.length > 100 || name.length !== path.length) {
      const pax = paxPath(path);
      yield header(encoder.encode("pax"), pax.length, seconds, "x");
      yield pax;
      yield padding(pax.length);
    }
    yield header(name, bytes.length, seconds, "0");
    yield bytes;
    yield padding(bytes.length);
  }
  yield new Uint8Array(1024);
}

/** Stream files as a tar archive, reading each one only when it is needed. */
export function tar(files: AsyncIterable<TarFile>, modified: number) {
  const source = blocks(files, Math.floor(modified / 1000));
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const { value, done } = await source.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() { await source.return(undefined); },
  });
}
