import { type Logger, pino } from "pino";
import type { Env } from "../config/env";

/** JSON logs, or readable coloured logs in development. */
export function createLogger(env: Pick<Env, "LOG_LEVEL" | "NODE_ENV">): Logger {
  return pino({
    level: env.LOG_LEVEL,
    // pino-pretty is a dev dependency, so it must never be loaded in production.
    ...(env.NODE_ENV === "development" && { transport: { target: "pino-pretty" } }),
  });
}
