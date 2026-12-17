import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { generateKeyPairSync } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import auth from "../routes/auth.route.js";
import User from "../model/user.model.js";

test("Google callback reuses the account after logout and rejects unrelated identities", async t => {
  const db = await MongoMemoryServer.create();
  t.after(async () => { await mongoose.disconnect(); await db.stop(); });
  await mongoose.connect(db.getUri());
  await User.init();
  const server = express().use("/api/auth", auth).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  Object.assign(process.env, {
    JWT_SECRET: "test-only", GOOGLE_CLIENT_ID: "example", GOOGLE_CLIENT_SECRET: "test",
    GOOGLE_REDIRECT_URI: origin + "/api/auth/google/callback", CLIENT_URL: origin,
  });
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const request = globalThis.fetch;
  let claims;
  t.mock.method(globalThis, "fetch", async url => {
    if (url === "https://oauth2.googleapis.com/token") {
      return Response.json({ id_token: jwt.sign(claims, privateKey, {
        algorithm: "RS256", keyid: "example", audience: "example",
        issuer: "https://accounts.google.com", expiresIn: "5m",
      }) });
    }
    assert.equal(url, "https://www.googleapis.com/oauth2/v3/certs");
    return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "example" }] });
  });

  async function login(sub, email, expectedError) {
    const start = await request(origin + "/api/auth/google", { redirect: "manual" });
    const params = new URL(start.headers.get("location")).searchParams;
    assert.equal(params.get("prompt"), "select_account");
    claims = { sub, email, email_verified: true, nonce: params.get("nonce") };
    const result = await request(params.get("redirect_uri") + "?code=test&state=" + params.get("state"), {
      redirect: "manual", headers: { cookie: start.headers.get("set-cookie").split(";")[0] },
    });
    assert.equal(result.status, 303);
    const cookie = result.headers.getSetCookie().find(c => c.startsWith("token="))?.split(";")[0];
    if (expectedError) {
      assert.equal(result.headers.get("location"), origin + "/login?google=" + expectedError);
      assert.equal(cookie, undefined);
      return;
    }
    assert.equal(result.headers.get("location"), origin + "/");
    assert.ok(cookie);
    const me = await request(origin + "/api/auth/me", { headers: { cookie } });
    const { data } = await me.json();
    assert.equal(data.googleSubject, undefined);
    await request(origin + "/api/auth/logout", { method: "POST", headers: { cookie } });
    return data._id;
  }
  const email = "example@example.org";
  const first = await login("google-A", email);
  assert.equal(await login("google-A", email), first);
  assert.equal(await login("google-A", "changed@example.org"), first);
  assert.equal(await User.countDocuments(), 1);
  await login("google-B", email, "google_account_mismatch");
  await User.collection.insertOne({ username: "local", email: "local@example.org", password: "test" });
  await login("google-C", "local@example.org", "email_in_use");
  await User.updateOne({ _id: first }, { isActive: false });
  await login("google-A", email, "blocked");
});
