/**
 * cPanel MCP Server - Password Reset Tools
 *
 * @license MIT
 */

import crypto from "node:crypto";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CpanelClient, CpanelApiError } from "../cpanel-api.js";
import { handleToolCall, formatSuccess } from "../tool-helpers.js";
import { validateDomain, validateEmail, validatePath } from "../validation.js";

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*-_=+";
const ALL_CHARSETS = UPPER + LOWER + DIGITS + SYMBOLS;

export type PasswordResetTargetType = "cpanel" | "email" | "ftp" | "mysql" | "directory_user";

export function generateStrongPassword(length = 20): string {
  const targetLength = Math.max(12, length);
  const chars = [
    UPPER[crypto.randomInt(UPPER.length)],
    LOWER[crypto.randomInt(LOWER.length)],
    DIGITS[crypto.randomInt(DIGITS.length)],
    SYMBOLS[crypto.randomInt(SYMBOLS.length)],
  ];

  while (chars.length < targetLength) {
    chars.push(ALL_CHARSETS[crypto.randomInt(ALL_CHARSETS.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join("");
}

function resolveTargetPassword(
  newPassword: string | undefined,
  generateStrongPasswordFlag: boolean
): { password: string; generated: boolean } {
  if (generateStrongPasswordFlag && !newPassword) {
    return { password: generateStrongPassword(20), generated: true };
  }

  if (!newPassword) {
    throw new CpanelApiError(
      "Provide 'new_password' (at least 8 characters) or set 'generate_strong_password' to true."
    );
  }

  if (newPassword.trim().length < 8) {
    throw new CpanelApiError("New password must be at least 8 non-whitespace characters.");
  }

  return { password: newPassword, generated: false };
}

function isUnsupportedModuleError(err: unknown): boolean {
  if (!(err instanceof CpanelApiError)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("failed to load module") ||
    msg.includes("unknown module") ||
    msg.includes("unknown function") ||
    msg.includes("does not exist") ||
    err.statusCode === 404
  );
}

interface CpanelAccountPasswordOptions {
  oldPassword: string | undefined;
  newPassword: string;
  generated: boolean;
  syncMysqlPassword: boolean;
  enableDigestAuth: boolean;
}

async function changeCpanelAccountPassword(
  client: CpanelClient,
  options: CpanelAccountPasswordOptions
) {
  if (!options.oldPassword) {
    throw new CpanelApiError(
      "Changing the main cPanel account password via cPanel UAPI requires 'old_password'. " +
        "If the current password is lost, use your hosting provider panel, WHM (port 2087), or cPanel's browser Reset Password flow."
    );
  }

  if (options.oldPassword === options.newPassword) {
    throw new CpanelApiError("New password must be different from 'old_password'.");
  }

  const params = {
    oldpass: options.oldPassword,
    newpass: options.newPassword,
    enablemysql: options.syncMysqlPassword ? "1" : "0",
    enabledigest: options.enableDigestAuth ? "1" : "0",
  };

  let methodUsed = "UAPI Users::change_password";
  let payload: unknown;

  try {
    const result = await client.uapi("Users", "change_password", params);
    payload = result.data;
  } catch (err) {
    if (!isUnsupportedModuleError(err)) {
      throw err;
    }
    const summary = client.getConfigSummary?.();
    const api2Params: Record<string, string> = { ...params };
    if (summary?.username) {
      api2Params.user = summary.username;
    }
    payload = await client.api2("Passwd", "change_password", api2Params);
    methodUsed = "API2 Passwd::change_password";
  }

  const details: Record<string, unknown> = {
    accountType: "cpanel",
    method: methodUsed,
    mysqlSynced: options.syncMysqlPassword,
    digestAuthEnabled: options.enableDigestAuth,
    result: payload,
  };
  if (options.generated) {
    details.generatedPassword = options.newPassword;
  }

  return formatSuccess(
    `Main cPanel account password reset successfully (${methodUsed}).` +
      (options.syncMysqlPassword ? " MySQL password synced." : ""),
    details
  );
}

function parseFtpAccount(target: string | undefined, domain: string | undefined) {
  if (!target) {
    throw new CpanelApiError("Provide 'target' (FTP username or user@domain) for account_type='ftp'.");
  }

  if (target.includes("@")) {
    return validateEmail(target);
  }

  if (!domain) {
    throw new CpanelApiError(
      "Provide 'domain' when resetting an FTP password without an '@domain' suffix."
    );
  }

  return { user: target.trim(), domain: validateDomain(domain) };
}

export function registerPasswordResetTools(server: McpServer, client: CpanelClient): void {
  server.tool(
    "reset_cpanel_password",
    "Reset or change the main cPanel login password (requires old_password per cPanel UAPI; optionally syncs MySQL and auto-generates a strong password)",
    {
      old_password: z
        .string()
        .min(1)
        .describe("Current cPanel account password (required by cPanel UAPI)"),
      new_password: z
        .string()
        .min(8)
        .optional()
        .describe("New password (at least 8 characters). Omit if generate_strong_password=true"),
      generate_strong_password: z
        .boolean()
        .default(false)
        .describe("Generate a random 20-character strong password automatically"),
      sync_mysql_password: z
        .boolean()
        .default(true)
        .describe("Update the linked cPanel MySQL/MariaDB password to match"),
      enable_digest_auth: z
        .boolean()
        .default(false)
        .describe("Also enable/update Web Disk Digest Authentication"),
    },
    async ({
      old_password,
      new_password,
      generate_strong_password,
      sync_mysql_password,
      enable_digest_auth,
    }) =>
      handleToolCall(async () => {
        const resolved = resolveTargetPassword(new_password, generate_strong_password);
        return changeCpanelAccountPassword(client, {
          oldPassword: old_password,
          newPassword: resolved.password,
          generated: resolved.generated,
          syncMysqlPassword: sync_mysql_password,
          enableDigestAuth: enable_digest_auth,
        });
      })
  );

  server.tool(
    "reset_password",
    "Unified MCP password reset tool for cPanel account, Email mailbox, FTP user, MySQL user, or protected directory user",
    {
      account_type: z
        .enum(["cpanel", "email", "ftp", "mysql", "directory_user"])
        .describe("Type of account whose password should be reset"),
      target: z
        .string()
        .optional()
        .describe(
          "Account identifier: email address (user@domain), FTP username (or user@domain), MySQL username, or protected directory path; optional for 'cpanel'"
        ),
      domain: z
        .string()
        .optional()
        .describe("Domain name (required for 'ftp' if target omits @domain)"),
      directory_user: z
        .string()
        .optional()
        .describe("Protected directory username (required when account_type='directory_user')"),
      old_password: z
        .string()
        .optional()
        .describe("Current password (required only when account_type='cpanel')"),
      new_password: z
        .string()
        .min(8)
        .optional()
        .describe("New password (at least 8 characters). Omit if generate_strong_password=true"),
      generate_strong_password: z
        .boolean()
        .default(false)
        .describe("Generate a random 20-character strong password automatically"),
      sync_mysql_password: z
        .boolean()
        .default(true)
        .describe("Sync main MySQL password when account_type='cpanel'"),
      enable_digest_auth: z
        .boolean()
        .default(false)
        .describe("Update Web Disk Digest Authentication when account_type='cpanel'"),
    },
    async ({
      account_type,
      target,
      domain,
      directory_user,
      old_password,
      new_password,
      generate_strong_password,
      sync_mysql_password,
      enable_digest_auth,
    }) =>
      handleToolCall(async () => {
        const resolved = resolveTargetPassword(new_password, generate_strong_password);
        const generatedNote = resolved.generated
          ? { generatedPassword: resolved.password }
          : {};

        switch (account_type) {
          case "cpanel":
            return changeCpanelAccountPassword(client, {
              oldPassword: old_password,
              newPassword: resolved.password,
              generated: resolved.generated,
              syncMysqlPassword: sync_mysql_password,
              enableDigestAuth: enable_digest_auth,
            });

          case "email": {
            if (!target) {
              throw new CpanelApiError("Provide 'target' email address (user@domain) for account_type='email'.");
            }
            const parsed = validateEmail(target);
            const result = await client.uapi("Email", "passwd_pop", {
              email: parsed.user,
              domain: parsed.domain,
              password: resolved.password,
            });
            return formatSuccess(`Email password reset for: ${target}`, {
              accountType: "email",
              target,
              ...generatedNote,
              result: result.data,
            });
          }

          case "ftp": {
            const ftp = parseFtpAccount(target, domain);
            const result = await client.uapi("Ftp", "passwd", {
              user: ftp.user,
              pass: resolved.password,
              domain: ftp.domain,
            });
            return formatSuccess(`FTP password reset for: ${ftp.user}@${ftp.domain}`, {
              accountType: "ftp",
              target: `${ftp.user}@${ftp.domain}`,
              ...generatedNote,
              result: result.data,
            });
          }

          case "mysql": {
            if (!target?.trim()) {
              throw new CpanelApiError("Provide 'target' MySQL username for account_type='mysql'.");
            }
            const user = target.trim();
            const result = await client.uapi("Mysql", "set_password", {
              user,
              password: resolved.password,
            });
            return formatSuccess(`MySQL password reset for: ${user}`, {
              accountType: "mysql",
              target: user,
              ...generatedNote,
              result: result.data,
            });
          }

          case "directory_user": {
            if (!target) {
              throw new CpanelApiError("Provide 'target' directory path for account_type='directory_user'.");
            }
            if (!directory_user?.trim()) {
              throw new CpanelApiError(
                "Provide 'directory_user' username for account_type='directory_user'."
              );
            }
            const dir = validatePath(target);
            const user = directory_user.trim();
            const result = await client.uapi("DirectoryPrivacy", "add_user", {
              dir,
              user,
              password: resolved.password,
            });
            return formatSuccess(`Directory privacy password reset for ${user} on ${dir}`, {
              accountType: "directory_user",
              dir,
              user,
              ...generatedNote,
              result: result.data,
            });
          }
        }
      })
  );
}
