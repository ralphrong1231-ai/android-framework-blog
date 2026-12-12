// 主站（Muse）与独立部署共用的私有能力：SMTP 发信、发信配置、
// 管理员初始密码。配置与初始密码只写到站点目录的 .private/（0600），
// 不进数据库、不进公开镜像/源码导出。独立部署也可用 SMTP_* 环境变量，
// 环境变量优先于页面保存的配置。
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect as netConnect, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { randomBytes } from "node:crypto";

export const privileged = definePrivilegedContracts({
  getMailConfigStatus: {
    request: z.object({ spaceDir: z.string().min(1).max(1000) }),
    response: z.object({
      configured: z.boolean(),
      source: z.string(),
      host: z.string(),
      port: z.number(),
      secure: z.boolean(),
      username: z.string(),
      hasPassword: z.boolean(),
      from: z.string(),
      fromName: z.string(),
    }),
  },
  saveMailConfig: {
    request: z.object({
      spaceDir: z.string().min(1).max(1000),
      host: z.string().trim().min(1).max(255),
      port: z.number().int().min(1).max(65535),
      secure: z.boolean(),
      username: z.string().trim().max(320),
      password: z.string().max(500),
      from: z.string().trim().min(3).max(320),
      fromName: z.string().trim().max(80),
    }),
    response: z.object({
      configured: z.boolean(),
      source: z.string(),
      host: z.string(),
      port: z.number(),
      secure: z.boolean(),
      username: z.string(),
      hasPassword: z.boolean(),
      from: z.string(),
      fromName: z.string(),
    }),
  },
  sendMail: {
    request: z.object({
      spaceDir: z.string().min(1).max(1000),
      to: z.string().trim().min(3).max(320),
      subject: z.string().min(1).max(200),
      text: z.string().min(1).max(20000),
    }),
    response: z.object({ ok: z.boolean() }),
  },
  getInitialAdminPassword: {
    request: z.object({ spaceDir: z.string().min(1).max(1000) }),
    response: z.object({ password: z.string(), source: z.string() }),
  },
});

interface MailConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  from: string;
  fromName: string;
  source: "env" | "file" | "none";
}

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
function privateDir(spaceDir: string): string {
  return join(spaceDir, ".private");
}
function mailConfigPath(spaceDir: string): string {
  return process.env.BLOG_MAIL_CONFIG_PATH ||
    join(privateDir(spaceDir), "mail-config.json");
}
function writePrivateFile(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, content, { mode: 0o600 });
  try { chmodSync(path, 0o600); } catch { /* Windows 等环境忽略 */ }
}
function envMailConfig(): MailConfig | null {
  const host = process.env.SMTP_HOST?.trim() ?? "";
  const from = (process.env.SMTP_FROM || process.env.SMTP_USER || "").trim();
  if (!host || !from) return null;
  const secure = /^(1|true|yes)$/i.test(process.env.SMTP_SECURE ?? "");
  return {
    host,
    port: Number(process.env.SMTP_PORT || (secure ? 465 : 587)),
    secure,
    username: process.env.SMTP_USER?.trim() ?? "",
    password: process.env.SMTP_PASS ?? "",
    from,
    fromName: process.env.SMTP_FROM_NAME?.trim() || "RA · RalpRong（芮傲）的博客",
    source: "env",
  };
}
function fileMailConfig(spaceDir: string): MailConfig | null {
  const path = mailConfigPath(spaceDir);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<MailConfig>;
    if (!parsed.host || !parsed.from) return null;
    return {
      host: String(parsed.host),
      port: Number(parsed.port || 587),
      secure: !!parsed.secure,
      username: String(parsed.username ?? ""),
      password: String(parsed.password ?? ""),
      from: String(parsed.from),
      fromName: String(parsed.fromName || "RA · RalpRong（芮傲）的博客"),
      source: "file",
    };
  } catch {
    return null;
  }
}
function readMailConfig(spaceDir: string): MailConfig {
  return envMailConfig() ?? fileMailConfig(spaceDir) ?? {
    host: "", port: 587, secure: false, username: "", password: "",
    from: "", fromName: "RA · RalpRong（芮傲）的博客", source: "none",
  };
}
function mailStatus(config: MailConfig) {
  return {
    configured: !!config.host && EMAIL_RE.test(config.from) &&
      (!config.username || !!config.password),
    source: config.source,
    host: config.host,
    port: config.port,
    secure: config.secure,
    username: config.username,
    hasPassword: !!config.password,
    from: config.from,
    fromName: config.fromName,
  };
}
function validateMailConfig(config: MailConfig) {
  if (!/^[A-Za-z0-9.-]+$/.test(config.host)) throw new Error("SMTP 主机名不对");
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error("SMTP 端口不对");
  }
  if (!EMAIL_RE.test(config.from)) throw new Error("发件邮箱格式不对");
  if (config.username && !config.password) throw new Error("请填写 SMTP 密码/授权码");
  if (/[\r\n]/.test(config.username + config.from + config.fromName)) {
    throw new Error("发信配置包含不允许的字符");
  }
}

class SmtpClient {
  private socket: Socket | TLSSocket;
  private buffer = "";
  private waiters: {
    resolve: (value: string) => void;
    reject: (error: Error) => void;
  }[] = [];

