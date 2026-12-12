// 主站（Muse）与独立部署共用的私有能力：SMTP 发信、发信配置、
// 管理员初始密码。注意：Muse 主站运行时站点目录不可写，页面保存的
// SMTP 配置改存站点数据库（密码加密，见 actions.ts），发信时把配置
// 作为参数传给 sendMailWithConfig；.private/ 文件只作独立部署的兜底。
// 独立部署也可用 SMTP_* 环境变量，环境变量优先于页面保存的配置。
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
  // 主站路径：配置由 actions.ts 从数据库解密后传入。失败不抛错，
  // 返回具体中文原因（不含密码），避免运行时把错误打码成笼统报错。
  sendMailWithConfig: {
    request: z.object({
      host: z.string().trim().min(1).max(255),
      port: z.number().int().min(1).max(65535),
      secure: z.boolean(),
      username: z.string().trim().max(320),
      password: z.string().max(500),
      from: z.string().trim().min(3).max(320),
      fromName: z.string().trim().max(80),
      to: z.string().trim().min(3).max(320),
      subject: z.string().min(1).max(200),
      text: z.string().min(1).max(20000),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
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
  if (!/^[A-Za-z0-9.-]+$/.test(config.host)) {
    throw new Error(`SMTP 主机名不对：「${config.host}」不是合法主机名（Gmail 填 smtp.gmail.com，不要带 https:// 或端口）。`);
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error(`SMTP 端口不对：${config.port}（Gmail 用 587 不勾 SSL 直连，或 465 勾 SSL 直连）。`);
  }
  if (!EMAIL_RE.test(config.from)) throw new Error(`发件邮箱格式不对：「${config.from}」。`);
  if (config.username && !config.password) {
    throw new Error("请填写 SMTP 密码/授权码（Gmail 用应用专用密码，不是登录密码）。");
  }
  if (/[\r\n]/.test(config.username + config.from + config.fromName)) {
    throw new Error("发信配置包含不允许的字符");
  }
}

/* SMTP 失败要给出具体原因：阶段 + 服务器响应码 + 可执行的修法。
 * 任何文案都不包含密码；服务器原文截断并压成一行。 */
class SmtpStageError extends Error {
  stage: string;
  code: number;
  serverText: string;
  constructor(stage: string, code: number, serverText: string) {
    super(`SMTP ${stage}被拒绝（${code || "无响应"}）`);
    this.stage = stage;
    this.code = code;
    this.serverText = serverText;
  }
}
const SMTP_BLOCKED_MESSAGE =
  "Muse 当前禁止直连 SMTP 发信（email_smtp 被设为 Deny）。请打开 Muse 设置 → Permissions → Direct network protocols，把 email_smtp 从 Deny 改为 Ask 后再发送测试邮件。";
function sanitizeServerText(text: string, password: string): string {
  let clean = text.replace(/[\r\n]+/g, " ").trim();
  if (password) clean = clean.split(password).join("***");
  const b64 = password ? Buffer.from(password, "utf8").toString("base64") : "";
  if (b64) clean = clean.split(b64).join("***");
  return clean.slice(0, 180);
}
function describeSmtpError(error: unknown, config: MailConfig): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/email_smtp|Outgoing email \(SMTP\) is turned off/i.test(raw)) {
    return SMTP_BLOCKED_MESSAGE;
  }
  if (error instanceof SmtpStageError) {
    const detail = sanitizeServerText(error.serverText, config.password);
    if (error.stage === "登录" && [530, 534, 535].includes(error.code)) {
      return `SMTP 登录被拒绝（${error.code}）：用户名或授权码不对。Gmail 必须用应用专用密码（16 位、去掉空格），不能用登录密码；确认两步验证已开启。服务器回复：${detail}`;
    }
    if (error.code === 550 || error.code === 551 || error.code === 553) {
      return `SMTP ${error.stage}被拒绝（${error.code}）：发件或收件地址不被接受，检查发件邮箱是否与登录账号一致、收件邮箱是否真实存在。服务器回复：${detail}`;
    }
    if (error.code === 421 || error.code === 450 || error.code === 451) {
      return `SMTP 服务器暂时拒绝（${error.code}，${error.stage}阶段）：可能是限流或临时故障，稍后再试。服务器回复：${detail}`;
    }
    return `SMTP ${error.stage}失败（${error.code || "无响应"}）。服务器回复：${detail}`;
  }
  const errCode = (error as { code?: string } | null)?.code ?? "";
  const where = `${config.host}:${config.port}`;
  if (errCode === "ENOTFOUND" || errCode === "EAI_AGAIN") {
    return `找不到 SMTP 主机 ${config.host}（DNS 解析失败），检查主机名是否填对（Gmail 是 smtp.gmail.com）。`;
  }
  if (errCode === "ECONNREFUSED") {
    return `连接 ${where} 被拒绝：主机或端口不对。Gmail 用 587（不勾 SSL 直连，自动 STARTTLS）或 465（勾 SSL 直连）。`;
  }
  if (/超时|ETIMEDOUT|timed out/i.test(raw) || errCode === "ETIMEDOUT") {
    return `连接 ${where} 超时：可能是网络拦截了 SMTP 直连（Muse 设置 → Permissions → Direct network protocols 里 email_smtp 需允许），或端口/加密方式不匹配（587 不勾 SSL 直连，465 才勾）。`;
  }
  if (/certificate|TLS|SSL|handshake|EPROTO|wrong version/i.test(raw)) {
    return `与 ${where} 的 TLS 握手失败：多半是端口与加密方式不匹配。587 不要勾「SSL/TLS 直连」（自动 STARTTLS），465 才勾。原始错误：${sanitizeServerText(raw, config.password)}`;
  }
  if (/问候异常|未接受邮件|连接已关闭|ECONNRESET|EPIPE/i.test(raw) || errCode === "ECONNRESET") {
    return `与 ${where} 的连接被中断：可能是 SMTP 直连被网络策略拦截（Muse 设置 → Permissions → Direct network protocols 里 email_smtp 需允许），或端口/加密方式不匹配（587 不勾 SSL 直连，465 才勾）。`;
  }
  return `SMTP 发送失败：${sanitizeServerText(raw, config.password)}`;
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
  private failWaiters(error: Error) {
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) waiter.reject(error);
  }
  private bind(socket: Socket | TLSSocket) {
    socket.setEncoding("utf8");
    socket.setTimeout(15000, () => socket.destroy(new Error("SMTP 连接超时")));
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      // Muse 网络策略拦截 SMTP 时会回一行说明而不是 220 问候。
      if (/email_smtp|Outgoing email \(SMTP\) is turned off/i.test(this.buffer)) {
        this.failWaiters(new Error(SMTP_BLOCKED_MESSAGE));
        socket.destroy();
        return;
      }
      this.flush();
    });
    socket.on("error", (error) => this.failWaiters(error));
    socket.on("close", () => {
      if (this.waiters.length > 0) {
        this.failWaiters(new Error("SMTP 连接已关闭（服务器未完成响应）"));
      }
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
  async command(command: string, expected: number[], stage: string): Promise<string> {
    this.socket.write(`${command}\r\n`);
    const response = await this.readResponse();
    const code = Number(response.slice(0, 3));
    if (!expected.includes(code)) {
      throw new SmtpStageError(stage, code, response);
    }
    return response;
  }
  async upgradeTls(host: string) {
    const plain = this.socket as Socket;
    plain.removeAllListeners("data");
    plain.removeAllListeners("error");
    plain.removeAllListeners("close");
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
  // Gmail 应用专用密码展示为 xxxx xxxx xxxx xxxx，空格不是密码的一部分。
  config = { ...config, password: config.password.replace(/\s+/g, "") };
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
    if (!greeting.startsWith("220")) {
      throw new SmtpStageError("连接问候", Number(greeting.slice(0, 3)), greeting);
    }
    const domain = config.from.split("@")[1] || "localhost";
    let ehlo = await client.command(`EHLO ${domain}`, [250], "EHLO");
    if (!config.secure && /STARTTLS/i.test(ehlo)) {
      await client.command("STARTTLS", [220], "STARTTLS");
      await client.upgradeTls(config.host);
      ehlo = await client.command(`EHLO ${domain}`, [250], "EHLO");
    }
    if (config.username) {
      await client.command("AUTH LOGIN", [334], "登录");
      await client.command(
        Buffer.from(config.username, "utf8").toString("base64"), [334], "登录",
      );
      await client.command(
        Buffer.from(config.password, "utf8").toString("base64"), [235], "登录",
      );
    }
    await client.command(`MAIL FROM:<${config.from}>`, [250], "发件人声明");
    await client.command(`RCPT TO:<${to}>`, [250, 251], "收件人声明");
    await client.command("DATA", [354], "正文传输");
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
    if (!accepted.startsWith("250")) {
      throw new SmtpStageError("正文传输", Number(accepted.slice(0, 3)), accepted);
    }
    await client.command("QUIT", [221], "断开").catch(() => "");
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
    try {
      writePrivateFile(
        mailConfigPath(args.spaceDir),
        `${JSON.stringify(config, null, 2)}\n`,
      );
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? "";
      throw new Error(
        `SMTP 配置写入私有文件失败（${code || "未知错误"}）：当前运行环境站点目录不可写。主站请用新版页面保存（配置存站点数据库），独立部署请检查 .private 目录权限。`,
      );
    }
    return mailStatus(config);
  },
  async sendMail(args) {
    const config = readMailConfig(args.spaceDir);
    if (!mailStatus(config).configured) {
      throw new Error("站长尚未配置发信通道：请管理员先在个人中心保存 SMTP 配置。");
    }
    try {
      await sendSmtpMail(config, args.to, args.subject, args.text);
    } catch (error) {
      throw new Error(describeSmtpError(error, config));
    }
    return { ok: true };
  },
  async sendMailWithConfig(args) {
    const config: MailConfig = {
      host: args.host.trim(),
      port: args.port,
      secure: args.secure,
      username: args.username.trim(),
      password: args.password,
      from: args.from.trim(),
      fromName: args.fromName.trim() || "RA · RalpRong（芮傲）的博客",
      source: "file",
    };
    try {
      await sendSmtpMail(config, args.to, args.subject, args.text);
      return { ok: true, message: "邮件已发送。" };
    } catch (error) {
      return { ok: false, message: describeSmtpError(error, config) };
    }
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
    // 主站运行时站点目录可能不可写：写不进去也不能让全站打不开，
    // 密码只进服务器日志，管理员首次登录后立即修改。
    try { writePrivateFile(path, `${password}\n`); } catch { /* 只靠日志 */ }
    console.log(
      `[blog] 管理员 ruiao 初始密码已生成：${password}（首次登录后请立即修改）`,
    );
    return { password, source: "generated" };
  },
});
