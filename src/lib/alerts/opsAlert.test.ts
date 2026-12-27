import { describe, expect, it, spyOn } from "bun:test";

import { ALERT_INTERVAL_MS, createOpsAlerter } from "./opsAlert";

const config = {
  apiUrl: "https://herald.test/",
  apiKey: "test-key",
  to: "ops@example.com",
  from: "alerts@example.com",
};

const alert = {
  key: "workspace-purge-stuck",
  subject: "Stuck",
  lines: ["a<b"],
};

/** A fetch that records each request and answers with `status` */
const recorder = (status = 200) => {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return new Response("{}", { status });
  }) as unknown as typeof globalThis.fetch;
  return { requests, fetch };
};

const quiet = () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  const error = spyOn(console, "error").mockImplementation(() => {});
  return () => {
    warn.mockRestore();
    error.mockRestore();
  };
};

describe("createOpsAlerter", () => {
  it("emails the operators through Herald with a daily idempotency key", async () => {
    const restore = quiet();
    const { requests, fetch } = recorder();
    const send = createOpsAlerter({
      service: "runa",
      config,
      fetch,
      now: () => new Date("2026-12-26T13:42:00Z"),
    });

    expect(await send(alert)).toBe("sent");
    restore();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://herald.test/messages");
    expect(
      (requests[0]?.init.headers as Record<string, string> | undefined)
        ?.authorization,
    ).toBe("Bearer test-key");
    expect(JSON.parse(String(requests[0]?.init.body))).toEqual({
      to: "ops@example.com",
      from: "alerts@example.com",
      subject: "Stuck",
      text: "a<b",
      html: "<p>a&lt;b</p>",
      idempotencyKey: "runa:workspace-purge-stuck:2026-12-26",
    });
  });

  it("throttles to once a day: a sweep pass every 15 minutes sends one email per day", async () => {
    // Cost guard: emails are metered, so this fails if the throttle drifts
    expect(ALERT_INTERVAL_MS).toBe(24 * 60 * 60_000);

    const restore = quiet();
    const { requests, fetch } = recorder();
    let now = new Date("2026-12-26T00:00:00Z").getTime();
    const send = createOpsAlerter({
      service: "runa",
      config,
      fetch,
      now: () => new Date(now),
    });

    // Two days of sweep passes
    for (let pass = 0; pass < 2 * 96; pass++) {
      await send(alert);
      now += 15 * 60_000;
    }
    restore();

    expect(requests).toHaveLength(2);
  });

  it("does not let concurrent raises of one key both send", async () => {
    const restore = quiet();
    const { requests, fetch } = recorder();
    const send = createOpsAlerter({ service: "runa", config, fetch });

    expect(await Promise.all([send(alert), send(alert)])).toEqual([
      "sent",
      "throttled",
    ]);
    restore();
    expect(requests).toHaveLength(1);
  });

  it("tries again an hour after Herald refuses, never throwing", async () => {
    const restore = quiet();
    const { requests, fetch } = recorder(503);
    let now = new Date("2026-12-26T13:00:00Z");
    const send = createOpsAlerter({
      service: "runa",
      config,
      fetch,
      now: () => now,
    });

    expect(await send(alert)).toBe("failed");
    now = new Date("2026-12-26T13:59:00Z");
    expect(await send(alert)).toBe("throttled");
    now = new Date("2026-12-26T14:00:00Z");
    expect(await send(alert)).toBe("failed");
    restore();
    expect(requests).toHaveLength(2);
  });

  it("stays off and sends nothing when any setting is missing", async () => {
    const { requests, fetch } = recorder();

    for (const missing of ["apiUrl", "apiKey", "to", "from"] as const) {
      const send = createOpsAlerter({
        service: "runa",
        config: { ...config, [missing]: "" },
        fetch,
      });
      expect(await send(alert)).toBe("disabled");
    }
    expect(requests).toHaveLength(0);
  });
});
