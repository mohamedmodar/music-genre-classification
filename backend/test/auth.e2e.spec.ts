import { API, createTestApp, PASSWORD, refreshCookie, resetDb, signUp, uniqueEmail } from "./helpers";

describe("auth (e2e)", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => { t = await createTestApp(); });
  beforeEach(async () => resetDb(t.prisma));
  afterAll(async () => t.app.close());

  it("registers, sets an HttpOnly refresh cookie, and never returns the password", async () => {
    const res = await t.http().post(`${API}/auth/register`).send({ email: "New@Example.test", password: PASSWORD }).expect(201);
    expect(res.body.data.user).toEqual({ id: expect.any(String), email: "new@example.test", createdAt: expect.any(String) });
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    const cookie = (res.headers["set-cookie"] as unknown as string[]).join(";");
    expect(cookie).toMatch(/tt_refresh=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    const stored = await t.prisma.user.findUniqueOrThrow({ where: { email: "new@example.test" } });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("rejects a duplicate email, case-insensitively", async () => {
    const { email } = await signUp(t.http);
    const res = await t.http().post(`${API}/auth/register`).send({ email: email.toUpperCase(), password: PASSWORD }).expect(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("validates input with clear messages", async () => {
    const res = await t.http().post(`${API}/auth/register`).send({ email: "nope", password: "short" }).expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.issues.map((i: { path: string }) => i.path)).toEqual(["email", "password"]);
  });

  it("logs in with the right password and refuses the wrong one with the same message as an unknown email", async () => {
    const { email } = await signUp(t.http);
    const ok = await t.http().post(`${API}/auth/login`).send({ email, password: PASSWORD }).expect(200);
    expect(ok.body.data.user.email).toBe(email);
    const wrong = await t.http().post(`${API}/auth/login`).send({ email, password: "not the password" }).expect(401);
    const unknown = await t.http().post(`${API}/auth/login`).send({ email: uniqueEmail(), password: PASSWORD }).expect(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
  });

  it("requires a valid access token for /me", async () => {
    await t.http().get(`${API}/auth/me`).expect(401);
    await t.http().get(`${API}/auth/me`).set("Authorization", "Bearer not-a-jwt").expect(401);
    const { token, email } = await signUp(t.http);
    const res = await t.http().get(`${API}/auth/me`).set("Authorization", `Bearer ${token}`).expect(200);
    expect(res.body.data.user.email).toBe(email);
  });

  it("rotates the refresh token and detects reuse of an old one", async () => {
    const { cookie, userId } = await signUp(t.http);
    const first = await t.http().post(`${API}/auth/refresh`).set("Cookie", cookie).expect(200);
    const rotated = refreshCookie(first);
    expect(rotated).not.toBe(cookie);
    expect(first.body.data.accessToken).toEqual(expect.any(String));

    // Pretend the old token resurfaces a minute later (outside the race grace window).
    await t.prisma.refreshToken.updateMany({ where: { userId, replacedById: { not: null } }, data: { revokedAt: new Date(Date.now() - 60_000) } });
    await t.http().post(`${API}/auth/refresh`).set("Cookie", cookie).expect(401);
    // The whole family is now revoked, including the newest token.
    await t.http().post(`${API}/auth/refresh`).set("Cookie", rotated).expect(401);
  });

  it("logout ends the session", async () => {
    const { cookie } = await signUp(t.http);
    await t.http().post(`${API}/auth/logout`).set("Cookie", cookie).expect(204);
    await t.http().post(`${API}/auth/refresh`).set("Cookie", cookie).expect(401);
    await t.http().post(`${API}/auth/refresh`).expect(401);
  });

  it("rate-limits repeated login attempts", async () => {
    const email = uniqueEmail();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await t.http().post(`${API}/auth/login`).send({ email, password: "wrong password" })).status);
    }
    expect(statuses).toContain(429);
    const limited = await t.http().post(`${API}/auth/login`).send({ email, password: "wrong password" }).expect(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
  });
});
