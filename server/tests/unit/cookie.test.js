import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  parseSessionCookie,
  serializeClearCookie,
  serializeSessionCookie,
} from "../../src/middleware/cookie.js";

const name = "visco_session";
const token = "A".repeat(43);

describe("strict session cookie handling", () => {
  it("parses the named cookie among unrelated cookies", () => {
    const header = `theme=dark; ${name}=${token}; other=value`;

    assert.equal(parseSessionCookie(header, name), token);
  });

  it("decodes percent-encoded values before validation", () => {
    assert.equal(
      parseSessionCookie(`${name}=%41${token.slice(1)}`, name),
      token,
    );
  });

  it("rejects duplicate cookies", () => {
    const header = `${name}=${token}; ${name}=${"B".repeat(43)}`;

    assert.equal(parseSessionCookie(header, name), null);
  });

  it("rejects malformed, oversized and invalid headers", () => {
    assert.equal(
      parseSessionCookie(`${name}=%ZZ${token.slice(1)}`, name),
      null,
    );
    assert.equal(
      parseSessionCookie(`${name}=${token}`.padEnd(5000, "x"), name),
      null,
    );
    assert.equal(parseSessionCookie(`${name}=short`, name), null);
    assert.equal(parseSessionCookie(`${name}=bad!value`, name), null);
    assert.equal(parseSessionCookie(`${name}=`, name), null);
    assert.equal(parseSessionCookie(undefined, name), null);
    assert.equal(parseSessionCookie(`${name}=${token}`, "bad name"), null);
  });

  it("serializes a session cookie without Secure, Domain or lifetime", () => {
    const cookie = serializeSessionCookie(name, token, { secure: false });

    assert.equal(cookie, `${name}=${token}; Path=/; HttpOnly; SameSite=Lax`);
    assert.equal(cookie.includes("Secure"), false);
    assert.equal(cookie.includes("Domain"), false);
    assert.equal(cookie.includes("Max-Age"), false);
    assert.equal(cookie.includes("Expires"), false);
  });

  it("adds Secure only when production options require it", () => {
    const cookie = serializeSessionCookie(name, token, { secure: true });

    assert.equal(
      cookie,
      `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Secure`,
    );
  });

  it("clears a cookie with Max-Age=0 and no value", () => {
    const cookie = serializeClearCookie(name, { secure: true });

    assert.equal(
      cookie,
      `${name}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`,
    );
    assert.equal(cookie.includes(token), false);
  });

  it("rejects invalid names and tokens when serializing", () => {
    assert.throws(() => serializeSessionCookie("bad name", token));
    assert.throws(() => serializeSessionCookie(name, "short"));
  });
});
