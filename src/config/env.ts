import { z } from "zod";

const requiredText = z.string({ error: "is required" }).trim().min(1, "must not be empty");
const snowflake = z
  .string({ error: "is required" })
  .regex(/^\d{17,20}$/, "must be a Discord ID (17 to 20 digits)");

export const EnvSchema = z.object({
  DISCORD_TOKEN: requiredText,
  DISCORD_CLIENT_ID: snowflake,
  DISCORD_GUILD_ID: snowflake,
  DATABASE_PATH: requiredText.default("./data/bot.db"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
});

export type Env = z.infer<typeof EnvSchema>;

export class EnvError extends Error {
  override name = "EnvError";
}

/** Validates the environment. Throws an EnvError with one "KEY: problem" line per invalid key. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (result.success) return result.data;
  throw new EnvError(
    result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n"),
  );
}
