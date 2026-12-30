// 每日面试题记录：Muse 每日推送一道 Framework 高频面试题，站长回复确认去留。
// ① DAILY_INCLUDED：站长回复「进」、已写进博客的题（完整问答，按推送日期倒序展示）。
// ② DAILY_EXCLUDED：站长回复「不进」并说明原因的题（记录题目与原因，方便回顾为什么没进）。
// 维护方式：后续每日推送确认后，在对应数组头部追加一条即可；
// 内容随源码同步到 GitHub 镜像与 NAS，主站/镜像/APP/NAS 四端一致，不走账号数据库。

export interface DailyIncluded {
  date: string; // 推送日期 YYYY-MM-DD
  topic: string; // 主题，如「应用启动流程」
  question: string; // 题目
  answer: string; // 完整问答（Markdown，blog.tsx 的 Markdown 渲染）
}

export interface DailyExcluded {
  date: string; // 推送日期 YYYY-MM-DD
  topic: string;
  question: string;
  reason: string; // 站长回复不进的原因（原样记录）
}

export const DAILY_INCLUDED: DailyIncluded[] = [
  {
    date: "2026-12-30",
    topic: "Service 启动方式与生命周期",
    question: "startService 和 bindService 有什么区别？Service 的生命周期怎么走？onStartCommand 返回值有什么用？前台服务为什么不能随便用？",
    answer: `## 先说结论

一句话：**startService 是「命令式」启动——启动后独立运行，调用方退出它还在，直到 stopService/stopSelf；bindService 是「绑定式」——和调用方绑定，所有绑定方解绑后它就销毁。** 两种方式可以混用，混用时 stop 和全部 unbind 两个条件都满足，Service 才真正销毁。

## 分步拆解

### 1. startService：命令式，独立运行

调用方发一个 Intent 过去，Service 就跑起来了，之后和调用方没关系，调用方销毁它也不受影响。要停只能显式 stopService，或者 Service 自己 stopSelf。适合「下个命令就走」的场景：下载、播放、后台采集这类不需要调用方持续交互的任务。缺点是调用方拿不到 Service 的引用，没法直接调它的方法、拿它的状态，只能靠广播、回调或再 bind 一次。

### 2. bindService：绑定式，有引用、共生死

bind 后系统把 onBind 返回的 IBinder 交给调用方，调用方通过它调 Service 的方法。同进程时拿到的是本地对象（LocalBinder），直接强转就能调；跨进程才需要 AIDL 生成的代理、走 Binder 通信。绑定是引用计数的：多个调用方可以 bind 同一个 Service，最后一个解绑时 onUnbind → onDestroy。调用方进程死了，绑定自动断开。所以 bind 适合「要持续交互」的场景，比如音乐播放器界面要控制播放状态、读进度。

### 3. 生命周期怎么走

start 方式：onCreate → onStartCommand →（多次 start 只重复走 onStartCommand，不重复 onCreate）→ onDestroy。bind 方式：onCreate → onBind → onUnbind → onDestroy。注意 onCreate 只走一次，这点面试常挖坑。还有一个细节：onUnbind 返回 true 时，下次 bind 会走 onRebind 而不是 onBind，这个知道即可。

### 4. onStartCommand 返回值：被杀后怎么办

返回值决定进程被系统回收后 Service 的命运：START_STICKY 系统会在资源允许时重建 Service，但 Intent 为空（适合播放器这类「状态在自己手里」的）；START_NOT_STICKY 不重建（适合一次性任务，杀了就杀了）；START_REDELIVER_INTENT 重建并重新投递最后一个 Intent（适合下载这类「命令不能丢」的）。答的时候带一句适用场景，别只背常量名。

### 5. 前台服务：优先级高，但受管控

startForeground 必须发一个常驻通知，换来的是进程优先级大幅提高、很难被回收。但代价是用户可见、且 Android 12 起后台启动前台服务受限（很多场景启动会直接抛异常），Android 14 还要求声明前台服务类型。滥用会被系统和应用商店管控。能用 WorkManager 的延时任务就别用前台服务；只有用户明确感知、正在进行的任务（播放、导航、录音、运动采集）才值得上。

## 失分点（这题最容易栽的三处）

- **说 bindService 必须跨进程**：同进程 bind 拿到本地对象，跨进程才走 AIDL/Binder。面试官常在这里追问你到底用过哪种。
- **说多次 start 会多次 onCreate**：onCreate 只走一次，重复的是 onStartCommand；stop 一次就停，不需要和 start 次数配对。
- **把 Service 当线程**：Service 是组件，默认跑在主线程，耗时活仍要自己开线程/协程；它管的是生命周期和进程优先级，不是并发。

## 追问预备

- **Service 和 Thread 怎么选？** 要脱离界面独立运行、要进程优先级和生命周期管理用 Service；纯后台计算开线程即可。IntentService 已被 WorkManager 取代，答时提一句显新。
- **后台服务被杀怎么排查？** 先看进程优先级和 oom_adj、是不是前台服务、有没有进电量优化白名单，再看 logcat 里 AMS 的 killing 记录。不要一上来就说保活手段，先定位是被谁杀、为什么杀。
- **和项目挂钩怎么讲？** 智能穿戴的 Sensor/心率/计步后台采集就是典型场景：为什么要用前台服务、常驻通知怎么处理、被系统回收后靠 START_STICKY 怎么恢复、数据怎么补——带量产案例讲，比背生命周期有说服力得多。

## 背诵关键词

startService 命令式独立运行、stop 才停；bindService 绑定式拿引用、全部解绑才销毁；onCreate 只走一次、重复 start 只走 onStartCommand；返回值管被杀后重建与否（STICKY 重建 Intent 空、NOT_STICKY 不重建、REDELIVER 重投递）；前台服务发常驻通知换优先级，Android 12 起后台启动受限，能用 WorkManager 别滥用。`,
  },
  {
    date: "2026-12-30",
    topic: "Android 系统开机流程",
    question: "从按下电源键到 Launcher 显示，中间发生了什么？init、Zygote、SystemServer 各自负责什么？开机慢怎么定位？Direct Boot 是什么？",
    answer: `## 先说结论

一句话：**开机分四段——Bootloader 加载内核，init 搭起用户空间骨架，Zygote 负责孵化进程，SystemServer 拉起全部 Framework 服务，最后 AMS 发 HOME Intent 启动 Launcher。** 答这题先分段、再讲每段谁负责，不要一上来背文件名。

## 分步拆解

### 1. Bootloader 与内核

按下电源键后，BootROM 先运行，加载 Bootloader；Bootloader 初始化硬件、加载 Linux 内核和 ramdisk，跳进内核。内核完成驱动初始化、挂载根文件系统后，启动用户空间第一个进程 init。

### 2. init：用户空间 1 号进程

init 挂载分区、解析 init.rc、启动 servicemanager（Binder 服务注册表）和 Zygote，并提供属性服务（property service）。记住一句：init 管「把系统骨架搭起来」。注意 servicemanager 只是 Binder 服务的注册表，不是装系统服务的进程，别和 SystemServer 混。

### 3. Zygote：预加载与 fork

Zygote 启动时预加载常用类和资源、建好 Socket 等待请求。AMS 要启动 App 进程时，通过 Socket 通知 Zygote fork 出新进程，新进程直接继承预加载好的框架代码，省掉重复加载的时间，这也是 App 冷启动快的原因之一。SystemServer 本身也是 Zygote fork 出来的第一个特殊进程。

### 4. SystemServer：Framework 的大本营

SystemServer 依次启动 AMS、PMS、WMS、PowerManager 等系统服务，分引导服务（bootstrap）、核心服务（core）、其他服务（other）三批启动。PMS 扫描已安装包、AMS 准备启动应用，都是这段做的事。

### 5. Launcher 显示

服务就绪后 AMS 发出 HOME Intent，拉起 Launcher 进程；SystemUI 显示状态栏和导航栏；开机动画退出，用户看到桌面。加密设备上还要等用户解锁，凭据加密存储解锁后应用才能访问自己的数据。

## 失分点（这题最容易栽的三处）

- **混 servicemanager 和 SystemServer**：前者是 Binder 服务注册表，后者是装全部系统服务的进程。
- **漏 Zygote 预加载**：只说 fork 不说预加载，答不出为什么 fork 出来的进程启动快。
- **把 Launcher 说成 init 启动的**：Launcher 是 AMS 发 HOME Intent 拉起的普通应用进程。

## 追问预备

- **开机慢怎么定位？** 看 bootchart / dmesg 时间线，分段定位是内核、init、PMS 扫描包、还是某个系统服务阻塞；PMS 首次扫描和 dexopt 是常见大头。
- **Direct Boot 是什么？** 用户未解锁前凭据加密存储不可用，只能访问设备加密存储；闹钟、电话这类应用要声明 directBootAware 并把数据放对位置，才能在解锁前工作。
- **和项目挂钩怎么讲？** 做过 Direct Boot 与闹钟稳定性、Launcher/SystemUI 定制的，讲到第 5 步和 Direct Boot 追问时直接带真实案例——流程讲得清，还能落到量产问题。

## 背诵关键词

Bootloader 加载内核 → init 挂载分区、解析 init.rc、起 servicemanager 与 Zygote → Zygote 预加载、fork 出 SystemServer 和各 App 进程 → SystemServer 三批启动 AMS/PMS/WMS 等服务 → AMS 发 HOME Intent 拉起 Launcher、SystemUI 上屏、开机动画退出。`,
  },
  {
    date: "2026-12-30",
    topic: "PMS 应用安装流程",
    question: "一个 APK 是怎么装进系统的？PackageInstaller 和 PMS 各负责什么？安装失败怎么定位？静默安装为什么普通应用做不到？",
    answer: `## 先说结论

一句话：**PackageInstaller 负责把 APK 交进来并管理安装会话，PMS（PackageManagerService）负责解析、校验、落盘和登记——解析 AndroidManifest、校验签名、把包拷到 /data/app、登记进 packages.xml，最后发广播通知系统新应用装好了。** 普通应用做不了静默安装，是因为静默安装需要 INSTALL_PACKAGES 这类签名级权限，第三方应用拿不到，只能走用户确认的安装界面。

## 分步拆解

### 1. 入口：PackageInstaller 会话

无论是应用商店、文件管理器还是 adb install，最终都走 PackageInstaller 的 Session 机制：先 createSession 拿到会话 ID，再把 APK（或多个 split APK）通过 openWrite 写进会话，最后 commit 提交。提交后系统弹出安装确认界面（普通应用发起时），用户点安装才真正进入 PMS。adb 和系统应用可以跳过确认，这就是「静默」的差别所在。

### 2. PMS 解析与校验

commit 后 PMS 接手：先解析 APK 里的 AndroidManifest.xml，拿到包名、版本、权限、组件等信息；校验签名——新装要验签名完整性，覆盖安装必须与已装版本签名一致，签名不一致直接报 INSTALL_FAILED_UPDATE_INCOMPATIBLE；还要查版本降级（默认不许降版本安装）、存储空间、ABI 是否匹配（so 库架构对不上会失败）、声明的权限和特性是否满足。

### 3. 落盘与登记

校验通过后，APK 被拷到 /data/app/<包名>-<随机后缀>/ 目录下，解压 native 库，dex 做优化（dexopt，生成 oat/vdex，首次安装通常只做基础编译，完整优化等空闲时后台跑）。然后 PMS 把包信息登记进 /data/system/packages.xml 并更新内存中的包表，分配或复用 UID（覆盖安装 UID 不变，这保证了应用数据目录权限连续）。用户数据目录 /data/data/<包名> 在首次运行时创建，覆盖安装保留数据，卸载才清。

### 4. 广播与收尾

登记完成后 PMS 发出 PACKAGE_ADDED 广播（覆盖安装是 PACKAGE_REPLACED），Launcher 等监听方刷新图标列表。安装会话回调结果给发起方，PackageInstaller 界面显示「安装完成」。

## 失分点（这题最容易栽的三处）

- **把 PackageInstaller 和 PMS 混为一谈**：前者是会话和界面的入口，后者才是 system_server 里管包登记的服务；adb install 也是走同一套会话机制，只是跳过确认。
- **漏签名一致性**：覆盖安装签名必须一致，这是最常见的安装失败原因之一，答安装流程必须提。
- **说 APK 装在 /system**：普通应用装在 /data/app，/system 是预装应用；卸载普通应用就是删 /data/app 的包和数据。

## 追问预备

- **安装失败怎么定位？** 看错误码：签名不一致、版本降级、空间不足、ABI 不匹配、解析失败各有对应 INSTALL_FAILED_* 码；再配合 logcat 里 PackageManager 的日志定位到哪一步。
- **静默安装为什么普通应用做不到？** 需要 INSTALL_PACKAGES 权限，这是 signature 级权限，只有平台签名或系统应用能拿到；普通应用只能申请 REQUEST_INSTALL_PACKAGES 走用户确认界面，这是 Android 防恶意静默装包的安全设计。企业设备管理（Device Owner）是另一个合规通道。
- **和项目挂钩怎么讲？** Framework 定制里做预装应用、OTA 后应用异常、签名不一致装不上，都是 PMS 这条链上的问题，可以点一句 packages.xml 排查或预装包放 /system/app、/system/priv-app 的经验。

## 背诵关键词

PackageInstaller 建会话写 APK → commit → PMS 解析 Manifest → 验签名/版本/ABI/空间 → 落盘 /data/app + dexopt → 登记 packages.xml 分配 UID → PACKAGE_ADDED 广播；静默安装要签名级 INSTALL_PACKAGES 权限，普通应用只能走确认界面。`,
  },
  {
    date: "2026-12-30",
    topic: "WMS 窗口添加与上屏流程",
    question: "setContentView 之后，窗口是怎么上屏的？ViewRootImpl、WMS、SurfaceFlinger 各负责什么？为什么子线程更新 UI 会报错？",
    answer: `## 先说结论

一句话：**Activity 的窗口不是 setContentView 时立刻上屏的，而是 onResume 后由 ViewRootImpl 把 DecorView 通过 WMS.addToDisplay 注册成一个窗口，再经 relayout 拿到 Surface，绘制内容交给 SurfaceFlinger 合成上屏。** WMS 管窗口的层级、位置、可见性和输入焦点；SurfaceFlinger 只管把各窗口的图层合成到屏幕。

## 分步拆解

### 1. setContentView 只建 View 树，不上屏

setContentView 把布局 inflate 后挂到 PhoneWindow 的 DecorView 上，此时只是内存里的 View 树，还没有窗口、没有 Surface，屏幕上什么都看不到。真正的上屏发生在 ActivityThread.handleResumeActivity：它调用 wm.addView(decor, params)，WindowManagerGlobal 创建 ViewRootImpl 并调用它的 setView。

### 2. ViewRootImpl.setView 向 WMS 注册窗口

ViewRootImpl.setView 做三件事：把 DecorView 设为根 View；通过 IWindowSession（Binder）调用 WMS 的 addToDisplay，把窗口注册到 system_server，WMS 校验 window token 是否合法（Activity 的 token 由 ATMS 发放，伪造或已销毁的 token 会被拒，这就是 BadTokenException 的来源）、按窗口类型算好层级（应用窗口、子窗口、系统窗口层级不同）；注册成功后 ViewRootImpl 安排第一次遍历（scheduleTraversals），等 VSync 后执行 measure/layout/draw。

### 3. relayout 拿 Surface，绘制后交给 SurfaceFlinger

第一次遍历时 ViewRootImpl 调用 WMS 的 relayoutWindow，WMS 计算窗口最终的 frame（位置、大小、可见区域），并通过 SurfaceControl 给这个窗口分配一个 Surface（图层）。应用进程在 Surface 上绘制（软件绘制走 Canvas 锁 Buffer，硬件加速走 RenderThread + GPU），绘制完把 Buffer 入队给 SurfaceFlinger。SurfaceFlinger 按层级把所有窗口图层合成，送显示硬件上屏。所以 WMS 决定「窗口在哪、多大、谁在上」，SurfaceFlinger 决定「像素怎么合成」，两者不要混。

### 4. 为什么子线程更新 UI 报错

ViewRootImpl 在创建时记录了创建它的线程（主线程），checkThread 在 requestLayout、invalidate 等入口校验当前线程，不是主线程就抛 CalledFromWrongThreadException。根本原因是 View 树不是线程安全的：measure/layout/draw 和触摸分发都在主线程，子线程同时改 View 会竞态。注意窗口还没上屏（ViewRootImpl 未创建或 checkThread 未生效）时子线程改 View 可能不报错，这是个常见追问陷阱，不能依赖。

## 失分点（这题最容易栽的三处）

- **说 setContentView 就上屏**：它只建 DecorView 树，上屏在 onResume 的 addView。
- **混 WMS 和 SurfaceFlinger**：WMS 管窗口策略与层级，SurfaceFlinger 管图层合成，不做窗口管理。
- **漏 token 校验**：addToDisplay 校验 Activity token，Activity 已 finish 还弹 Dialog 就是 BadTokenException。

## 追问预备

- **Dialog 为什么能盖在 Activity 上？** Dialog 是独立窗口，类型是子窗口/应用附属窗口，层级高于 Activity 窗口，token 挂在 Activity 上，所以 Activity 销毁时 Dialog 必须先关。
- **窗口大小变了走哪条路？** ViewRootImpl 重新 relayout，WMS 重算 frame 并可能重新分配 Surface，再触发一轮遍历。
- **和项目挂钩怎么讲？** Framework 定制里改窗口层级、状态栏/导航栏显隐、开机动画到 Launcher 的切换，本质都在动 WMS 的窗口策略，可以点一句层级或 token 排查经验。

## 背诵关键词

setContentView 建树 → onResume addView → ViewRootImpl.setView → WMS.addToDisplay 校验 token、定层级 → relayout 拿 Surface → 绘制入队 → SurfaceFlinger 合成上屏；子线程改 UI 被 checkThread 拦。`,
  },
  {
    date: "2026-12-30",
    topic: "Activity 启动模式与任务栈",
    question: "Activity 四种启动模式 standard、singleTop、singleTask、singleInstance 有什么区别？任务栈是怎么回事，onNewIntent 什么时候走？",
    answer: `## 先说结论

一句话：**启动模式决定 Activity 实例复用还是新建、放在哪个任务栈；复用已有实例时不走 onCreate，而是走 onNewIntent。** standard 每次新建；singleTop 栈顶复用；singleTask 栈内复用并清掉它上面的 Activity；singleInstance 独占一个任务栈。

## 分步拆解

### 1. 四种模式

standard 是默认模式，每次 startActivity 都新建一个实例压入当前任务栈，可以有多个相同实例。singleTop 只看栈顶：要启动的 Activity 正好在栈顶就复用它（走 onNewIntent），不在栈顶就新建。singleTask 看整个任务栈：栈里已有实例就复用到它，并把压在它上面的 Activity 全部弹出销毁，再走 onNewIntent；没有才新建。singleInstance 最特殊：实例独占一个任务栈，栈里只有它自己，其他 Activity 启动时会被放到别的栈。

### 2. 任务栈与 taskAffinity

任务栈（Task）是一组 Activity 的后进先出栈，用户按返回键就是逐个弹出。taskAffinity 表示 Activity 倾向于属于哪个任务，默认是应用包名；singleTask/singleInstance 配合 taskAffinity 才能实现跨任务复用，比如把某个页面放到独立任务里。清单里用 android:launchMode 声明，也可以用 Intent Flag 动态指定（如 FLAG_ACTIVITY_CLEAR_TOP、FLAG_ACTIVITY_NEW_TASK），Flag 优先级高于清单声明。

### 3. onNewIntent 的时机

实例被复用时系统不重建它，而是把新 Intent 通过 onNewIntent 送过来。典型场景：singleTop/singleTask 复用、通知点击跳转已打开的页面。在 onNewIntent 里要记得 setIntent(newIntent)，否则 getIntent 拿到的还是旧的，这是高频坑。

## 失分点（这题最容易栽的三处）

- **singleTop 以为栈内有就复用**：只复用栈顶，栈中间有照样新建。
- **漏 singleTask 的清栈行为**：复用时会清掉目标上面的所有 Activity，这是它和 singleTop 的核心区别。
- **onNewIntent 不更新 Intent**：不 setIntent，后续 getIntent 还是旧数据。

## 追问预备

- **FLAG_ACTIVITY_CLEAR_TOP 和 singleTask 区别？** CLEAR_TOP 是清掉目标上面的 Activity；配合 standard 时目标本身也会被销毁重建，配合 singleTop/singleTask 才复用走 onNewIntent。
- **singleInstance 为什么少用？** 独占栈导致返回逻辑反直觉，一般只用于来电、闹钟这类全局页面。
- **和项目挂钩怎么讲？** Framework 定制里改 Launcher 启动、最近任务、多窗口，本质都在动任务栈和启动模式，排查页面重复打开先看 launchMode 和 Flag。

## 背诵关键词

standard 每次新建；singleTop 栈顶复用；singleTask 栈内复用+清上层；singleInstance 独占栈；复用走 onNewIntent，记得 setIntent。`,
  },
  {
    date: "2026-12-30",
    topic: "事件分发机制",
    question: "一次触摸从 Activity 到子 View，dispatchTouchEvent、onInterceptTouchEvent、onTouchEvent 的调用顺序是怎样的？为什么说 DOWN 事件决定了后续事件的走向？",
    answer: `## 先说结论

一句话：**事件自上而下分发、自下而上消费；DOWN 时谁消费了，后续 MOVE/UP 就沿这条已确定的链走，不再重新遍历。** Activity.dispatchTouchEvent 先接到事件，经 PhoneWindow、DecorView 进入 View 树；每一级 ViewGroup 先在 onInterceptTouchEvent 里决定拦不拦，不拦才传给子 View；最终由某个 View 的 onTouchEvent 返回 true 消费。

## 分步拆解

### 1. 三个方法的分工

dispatchTouchEvent 是分发入口，Activity、ViewGroup、View 都有；onInterceptTouchEvent 只有 ViewGroup 有，用来拦截；onTouchEvent 是消费终点。ViewGroup.dispatchTouchEvent 的逻辑：DOWN 或已有子 View 在处理时，先问 onInterceptTouchEvent，返回 true 就自己处理（走自己的 onTouchEvent），返回 false 才遍历子 View 找命中的那个，把事件分发下去。

### 2. 为什么 DOWN 决定一切

DOWN 时 ViewGroup 会找到命中的子 View 并记下它（mFirstTouchTarget 链表）。后续 MOVE/UP 不再重新找子 View，直接沿 DOWN 确定的目标链分发；如果 DOWN 没人消费（所有 onTouchEvent 都返回 false），后续事件就不会再来这一串。所以 DOWN 返回 false 的 View，收不到 MOVE/UP。

### 3. 滑动冲突怎么来的

子 View 可以调 requestDisallowInterceptTouchEvent(true) 阻止父容器拦截，适合内部滚动的控件。但父容器在 MOVE 时仍可能拦截（比如横滑翻页和竖滑列表嵌套），一旦父容器拦截成功，子 View 会收到一个 ACTION_CANCEL，后续事件归父容器。处理滑动冲突的两种套路：外部拦截法（父容器在 onInterceptTouchEvent 里按方向判断）和内部拦截法（子 View 在 dispatchTouchEvent 里配合 requestDisallowInterceptTouchEvent）。

## 失分点（这题最容易栽的三处）

- **说普通 View 有 onInterceptTouchEvent**：没有，只有 ViewGroup 有拦截这一步。
- **漏 ACTION_CANCEL**：父容器中途拦截时子 View 收到 CANCEL，答滑动冲突必须提这一句。
- **以为每帧 MOVE 都重新遍历子 View**：目标链在 DOWN 就定好了，MOVE 直接沿链走。

## 追问预备

- **onTouch 和 onTouchEvent 谁先？** View.dispatchTouchEvent 里先调 OnTouchListener.onTouch，返回 true 就不走 onTouchEvent；onClick 是在 onTouchEvent 里 UP 时触发的。
- **多指触控怎么分发？** POINTER_DOWN/POINTER_UP 带 pointerId，目标链按 pointer 分开记，答到这一层即可。
- **和项目挂钩怎么讲？** Framework 定制里改手势、状态栏下拉、滑动返回，本质都是在 ViewGroup 拦截层做文章，可以点一句拦截点选在哪一级。

## 背诵关键词

Activity → DecorView → ViewGroup.dispatchTouchEvent → onInterceptTouchEvent 拦不拦 → 子 View dispatchTouchEvent → onTouchEvent 消费；DOWN 定目标链，MOVE/UP 沿链走，拦截成功子 View 收 CANCEL。`,
  },
  {
    date: "2026-12-30",
    topic: "View 绘制流程",
    question: "View 的 measure / layout / draw 三阶段分别做什么？MeasureSpec 是什么？invalidate 和 requestLayout 有什么区别？",
    answer: `## 先说结论

一句话：**ViewRootImpl 在收到 VSync 信号后执行 performTraversals，依次 measure 定大小、layout 定位置、draw 画内容。** MeasureSpec 是父容器传给子 View 的尺寸约束（模式 + 大小打包成一个 int）；invalidate 只重绘不重新布局，requestLayout 会重新走 measure + layout。

## 分步拆解

### 1. 谁触发绘制：VSync + Choreographer

界面要刷新时，ViewRootImpl.scheduleTraversals 把遍历任务投递给 Choreographer，等下一个 VSync 信号（约 16.6ms 一帧）才执行 performTraversals，避免一帧内重复绘制、和屏幕刷新率对齐。performTraversals 里依次调用 performMeasure、performLayout、performDraw，这就是三阶段的入口。

### 2. measure：定大小，MeasureSpec 是约束

measure 的核心是父子协商：父容器根据自身约束和子 View 的 LayoutParams 生成 MeasureSpec 传下去，子 View 在 onMeasure 里算出自己的 measuredWidth/Height 再 setMeasuredDimension。MeasureSpec 把模式和大小打包进一个 int：高 2 位是模式（EXACTLY 精确大小、AT_MOST 不超过上限、UNSPECIFIED 不限制），低 30 位是大小。对应关系：match_parent 或固定 dp 一般是 EXACTLY，wrap_content 一般是 AT_MOST，ScrollView 子 View 高度常是 UNSPECIFIED。

### 3. layout：定位置

measure 只知道每个 View 多大，不知道放哪。layout 阶段父容器在 onLayout 里调用子 View 的 layout(l, t, r, b)，把子 View 的四个边坐标定下来，子 View 的 getWidth/getHeight 此时才有意义（right-left、bottom-top）。自定义 ViewGroup 必须重写 onLayout 给子 View 排位置，自定义单个 View 通常不用。

### 4. draw：画内容

draw 阶段顺序固定：画背景、画自己（onDraw）、画子 View（dispatchDraw）、画装饰（如滚动条）。硬件加速开启时，绘制命令先录进 DisplayList/RenderNode，由 RenderThread 提交 GPU 渲染，最终经 BufferQueue 交 SurfaceFlinger 合成上屏；所以 onDraw 里不要做耗时活、不要频繁 new 对象。

## 失分点（这题最容易栽的三处）

- **invalidate 和 requestLayout 混用**：只改颜色/内容用 invalidate（只 draw）；大小或位置变了才 requestLayout（measure+layout+draw 全走）。在 onDraw 里调 requestLayout 会造成反复遍历、卡顿甚至死循环。
- **measure 后立刻 getWidth**：measure 完只有 measuredWidth，layout 后 getWidth 才有效；在 onCreate 里直接 getWidth 是 0，要等布局完成（onWindowFocusChanged、ViewTreeObserver、post 都可以）。
- **wrap_content 不处理 AT_MOST**：自定义 View 不重写 onMeasure 时，wrap_content 会变成 match_parent 的效果，因为默认实现取 MeasureSpec 的大小。

## 追问预备

- **为什么一帧 16ms？** 60Hz 屏幕每 16.6ms 刷新一次，VSync 同步绘制，超时就掉帧；高刷屏同理按 90/120Hz 缩短。
- **requestLayout 为什么有时没生效？** 若 View 正在 layout 过程中或标志位被清，可能被合并到下一帧；频繁调用会被 Choreographer 合并，不会每调一次就画一次。
- **和项目挂钩怎么讲？** Framework 定制里改 SystemUI/状态栏布局、窗口尺寸问题，最终都落到 measure/layout 约束和 WindowManager 传下来的 MeasureSpec，排查时先看父容器给的模式对不对。

## 背诵关键词

VSync → Choreographer → performTraversals → measure（MeasureSpec 模式+大小，定 measured 尺寸）→ layout（定 l/t/r/b）→ draw（背景→onDraw→子 View→装饰）；invalidate 只重绘，requestLayout 重走测量布局。`,
  },
  {
    date: "2026-12-30",
    topic: "Binder 机制",
    question: "Binder 是什么？一次跨进程调用是怎么走完的？为什么 Android 不用传统的 Linux IPC？",
    answer: `## 先说结论

一句话：**Binder 是 Android 的跨进程通信机制，核心是 Binder 驱动做中转——调用方把数据交给驱动，驱动把数据映射到被调用方进程并唤醒它处理。** 它只拷贝一次、还能拿到调用方身份做权限校验，所以 AMS、PMS、WMS 等系统服务全靠它对外提供服务。

## 分步拆解

### 1. 为什么不用管道、Socket、共享内存

管道和 Socket 传输要多次拷贝，共享内存虽然快但没法做权限控制、同步也要自己处理。Binder 只拷贝一次，驱动还能校验调用方的 UID/PID，系统服务据此做权限判断——比如 PMS 判断调用方有没有权限，这是传统 IPC 给不了的。

### 2. 一次调用的完整链路

客户端拿到的是 Binder 代理对象 BpBinder。调用时先把参数打包成 Parcel，走 ioctl 进入 Binder 驱动；驱动找到目标进程，把数据映射过去，唤醒目标 Binder 线程池里的一个线程；服务端 Stub 解包参数、执行真正的实现，再把结果原路返回。AIDL 只是自动生成 Stub 和 Proxy 代码的工具，底层走的还是这条路，不要把 AIDL 当成 Binder 本身。

### 3. 一次拷贝怎么来的

驱动在接收方进程里预先映射了一块内存，发送方的数据拷进驱动时直接落到接收方能看到的区域，所以比 Socket 少一次拷贝。这是 Binder 快的关键，答题时要讲清「拷贝发生在哪、省在哪」。

### 4. ServiceManager 的角色

系统服务启动时先向 ServiceManager 注册自己的 Binder；应用要用服务时，先去 ServiceManager 按名字查、拿到代理再调用。ServiceManager 本身的 Binder 是句柄写死为 0 的特殊存在，它是整个 Binder 世界的「通讯录」。

## 失分点（这题最容易栽的三处）

- **只说「Binder 是 IPC」就停**：面试官必追问为什么不用 Socket，要答出一次拷贝 + 调用方身份校验两点。
- **把 AIDL 当成 Binder 本身**：AIDL 是代码生成工具，生成的 Stub/Proxy 底层仍走 Binder 驱动。
- **漏掉线程池**：服务端不是单线程接客，是 Binder 线程池并发处理（默认上限 16），系统服务里要注意线程安全与持锁阻塞。

## 追问预备

- **Binder 线程池满了会怎样？** 16 个线程全忙时新调用排队等待，严重时会卡住调用方，这也是系统服务不能长时间阻塞的原因。
- **为什么 Intent 传大图会崩？** Binder 事务缓冲区约 1MB、所有并发事务共享，超了抛 TransactionTooLargeException，大数据要走文件或 ContentProvider。
- **和项目挂钩怎么讲？** 做 Framework 定制调 AMS、PMS 系统服务底层全是 Binder；权限撤销死锁一类问题可以点一句：调用链跨进程、服务端持锁阻塞，会把调用方一起拖住，把项目经验和原理题连起来。

## 背诵关键词

BpBinder 代理 → Parcel 打包 → ioctl 进驱动 → 一次拷贝映射到接收方 → 线程池唤醒 → Stub 解包执行 → 原路返回；优势 = 一次拷贝 + UID/PID 身份校验；ServiceManager 是句柄 0 的通讯录。`,
  },
  {
    date: "2026-12-30",
    topic: "Handler 机制",
    question: "Looper、MessageQueue、Handler 三者关系是什么？子线程为什么不能直接 new Handler？",
    answer: `## 先说结论

一句话：**一个线程最多一个 Looper，Looper 持有 MessageQueue；Handler 往队列里发 Message，Looper.loop() 不断取消息，再分发回 Handler.handleMessage()。** 子线程默认没有 Looper，所以直接 new Handler 会抛异常，必须先 Looper.prepare() 再 Looper.loop()；主线程是 ActivityThread.main() 里已经备好的。

## 分步拆解

### 1. Looper：一个线程一个，ThreadLocal 存

Looper.prepare() 创建 Looper 并存进 ThreadLocal，所以一个线程只能 prepare 一次，重复调用抛 RuntimeException。Looper 构造时同时创建它唯一的 MessageQueue。myLooper() 就是从 ThreadLocal 里取当前线程的 Looper，取不到返回 null——这正是子线程 new Handler 报错的根源：Handler 构造时调 Looper.myLooper()，为 null 就抛「Can't create handler inside thread that has not called Looper.prepare()」。

### 2. MessageQueue：按 when 排序的单链表 + epoll 阻塞

MessageQueue 不是普通队列，是按消息执行时间 when 升序排列的单链表。enqueueMessage 把消息按 when 插入合适位置；next() 取队首，没到期或队列空时通过 nativePollOnce 走 epoll 阻塞等待，线程休眠不空转，有新消息入队时 nativeWake 唤醒。这就是 Handler 延迟消息和主线程空闲不耗 CPU 的原理：靠的不是轮询，是 epoll。

### 3. Handler：发消息和处理消息是同一个对象

Handler.sendMessage / post 最终都走 enqueueMessage，把 Message 的 target 设为自己后入队。Looper.loop() 死循环调 queue.next() 取消息，取到后调 msg.target.dispatchMessage(msg)，也就是发消息的那个 Handler 自己的 dispatchMessage：先看 Message.callback（post 的 Runnable）有没有，有就跑它；再看 Handler 的 Callback 接口；最后才走 handleMessage。所以 post 和 sendMessage 本质同一条路，区别只在回调形式。

### 4. 主线程为什么不用 prepare

ActivityThread.main() 里先 Looper.prepareMainLooper() 再 Looper.loop()，主线程的 Looper 和队列在应用启动时就建好了，AMS 下发的 bindApplication、LaunchActivity 等事务全是往这个队列里塞消息。所以主线程的 loop 一旦退出应用就结束，loop 里也不能做耗时活——队列里所有消息（输入、绘制、生命周期）都会被堵住，这就是 ANR 的来源之一。

## 失分点（这题最容易栽的三处）

- **说 MessageQueue 是普通 FIFO 队列**：错。它按 when 排序，延迟消息靠插入位置实现；队首没到期时 next() 阻塞等待，不是先到先得。
- **漏 epoll**：只讲「loop 死循环取消息」会被追问「没消息时 CPU 不爆吗」。答出 nativePollOnce / epoll 阻塞 + nativeWake 唤醒，才算讲透。
- **子线程只 prepare 不 loop**：prepare 只是建 Looper 和队列，不 loop 消息永远不处理；loop 之后的代码在 quit 前执行不到。子线程用完记得 quitSafely() 退出，避免线程泄漏。

## 追问预备

- **Handler 内存泄漏怎么来的？** 非静态内部类 Handler 隐式持有 Activity 引用，延迟消息在队列里持有 Handler，Activity 销毁后消息没到期就一直被引用，GC 不掉。解法：静态内部类 + WeakReference，或 onDestroy 时 removeCallbacksAndMessages(null)。
- **Message 为什么用 obtain()？** Message 有对象池（sPool，默认上限 50），obtain 从池里取、recycle 回池，减少频繁创建的 GC 压力。
- **IdleHandler 是干什么的？** MessageQueue 空闲时回调，适合做不紧急的初始化；主线程首帧后做延迟初始化常用它。

## 背诵关键词

ThreadLocal 存 Looper（一线程一）→ Looper 持 MessageQueue（when 排序单链表）→ Handler 入队设 target → loop() next() epoll 阻塞取消息 → dispatchMessage 回到 Handler → 子线程先 prepare 再 loop、主线程 ActivityThread 已备好。`,
  },
  {
    date: "2026-12-29",
    topic: "应用启动流程",
    question: "从点击桌面图标到界面显示，Android 应用的完整启动流程是怎样的？（Launcher / AMS / Zygote / ActivityThread）",
    answer: `## 先说结论

整条链一句话：**Launcher 通过 Binder 调 ATMS 的 startActivity → ATMS 发现目标进程不存在，请 AMS 经 Zygote 用 socket fork 出新进程 → 新进程 ActivityThread.main 里 attach 回 AMS 完成双向握手 → AMS 回调 bindApplication，跑 Application.onCreate → ATMS 下发 LaunchActivity 事务，Activity 走 onCreate / onStart / onResume → ViewRootImpl 完成首帧 measure / layout / draw，SurfaceFlinger 合成上屏。**

## 分步拆解

### 1. Launcher 发起启动（Binder）

点击图标后，Launcher 调用 **startActivity**，经 Binder 进入 system_server。注意接电话的不是 AMS 本人：Android 10 起 Activity 启动相关职责从 AMS 拆到 **ATMS（ActivityTaskManagerService）**，入口是 IActivityTaskManager，内部由 ActivityStarter 做参数校验、Intent 解析、任务栈（Task / ActivityRecord）决策，先把目标 Activity 的记录建好，再看它所属进程在不在。

### 2. 进程不存在 → Zygote fork（socket，不是 Binder）

冷启动时进程不存在，ATMS 请 AMS 拉起进程：AMS 的 startProcessLocked 最终走 Process.start，通过 **LocalSocket 连接 /dev/socket/zygote**，把 uid、gid、进程名等参数写给 Zygote，Zygote fork 出子进程并做 specialize（设置 uid/gid、seccomp、挂载命名空间、关闭多余 fd），然后跳进 ActivityThread.main。

为什么不用 Binder？Zygote 是单线程、且 fork 前预加载了大量 Framework 类和资源；Binder 需要线程池，多线程进程 fork 后子进程只保留调用 fork 的线程，锁和线程状态会出问题。所以 Zygote 只用一条 socket 通道收命令，fork 出来的子进程再自己起 Binder 线程池。顺带答预加载：fork + 写时复制（COW）让每个应用进程共享预加载的类和资源页，这是 Android 应用启动快、内存省的根基。

### 3. attachApplication：新进程回头报到（Binder）

ActivityThread.main 先 Looper.prepareMainLooper()，然后 **attach(false)**：通过 Binder 调 AMS 的 **attachApplication**，把自己的 ApplicationThread（IApplicationThread 的 Binder 桩）交给 AMS。这一步最容易漏——它是一次双向握手：AMS 由此知道「这个 pid 的进程活了、回调通道在这」，并把之前挂起的启动请求和它对上。注意 attachApplication 仍归 AMS 管（进程管理没拆走），拆走的只是 Activity / Task 管理。

### 4. bindApplication → Application.onCreate

AMS 在 attachApplication 里回调应用进程的 **bindApplication**：ActivityThread.handleBindApplication 里先 LoadedApk.makeApplication 创建 Application 实例，**先安装 ContentProvider，再调 Application.onCreate**（所以 Provider.onCreate 比 Application.onCreate 更早，面试常挖这个顺序）。这一步全在应用主线程，Application.onCreate 里做重活会直接拖慢冷启动。

### 5. LaunchActivity 事务 → Activity 生命周期

进程就绪后，ATMS 的 realStartActivityLocked 通过 ApplicationThread.scheduleTransaction 下发 ClientTransaction（内含 LaunchActivityItem + ResumeActivityItem）。应用主线程 handleLaunchActivity：Instrumentation.newActivity 反射创建 Activity，Activity.attach 里创建 PhoneWindow 并关联 WindowManager，然后依次 **onCreate → onStart → onResume**。等待期间 WMS 会先贴一张 StartingWindow（启动闪屏窗）盖住黑屏，首帧好了再撤掉。

### 6. 首帧绘制上屏

onResume 后 ViewRootImpl.setView 把 DecorView 挂上，scheduleTraversals 触发 **measure → layout → draw**，硬件加速下绘制命令经 RenderThread 提交 GPU，BufferQueue 把帧交给 **SurfaceFlinger** 合成显示。界面真正可见是这一步完成之后——所以「onResume 了」不等于「用户看见了」。

## 冷 / 温 / 热启动，一句带过

- **冷启动**：进程不存在，走上面全流程（fork + Application + Activity）。
- **温启动**：进程在、Activity 被销毁重建（如返回键退出后重进、配置变更），省掉 fork 和 Application 创建。
- **热启动**：进程和 Activity 都在，只是从后台切回前台，基本只走 onRestart / onStart / onResume。

## 失分点（这题最容易栽的三处）

- **说 Zygote 走 Binder**：错。AMS → Zygote 是 socket（/dev/socket/zygote），Binder 只出现在 Launcher → ATMS、attachApplication、scheduleTransaction 这些环节。能顺手说清「为什么不用 Binder」（多线程 fork 危险），是加分项。
- **漏 attach**：只讲 fork 完直接 onCreate 是断链的。attachApplication 是进程向 AMS 报到、递交回调通道的握手，没有它 AMS 不知道进程活了，后面的 bindApplication 和 LaunchActivity 都无从下发。
- **AMS / ATMS 不分**：Android 10 后 startActivity 的入口是 ATMS（Activity / Task 管理），AMS 管进程、广播、Service 等；attachApplication 仍走 AMS。老版本全归 AMS，答题时先报版本分界，再分工。

## 追问预备

- **为什么要 Zygote 预加载？** Framework 类、资源、字体等每个应用都要用，预加载一次、fork 时 COW 共享，省内存也省启动时间；代价是 Zygote 本身不能随便多线程。
- **Application.onCreate 和 ContentProvider 谁先？** Provider 先。handleBindApplication 里先 installContentProviders，再 callApplicationOnCreate。
- **点击图标到 onCreate 之间卡顿怎么查？** 分段看：进程 fork 慢看 Zygote / specialize，attach 后慢看 Application 与 Provider 初始化，Activity 起来后慢看首帧布局与绘制；用 logcat 的 ActivityTaskManager Displayed 时间和 systrace 分段定位。

## 背诵关键词

Launcher startActivity → ATMS 建 ActivityRecord → AMS startProcess → Zygote socket fork → ActivityThread.main → attachApplication 双向握手 → bindApplication（Provider 先于 Application.onCreate）→ scheduleTransaction → onCreate / onStart / onResume → ViewRootImpl 首帧 → SurfaceFlinger 合成。`,
  },
];

export const DAILY_EXCLUDED: DailyExcluded[] = [];
