import { BudgetError } from "../domain/import-errors";
export class ProviderError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}
export function hasKey() {
  return Boolean(process.env.TOPDECK_API_KEY?.trim());
}
export function safeError(error: unknown): string {
  return error instanceof ProviderError || error instanceof BudgetError
    ? error.message
    : "Operation failed. Previous successful snapshots are preserved.";
}
/** Never propagate upstream bodies, URLs, headers or native fetch errors. */
export function createClient(
  options: {
    automatic?: boolean;
    reserve?: () => void | Promise<void>;
    key?: string;
    fetcher?: typeof fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    timeoutMs?: number;
    maxBytes?: number;
  } = {},
) {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  return async function request(
    body: unknown,
    deadline = now() + 120_000,
    eventResource?: { tid: string; resource: "info" | "standings" },
  ): Promise<unknown> {
    if (
      eventResource &&
      (!/^[A-Za-z0-9_-]{1,128}$/.test(eventResource.tid) ||
        !["info", "standings"].includes(eventResource.resource))
    )
      throw new ProviderError("Invalid event resource.");
    const key = options.key ?? process.env.TOPDECK_API_KEY?.trim();
    if (!key)
      throw new ProviderError(
        "Configure TOPDECK_API_KEY in Convex.",
        503,
      );
    for (let attempt = 0; attempt < 3; attempt++) {
      if (now() >= deadline)
        throw new ProviderError(
          "Import deadline reached. Narrow the sample and retry.",
        );
      if (options.reserve) await options.reserve();
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        Math.min(options.timeoutMs ?? 20_000, deadline - now()),
      );
      let delay = 500 * 2 ** attempt;
      try {
        const response = await fetcher(
          "https://topdeck.gg/api/v2/tournaments" +
            (eventResource
              ? `/${encodeURIComponent(eventResource.tid)}/${eventResource.resource}`
              : ""),
          {
            method: eventResource ? "GET" : "POST",
            headers: { Authorization: key, "Content-Type": "application/json" },
            body: eventResource ? undefined : JSON.stringify(body),
            cache: "no-store",
            redirect: "error",
            signal: controller.signal,
          },
        );
        if (response.status === 401 || response.status === 403) {
          await response.body?.cancel();
          throw new ProviderError(
            "TopDeck rejected the credentials. Check the Convex configuration.",
            401,
          );
        }
        if (response.status === 429 || response.status >= 500) {
          await response.body?.cancel();
          const retry = response.headers.get("retry-after");
          if (retry) {
            const seconds = Number(retry);
            delay = Number.isFinite(seconds)
              ? Math.max(0, seconds * 1000)
              : Math.max(0, Date.parse(retry) - now());
            if (!Number.isFinite(delay)) delay = 1000;
          }
          if (attempt === 2 || now() + delay >= deadline)
            throw new ProviderError(
              response.status === 429
                ? `TopDeck rate limit reached. Retry after ${new Date(now() + delay).toISOString()}.`
                : "TopDeck is unavailable. Retry later.",
            );
        } else {
          if (!response.ok) {
            await response.body?.cancel();
            throw new ProviderError(
              "TopDeck rejected the tournament request.",
            );
          }
          const limit = options.maxBytes ?? 10 * 1024 * 1024;
          if (Number(response.headers.get("content-length")) > limit) {
            await response.body?.cancel();
            throw new ProviderError(
              "TopDeck response exceeds the size limit. Narrow the sample.",
            );
          }
          const reader = response.body?.getReader();
          if (!reader)
            throw new ProviderError("TopDeck returned an empty response.");
          const chunks: Uint8Array[] = [];
          let length = 0;
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > limit) {
              await reader.cancel();
              throw new ProviderError(
                "TopDeck response exceeds the size limit. Narrow the sample.",
              );
            }
            chunks.push(value);
          }
          try {
            // Defense in depth if an upstream response unexpectedly echoes credentials.
            const raw = Buffer.concat(chunks)
              .toString("utf8")
              .split(key)
              .join("[REDACTED]");
            return JSON.parse(raw);
          } catch {
            throw new ProviderError("TopDeck returned invalid JSON.");
          }
        }
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        if (attempt === 2)
          throw new ProviderError(
            "TopDeck request timed out or could not connect. Retry later.",
          );
      } finally {
        clearTimeout(timer);
      }
      if (now() + delay >= deadline)
        throw new ProviderError(
          "Import deadline reached. Narrow the sample and retry.",
        );
      await sleep(delay);
    }
    throw new ProviderError("TopDeck request failed.");
  };
}
