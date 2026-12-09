export type Shared = { readonly preset: string } | { readonly text: string };

const presetKey = "preset";
const flowKey = "flow";

export async function encodeShare(shared: Shared): Promise<string> {
  if ("preset" in shared) return `#${presetKey}=${encodeURIComponent(shared.preset)}`;
  const compressed = await transform(new TextEncoder().encode(shared.text), new CompressionStream("deflate-raw"));
  return `#${flowKey}=${toBase64Url(compressed)}`;
}

export async function decodeShare(hash: string): Promise<Shared | undefined> {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const preset = params.get(presetKey);
  if (preset) return { preset };
  const flow = params.get(flowKey);
  if (!flow) return undefined;
  try {
    const bytes = await transform(fromBase64Url(flow), new DecompressionStream("deflate-raw"));
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return undefined;
  }
}

async function transform(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const output = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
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
