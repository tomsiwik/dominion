import init from './crc32/crc32.hex'

const { memory, crc32 } = (await init()).exports as unknown as { memory: WebAssembly.Memory; crc32(at: number, length: number, seed: number): number }
/** max_len in the module's contract */
const limit = 4096

function sum(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let crc = 0
  for (let at = 0; at < bytes.length; at += limit) {
    const part = bytes.subarray(at, at + limit)
    new Uint8Array(memory.buffer).set(part)
    crc = crc32(0, part.length, crc)
  }
  return (crc >>> 0).toString(16).padStart(8, '0')
}

const input = document.querySelector<HTMLInputElement>('#text')!, output = document.querySelector('#sum')!
const show = () => { output.textContent = sum(input.value) }
input.addEventListener('input', show)
show()
