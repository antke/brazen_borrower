import { z } from "zod";
import { HISTORY_LOOKBACK_DAYS } from "./history-scope";
export const importSettingsSchema = z
  .object({
    days: z.number().int().min(1).max(365).default(HISTORY_LOOKBACK_DAYS),
    minPlayers: z.number().int().min(0).max(10000).default(16),
    maxEvents: z.number().int().min(1).max(50).default(50),
    mode: z.enum(["expand", "refresh"]).default("expand"),
    eventIds: z
      .array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/))
      .min(1)
      .max(50)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
  })
  .strict()
  .refine((v) => !v.eventIds || v.eventIds.length <= v.maxEvents);
