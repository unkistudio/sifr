export async function readPickedFile(path: string): Promise<ArrayBuffer> {
  const bytes = await window.sifr.readFile(path)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}
