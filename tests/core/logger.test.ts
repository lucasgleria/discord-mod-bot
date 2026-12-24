import { expect, test } from "vitest";
import { createLogger } from "../../src/core/logger";

test("uses the configured level", () => {
  const logger = createLogger({ LOG_LEVEL: "warn", NODE_ENV: "production" });
  expect(logger.level).toBe("warn");
  expect(logger.isLevelEnabled("info")).toBe(false);
});