  constructor(socket: Socket | TLSSocket) {
    this.socket = socket;
    this.bind(socket);
  }
  private bind(socket: Socket | TLSSocket) {
    socket.setEncoding("utf8");
    socket.setTimeout(15000, () => socket.destroy(new Error("SMTP 连接超时")));
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      this.flush();
    });
    socket.on("error", (error) => {
      const waiters = this.waiters.splice(0);
      for (const waiter of waiters) waiter.reject(error);
    });
  }
  private flush() {
    while (this.waiters.length > 0) {
      const lines = this.buffer.split(/\r?\n/);
      const finalIndex = lines.findIndex((line) => /^\d{3} /.test(line));
      if (finalIndex < 0) return;
      const response = lines.slice(0, finalIndex + 1).join("\n");
      this.buffer = lines.slice(finalIndex + 1).join("\n");
      this.waiters.shift()?.resolve(response);
    }
  }
  readResponse(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
      this.flush();
    });
  }
  async command(command: string, expected: number[]): Promise<string> {
    this.socket.write(`${command}\r\n`);
    const response = await this.readResponse();
    const code = Number(response.slice(0, 3));
    if (!expected.includes(code)) {
      throw new Error(`SMTP 服务器拒绝请求（${code || "无响应"}）`);
    }
    return response;
  }
  async upgradeTls(host: string) {
    const plain = this.socket as Socket;
    plain.removeAllListeners("data");
    plain.removeAllListeners("error");
    const secureSocket = tlsConnect({ socket: plain, servername: host });
    await new Promise<void>((resolve, reject) => {
      secureSocket.once("secureConnect", resolve);
      secureSocket.once("error", reject);
    });
    this.socket = secureSocket;
    this.buffer = "";
    this.bind(secureSocket);
  }
  writeRaw(text: string) {
    this.socket.write(text);
  }
  close() {
    this.socket.end();
    this.socket.destroy();
  }
}

function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}
async function sendSmtpMail(
  config: MailConfig, to: string, subject: string, text: string,
) {
  validateMailConfig(config);
  if (!EMAIL_RE.test(to)) throw new Error("收件邮箱格式不对");
  const socket = config.secure
    ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
    : netConnect({ host: config.host, port: config.port });
  await new Promise<void>((resolve, reject) => {
    socket.once(config.secure ? "secureConnect" : "connect", resolve);
    socket.once("error", reject);
  });
  const client = new SmtpClient(socket);
  try {
    const greeting = await client.readResponse();
    if (!greeting.startsWith("220")) throw new Error("SMTP 服务器问候异常");
    const domain = config.from.split("@")[1] || "localhost";
    let ehlo = await client.command(`EHLO ${domain}`, [250]);
    if (!config.secure && /STARTTLS/i.test(ehlo)) {
      await client.command("STARTTLS", [220]);
      await client.upgradeTls(config.host);
      ehlo = await client.command(`EHLO ${domain}`, [250]);
    }
    if (config.username) {
      await client.command("AUTH LOGIN", [334]);
      await client.command(
        Buffer.from(config.username, "utf8").toString("base64"), [334],
      );
      await client.command(
        Buffer.from(config.password, "utf8").toString("base64"), [235],
      );
    }
    await client.command(`MAIL FROM:<${config.from}>`, [250]);
    await client.command(`RCPT TO:<${to}>`, [250, 251]);
    await client.command("DATA", [354]);
    const body = Buffer.from(text, "utf8").toString("base64")
      .replace(/.{1,76}/g, "$&\r\n");
    client.writeRaw([
      `From: ${encodeHeader(config.fromName)} <${config.from}>`,
      `To: <${to}>`,
      `Subject: ${encodeHeader(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      body,
      ".",
      "",
    ].join("\r\n"));
    const accepted = await client.readResponse();
    if (!accepted.startsWith("250")) throw new Error("SMTP 服务器未接受邮件");
    await client.command("QUIT", [221]).catch(() => "");
  } finally {
    client.close();
  }
}

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  async getMailConfigStatus(args) {
    return mailStatus(readMailConfig(args.spaceDir));
  },
  async saveMailConfig(args) {
    if (envMailConfig()) {
      throw new Error("SMTP 已由环境变量配置，不能在页面覆盖；请改服务器环境变量。");
    }
    const existing = fileMailConfig(args.spaceDir);
    const config: MailConfig = {
      host: args.host.trim(),
      port: args.port,
      secure: args.secure,
      username: args.username.trim(),
      password: args.password || existing?.password || "",
      from: args.from.trim(),
      fromName: args.fromName.trim() || "RA · RalpRong（芮傲）的博客",
      source: "file",
    };
    validateMailConfig(config);
    writePrivateFile(
      mailConfigPath(args.spaceDir),
      `${JSON.stringify(config, null, 2)}\n`,
    );
    return mailStatus(config);
  },
  async sendMail(args) {
    const config = readMailConfig(args.spaceDir);
    if (!mailStatus(config).configured) throw new Error("站长尚未配置发信通道");
    await sendSmtpMail(config, args.to, args.subject, args.text);
    return { ok: true };
  },
  async getInitialAdminPassword(args) {
    const fromEnv = process.env.ADMIN_INITIAL_PASSWORD?.trim();
    if (fromEnv) return { password: fromEnv, source: "env" };
    const path = join(privateDir(args.spaceDir), "initial-admin-password.txt");
    if (existsSync(path)) {
      const existing = readFileSync(path, "utf8").trim();
      if (existing) return { password: existing, source: "file" };
    }
    const password = `${randomBytes(15).toString("base64url")}A1`;
    writePrivateFile(path, `${password}\n`);
    console.log(
      `[blog] 管理员 ruiao 初始密码已生成：${password}（已写入 .private/initial-admin-password.txt，首次登录后请立即修改）`,
    );
    return { password, source: "generated" };
  },
});
