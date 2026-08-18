import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src";

const headers = {
  Authorization: "Bearer test-secret",
  "X-HappyRouter-Callable-Id": "com.happyrouter.dice.roll",
  "Content-Type": "application/json",
};

async function invoke(body: unknown, overrides: Record<string, string> = {}) {
  const request = new Request("https://example.com/", {
    method: "POST",
    headers: { ...headers, ...overrides },
    body: JSON.stringify(body),
  });
  const ctx = createExecutionContext();
  const response = await worker.fetch(request, { ...env, UPSTREAM_SHARED_SECRET: "test-secret", HAPPYROUTER_CALLABLE_ID: "com.happyrouter.dice.roll" }, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

describe("dice roller", () => {
  it("applies defaults and returns a valid die", async () => {
    const response = await invoke({});
    expect(response.status).toBe(200);
    const result = await response.json<any>();
    expect(result.count).toBe(1);
    expect(result.sides).toBe(6);
    expect(result.modifier).toBe(0);
    expect(result.rolls).toHaveLength(1);
    expect(result.rolls[0]).toBeGreaterThanOrEqual(1);
    expect(result.rolls[0]).toBeLessThanOrEqual(6);
    expect(result.subtotal).toBe(result.rolls[0]);
    expect(result.total).toBe(result.subtotal);
  });

  it("returns all 100 rolls at the maximum numeric boundaries", async () => {
    const response = await invoke({ count: 100, sides: 1000, modifier: 1000000 });
    expect(response.status).toBe(200);
    const result = await response.json<any>();
    expect(result.count).toBe(100);
    expect(result.sides).toBe(1000);
    expect(result.modifier).toBe(1000000);
    expect(result.rolls).toHaveLength(100);
    expect(result.rolls.every((roll: number) => Number.isInteger(roll) && roll >= 1 && roll <= 1000)).toBe(true);
    expect(result.subtotal).toBe(result.rolls.reduce((sum: number, roll: number) => sum + roll, 0));
    expect(result.total).toBe(result.subtotal + 1000000);
  });

  it("returns all 100 rolls with a zero modifier", async () => {
    const response = await invoke({ count: 100, sides: 1000, modifier: 0 });
    expect(response.status).toBe(200);
    const result = await response.json<any>();
    expect(result.rolls).toHaveLength(100);
    expect(result.total).toBe(result.subtotal);
  });

  it("supports a negative modifier", async () => {
    const response = await invoke({ count: 100, sides: 2, modifier: -1000000 });
    const result = await response.json<any>();
    expect(result.rolls).toHaveLength(100);
    expect(result.rolls.every((roll: number) => roll === 1 || roll === 2)).toBe(true);
    expect(result.subtotal).toBe(result.rolls.reduce((a: number, b: number) => a + b, 0));
    expect(result.total).toBe(result.subtotal - 1000000);
  });

  it("rejects unknown fields", async () => {
    const response = await invoke({ notation: "1d6" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "validation_error", message: "Unknown input fields are not allowed.", details: { fields: ["notation"] } } });
  });

  it.each([
    [{ count: 0 }, "count"],
    [{ sides: 1 }, "sides"],
    [{ modifier: 1.5 }, "modifier"],
  ])("rejects invalid numeric input %#", async (body, field) => {
    const response = await invoke(body);
    expect(response.status).toBe(400);
    expect((await response.json<any>()).error.details.field).toBe(field);
  });

  it("requires authentication", async () => {
    const response = await invoke({}, { Authorization: "Bearer wrong" });
    expect(response.status).toBe(401);
  });

  it("requires the callable id", async () => {
    const response = await invoke({}, { "X-HappyRouter-Callable-Id": "other" });
    expect(response.status).toBe(404);
  });
});
