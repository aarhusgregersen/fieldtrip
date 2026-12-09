export type Shared = { readonly preset: string } | { readonly text: string };

const presetKey = "preset";
const flowKey = "flow";
export const maxSharedBytes = 1_000_000;

export async function encodeShare(shared: Shared): Promise<string> {
  if ("preset" in shared) return `#${presetKey}=${encodeURIComponent(shared.preset)}`;
  const compressed = new Blob([new TextEncoder().encode(shared.text)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return `#${flowKey}=${toBase64Url(new Uint8Array(await new Response(compressed).arrayBuffer()))}`;
}

export async function decodeShare(hash: string): Promise<Shared | undefined> {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const preset = params.get(presetKey);
  if (preset) return { preset };
  const flow = params.get(flowKey);
  if (!flow) return undefined;
  try {
    const bytes = await inflate(fromBase64Url(flow), maxSharedBytes);
    return bytes && { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return undefined;
  }
}

// A shared link is untrusted, and a small hash can inflate to gigabytes, so reading stops past `maxBytes`.
async function inflate(bytes: Uint8Array<ArrayBuffer>, maxBytes: number): Promise<Uint8Array | undefined> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    size += chunk.value.length;
    if (size > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(chunk.value);
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
