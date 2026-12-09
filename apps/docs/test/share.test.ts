import { describe, expect, it } from "vitest";
import { formatJson } from "../src/playground/format";
import { decodeShare, encodeShare, maxSharedBytes } from "../src/playground/share";

describe("share", () => {
  it("round-trips the editor text, whitespace and all", async () => {
    const text = '{\n  "start": "å",\n  "steps": { "å": {} }   \n}\n';
    const hash = await encodeShare({ text });
    expect(hash).toMatch(/^#flow=[\w-]+$/);
    expect(await decodeShare(hash)).toEqual({ text });
  });

  it("round-trips text that isn't valid JSON yet", async () => {
    expect(await decodeShare(await encodeShare({ text: '{ "start": ' }))).toEqual({ text: '{ "start": ' });
  });

  it("names a preset instead of encoding it", async () => {
    expect(await encodeShare({ preset: "support" })).toBe("#preset=support");
    expect(await decodeShare("#preset=support")).toEqual({ preset: "support" });
  });

  it("ignores hashes it didn't write", async () => {
    expect(await decodeShare("")).toBeUndefined();
    expect(await decodeShare("#overview")).toBeUndefined();
    expect(await decodeShare("#flow=not*base64")).toBeUndefined();
    expect(await decodeShare("#flow=AAAA")).toBeUndefined();
  });

  it("refuses a link that inflates past the size cap", async () => {
    const bomb = await encodeShare({ text: " ".repeat(maxSharedBytes * 50) });
    expect(bomb.length).toBeLessThan(200_000);
    expect(await decodeShare(bomb)).toBeUndefined();
  });

  it("still reads a link just under the size cap", async () => {
    const text = "x".repeat(maxSharedBytes);
    expect(await decodeShare(await encodeShare({ text }))).toEqual({ text });
  });

  it("compresses a realistic definition", async () => {
    const text = formatJson({
      start: "a",
      steps: Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [`step${i}`, { fields: { answer: { kind: "text", required: true } }, next: `step${i + 1}` }]),
      ),
    });
    expect((await encodeShare({ text })).length).toBeLessThan(text.length / 3);
  });
});

describe("formatJson", () => {
  it("keeps short objects on one line", () => {
    expect(formatJson({ a: [1, 2], b: { c: "d" } })).toBe('{ "a": [1, 2], "b": { "c": "d" } }');
  });

  it("breaks objects that don't fit", () => {
    const long = "x".repeat(90);
    expect(formatJson({ a: long, b: [long] })).toBe(`{\n  "a": "${long}",\n  "b": [\n    "${long}"\n  ]\n}`);
  });
});
