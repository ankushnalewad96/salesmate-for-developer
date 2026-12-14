import { describe, expect, it } from "vitest";
import { request } from "@/lib/connectors/http";
import { localDate, parseDelimited, parseFlexibleDate, parseRecords, pick, toNumber } from "@/lib/connectors/csv";
import { chunkRange } from "@/lib/connectors/chunk";

describe("http", () => {
  it("retries 429 and 5xx, then succeeds", async () => {
    let n = 0;
    const slept: number[] = [];
    const res = await request("https://x.test/a", {}, {
      fetchImpl: async () => (++n < 3 ? new Response("slow down", { status: n === 1 ? 429 : 503, headers: n === 1 ? { "retry-after": "2" } : {} }) : new Response("ok")),
      sleep: async (ms) => void slept.push(ms),
      backoffMs: 100,
    });
    expect(await res.text()).toBe("ok");
    expect(slept).toEqual([2000, 200]);
  });
  it("does not retry 4xx", async () => {
    await expect(request("https://x.test/a", {}, { fetchImpl: async () => new Response("bad", { status: 400 }) })).rejects.toThrow("HTTP 400");
  });
});

describe("csv", () => {
  it("handles quotes, embedded commas and newlines", () => {
    expect(parseDelimited('a,b\n"x, y","he said ""hi""\nbye"\n')).toEqual([["a", "b"], ["x, y", 'he said "hi"\nbye']]);
  });
  it("normalises headers and picks aliases", () => {
    const [r] = parseRecords("Ad Spend (INR),Views\n\"1,234.50\",99");
    expect(toNumber(pick(r, ["spend*", "ad spend*"]))).toBe(1234.5);
    expect(pick(r, ["impressions", "views"])).toBe("99");
  });
  it("parses common report date styles", () => {
    expect(parseFlexibleDate("2026-12-01 10:00:00")).toBe("2026-12-01");
    expect(parseFlexibleDate("01/12/2026")).toBe("2026-12-01");
    expect(parseFlexibleDate("1-Dec-2026")).toBe("2026-12-01");
    expect(parseFlexibleDate("Dec 1, 2026")).toBe("2026-12-01");
    expect(parseFlexibleDate("nope")).toBeNull();
  });
  it("converts UTC timestamps to the IST calendar day", () => {
    expect(localDate("2026-12-01T20:00:00Z")).toBe("2026-12-02");
  });
  it("chunks ranges", () => {
    expect(chunkRange({ from: "2026-01-01", to: "2026-01-10" }, 4)).toEqual([
      { from: "2026-01-01", to: "2026-01-04" },
      { from: "2026-01-05", to: "2026-01-08" },
      { from: "2026-01-09", to: "2026-01-10" },
    ]);
  });
});

describe("http network errors", () => {
  it("retries then reports the cause", async () => {
    let n = 0;
    const err = Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    await expect(request("https://api.example.test/x", {}, { fetchImpl: async () => { n++; throw err; }, sleep: async () => {} })).rejects.toThrow("Network error calling api.example.test: ENOTFOUND");
    expect(n).toBe(3);
  });
});
