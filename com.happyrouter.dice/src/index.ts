interface Env {
  UPSTREAM_SHARED_SECRET: string;
  HAPPYROUTER_CALLABLE_ID: string;
}

const CALLABLE_ID = "com.happyrouter.dice.roll";
const ALLOWED_FIELDS = new Set(["count", "sides", "modifier"]);

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function error(status: number, code: string, message: string, details?: unknown, headers?: Record<string, string>): Response {
  return json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, status, headers);
}

function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let i = 0; i < length; i++) difference |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return difference === 0;
}

function randomBounded(maxExclusive: number): number {
  const range = 0x1_0000_0000;
  const limit = range - (range % maxExclusive);
  const values = new Uint32Array(1);
  do crypto.getRandomValues(values); while (values[0] >= limit);
  return values[0] % maxExclusive;
}

function rollDice(count: number, sides: number): number[] {
  const rolls: number[] = [];
  for (let index = 0; index < count; index++) {
    rolls.push(randomBounded(sides) + 1);
  }
  return rolls;
}

function validateInteger(input: Record<string, unknown>, name: string, defaultValue: number, min: number, max: number): number {
  const value = input[name] === undefined ? defaultValue : input[name];
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new ValidationError(name, `${name} must be an integer from ${min} through ${max}.`);
  }
  return value as number;
}

class ValidationError extends Error {
  constructor(readonly field: string, message: string) {
    super(message);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const authorization = request.headers.get("Authorization") ?? "";
      const expectedSecret = env.UPSTREAM_SHARED_SECRET ?? "";
      if (!authorization.startsWith("Bearer ") || !expectedSecret || !timingSafeEqual(authorization.slice(7), expectedSecret)) {
        return error(401, "unauthorized", "A valid Bearer token is required.");
      }

      if (request.method !== "POST") {
        return error(405, "method_not_allowed", "POST is required.", undefined, { allow: "POST" });
      }

      const callableId = request.headers.get("X-HappyRouter-Callable-Id");
      const configuredId = env.HAPPYROUTER_CALLABLE_ID || CALLABLE_ID;
      if (callableId !== CALLABLE_ID || configuredId !== CALLABLE_ID) {
        return error(404, "unknown_callable", "Unknown Callable.");
      }

      let input: unknown;
      try {
        input = await request.json();
      } catch {
        return error(400, "invalid_json", "Request body must be valid JSON.");
      }

      if (typeof input !== "object" || input === null || Array.isArray(input)) {
        return error(400, "validation_error", "Request body must be a JSON object.");
      }

      const record = input as Record<string, unknown>;
      const unknownFields = Object.keys(record).filter((key) => !ALLOWED_FIELDS.has(key));
      if (unknownFields.length > 0) {
        return error(400, "validation_error", "Unknown input fields are not allowed.", { fields: unknownFields });
      }

      let count: number;
      let sides: number;
      let modifier: number;
      try {
        count = validateInteger(record, "count", 1, 1, 100);
        sides = validateInteger(record, "sides", 6, 2, 1000);
        modifier = validateInteger(record, "modifier", 0, -1_000_000, 1_000_000);
      } catch (cause) {
        if (cause instanceof ValidationError) {
          return error(400, "validation_error", cause.message, { field: cause.field });
        }
        throw cause;
      }

      const rolls = rollDice(count, sides);
      const subtotal = rolls.reduce((sum, roll) => sum + roll, 0);
      return json({ count, sides, rolls, subtotal, modifier, total: subtotal + modifier });
    } catch {
      return error(500, "internal_error", "Request could not be completed.");
    }
  },
};
