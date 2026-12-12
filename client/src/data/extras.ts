// 精简版对比表、排查速查、附录（源码地图/每周清单）、项目经验库、模拟计划。
// 项目卡提炼自用户笔记站真实文章，见 PROJECTS 各卡 sources。

export interface CompareTable {
  title: string;
  headers: string[];
  rows: string[][];
}

export const COMPARE_TABLES: CompareTable[] = [
  {
    title: "Binder vs Socket",
    headers: ["", "Binder", "Socket"],
    rows: [
      ["拷贝次数", "一次（mmap 映射）", "两次（内核缓冲）"],
      ["身份校验", "驱动带 UID/PID", "需自己做"],
      ["适用", "本机 IPC、系统服务", "跨机器、网络通信"],
      ["死亡通知", "linkToDeath 原生支持", "需心跳检测"],
    ],
  },
  {
    title: "冷启动 vs 热启动",
    headers: ["", "冷启动", "热启动"],
    rows: [
      ["进程", "不存在，Zygote fork 新进程", "进程还在，Activity 在后台"],
      ["Application", "重新创建 onCreate", "不重建"],
      ["耗时", "最长", "短，只走生命周期恢复"],
    ],
  },
  {
    title: "四种 ANR",
    headers: ["类型", "超时", "常见原因"],
    rows: [
      ["输入事件", "5 秒", "主线程阻塞、窗口无响应"],
      ["BroadcastReceiver", "前台 10 秒 / 后台 60 秒", "onReceive 做耗时操作"],
      ["Service", "前台 20 秒 / 后台 200 秒", "Service 主线程耗时"],
      ["ContentProvider", "publish 超时", "Provider 初始化过慢"],
    ],
  },
  {
    title: "system_server ANR vs App ANR",
    headers: ["", "system_server ANR", "App ANR"],
    rows: [
      ["影响面", "全系统卡死，可能触发 Watchdog 重启", "只影响当前应用，弹框提示"],
      ["看哪里", "traces 中 system_server 主线程/锁", "traces 中应用主线程"],
      ["常见因", "系统服务持锁死锁、Binder 调用阻塞", "主线程耗时、锁竞争"],
    ],
  },
  {
    title: "CE vs DE 存储",
    headers: ["", "CE（凭据加密）", "DE（设备加密）"],
    rows: [
      ["密钥可用", "用户解锁后", "开机后即可（Direct Boot）"],
      ["典型数据", "应用私有数据、SharedPreferences 默认", "闹钟、开机要跑的功能数据"],
      ["注意", "未解锁访问会报错", "安全性弱于 CE，只放必要数据"],
    ],
  },
  {
    title: "死锁四条件",
    headers: ["条件", "含义", "破局点"],
    rows: [
      ["互斥", "资源一次只能一个线程占", "改无锁/读写锁"],
      ["占有并等待", "拿着锁等另一把", "一次申请全部锁"],
      ["不可剥夺", "锁不能被抢", "tryLock 超时放弃"],
      ["循环等待", "A 等 B、B 等 A 成环", "统一加锁顺序"],
    ],
  },
  {
    title: "Watchdog 超时要点",
    headers: ["", "要点"],
    rows: [
      ["监控对象", "AMS、WMS、PMS 等关键系统服务线程"],
      ["机制", "Watchdog 定期 ping，被监控线程需在超时内响应"],
      ["触发后果", "杀 system_server，系统重启"],
      ["排查", "看 traces 中被监控线程卡在哪把锁/哪个调用"],
    ],
  },
];

export interface QuickRef {
  title: string;
  steps: string[];
}

export const QUICK_REFS: QuickRef[] = [
  {
    title: "死锁排查三步",
    steps: [
      "抓 traces / dumpsys，看各线程在等哪把锁、被谁持有",
      "沿 Binder 调用链追：谁同步调用谁、在哪一层成环",
      "破环：统一加锁顺序、缩小锁粒度、按 PID 针对性控制（权限撤销案例）",
    ],
  },
  {
    title: "内存泄漏排查三步",
    steps: [
      "dumpsys meminfo 看进程内存是否只涨不降",
      "抓 hprof，MAT/LeakCanary 看 GC Roots 引用链",
      "找到该释放没释放的引用（静态持有、未注销监听、Handler 延迟消息），修复后复测",
    ],
  },
  {
    title: "服务崩溃处理",
    steps: [
      "先分清：App 死（看 logcat Java 堆栈，AMS 重启）还是系统服务死（Watchdog/system_server 重启）",
      "查死亡通知与拉起机制是否生效，白名单是否覆盖",
      "评估连锁影响：共用 system UID 的服务是否被拖死",
    ],
  },
];

export const SOURCE_MAP: { area: string; path: string }[] = [
  { area: "AMS", path: "frameworks/base/services/core/java/com/android/server/am/" },
  { area: "PMS", path: "frameworks/base/services/core/java/com/android/server/pm/" },
  { area: "WMS", path: "frameworks/base/services/core/java/com/android/server/wm/" },
  { area: "Binder（Java）", path: "frameworks/base/core/java/android/os/Binder.java" },
  { area: "Binder（Native）", path: "frameworks/native/libs/binder/" },
  { area: "ServiceManager", path: "frameworks/native/cmds/servicemanager/" },
  { area: "SystemUI", path: "frameworks/base/packages/SystemUI/" },
  { area: "SensorService", path: "frameworks/native/services/sensorservice/" },
  { area: "SurfaceFlinger", path: "frameworks/native/services/surfaceflinger/" },
  { area: "Input 系统", path: "frameworks/native/services/inputflinger/" },
  { area: "init", path: "system/core/init/" },
  { area: "SELinux 策略", path: "system/sepolicy/" },
  { area: "HAL 接口定义", path: "hardware/interfaces/" },
  { area: "PackageInstaller", path: "packages/modules/PackageInstaller/" },
];

