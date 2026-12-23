import { createHash } from "node:crypto";
import type { createClient } from "./network";

export type SourceEvidence = {
  eventId: string; resource: string; hash: string; payload: string;
};
export function sourceEvidence(eventId: string, resource: string, value: unknown): SourceEvidence {
  const payload = JSON.stringify(value);
  const hash = createHash("sha256").update(JSON.stringify([eventId, resource, payload])).digest("hex");
  return { eventId, resource, hash, payload };
}

export function evidenceChunks(payload: string): string[] {
  const chunks: string[] = [];
  for (let start = 0; start < payload.length;) {
    let end = Math.min(start + 60000, payload.length);
    // Never split a UTF-16 surrogate pair across database strings.
    const last = payload.charCodeAt(end - 1);
    if (end < payload.length && last >= 0xd800 && last <= 0xdbff) end--;
    chunks.push(payload.slice(start, end));
    start = end;
  }
  return chunks;
}

/** Persist decoded provider responses before parsing, including rejected formats.
 * Credentials have already been redacted by the network client. */
export function captureResponses(
  request: ReturnType<typeof createClient>, eventId: string,
  save: (evidence: SourceEvidence) => void | Promise<void>,
): ReturnType<typeof createClient> {
  return async (body, deadline, resource) => {
    const response = await request(body, deadline, resource);
    await save(sourceEvidence(eventId, resource?.resource ?? "bulk", response));
    return response;
  };
}
