import { loadConfig } from "./config";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "x".repeat(32),
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    const c = loadConfig(base);
    expect(c.PORT).toBe(4000);
    expect(c.maxUploadBytes).toBe(20 * 1024 * 1024);
    expect(c.COOKIE_SECURE).toBe(false);
  });

  it("uses secure cookies by default in production", () => {
    expect(loadConfig({ ...base, NODE_ENV: "production" }).COOKIE_SECURE).toBe(true);
  });

  it("trusts no proxy unless told how many there are", () => {
    expect(loadConfig(base).TRUST_PROXY).toBe(0);
    expect(loadConfig({ ...base, TRUST_PROXY: "1" }).TRUST_PROXY).toBe(1);
    expect(() => loadConfig({ ...base, TRUST_PROXY: "-1" })).toThrow(/TRUST_PROXY/);
  });

  it("refuses a short JWT secret and names the variable", () => {
    expect(() => loadConfig({ ...base, JWT_ACCESS_SECRET: "short" })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it("refuses a missing database URL", () => {
    expect(() => loadConfig({ JWT_ACCESS_SECRET: base.JWT_ACCESS_SECRET })).toThrow(/DATABASE_URL/);
  });
});