export const WEEKLY_CHECKLIST: string[] = [
  "本周学完至少 1 个第一批模块并打勾",
  "随机抽题自测 ≥ 10 道，答不上来的记下来",
  "完成 2–3 场模拟面试并记录评分与复盘",
  "复盘本周模拟暴露的弱点，调整下周学习顺序",
  "精简版记忆卡过一遍本周模块",
  "项目卡补充/更新至少 1 个项目的追问答法",
];

export interface ProjectCard {
  id: string;
  title: string;
  background: string;
  role: string;
  difficulty: string;
  solution: string;
  result: string;
  followUps: { q: string; a: string }[];
  relatedQuestions: string;
  pitch30s: string;
  sources: { title: string; slug: string }[];
}

// 项目卡提炼自用户笔记站 148 篇文章中的真实项目/故障复盘，细节以原文为准。
export const PROJECTS: ProjectCard[] = [
  {
    id: "permission-control",
    title: "Framework 权限控制项目（隐私协议拦截 + Runtime Permission 改造）",
    background: "儿童手表新国标要求家长端控制应用权限：应用启动前要过隐私协议，危险权限不能由系统默认授予、要经服务器授权。原生权限模型满足不了，需要在 Framework 层改造。",
    role: "独立负责：设计、搭建、实现、UI 全自己做，改了 PackageManager、Framework、SystemUI、NetCenter、Launcher 一部分、设置跳转等，前后两个多月（含联调测试）。",
    difficulty: "找准拦截位置；申请/撤销的中间层控制；撤销 system UID 应用权限时不能把整个 UID 1000 进程组杀掉；权限状态在 PMS、AMS、AppOps 多处一致性（filterPermissions、shouldDeny、checkPermission 插入顺序、FINE/COARSE 特殊关系）。",
    solution: "两套能力：① ActivityStarter 启动前判断隐私确认，未同意先弹 SystemUI 的 PrivacyConsentActivity，正文从 PrivacyManager 的 ContentProvider 动态取，同意后恢复原始 Intent；② package-level overlay 黑名单：DefaultPermissionGrantPolicy 从源头阻止自动授予，PMS 按 userId+packageName+permissionName 保存授权状态，AMS 补上 system UID 直接放行的旁路；中间层用广播与 NetCenter/服务器通信，60 秒超时+网络检测。",
    result: "项目落地并通过联调测试；三场真实面试都被深挖，是最能打的项目。完整实现与故障排查已沉淀为手册。",
    followUps: [
      { q: "中间层为什么用广播不用 AIDL/ContentProvider？", a: "设想过 AIDL/ContentProvider，最终用广播：简单、解耦、误差可接受；NetCenter 广播接收→处理→服务器授权→回调。" },
      { q: "网络不好拿不到授权怎么办？", a: "60 秒超时+网络状态检测，60 秒内不许重发；新国标合规优先，体验让步讲清理由。" },
      { q: "家长撤销已授权限会不会死锁？", a: "遇到过：微聊/NetCenter/Launcher 共用 system UID，撤销麦克风权限后死锁、系统 ANR；dumpsys 追调用链，改 PMS 授权+中间「假包」按包名/PID 针对性控制解决。" },
      { q: "三方应用要做适配吗？", a: "自有应用商店，权限预先录入服务器数据库匹配；禁止浏览器/文件管理安装，PackageInstaller 禁用 ADB 安装；自研工具读 Manifest 做权限 ID 映射。" },
      { q: "为什么权限方案必须做成 package overlay？", a: "原生按 UID 授权，system UID 共进程会互相影响；按包名覆盖层才能精确控制单个应用而不误伤同 UID 的系统应用。" },
    ],
    relatedQuestions: "三场主线题：2026-09-23 下午第 5/6/8/9/10/12/13 题、2026-09-16 上午第 5/6/7/8 题、劳动路2号第 6 题",
    pitch30s: "新国标儿童手表权限项目我独立负责：Framework 层做隐私协议启动拦截和 Runtime Permission 黑名单改造，中间层广播连服务器授权，解决过撤销权限导致 system UID 共进程死锁的问题。",
    sources: [
      { title: "Android Framework 权限控制项目——完整实现与故障排查手册", slug: "android-framework-权限控制项目完整实现与故障排查手册" },
      { title: "Android Framework 隐私协议拦截与 Runtime Permission 黑名单改造", slug: "android-framework-隐私协议拦截与-runtime-permission-黑名单改造" },
      { title: "Android Framework 权限控制项目——面试复习与问答版", slug: "android-framework-权限控制项目面试复习与问答版" },
    ],
  },
  {
    id: "sensor-asp",
    title: "ASP / Framework Sensor 接入",
    background: "手表类产品要接入运动、计步、站立、睡眠等传感器及厂商私有 Sensor 通道，数据要从驱动一路送到 App 显示。",
    role: "Framework 侧接入：理解并打通 Driver→HAL→SensorService→Framework Java→App 全链路，沉淀完整实现与故障排查手册。",
    difficulty: "Sensor 接入不是 API 问题而是系统工程：标准 Sensor 还是 Vendor Sensor 的选型、flags 含义、activate/batch/flush/poll 时序、timestamp 对齐、suspend 下是否工作、功耗。",
    solution: "按需求拆解（输出什么、单位、采样特征、实时性、suspend 要求）→ Driver 设计与首轮验证 → HAL Sensor List 与 flags → SensorService 启动枚举 → registerListener/数据返回/unregister 三条链路逐段验证。",
    result: "运动/睡眠等传感器数据正常上报 App；形成可复用的接入与排查手册（含面试标准答案版）。",
    followUps: [
      { q: "给你一个新传感器，驱动写好后你能做 HAL 接入+建服务给 App 用吗？", a: "能。举运动/睡眠例子：驱动调试后 Framework 回调、建方法给 App 调用；Framework 是把系统能力集合起来供应用调用。" },
      { q: "标准 Sensor 和 Vendor Sensor 怎么选？", a: "看类型是否在标准定义内、数据语义是否通用；私有通道走 vendor type，但要处理好 flags 与权限。" },
      { q: "传感器数据异常怎么分层定位？", a: "来源/回调/显示三处打日志分段定位，先查开关/时段/初始化再往下追 HAL/驱动。" },
      { q: "batch 和 flush 是干什么的？", a: "批处理让硬件 FIFO 攒数据批量上报省电，flush 强制把攒的数据立即上报；采样率与功耗要平衡。" },
      { q: "timestamp 为什么重要？", a: "事件时间戳要和系统时钟对齐，否则上层做步数/睡眠算法会出现时序错乱。" },
    ],
    relatedQuestions: "2026-09-23 下午第 17 题（新传感器接入全链路）、第 28 题（分层定位）",
    pitch30s: "我做过运动、计步、睡眠等 Sensor 的 Framework 接入，完整打通驱动到 App 的链路，能讲清 HAL flags、批处理和数据异常的分层定位。",
    sources: [
      { title: "Android ASP / Framework Sensor 接入——完整学习、实现与故障排查手册", slug: "android-asp-framework-sensor-接入完整学习实现与故障排查手册" },
      { title: "Android ASP / Framework Sensor 接入——面试复习与标准答案", slug: "android-asp-framework-sensor-接入面试复习与标准答案" },
    ],
  },
  {
    id: "service-guard",
    title: "系统服务守护、重启与保活",
    background: "NetCenter/Launcher 等关键服务共用 system UID，长跑要防崩溃、内存泄漏和连锁故障；关键服务挂了会影响所有用它的应用。",
    role: "负责服务可靠性方案：异常检测回调、主动请求 Framework 重新拉起、白名单保活、夜间（0–6 点）自动重启兜底。",
    difficulty: "App Service 与 Framework SystemService 守护机制完全不同；system_server 崩溃恢复链、Watchdog 介入时机、init 守护 native daemon、Binder DeathRecipient 依赖恢复，要分层讲清。",
    solution: "应用层：NetCenter 异常检测+回调停止主动拉起+白名单+夜间重启；系统层理解 init 守护（oneshot/onrestart/critical）、Zygote 拉起 system_server、Watchdog 超时杀 system_server 重启、DeathRecipient 触发重连。",
    result: "关键服务异常可自动恢复；大面积问题靠 FOTA 升级兜底。沉淀完整讲解版+面试背诵版。",
    followUps: [
      { q: "服务运行中崩溃了怎么重启？", a: "分层答：native daemon 靠 init 重启，system_server 靠 Zygote 拉起，应用服务靠 AMS/死亡通知重连；我们 NetCenter 做异常检测主动请求 Framework 拉起。" },
      { q: "Watchdog 什么情况触发系统重启？", a: "被监控的系统服务线程长时间不响应 Watchdog ping（如持锁死锁），超时后杀 system_server 触发重启。" },
      { q: "关键服务挂了怎么保护？", a: "白名单防杀+异常处理+夜间重启防长跑泄漏；共 UID 服务评估连锁影响，前期压测回归。" },
      { q: "system_server 崩溃后恢复链是什么？", a: "init 发现进程死亡→Zygote 重新 fork system_server→SystemServer 重新注册各服务→应用重连 Binder。" },
      { q: "为什么不能再做一个 init2 守护 init？", a: "init 是 PID 1，退出会 Kernel Panic；最后兜底是 Kernel/Hardware Watchdog。" },
    ],
    relatedQuestions: "2026-09-23 下午第 19/20/22/23 题（服务重启/保活/连锁影响/Watchdog）",
    pitch30s: "我负责过关键服务的保活与重启：异常检测主动拉起、白名单、夜间重启兜底，也能讲清 init/Zygote/Watchdog 各层的守护机制。",
    sources: [
      { title: "Android Framework 系统服务守护、重启与保活机制——完整讲解版", slug: "android-framework-系统服务守护重启与保活机制完整讲解版" },
      { title: "Android Framework 系统服务守护与重启——面试快速背诵版", slug: "android-framework-系统服务守护与重启面试快速背诵版" },
    ],
  },
  {
    id: "bct3236-selinux",
    title: "BCT3236 灯光节点 SELinux 权限修复",
    background: "D80 320 170 / Android 8.1，最终需求：所有应用都能直接读写 brightness、lighting brightness、effect 三个灯光节点。",
    role: "负责节点权限修复：从单域可用扩展到所有应用可用，含 SELinux 策略、节点标签、init 权限设置与多应用域验收。",
    difficulty: "问题有两层：节点标签路径错误导致拒绝日志；改标签后授权范围只覆盖 priv_app、没覆盖原有系统应用。还要处理 MLS（mlstrustedobject）与 DAC 普通权限、class 目录穿越与符号链接访问，且不能简单把标签改回 sysfs。",
    solution: "修正节点标签；在 product/public/attributes 公开目标集合、vendor/file.te 声明类型时加入集合；把授权从 priv_app 扩展到 appdomain（三行规则：文件读写、经过 LED class 目录、访问 class 符号链接），同时保留平台旧读取规则兼容原功能；init.target.rc 保留六条普通权限设置。",
    result: "所有应用域可读写三个灯光节点，构建后多应用域实机验收通过。",
    followUps: [
      { q: "SELinux 权限一般怎么加？", a: "编 debug 版看 avc denied 拒绝日志，确认 domain/type 后最小添加 allow，再 Enforcing 全量回归；别无差别放开。" },
      { q: "为什么不能直接把标签改回 sysfs？", a: "sysfs 标签太宽，会让所有 sysfs 节点都暴露；专用类型+集合授权才能只放开这三个节点。" },
      { q: "为什么改标签会影响其他应用？", a: "标签决定谁能访问：只给 priv_app 授权时系统应用域被挡在外面，要扩展到 appdomain 并保留旧规则。" },
      { q: "MLS 和 DAC 为什么还要？", a: "SELinux 通过后还要过普通文件权限（DAC）和 MLS 分类检查，mlstrustedobject 与 init 里的权限设置缺一不可。" },
      { q: "怎么验收这类修改？", a: "构建后检查产物策略，实机用多个不同域的应用分别读写验证，不能只测一个应用。" },
    ],
    relatedQuestions: "2026-09-23 下午第 33 题（SELinux 配置）、劳动路2号第 2 题（灯控驱动边界）、第 7 题（强制访问控制）",
    pitch30s: "Android 8.1 灯光节点要让所有应用可读写，我修了节点标签并把 SELinux 授权从 priv_app 扩展到 appdomain，同时保留旧规则兼容系统应用。",
    sources: [
      { title: "BCT3236 节点权限修复：从单域可用到所有应用可用", slug: "bct3236-节点权限修复从单域可用到所有应用可用" },
      { title: "BCT3236 灯光节点 APP 访问权限问题", slug: "bct3236-灯光节点-app-访问权限问题完整排查与修复复盘" },
    ],
  },
  {
    id: "systemui-welcome",
    title: "SystemUI 欢迎页开机启动失败",
    background: "AOSP 8.1 SystemUI 欢迎页（BootWizard/开机引导）：手动启动正常，开机自动进入欢迎页失败。",
    role: "负责根因定位与修复：从日志还原时间线，逐行修改 SystemUIService.java 与 TipUtils.java。",
    difficulty: "两个根因叠加：用固定延迟替代真实状态判断（用户未解锁时启动失败）；异常分支错误地写入「已完成」状态，导致之后永远不再启动。手动启动正常极具迷惑性。",
    solution: "引入 UserManager 判断解锁状态：已解锁直接执行，未解锁注册解锁广播接收器等待，注册后再查一次状态防竞态；核心方法 startWelcomeTipWhenUserUnlocked 带去重保护；异常分支不再误写完成状态。",
    result: "开机自动进入欢迎页恢复正常，沉淀逐行修改复盘文档。",
    followUps: [
      { q: "为什么手动启动正常、开机失败？", a: "开机时用户未解锁，CE 存储不可用且时序不同；手动启动时早已解锁，所以问题只在开机链路暴露。" },
      { q: "固定延迟为什么不可靠？", a: "延迟是猜时间不是等状态：机器快慢、解锁时机都变，要监听真实状态（解锁广播）而不是 sleep。" },
      { q: "注册广播后为什么再查一次状态？", a: "防竞态：注册前用户可能刚解锁、广播已发出，再查一次避免错过事件永远等下去。" },
      { q: "异常分支写「已完成」有什么危害？", a: "一次失败变永久失败，后续开机都跳过；状态写入必须和真实结果一致。" },
      { q: "怎么从日志还原时序问题？", a: "按时间线对齐 SystemUI 启动、解锁事件、欢迎页启动三条线，区分日志能证明和不能证明的。" },
    ],
    relatedQuestions: "2026-09-16 上午第 10 题（SystemUI 框架）、劳动路2号第 8/9 题（Direct Boot/CE-DE）",
    pitch30s: "SystemUI 欢迎页开机启动失败、手动却正常，我定位到固定延迟等状态和异常误写完成标记两个根因，改成监听用户解锁广播后启动。",
    sources: [
      { title: "Android 8.1 SystemUI 欢迎页启动失败：根因、逐行修改与完整复盘", slug: "android-81-systemui-欢迎页启动失败根因逐行修改与完整复盘" },
    ],
  },
  {
    id: "phonewindowmanager-key",
    title: "PhoneWindowManager 按键定制（F1→F12 迁移 + 电源键关闹钟）",
    background: "业务键从 F1 改为 F12：单击抬起后唤醒并定向广播；同时定制电源键在非 Launcher 页面逐级返回、不产生 SCREEN_OFF，导致闹钟响铃时按电源键关不掉。",
    role: "负责 PhoneWindowManager.java 修改与闹钟侧最小方案：F12 业务常量、抬起触发、截图组合键冲突判断；电源键问题复用已有广播在应用层解决。",
    difficulty: "mScreenshotChordF1KeyConsumed 不是简单的 F1 专属业务状态，简单全局替换 F1→F12 会破坏截图消费判断；应用层不能直接拦截 KEYCODE_POWER，ACTION_SCREEN_OFF 方案在定制逻辑下失效。",
    solution: "F12：只在 ACTION_UP 触发、排除 canceled 事件、动态判断 F12 是否真被截图组合键消费；电源键：不改 PhoneWindowManager，监听已有 sgtc.action.finish.activity 广播并复用关闭按钮逻辑（performClick），降低系统级回归风险、保留逐级返回。",
    result: "F12 单击唤醒+定向广播正常且不误触截图；电源键可关闭闹钟，修改范围最小化。",
    followUps: [
      { q: "为什么不能简单把 F1 全局替换成 F12？", a: "截图消费状态是按旧语义绑定的，全局替换会让业务触发和截图判断互相干扰，要拆开动态判断。" },
      { q: "为什么只在 ACTION_UP 触发？", a: "单击语义在抬起时确认，避免长按/组合键误触发，也和截图组合键的消费时机对齐。" },
      { q: "应用层为什么拦截不了电源键？", a: "KEYCODE_POWER 在 PhoneWindowManager 层处理，不下发给应用；要么改 Framework，要么复用已有广播。" },
      { q: "为什么不直接改 PhoneWindowManager 关闹钟？", a: "已有可复用广播，应用层最小修改即可；改系统层回归风险大，还可能破坏逐级返回定制。" },
      { q: "按键定制怎么验证不影响系统功能？", a: "截图组合键、唤醒、逐级返回、闹钟关闭逐项回归，日志确认触发链路。" },
    ],
    relatedQuestions: "2026-09-16 上午第 2 题（PhoneWindowManager 按键）、2026-09-23 下午第 21 题（Launcher/SystemUI 改动）",
    pitch30s: "我做过 PhoneWindowManager 按键定制：业务键 F1 迁 F12 时处理了截图组合键冲突；电源键关闹钟复用已有广播最小修改解决。",
    sources: [
      { title: "Android PhoneWindowManager：F1 单击唤醒并定向广播迁移到 F12", slug: "android-phonewindowmanagerf1-单击唤醒并定向广播迁移到-f12-的完整问题总结" },
      { title: "定制 PhoneWindowManager 下电源键未关闭闹钟", slug: "定制-phonewindowmanager-下电源键未关闭闹钟" },
    ],
  },
  {
    id: "ams-process-cleanup",
    title: "AMS 进程清理定制（权限撤销的进程处理规则）",
    background: "撤销运行时权限时原生逻辑会 killUid 杀进程；目标应用与 NetCenter/Launcher 共用 system UID（1000），一杀全崩，甚至触发 AMS TerribleFailure 导致系统相关应用崩溃重启。",
    role: "负责进程处理规则设计与验证：对比三种方案，定最终规则；以 Android 8.1 AMS 为主线沉淀修改与排障手册（进程优先级、OOM_ADJ 与回收）。",
    difficulty: "方案 A 直接真实 revoke+原生 killUid 会误杀同 UID 进程组；方案 B AppOps MODE_IGNORED 只是假装没权限；方案 C 先 forceStopPackage 再 revoke 又引发 Launcher 卡死。要在「权限真撤销」和「不误伤系统进程」之间找平衡。",
    solution: "最终进程处理规则：按包名/PID 针对性控制，撤销 system UID 应用的虚拟权限时避免杀整个 UID 1000 进程组；对 UID 1000 应用跳过原生 revokeRuntimePermission、改走自定义权限策略；长期建议业务应用不要共用 android.uid.system。",
    result: "撤销权限不再连带杀 NetCenter/Launcher，死锁/ANR 问题解决；排查中学会排除 thermal、non-protected broadcast 等误导日志。",
    followUps: [
      { q: "撤销权限为什么会杀进程？", a: "权限在进程启动时加载，撤销后必须杀进程才能让新权限生效，原生 killUid 按 UID 杀。" },
      { q: "共用 system UID 有什么风险？", a: "同 UID 进程组同生共死：一个被杀全组陪葬，权限、数据、崩溃都互相影响。" },
      { q: "三种撤销方案怎么选？", a: "真实 revoke 误伤、AppOps 假撤销不彻底、forceStop 引发卡死；最终按包名/PID 精确控制。" },
      { q: "怎么确认崩溃是权限撤销引起的？", a: "对齐进程结束时间点，追 PMS 撤销调用链，发现目标与 NetCenter 同 UID；排除 thermal 等误导日志。" },
      { q: "AMS 进程回收看什么？", a: "oom_adj 重要性排序：前台/可见/服务/缓存，LMK 按 adj 从低到高杀，bindService 会抬高进程重要性。" },
    ],
    relatedQuestions: "2026-09-23 下午第 10/13/22 题（撤销/死锁/连锁影响）、2026-09-16 上午第 8 题（故障案例）",
    pitch30s: "撤销权限时原生 killUid 会误杀共用 system UID 的 NetCenter 和 Launcher，我对比三种方案后定了按包名/PID 精确控制的进程处理规则。",
    sources: [
      { title: "SETPERM 撤销权限导致 Netcenter 进程被杀", slug: "权限相关" },
      { title: "Android 8.1 AMS 系统学习、修改与排障手册", slug: "android-81-amsactivitymanagerservice系统学习修改与排障手册" },
    ],
  },
  {
    id: "netty-tcp",
    title: "Netty TCP 长连接（NetCenter 通讯）",
    background: "手表/IoT 设备与服务器保持 TCP 长连接：收发自定义协议、心跳保活、断线重连、粘包拆包，支撑权限授权、日志上传等业务。",
    role: "负责 NetCenter 通讯层：自研 TCP 长连接+心跳保活，HTTP 请求拉 JSON；自适应心跳间隔平衡功耗。",
    difficulty: "TCP 是字节流不是消息协议（粘包拆包）；网络断开但程序认为在线（半开连接）；断线疯狂重连；IO 线程被业务阻塞；Android 网络频繁变化与 Activity 生命周期导致频繁断开。",
    solution: "用 Netty 的 EventLoop/Channel/Pipeline 模型解耦 IO 与业务：编解码器处理粘包拆包，心跳+读超时检测半开连接，退避重连防风暴，业务逻辑切到业务线程池；睡眠时心跳拉长到 5–10 分钟控功耗。",
    result: "长连接稳定支撑权限授权回调与 ASRLog 分包压缩上传；沉淀原理+问题+排查总结。",
    followUps: [
      { q: "请求服务器用原生网络库还是自研？有心跳吗？功耗？", a: "自研 NetCenter：TCP 长连接+心跳保活，HTTP 拉 JSON；自适应心跳，睡眠 5–10 分钟，功耗可控。" },
      { q: "粘包拆包怎么处理？", a: "TCP 字节流无消息边界，用长度字段/分隔符编解码器在 Pipeline 里切分完整消息。" },
      { q: "怎么发现连接已经死了？", a: "心跳+读超时：超时无数据判定半开连接，主动断开重连，而不是等写失败。" },
      { q: "断线重连怎么防风暴？", a: "指数退避+随机抖动，网络状态检测后再重连，避免所有设备同时冲击服务器。" },
      { q: "IO 线程为什么不能处理业务？", a: "EventLoop 一个线程管多连接，业务阻塞会拖死所有连接的读写，耗时逻辑切业务线程池。" },
    ],
    relatedQuestions: "2026-09-23 下午第 9/11 题（网络超时/长连接心跳功耗）",
    pitch30s: "我做过 NetCenter 长连接：Netty 管 TCP 通讯，处理粘包拆包、半开连接检测、退避重连，自适应心跳平衡功耗。",
    sources: [
      { title: "Android 使用 Netty 进行 TCP 通讯：原理、问题、原因、解决方案与排查总结", slug: "android-使用-netty-进行-tcp-通讯原理问题原因解决方案与排查总结" },
    ],
  },
  {
    id: "directboot-alarm",
    title: "Direct Boot 开机闹钟不触发",
    background: "设备重启后用户尚未解锁，预设闹钟无法触发；解锁后恢复正常。DeskClock 在 Direct Boot 阶段访问 CE 的 SharedPreferences 还会崩溃。",
    role: "负责闹钟恢复链路修复：CE/DE 数据划分、开机恢复时序、协议服务与闹钟恢复解耦。",
    difficulty: "八个根因叠加：Application 在 Receiver 前访问不安全数据、ClockProvider 读到空的 DE 数据库、固定延迟 5 秒恢复、BOOT_COMPLETED 被忽略、协议服务立即启动破坏开机错峰、并发改数据库、重复恢复、SharedPreferences CE/DE 分裂。",
    solution: "本地闹钟只依赖 DE 并立即恢复；协议和网络业务延迟到用户解锁后串行处理；DeskClock 用 Device Protected Storage Context+默认值兜底，未解锁不访问 CE；去掉固定延迟改状态驱动。",
    result: "重启未解锁闹钟可正常触发，Direct Boot 阶段不再崩溃；沉淀通用排查方法与验证步骤（编译/安装/数据库检查/日志）。",
    followUps: [
      { q: "锁屏未解锁访问 CE 存储导致闹钟异常是怎么回事？", a: "SP 默认存 CE，未解锁密钥不可用访问报错；方案把闹钟数据迁到 DE，解锁后再处理 CE 数据。" },
      { q: "CE 和 DE 区别是什么？", a: "都加密，区别是密钥可用时机：DE 开机可用，CE 要等用户解锁。说 DE 非加密不准确。" },
      { q: "为什么不能只靠固定 5 秒延迟恢复？", a: "延迟猜不准解锁时机和系统负载，要按 Direct Boot 状态分阶段：DE 立即恢复、CE 解锁后恢复。" },
      { q: "闹钟为什么重启后必须重新注册？", a: "AlarmManager 注册在系统服务内存里，重启丢失，开机要从数据库读出重新注册。" },
      { q: "协议控制和闹钟恢复怎么避免互相干扰？", a: "解耦时序：闹钟先行、协议解锁后串行，避免并发改同一数据库。" },
    ],
    relatedQuestions: "劳动路2号第 8/9 题（CE/DE）、第 17 题（FOTA 后闹钟数据丢失，独立解决案例）",
    pitch30s: "重启未解锁闹钟不触发，我把闹钟数据迁到 DE 立即恢复、协议业务延迟到解锁后串行，解决 Direct Boot 阶段的时序与存储问题。",
    sources: [
      { title: "Android DirectBoot 开机闹钟不触发问题完整总结", slug: "设备重启后在用户尚未解锁设备的情况下已经设置的闹钟无法正常触发用户解锁后闹钟功能可能恢复正常" },
      { title: "DeskClock Direct Boot 阶段访问 SharedPreferences 崩溃修复总结", slug: "设备未解锁状态-sharedpreferences-崩溃" },
    ],
  },
  {
    id: "step-data",
    title: "计步数据异常（8.1 正常、13 异常）",
    background: "同一个 APK 在 Android 8.1 正常、Android 13 计步异常：先是列表页为 0、详情页 105 数据不一致，后来计步彻底不增长。",
    role: "负责根因定位与修复：统一数据源、统一当天数据口径、迁移计步开关状态、兼容两个 Provider 数据通道。",
    difficulty: "工程里存在多套计步实现（主应用 Manager 与 sport-step-core Manager 同名不同类），页面数据分叉；开关初始化逻辑错误把 sjtc_step_period 误写为 0，关闭了底层计步——表面是显示问题，根源在业务逻辑写坏了底层开关。",
    solution: "统一唯一 TodaySportDataManager 作为数据源；统一当天值显示口径与不变量（当天值一致）；正确迁移计步开关状态；同时兼容和监听两个 Provider 通道。",
    result: "列表与详情数据一致，计步恢复增长；沉淀两次 Bug 的根因树复盘。",
    followUps: [
      { q: "睡眠/计步异常怎么区分哪层问题？", a: "来源/回调/显示三处打日志分段定位；这次是时段逻辑回调把计步开关写 0，业务层问题不是传感器问题。" },
      { q: "同名类为什么会坑人？", a: "多模块各有一套 Manager，同名不等于同一个类，改了一处另一处还在用旧逻辑，数据就分叉。" },
      { q: "为什么详情页还能显示 105？", a: "详情页读的是另一套数据源/缓存，列表页读主数据源，两边口径不一致。" },
      { q: "跨版本（8.1→13）同 APK 出问题先查什么？", a: "先查行为变更：权限、后台限制、Provider 访问、开关默认值迁移，再查业务逻辑。" },
      { q: "怎么防数据分叉复发？", a: "单一数据源+明确不变量+模块边界，显示层只读统一 Manager。" },
    ],
    relatedQuestions: "2026-09-23 下午第 28 题（分层定位，计步真实案例）",
    pitch30s: "计步在 13 上异常，我定位到多套数据源分叉和开关被误写 0 两个根因，统一数据源和口径后恢复。",
    sources: [
      { title: "计步数据异常问题", slug: "android81和android13同一个apk遇到不同的问题" },
    ],
  },
  {
    id: "appcontrol-bypass",
    title: "AppControl 协议状态被绕过",
    background: "AppControl 协议页：正常生命周期逻辑没问题，但杀后台重新启动后协议状态被绕过，用户未同意也能进入。",
    role: "负责排查与修复：复现路径、定位 SharedPreferences 默认值问题、改 Fail-Closed。",
    difficulty: "进程存活期间内存状态维持禁用，表现正常；杀进程后 Launcher 重读持久化状态，键不存在时默认值 true 被解释为「已同意」。键缺失有多种原因（clear、只更新内存、首次安装、升级迁移、写入未执行），逐一排查。",
    solution: "默认值 true 改 false：键缺失按「未同意」处理，符合协议状态必须明确授权才能放行的 Fail-Closed 原则；原逻辑是 Fail-Open（失败时放行）。",
    result: "杀进程重启后协议状态正确拦截，不再被绕过；影响范围含页面访问控制与睡眠监测功能。",
    followUps: [
      { q: "Fail-Open 和 Fail-Closed 怎么选？", a: "安全/协议类状态必须 Fail-Closed：状态不明按未授权处理；可用性优先的场景才考虑 Fail-Open。" },
      { q: "为什么正常退出没暴露、杀进程才暴露？", a: "进程内临时状态掩盖了持久化缺失，杀进程清空内存后只剩持久化状态，默认值就决定行为。" },
      { q: "SharedPreferences 默认值有什么坑？", a: "默认值是「键不存在时的语义」，安全相关布尔值默认 true 等于默认放行。" },
      { q: "怎么复现这类偶现问题？", a: "构造键缺失前置条件（清数据/杀进程）再启动，固定复现路径后定位。" },
      { q: "协议状态还应该怎么加固？", a: "写入后校验、状态与账号/版本绑定、关键入口二次检查。" },
    ],
    relatedQuestions: "2026-09-23 下午第 12 题（合规/三方适配）、权限项目深挖追问",
    pitch30s: "AppControl 协议杀进程后被绕过，根因是 SharedPreferences 默认值 true 导致 Fail-Open，改成默认 false 的 Fail-Closed 修复。",
    sources: [
      { title: "AppControl 协议状态被绕过问题排查与修复记录", slug: "正常生命周期逻辑没问题异常退出杀后台出现问题fail-open失败时放行设计理念" },
    ],
  },
  {
    id: "theme-looper-crash",
    title: "主题插件 Looper 崩溃",
    background: "Launcher 动态加载主题 APK/插件 APK，插件含自定义 View、RecyclerView 类布局、Choreographer、动画、SnapHelper、拖拽逻辑，出现后台线程初始化 View 崩溃（The current thread must have a looper）。",
    role: "负责插件侧修复：定位最早异常与第一条业务代码，设计 Handler+FutureTask 线程切换方案，不依赖 Launcher 改动。",
    difficulty: "不能只改拖拽逻辑、不能 Looper.prepare() 硬凑、不能只 try/catch、只保护单个 init 方法不够稳——UI 组件初始化必须整体切到主线程且要拿到结果。",
    solution: "Handler+FutureTask 把插件 UI 初始化投递到主线程执行并同步等待结果；StyleView/StyleView2 职责拆分，APK 侧自包含解决。",
    result: "主题插件加载不再崩溃，其他主题不受影响；沉淀排查步骤（找最早异常→第一条业务代码→确认线程→确认是否操作 UI）。",
    followUps: [
      { q: "为什么后台线程初始化 View 会崩？", a: "View 体系要求在有 Looper 的线程（主线程）创建，Choreographer/Handler 依赖 Looper，子线程没有就抛异常。" },
      { q: "为什么不能 Looper.prepare() 解决？", a: "prepare 只是让它不崩，UI 实际跑在子线程，后续绘制/事件全错位，治标不治本。" },
      { q: "Handler+FutureTask 为什么合适？", a: "投递主线程执行保证 UI 线程正确，FutureTask 同步拿结果保持原调用语义。" },
      { q: "为什么只 try/catch 不行？", a: "吞掉异常后 UI 状态不一致，后面连环出问题；要修线程模型不是藏错误。" },
      { q: "插件化加载要注意什么？", a: "类加载、资源、线程、生命周期边界都要和宿主约定，插件自包含修复优先。" },
    ],
    relatedQuestions: "2026-09-23 下午第 21 题（Launcher 定制）、Handler/Looper 基础题",
    pitch30s: "主题插件在后台线程初始化 View 崩溃，我用 Handler+FutureTask 把 UI 初始化切回主线程，插件侧自包含修复。",
    sources: [
      { title: "主题插件 Looper 崩溃问题", slug: "theme-phone-national-day-主题插件-looper-崩溃问题完整总结" },
    ],
  },
  {
    id: "rotary-encoder",
    title: "旋钮编码器无响应",
    background: "ASR dovelitec_evb 设备旋钮编码器硬件有输出，getevent 能看到事件，但系统所有页面和列表对旋转操作没有任何响应、列表不跟随滚动。",
    role: "负责全链路排查与修复：确认硬件/驱动输出、设备能力、产品配置，修改 IDC 文件与安装路径，重新编译烧录验证。",
    difficulty: "硬件和驱动都正常，断点在 Input 配置层：IDC 文件名必须叫 soc_rotary.idc、device.type 必须是 rotaryEncoder，还要补 device.res 和 device.scalingFactor，缺一不可。",
    solution: "按链路逐段确认（硬件→驱动→getevent→InputReader 设备识别→事件分发），补齐 IDC 配置并修正产品安装路径，重新编译烧录验证列表滚动恢复。",
    result: "旋转操作恢复响应；沉淀后续类似输入问题的排查思路。",
    followUps: [
      { q: "输入无响应怎么分层定位？", a: "先 getevent 看驱动上报，再看 InputReader 是否识别设备类型，最后看分发与焦点窗口。" },
      { q: "IDC 文件是干什么的？", a: "Input Device Configuration，告诉系统设备类型与参数；文件名要和设备名匹配，type 决定事件如何解释。" },
      { q: "为什么 getevent 有事件但页面没反应？", a: "驱动上报的是原始事件，Input 层没正确识别设备类型，事件没被转成页面能懂的滚动/按键。" },
      { q: "device.res/scalingFactor 影响什么？", a: "分辨率与缩放决定旋转一格滚动多少，缺失或错误会导致无响应或滚动异常。" },
      { q: "驱动谁调、你负责哪部分？", a: "驱动有 BSP 团队，我负责 Framework/Input 配置层定位与修复，边界诚实。" },
    ],
    relatedQuestions: "劳动路2号第 2 题（职责边界/驱动涉及多少）、2026-09-23 下午第 7 题（Native/驱动边界）",
    pitch30s: "旋钮编码器硬件有输出但页面无响应，我沿输入链路定位到 IDC 配置缺失，补齐设备类型与参数后恢复。",
    sources: [
      { title: "AOSP 旋编码器无响应问题", slug: "aosp-旋编码器无响应问题" },
    ],
  },
  {
    id: "memory-leak",
    title: "内存泄漏检测与处理（复习沉淀）",
    background: "日常开发常遇内存泄漏问题，面试被追问工具链；站内以性能优化总结、dumpsys 总结、Context 泄漏案例等文章沉淀检测方法（非单次故障复盘，讲的时候按方法论+场景讲，别编造具体故障）。",
    role: "负责泄漏排查方法沉淀：dumpsys meminfo、hprof/MAT、LeakCanary、GC Roots 引用链分析。",
    difficulty: "泄漏不是对象大，而是引用链错误；修泄漏要看引用链不是只改泄漏类。常见场景：Handler 延迟消息、Dialog、WebView、Bitmap、Context 被静态持有。",
    solution: "先 dumpsys meminfo 看进程内存是否只涨不降；抓 hprof 用 MAT/LeakCanary 看 GC Roots 引用链；定位该释放没释放的引用（静态持有、未注销监听、Handler 消息），修复后复测。",
    result: "形成可复述的检测流程与场景清单，面试能答清工具链（补上之前只答 dumpsys 的短板）。",
    followUps: [
      { q: "日常遇到内存泄漏吗？怎么查？", a: "先分清泄漏与资源未释放/ANR 不是一回事；dumpsys meminfo 看趋势，hprof+MAT 看引用链，LeakCanary 自动检测。" },
      { q: "除了查日志还有什么方法？", a: "LeakCanary 原理（弱引用+ReferenceQueue 检测 Activity 泄漏）、MAT 分析 hprof、GC Roots 追引用链。" },
      { q: "Handler 为什么泄漏？", a: "非静态内部类持外部引用，延迟消息未处理完 Activity 无法回收；静态类+弱引用或及时移除消息。" },
      { q: "Context 泄漏经典案例？", a: "静态变量持有 Activity Context，Activity 销毁后无法回收；用 ApplicationContext 或及时释放。" },
      { q: "泄漏和 OOM 什么关系？", a: "泄漏积累导致可用内存减少，最终 OOM 或被 LMK 杀；Bitmap 等大对象要及时回收/复用。" },
    ],
    relatedQuestions: "劳动路2号第 12/13 题（内存泄漏排查，当时概念混淆的失分点）",
    pitch30s: "内存泄漏我按引用链排查：meminfo 看趋势、hprof 用 MAT 追 GC Roots、LeakCanary 自动检测，常见场景 Handler/Dialog/WebView/Context 都有对策。",
    sources: [
      { title: "Android 开发基础、架构模式、性能优化与代码管理知识点完整总结（内存泄漏专题）", slug: "android-开发基础架构模式性能优化与代码管理知识点完整总结" },
      { title: "dumpsys（怎么看内存泄漏）", slug: "dumpsys" },
    ],
  },
];

export const MOCK_PLAN = {
  form: "Muse 当面试官，你回答，全程中文，每场 30–45 分钟，每周 2–3 场",
  source: "题源：77 道真题 + 你的项目笔记 + 大纲知识点，不出没见过的偏题",
  flow: "提问 → 像真面试官一样追问 → 当场评分（内容 / 结构 / 边界诚实度）→ 复盘清单，答错的进背诵版反复练",
  linkage: "学完一个模块就模拟那个模块；模拟暴露的弱点回流调整学习顺序",
  sessions: [
    { type: "基础场", desc: "AMS / Binder / 启动链等 Framework 基础，专治全称职责答不准" },
    { type: "项目深挖场", desc: "专挖你的真实项目，像 2026-09-23 下午那场一样追问到底" },
    { type: "排查场", desc: "死锁 / ANR / 内存泄漏现场题，讲排查思路与工具链" },
    { type: "综合场", desc: "完整模拟：自我介绍、项目、技术、反问、薪资全流程" },
  ],
};
