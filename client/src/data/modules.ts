// 28 个模块大纲（三批优先级）+ 精简版记忆卡。内容依据构建规格 webpage-spec.md，
// 记忆卡由全面版大纲提炼。
export interface MemoryCard {
  concept: string; // 核心概念一句话
  steps: string[]; // 关键流程三到五步
  qa: { q: string; a: string }[]; // 常考题 + 答案要点
}

export interface StudyModule {
  id: number;
  batch: 1 | 2 | 3;
  title: string;
  stars: 0 | 1 | 2 | 3;
  topics: string[];
  card: MemoryCard;
}

export const BATCHES = [
  { batch: 1 as const, name: "第一批 · 最高优先级", hint: "先学这些，三场面试的主战场" },
  { batch: 2 as const, name: "第二批 · 重要", hint: "紧接着学，补齐深度" },
  { batch: 3 as const, name: "第三批 · 覆盖保留", hint: "有余力再扫，不留盲区" },
];

export const MODULES: StudyModule[] = [
  {
    id: 1, batch: 1, title: "项目深挖与表达", stars: 3,
    topics: [
      "项目经验库：148 篇笔记提取，每个重点项目一张项目卡",
      "自我介绍：90 秒版、3 分钟版，避免流水账",
      "架构选型对比：广播 vs AIDL vs ContentProvider、中间层设计理由",
      "异常设计：网络超时、重试、降级、合规背景怎么讲",
      "Ownership 证明：独立解决的故障案例、STAR 模板",
      "追问防御：职责边界诚实表述（工具现成的吗、驱动谁调、独立解决的吗）",
      "项目演示准备：实机演示顺序、界面讲解",
      "每个项目卡配 5 个预判追问 + 答法，标注能回答哪些真题",
    ],
    card: {
      concept: "面试官挖项目，挖的是「是不是你做的、为什么这么做、出事怎么办」三件事。",
      steps: ["背景一句话：什么产品、什么约束（合规/平台/周期）", "你的职责：明确到模块和代码层级", "难点与方案：选型对比讲清为什么不用另一种", "异常与兜底：超时、撤销、死锁怎么处理", "结果：上线情况、独立解决的故障案例收尾"],
      qa: [
        { q: "中间层为什么用广播不用 AIDL？", a: "简单、解耦、误差可接受；AIDL 强类型但耦合与版本维护成本高，ContentProvider 适合数据共享不适合指令下发。" },
        { q: "网络不好拿不到授权怎么办？", a: "60 秒超时 + 网络状态检测 + 超时内禁止重发；合规要求优先，体验让步要讲清理由。" },
      ],
    },
  },
  {
    id: 2, batch: 1, title: "Framework 基础", stars: 3,
    topics: [
      "AMS、PMS、WMS 全称、职责、核心数据结构",
      "四大组件与 AMS 的关系：谁管什么、Intent 解析与 PMS",
      "应用启动流程完整时序：Launcher→AMS→Zygote fork→ActivityThread→Application",
      "AMS-PMS 交互时机：启动时查权限/组件/安装路径、attach 校验",
      "Activity 启动模式、Intent Flag、生命周期回调时机",
      "进程状态、OOM adj、进程回收与恢复",
    ],
    card: {
      concept: "AMS 管组件与进程，PMS 管包与权限，WMS 管窗口——先把全称和职责说准。",
      steps: ["Launcher 发 Intent → AMS 解析目标组件（查 PMS）", "AMS 判断进程是否存在，不存在则通知 Zygote fork", "新进程 ActivityThread attach 回 AMS", "AMS 调度生命周期，Application onCreate 后启动 Activity"],
      qa: [
        { q: "AMS/PMS/WMS 全称？", a: "ActivityManagerService / PackageManagerService / WindowManagerService。AMS 不是 App Manager Service——这是真实失分点。" },
        { q: "AMS 什么时候查 PMS？", a: "启动组件时查组件信息、权限、安装路径；进程 attach 时校验；权限撤销/授予时同步状态。" },
      ],
    },
  },
  {
    id: 3, batch: 1, title: "Binder 全套", stars: 2,
    topics: [
      "原理：Binder 驱动、mmap、一次拷贝、ServiceManager 启动与服务注册",
      "同步调用、oneway 异步、Binder 线程池",
      "系统服务注册 vs 应用 Binder 服务发现：普通应用怎么找到对端",
      "手写 Binder 服务：AIDL 生成代码、不用 AIDL 写 onTransact、注册到 ServiceManager、客户端调用全流程",
      "死亡通知、优先级继承、Binder 线程耗尽导致 ANR 的定位",
    ],
    card: {
      concept: "Binder 是带身份校验的一次拷贝 IPC：驱动做地址映射，ServiceManager 做服务名录。",
      steps: ["服务端把 Binder 对象注册到 ServiceManager（handle 0）", "客户端按名字查到代理 BpBinder", "transact 经驱动拷贝 Parcel 到服务端进程", "服务端线程池取线程执行 onTransact，同步调用等回复、oneway 不等"],
      qa: [
        { q: "普通应用的 Binder 服务怎么被找到？", a: "不走 ServiceManager：通过 bindService 由 AMS 传递 IBinder，或经 ContentProvider / Intent 传递。系统服务才注册名字。" },
        { q: "Binder 线程耗尽怎么定位？", a: "dumpsys 看 Binder 线程状态与调用链，查谁占着线程不放、是否同步调用嵌套等待。" },
      ],
    },
  },
  {
    id: 4, batch: 1, title: "排查实战", stars: 3,
    topics: [
      "排查方法论：复现、抓日志、定位、验证",
      "死锁：四个条件、Binder 死锁、权限撤销死锁案例、dumpsys 追调用链",
      "ANR：四种类型与超时、system_server ANR vs App ANR 的区别、traces 分析",
      "Watchdog：监控哪些服务、什么情况触发系统重启、排查方法",
      "内存泄漏：常见场景、LeakCanary 原理、MAT 与 hprof、GC Roots、和 ANR 的区别",
      "dumpsys 常用命令与输出解读、logcat、bugreport",
      "系统服务死掉 vs App 死掉：影响面、重启机制、日志位置",
    ],
    card: {
      concept: "排查先分层、再抓证据：死锁看调用链，泄漏看引用链，ANR 看 traces 主线程在哪等。",
      steps: ["复现并固定版本/场景", "抓日志：logcat + dumpsys + traces/bugreport", "定位：调用链/引用链追到源头", "修复后回归验证，防复发（白名单/兜底）"],
      qa: [
        { q: "system_server ANR 和 App ANR 区别？", a: "影响面：前者全系统卡死、Watchdog 可能重启整机；后者只弹当前应用。看 traces 位置和触发超时也不同。" },
        { q: "Watchdog 什么情况触发重启？", a: "被监控的系统服务线程长时间不响应 Watchdog 的 ping（如持锁死锁），超时后杀 system_server 触发重启。" },
        { q: "内存泄漏和 ANR 是一回事吗？", a: "不是。泄漏是对象该回收没回收（引用链问题）；ANR 是主线程超时无响应。泄漏可间接导致卡顿，但排查工具链完全不同——真实失分点。" },
      ],
    },
  },
  {
    id: 5, batch: 1, title: "权限与安全", stars: 3,
    topics: [
      "运行时权限机制、危险权限、Manifest 声明与筛选",
      "PackageInstaller 拦截、权限申请/撤销流程改造",
      "SELinux：强制访问控制原理、domain 与 type、拒绝日志分析、最小权限添加、neverallow、Enforcing 回归",
      "SELinux 配置实操：privapp-permissions、节点读写权限、debug 版看日志加权限",
      "应用沙箱、system UID 共进程风险、按 PID 针对性控制",
    ],
    card: {
      concept: "运行时权限管「应用能不能用」，SELinux 强制访问控制管「进程能不能碰」——两层别混。",
      steps: ["Manifest 声明 → PMS 筛危险权限", "申请时弹窗/拦截 → 授权结果落 PMS", "撤销时杀进程使权限失效", "SELinux：avc denied 日志 → 定 domain/type → 最小 allow → Enforcing 回归"],
      qa: [
        { q: "对某个进程做强制访问控制怎么做？", a: "SELinux：给进程定 domain、给资源定 type、写 allow 规则。答成运行时权限是真实失分点。" },
        { q: "SELinux 权限一般怎么加？", a: "编 debug 版看开机 avc denied，按报错在 sepolicy / privapp-permissions 里最小添加，再 Enforcing 全量回归。" },
      ],
    },
  },
  {
    id: 6, batch: 1, title: "系统服务设计与可靠性", stars: 2,
    topics: [
      "新增系统服务全流程：需求分析、层级选择、AIDL 定义、ServiceManager 注册、SELinux 策略",
      "新增传感器接入：驱动→HAL→Native/Framework 服务→App 全链路",
      "服务崩溃自动重启机制、保活与白名单、夜间重启兜底",
      "连锁故障：共用 system UID 的服务互相拖死、影响面评估",
      "复杂服务设计方法：AMS/WMS 级管理服务怎么设计",
    ],
    card: {
      concept: "加服务先选层级再写代码；可靠性靠死亡通知 + 拉起机制 + 影响面隔离，不靠祈祷。",
      steps: ["定需求与调用方，选层级（HAL/Native/Framework）", "AIDL 定义接口，注册 ServiceManager", "补 SELinux 策略与权限校验", "死亡通知 + 自动拉起 + 白名单保活", "评估连锁影响：共 UID 的服务一起测"],
      qa: [
        { q: "服务崩溃了怎么自动重启？", a: "init 拉起 native 服务、SystemServer 重启 Java 服务、linkToDeath 死亡通知触发重连；应用层靠 AMS 重启进程。要讲清机制本身，别只讲白名单。" },
        { q: "新增一个传感器要改哪几层？", a: "驱动 → HAL 实现 → SensorService 注册 → Framework API → App 调用，逐层讲清数据怎么上报。" },
      ],
    },
  },
  {
    id: 7, batch: 1, title: "开机启动链", stars: 1,
    topics: [
      "BootROM→Bootloader→Kernel→init→Zygote→system_server→Launcher，每段职责",
      "init.rc、属性服务、Zygote fork 与预加载",
      "SystemServer 服务注册顺序、Watchdog 注册",
      "开机启动优化",
    ],
    card: {
      concept: "开机是一条接力链：固件点火、内核起 init、Zygote 孵化、system_server 拉起全部系统服务。",
      steps: ["BootROM 校验并加载 Bootloader", "Bootloader 初始化硬件、加载 Kernel", "Kernel 挂载分区、启动 init（PID 1）", "init 解析 init.rc、起属性服务与 Zygote", "Zygote 预加载并 fork system_server", "SystemServer 注册各服务，最后拉起 Launcher"],
      qa: [
        { q: "从上电到应用起来整个流程？", a: "按上面六步讲，每步说清职责；别漏 BootROM/Bootloader/Kernel/system_server——真实失分点是只答 init→Zygote→Launcher。" },
      ],
    },
  },
  {
    id: 8, batch: 1, title: "存储与升级", stars: 1,
    topics: [
      "Direct Boot、FBE 文件级加密、CE/DE 区别与密钥可用时机",
      "锁屏未解锁访问 CE 的故障案例与迁移方案",
      "FOTA：整包/差分包制作、差分工具原理与边界、升级后数据迁移的坑",
      "分区与 A/B 升级基础",
    ],
    card: {
      concept: "CE/DE 的核心区别是密钥可用时机：DE 开机即可用，CE 要等用户解锁——不是「加密 vs 不加密」。",
      steps: ["开机后 DE 存储可用（Direct Boot）", "用户解锁后 CE 密钥才可用", "闹钟等开机要跑的功能数据放 DE", "FOTA：差分包小但间隔久/改动大时改整包"],
      qa: [
        { q: "CE 和 DE 区别？", a: "都加密；DE 密钥开机可用，CE 密钥绑定用户凭据、解锁后才可用。说 DE 是「非加密存储」不准确——真实失分点。" },
        { q: "差分工具是你理解的吗？", a: "诚实划界：工具是平台方现成的，自己负责整包/差分包制作与升级后数据迁移验证。" },
      ],
    },
  },
  {
    id: 9, batch: 1, title: "平台与 Bring-up", stars: 3,
    topics: [
      "从零搭平台：源码获取、编译系统、device 配置、驱动集成、调试顺序",
      "多平台差异：ASR、展锐、RK、MTK、全志；Android 版本差异（8.1/13/16）",
      "驱动/Native 边界：什么自己调、什么找供应商、怎么协作",
      "编译与版本输出：整包编译、应用裁剪、客户定制交付流程",
    ],
    card: {
      concept: "Bring-up 先定义边界：驱动是否齐全、谁负责调、调试顺序是什么，再谈能不能一个人搞定。",
      steps: ["确认源码与驱动完整度、平台支持情况", "device 配置与编译系统打通，先出可开机版本", "按启动链逐段调试：Bootloader→Kernel→init→Framework", "功能集成与裁剪，版本输出交付"],
      qa: [
        { q: "给你源码从零搭 RK3588 平台，一个人能搞定吗？", a: "先定义「从零」边界：驱动齐全且有原厂支持时 Framework 侧可承接；驱动调试需供应商协作。别犹豫，先拆解再表态。" },
      ],
    },
  },
  {
    id: 10, batch: 1, title: "分层定位与线上问题", stars: 2,
    topics: [
      "数据异常分层定位：业务/Framework/HAL/驱动分段打日志",
      "线上日志体系：日志上传、远程抓取、按 IMEI 定位设备、复现时间对齐",
      "与供应商/原厂协作：日志打包、问题单流转",
    ],
    card: {
      concept: "数据异常先分段打点：来源、回调、显示三处日志一对，哪层丢数据一目了然。",
      steps: ["在数据来源/Framework 回调/上层显示三处打日志", "先查开关、时段、初始化等业务逻辑", "再往下追 HAL 与驱动原始数据", "线上问题：日志上传 + 按 IMEI 定位 + 复现时间对齐"],
      qa: [
        { q: "睡眠/计步异常怎么区分哪层问题？", a: "三处分段日志定位；举真实案例：计步被时段逻辑回调写 0，是业务层问题不是传感器问题。" },
      ],
    },
  },
  {
    id: 11, batch: 2, title: "Sensor 注册与传感器系统", stars: 1,
    topics: [
      "SensorManager→SensorService→Sensor HAL 三层结构",
      "注册传感器完整流程、添加自定义传感器要改哪几层",
      "事件上报、采样率、批处理、dumpsys sensorservice",
    ],
    card: {
      concept: "Sensor 三层：App 经 SensorManager 注册监听，SensorService 做分发与权限，HAL 对接驱动上报事件。",
      steps: ["HAL 实现传感器并上报列表", "SensorService 启动时枚举并注册", "App 注册监听，指定采样率", "事件经 HAL→SensorService→App 回调，支持批处理省电"],
      qa: [
        { q: "添加自定义传感器改哪几层？", a: "驱动、HAL（类型定义+实现）、Framework（Sensor 类型与 API）、App 使用侧；调试看 dumpsys sensorservice。" },
      ],
    },
  },
  {
    id: 12, batch: 2, title: "Native 深入", stars: 1,
    topics: [
      "Native 层架构：libbinder、libutils、SurfaceFlinger 与 inputflinger 的 native 部分",
      "C++ 写 native Binder 服务",
      "JNI：注册方式、引用管理、异常处理、性能问题",
      "Native 内存：malloc/jemalloc、Native 泄漏排查",
      "Native 崩溃：tombstone、addr2line、ndk-stack、lldb 调试",
      "NDK、CMake、so 加载、simpleperf",
    ],
    card: {
      concept: "Native 是 Framework 的地基：libbinder/libutils 撑起 IPC 与容器，崩溃看 tombstone、泄漏看分配栈。",
      steps: ["C++ 服务：继承 BnInterface、注册 ServiceManager", "JNI：静态/动态注册、局部/全局引用管理", "崩溃：tombstone 定位 so 与偏移，addr2line 还原行号", "泄漏：malloc 调试 / heapprofd 抓分配栈"],
      qa: [
        { q: "接触过 Native 层吗？", a: "排查问题会追到 Native（如运营商区号匹配）；诚实说深度，同时讲清 tombstone/JNI 的基本功。" },
      ],
    },
  },
  {
    id: 13, batch: 2, title: "驱动基础", stars: 1,
    topics: [
      "字符设备、file_operations、设备节点",
      "Framework 与驱动交互：HAL、sysfs、ioctl、uevent",
      "灯控/节点权限类实操、dmesg 调试",
    ],
    card: {
      concept: "Framework 开发者懂驱动到「节点、权限、ioctl、uevent」这一层就够用，深度按岗位划界。",
      steps: ["驱动注册字符设备，生成 /dev 节点", "init/ueventd 定节点权限与 SELinux 标签", "HAL 或 Framework 经 sysfs/ioctl 读写节点", "出问题看 dmesg 与节点权限"],
      qa: [
        { q: "驱动层涉及多少（灯控为例）？", a: "调过警务通灯控：节点读写、权限配置；驱动本体有 BSP 团队。边界诚实、实操讲实。" },
      ],
    },
  },
  {
    id: 14, batch: 2, title: "SystemUI 与 Launcher 定制", stars: 2,
    topics: [
      "SystemUI 整体框架与模块：状态栏、导航栏、锁屏、通知、快捷设置",
      "Launcher 定制：overlay、主题/表盘、替换原生 Launcher 的取舍",
      "PhoneWindowManager 按键处理",
    ],
    card: {
      concept: "SystemUI 是常驻系统应用：状态栏、导航栏、锁屏、通知、快捷设置五大块，先讲框架再讲改动。",
      steps: ["SystemUI 进程启动，加载各模块", "状态栏/导航栏经 WMS 添加窗口", "锁屏与通知走 Keyguard/NotificationManager", "Launcher 定制优先 overlay，替换原生要评估能力损失"],
      qa: [
        { q: "SystemUI 整体框架什么样？", a: "五大模块 + 与 Framework 服务的交互关系；没看过就坦承并给出补齐计划，别硬编——真实卡壳点。" },
      ],
    },
  },
  {
    id: 15, batch: 2, title: "WMS 与窗口管理", stars: 1,
    topics: [
      "WindowState、WindowToken、窗口类型与层级",
      "窗口添加、relayout、转场动画",
      "异形屏（圆形/弧形）窗口裁剪、输入法遮挡处理",
    ],
    card: {
      concept: "WMS 管窗口的生老病死与层级秩序：谁在谁上面、焦点给谁、动画怎么走。",
      steps: ["App 经 WindowManager.addView 请求加窗口", "WMS 创建 WindowState，按类型定层级", "relayout 分配 Surface 并布局", "转场动画与焦点切换由 WMS 调度"],
      qa: [
        { q: "圆形异形屏窗口裁剪了解吗？", a: "讲清裁剪发生在哪层（WMS/SurfaceFlinger）、输入法遮挡怎么处理；不清楚的部分诚实划界。" },
      ],
    },
  },
  {
    id: 16, batch: 2, title: "性能调优", stars: 1,
    topics: [
      "CPU、内存、启动、渲染卡顿、功耗、IO 调优",
      "Perfetto、Systrace、Android Profiler 实战",
      "长连接心跳与功耗平衡、JobScheduler、Doze 模式",
    ],
    card: {
      concept: "调优先测量后动手：Perfetto 看时间线定位瓶颈，再对症下药，别凭感觉改。",
      steps: ["定指标：启动耗时/帧率/功耗", "Perfetto/Systrace 抓时间线找瓶颈段", "针对性优化：主线程耗时、过度绘制、心跳间隔", "回归对比数据"],
      qa: [
        { q: "长连接心跳和功耗怎么平衡？", a: "自适应心跳间隔，睡眠时拉长到 5–10 分钟；配合 JobScheduler/Doze 策略。" },
      ],
    },
  },
  {
    id: 17, batch: 2, title: "Handler 与消息机制", stars: 0,
    topics: [
      "MessageQueue、Looper、epoll、IdleHandler、同步屏障",
      "Handler 导致的内存泄漏",
    ],
    card: {
      concept: "Handler 是线程的消息泵：Looper 循环取消息，MessageQueue 靠 epoll 阻塞等待。",
      steps: ["Looper.prepare 建 MessageQueue", "Handler.sendMessage 入队并唤醒", "Looper.loop 取消息分发 dispatchMessage", "无消息时 epoll_wait 阻塞，IdleHandler 空闲执行"],
      qa: [
        { q: "Handler 为什么会内存泄漏？", a: "非静态内部类持有外部 Activity 引用，延迟消息未处理完时 Activity 无法回收；用静态类+弱引用或及时移除消息。" },
      ],
    },
  },
  {
    id: 18, batch: 2, title: "四大组件启动流程", stars: 0,
    topics: [
      "Service 启动与绑定、Broadcast 发送接收、ContentProvider 启动与权限",
    ],
    card: {
      concept: "四大组件都由 AMS 调度：Activity/Service 走启动流程，Broadcast 走分发，Provider 随进程启动安装。",
      steps: ["Service：startService/bindService 经 AMS 拉进程并回调", "Broadcast：AMS 按注册表分发，有序/无序区别", "ContentProvider：进程启动时 install，权限在 Manifest 声明"],
      qa: [
        { q: "AMS 和四大组件什么关系？", a: "AMS 是总调度：Activity 生命周期、Service 启停绑定、Broadcast 分发都经它；Provider 由 AMS 在进程 attach 时安装。真实卡壳点，必须答顺。" },
      ],
    },
  },
  {
    id: 19, batch: 2, title: "PMS 与安装流程", stars: 0,
    topics: [
      "安装全流程、dexopt、签名校验、APK 结构",
      "禁用 ADB 安装、安装来源控制",
    ],
    card: {
      concept: "PMS 是包的账房：安装、卸载、权限、组件信息全归它管，PackageInstaller 是安装入口。",
      steps: ["PackageInstaller 接收 APK 并做来源校验", "PMS 解析 Manifest、校验签名", "拷贝到 /data/app，dexopt 优化", "注册组件与权限，广播安装完成"],
      qa: [
        { q: "怎么禁用 ADB 安装？", a: "在 PackageInstaller/PMS 安装链路加来源控制，结合自有应用商店做白名单录入。" },
      ],
    },
  },
  {
    id: 20, batch: 2, title: "内存管理", stars: 0,
    topics: [
      "GC 机制、内存抖动、LowMemoryKiller、onTrimMemory",
    ],
    card: {
      concept: "内存管理三层：ART GC 回收对象、LMK 按 adj 杀进程、onTrimMemory 让应用主动释放。",
      steps: ["对象分配进堆，GC 按代回收", "内存紧张时 onTrimMemory 分级通知", "LMK 按 oom_adj 从低到高杀进程", "排查抖动看频繁 GC 与大对象分配"],
      qa: [
        { q: "内存抖动是什么？", a: "短时间大量对象分配又回收，触发频繁 GC 导致卡顿；优化对象复用与分配时机。" },
      ],
    },
  },
  {
    id: 21, batch: 3, title: "SurfaceFlinger 与显示", stars: 0,
    topics: [
      "图层合成、HWC、BufferQueue、三重缓冲、VSYNC 与 Choreographer、掉帧分析",
    ],
    card: {
      concept: "SurfaceFlinger 是合成工头：收各窗口图层，交给 HWC 或 GPU 合成后送显。",
      steps: ["App 绘制进 BufferQueue 的缓冲区", "VSYNC 到来 Choreographer 触发帧", "SurfaceFlinger 取图层合成", "HWC 硬件合成或 GPU 合成后显示"],
      qa: [
        { q: "掉帧怎么分析？", a: "看帧时间线：主线程/RenderThread 是否超 16.6ms，BufferQueue 是否堵、三重缓冲是否生效。" },
      ],
    },
  },
  {
    id: 22, batch: 3, title: "View 绘制流程", stars: 0,
    topics: [
      "measure/layout/draw、requestLayout vs invalidate、硬件加速、过度绘制",
    ],
    card: {
      concept: "View 绘制三步：measure 定大小、layout 定位置、draw 画内容。",
      steps: ["measure 自顶向下测尺寸", "layout 自顶向下定位置", "draw 画背景、内容、子 View", "requestLayout 重走 measure/layout，invalidate 只重绘"],
      qa: [
        { q: "requestLayout 和 invalidate 区别？", a: "前者尺寸可能变、重走测量布局；后者只标记重绘。能用 invalidate 就别 requestLayout。" },
      ],
    },
  },
  {
    id: 23, batch: 3, title: "输入系统", stars: 0,
    topics: [
      "InputReader/InputDispatcher、InputChannel、事件分发链、输入 ANR",
    ],
    card: {
      concept: "输入事件链：驱动上报 → InputReader 读取 → InputDispatcher 分发到焦点窗口。",
      steps: ["内核 input 子系统产生事件", "InputReader 读取并加工", "InputDispatcher 按焦点窗口分发", "App 主线程处理，超时触发输入 ANR"],
      qa: [
        { q: "输入 ANR 怎么产生？", a: "事件分发到窗口后 5 秒未处理完，常见于主线程阻塞或窗口无响应。" },
      ],
    },
  },
  {
    id: 24, batch: 3, title: "ART", stars: 0,
    topics: [
      "JIT/AOT、dex2oat、类加载与双亲委派",
    ],
    card: {
      concept: "ART 混合编译：安装时 AOT 一部分、运行时 JIT 热点、空闲时再优化。",
      steps: ["安装/首次启动 dex2oat 编译", "运行时解释+JIT 编译热点方法", "类加载双亲委派：先问父加载器", "BootClassLoader 加载系统类"],
      qa: [
        { q: "双亲委派有什么用？", a: "保证核心类不被篡改、避免重复加载；自定义加载器要破坏委派需说明理由。" },
      ],
    },
  },
  {
    id: 25, batch: 3, title: "Java 并发与集合、Linux 基础", stars: 0,
    topics: [
      "线程池、synchronized/volatile、HashMap/SparseArray",
      "Linux 进程、信号、文件系统、cgroups",
    ],
    card: {
      concept: "并发基础三件套：锁保互斥、volatile 保可见、线程池控并发度。",
      steps: ["synchronized 互斥+可见，volatile 只保可见不保原子", "线程池：核心/最大线程、队列、拒绝策略", "HashMap 扩容与哈希冲突；SparseArray 省内存适合小数据", "Linux：进程/信号/cgroups 资源隔离"],
      qa: [
        { q: "volatile 能替代锁吗？", a: "不能。volatile 保可见性与有序性，不保复合操作原子性（如 i++）。" },
      ],
    },
  },
  {
    id: 26, batch: 3, title: "Framework 版本差异", stars: 0,
    topics: [
      "近几年行为变更、16KB 页面、分区存储、预测性返回",
    ],
    card: {
      concept: "版本差异题考的是「新版本改了什么、你的项目受不受影响」。",
      steps: ["分区存储：应用只能访问自己的目录与媒体库", "16KB 页面：native 库对齐要求", "预测性返回：手势返回新行为", "结合自己做过的 8.1/13/16 讲迁移经验"],
      qa: [
        { q: "Android 13 和 8.1 做项目有什么不同？", a: "权限模型、分区存储、后台限制、SELinux 策略都收紧；用真实项目差异举例。" },
      ],
    },
  },
  {
    id: 27, batch: 3, title: "调试工具大全", stars: 0,
    topics: [
      "adb、dumpsys、logcat、Perfetto、Layout Inspector、MAT、Android Profiler",
    ],
    card: {
      concept: "工具按问题选：状态看 dumpsys、日志看 logcat、性能看 Perfetto、泄漏看 MAT。",
      steps: ["dumpsys <service> 看系统服务状态", "logcat 按 tag/级别过滤", "Perfetto 抓系统级时间线", "hprof + MAT 查引用链"],
      qa: [
        { q: "dumpsys 主要作用是什么？", a: "导出系统服务内部状态（AMS/WMS/Binder 等）做现场诊断。真实卡壳点：别把它和厂商日志工具混为一谈。" },
      ],
    },
  },
  {
    id: 28, batch: 3, title: "学习方法与软性", stars: 2,
    topics: [
      "源码阅读方法：怎么快速吃透一个模块",
      "AI 工具使用与依赖管理：怎么用、怎么避免被代替思考、数据安全",
      "职业规划表达、薪资谈判、加班/出差、反问准备",
    ],
    card: {
      concept: "软性题考自我认知：怎么学、怎么用 AI、往哪走——答得具体比答得漂亮重要。",
      steps: ["源码阅读：先定模块边界，再追主调用链，最后看细节", "AI 用法：问方向、自己验证、核心数据不喂", "规划：往 Framework/SystemUI 深入的路径与证据", "反问：业务、平台、版本、团队分工"],
      qa: [
        { q: "怎么用好 AI 又不被它代替思考？", a: "多问方向少要成品；先形成自己判断再让 AI 验证；举例：AI 建议改三处，自己验证后只改一处。" },
        { q: "期望薪资怎么谈？", a: "给区间并锚定市场与自身项目价值，留谈判空间；先谈岗位匹配再谈数字。" },
      ],
    },
  },
];
