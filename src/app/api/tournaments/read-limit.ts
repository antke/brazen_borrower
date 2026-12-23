// Per server instance. A first load can read many distinct events, so count repeats of each resource.
const reads = new Map<string, { until: number; count: number }>()

export function retryAfter(user: string, resource: string, now = Date.now()) {
  const key = user + ":" + resource
  const recent = reads.get(key)
  if (recent && now < recent.until) {
    return ++recent.count > 12 ? Math.ceil((recent.until - now) / 1000) : 0
  }
  if (reads.size >= 10000) reads.delete(reads.keys().next().value!)
  reads.set(key, { until: now + 60000, count: 1 })
  return 0
}
