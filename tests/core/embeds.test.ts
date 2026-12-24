import { expect, test } from "vitest";
import {
  Colors,
  dangerEmbed,
  infoEmbed,
  successEmbed,
  truncate,
  warningEmbed,
} from "../../src/core/embeds";

test("truncate cuts long text and marks the cut", () => {
  const result = truncate("a".repeat(1100));
  expect(result).toHaveLength(1024);
  expect(result.endsWith("…")).toBe(true);
});

test("truncate leaves text within the limit unchanged", () => {
  expect(truncate("short")).toBe("short");
  expect(truncate("12345", 5)).toBe("12345");
  expect(truncate("123456", 5)).toBe("1234…");
});

test.each([
  ["info", infoEmbed, Colors.info],
  ["success", successEmbed, Colors.success],
  ["warning", warningEmbed, Colors.warning],
  ["danger", dangerEmbed, Colors.danger],
] as const)("%s embed has its colour, title and description", (_name, build, color) => {
  expect(build("Title", "Text").toJSON()).toMatchObject({
    title: "Title",
    description: "Text",
    color,
  });
});

test("description is optional", () => {
  expect(infoEmbed("Title").toJSON().description).toBeUndefined();
});
