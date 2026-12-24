import { expect, test } from "vitest";
import { EnvError, loadEnv } from "../../src/config/env";

const valid = {
  DISCORD_TOKEN: "abc",
  DISCORD_CLIENT_ID: "123456789012345678",
  DISCORD_GUILD_ID: "123456789012345678",
};

function errorMessage(source: Record<string, string | undefined>): string {
  try {
    loadEnv(source);
  } catch (error) {
    if (error instanceof EnvError) return error.message;
    throw error;
  }
  throw new Error("expected loadEnv to throw");
}

test("applies defaults", () => {
  const env = loadEnv(valid);
  expect(env.DATABASE_PATH).toBe("./data/bot.db");
  expect(env.LOG_LEVEL).toBe("info");
  expect(env.NODE_ENV).toBe("development");
});

test("lists every invalid key, one per line", () => {
  const lines = errorMessage({ DISCORD_CLIENT_ID: "12" }).split("\n");
  expect(lines).toHaveLength(3);
  expect(lines[0]).toMatch(/^DISCORD_TOKEN: /);
  expect(lines[1]).toMatch(/^DISCORD_CLIENT_ID: /);
  expect(lines[2]).toMatch(/^DISCORD_GUILD_ID: /);
});

test("rejects unknown log level", () => {
  expect(() => loadEnv({ ...valid, LOG_LEVEL: "loud" })).toThrow(EnvError);
});

test("rejects an empty or blank token", () => {
  expect(errorMessage({ ...valid, DISCORD_TOKEN: "" })).toMatch(/^DISCORD_TOKEN: /);
  expect(errorMessage({ ...valid, DISCORD_TOKEN: "  " })).toMatch(/^DISCORD_TOKEN: /);
});

test("never prints the rejected value", () => {
  expect(errorMessage({ ...valid, DISCORD_CLIENT_ID: "pasted-secret" })).not.toContain(
    "pasted-secret",
  );
});

// SQLite treats an empty path as a temporary database, which would silently lose all data.
test("rejects an empty database path", () => {
  expect(errorMessage({ ...valid, DATABASE_PATH: "" })).toMatch(/^DATABASE_PATH: /);
});
