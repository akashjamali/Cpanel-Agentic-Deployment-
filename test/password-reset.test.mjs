/**
 * cPanel MCP Server - Password Reset Tool Tests
 *
 * @license MIT
 */

import test from "node:test";
import assert from "node:assert/strict";

import { CpanelApiError } from "../build/cpanel-api.js";
import {
  generateStrongPassword,
  registerPasswordResetTools,
} from "../build/tools/password-reset.js";

function capturePasswordTools({ uapiImpl, api2Impl } = {}) {
  const handlers = new Map();
  const calls = [];
  const server = {
    tool(name, ...args) {
      handlers.set(name, args.at(-1));
    },
  };
  const client = {
    getConfigSummary() {
      return { username: "testuser", serverUrl: "https://panel.example.test:2083" };
    },
    async uapi(module, func, params = {}) {
      calls.push(["uapi", module, func, params]);
      if (uapiImpl) {
        return uapiImpl(module, func, params);
      }
      return { status: 1, errors: null, messages: null, data: { ok: true } };
    },
    async api2(module, func, params = {}) {
      calls.push(["api2", module, func, params]);
      if (api2Impl) {
        return api2Impl(module, func, params);
      }
      return { ok: true };
    },
  };

  registerPasswordResetTools(server, client);
  return { handlers, calls };
}

test("generateStrongPassword builds a >= 20 char multi-class password", () => {
  const pw = generateStrongPassword();
  assert.equal(pw.length, 20);
  assert.match(pw, /[A-Z]/);
  assert.match(pw, /[a-z]/);
  assert.match(pw, /[2-9]/);
  assert.match(pw, /[!@#$%^&*\-_=+]/);
});

test("reset_cpanel_password calls UAPI Users::change_password", async () => {
  const { handlers, calls } = capturePasswordTools();
  const res = await handlers.get("reset_cpanel_password")({
    old_password: "OldPassword!1",
    new_password: "NewPassword!2",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });

  assert.notEqual(res.isError, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [
    "uapi",
    "Users",
    "change_password",
    {
      oldpass: "OldPassword!1",
      newpass: "NewPassword!2",
      enablemysql: "1",
      enabledigest: "0",
    },
  ]);
});

test("reset_cpanel_password falls back to API2 Passwd::change_password when Users UAPI module is missing", async () => {
  const { handlers, calls } = capturePasswordTools({
    uapiImpl() {
      throw new CpanelApiError("Failed to load module Users", 404);
    },
  });

  const res = await handlers.get("reset_cpanel_password")({
    old_password: "OldPassword!1",
    generate_strong_password: true,
    sync_mysql_password: false,
    enable_digest_auth: true,
  });

  assert.notEqual(res.isError, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1], "Users");
  assert.equal(calls[1][0], "api2");
  assert.equal(calls[1][1], "Passwd");
  assert.equal(calls[1][2], "change_password");
  assert.equal(calls[1][3].user, "testuser");
  assert.equal(calls[1][3].enablemysql, "0");
  assert.equal(calls[1][3].enabledigest, "1");
  assert.ok(calls[1][3].newpass.length >= 20);
  assert.ok(res.content[0].text.includes("generatedPassword"));
});

test("reset_cpanel_password rejects identical password before calling API", async () => {
  const { handlers, calls } = capturePasswordTools();
  const res = await handlers.get("reset_cpanel_password")({
    old_password: "SamePassword!1",
    new_password: "SamePassword!1",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });

  assert.equal(res.isError, true);
  assert.equal(calls.length, 0);
});

test("reset_password dispatches cleanly across email, ftp, mysql, directory_user, and rejects cpanel without old_password", async () => {
  const { handlers, calls } = capturePasswordTools();
  const reset = handlers.get("reset_password");

  const missingOld = await reset({
    account_type: "cpanel",
    new_password: "NewPassword!2",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });
  assert.equal(missingOld.isError, true);

  const emailRes = await reset({
    account_type: "email",
    target: "user@example.com",
    new_password: "MailPassword!9",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });
  assert.notEqual(emailRes.isError, true);

  const ftpRes = await reset({
    account_type: "ftp",
    target: "deploy",
    domain: "example.com",
    new_password: "FtpPassword!9",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });
  assert.notEqual(ftpRes.isError, true);

  const mysqlRes = await reset({
    account_type: "mysql",
    target: "testuser_db",
    new_password: "DbPassword!9",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });
  assert.notEqual(mysqlRes.isError, true);

  const traversalDir = await reset({
    account_type: "directory_user",
    target: "public_html/%2e%2e/secret",
    directory_user: "admin",
    new_password: "DirPassword!9",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });
  assert.equal(traversalDir.isError, true);

  const dirRes = await reset({
    account_type: "directory_user",
    target: "public_html/admin",
    directory_user: "admin",
    new_password: "DirPassword!9",
    generate_strong_password: false,
    sync_mysql_password: true,
    enable_digest_auth: false,
  });
  assert.notEqual(dirRes.isError, true);

  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0], [
    "uapi",
    "Email",
    "passwd_pop",
    { email: "user", domain: "example.com", password: "MailPassword!9" },
  ]);
  assert.deepEqual(calls[1], [
    "uapi",
    "Ftp",
    "passwd",
    { user: "deploy", pass: "FtpPassword!9", domain: "example.com" },
  ]);
  assert.deepEqual(calls[2], [
    "uapi",
    "Mysql",
    "set_password",
    { user: "testuser_db", password: "DbPassword!9" },
  ]);
  assert.deepEqual(calls[3], [
    "uapi",
    "DirectoryPrivacy",
    "add_user",
    { dir: "public_html/admin", user: "admin", password: "DirPassword!9" },
  ]);
});
