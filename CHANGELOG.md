# Changelog

## v2.2.1 (2026-12-25)

- 兼容声明覆盖 DSH 0.3.x 和 `0.4.0-alpha.1`。
- 新版 DSH 的 DeepSeek API Key 和账号线路按宿主注册的地址分流。账号模型由宿主发现，连接测试使用宿主的模型适配器和认证。
- 连接测试的代理标记按已安装 dispatcher 对目标地址的分流决定计算，覆盖同一地址下的多个模型和本机直连。
- 一次性请求体跳过传输层重试，保留上游 429 或 5xx 响应，修复 Node `fetch` 的 `UND_ERR_REQ_CONTENT_LENGTH_MISMATCH`。
- 设置 bridge 优先使用 `dsh-proxy` 文档，新版插件管理器通过插件详情页展示设置。
- DeepSeek API Key 和账号线路均通过宿主发现模型，目录不可用时显示诊断提示。无法解析的宿主线路保留未解析状态，连接测试区分 API Key 无效、账号登录过期和超时。

## v2.2.0 (2026-11-28)

**正式版：DSH 下限抬到 0.1.7（破坏性）+ 兼容性复核到 0.2.3-alpha.3 + 文档与残留代码清理。** 0.1.0–0.1.6 用户请留在 `@anpiluo/dsh-proxy@2.1.x`。

### 破坏性变更（相对 2.1.x）

- **不再支持 DSH 0.1.0–0.1.6**。该区间缺少 `configForms` 服务与 `plugins.item` 根列表槽，且由内置「模型列表」页之外的写者管理 `inputModalities`。低于下限时宿主半边打一条明确日志后保持不介入（不崩、不装 dispatcher），客户端不再注册旧槽位。
- **新增 `engines.dsh: ">=0.1.7-0 <0.3.0"`**：DSH ≥ 0.2.1-alpha.4 会在**安装/启用**时读它判定兼容，低于下限的宿主将无法安装本插件（此前是运行时日志不介入）。下界写 `-0` 因为 semver 的 `>=0.1.7` 不把预发布算在内，会把已实测通过的 `0.1.7-rc.2` 判为不满足；上界 `<0.3.0` 预留未来破坏性升级的拦截。注意 npm 自身只校验 `engines.node`。
- **`multimodalModels` 配置项与整个多模态镜像特性删除**：≥ 0.1.7 由 DSH 自己的「模型列表」设置页拥有输入类型，两个写者会互相覆盖。设置卡改为一行提示，指明去官方页配置。已保存的 `multimodalModels` 字段会被**静默忽略**（不报错、不清洗），无迁移动作。

### 兼容性

- **复核到 DSH 0.2.3-alpha.3**：在隔离 `DSH_HOME` + 独立端口上真机挂载 0.2.1-rc.5 / 0.2.2-rc.5 / 0.2.3-alpha.3 三代宿主，设置文档 describe/mutate 往返、`loader/volatile-update` 驱动的 dispatcher 重建、全局 dispatcher 归属、设置桥 `/models`、client bundle 的 5 个 externals、chevron 属性查找链全部通过；单测 106/106、client 17 项。
- **0.2.3-alpha.2 起客户端有三处硬变更，本插件均不受影响**（已实测）：`ui-slots`/`ui-primitives`/`ui-dockkit` 改为 `immediately` 动态包（浏览器 `require` 包根仍等价 `<pkg>/client`，externals 继续可解析）；React 18.3 → 19.3（本插件无 `defaultProps`/`findDOMNode`/`ReactDOM.render`，`useRef` 已传参，用真实 React 19.3.1 渲染真实 bundle 的 summary/page 两视图通过）；每个 Slot 新增必需 `useTheme` 标准 prop 且 list 槽多一层 `[data-slot-item]` 行根（本插件不使用 `useTheme`、不依赖出口直选）。

### 清理与修正

- **文档**：README 移除已删的多模态小节与「多模态已开启」测试输出，设置页路径改「插件 → 模型代理」，槽位名 `settings.plugin.item` → `plugins.item`，开头支持声明改 ≥ 0.1.7；`cordis.patch.yml` 头注释从 v2.1.0/0.1.2–0.1.6 更新为 v2.2.0/0.1.7 下限，删 `multimodalModels` 说明并**补上遗漏的 `directFailoverTimeoutMs`**（v2.1.1 新增的配置项此前未记录）。
- **死代码**：删除 `lib/connection-test.js` 中恒为 `false` 的 `isMultimodal()` 及其结果字段 `multimodal`（连同 `TestResult.multimodal` 类型与前端读取）、未引用的 locale 键 `multimodalBadge`。
- **类型层**：`ProxyModelCard` 的属性类型改为结构声明，不再引 `@deepseek-ai/dsh-client-ui-settings-plugins` 的 SlotMap 合并（该 devDependency 因此无人引用，一并移除）。
- **发布元数据**：`files` 白名单补 `CHANGELOG.md`（此前装机用户看不到变更说明）；lockfile 根版本从 2.1.0 同步到 2.2.0。

## v2.2.0-alpha.1 (2026-10-25)

**支持范围收窄（破坏性）+ 相应删码：DSH 下限抬到 0.1.7。** 预发布版本，未打正式版号；0.1.x 用户请留在 `@anpiluo/dsh-proxy@2.1.x`。

- **支持范围变更**：0.1.0–0.1.6 不再支持。判据（已逐版本实测）：0.1.7-rc.2 是第一个同时具备 `configForms` 服务、`plugins.item` 根列表槽、volatile Config 文档模型，且由内置「模型列表」页接管 `inputModalities` 的版本。低于下限时宿主半边打一条明确日志后保持不介入（不崩、不装 dispatcher），客户端不再注册旧槽位。
- **删除多模态镜像（整个特性）**：`multimodalModels` 配置项、宿主侧 `syncMultimodal`（约 180 行：向 pi-ai 的 `models[].input` 与 deepseek 的 `models[].inputModalities` 回写）、以及设置卡里的整块多选 UI 全部移除。原因：≥ 0.1.7 由 DSH 自己的模型列表页拥有输入类型，两个写者会互相覆盖。设置卡改为一行提示，指明去官方页配置。
- **删除客户端旧世代路径**：`settingsScope.bind()` 分支、`isBinderFace`、旧 keyed 槽 `settings.plugin.item` 的注册与其 `ui-settings-plugins` 类型依赖。设置文档固定经 `configForms` 按 loader entry id 寻址；服务尚未就绪时仍回落到本包回环桥（不 throw）。
- **删除宿主旧世代路径**：`settings.register()` / `scope.watch()` 分支与 `volatileDocumentSeam` 适配器（仅用于把新服务投影成旧形状）全部移除；热更新改为直接订阅 `loader/volatile-update` 后重读 live accessor。`lib/index.js` 881 → 约 640 行。
- 保留：`live()` 里 `extra('volatile', true)` 的兜底——它防的是依赖树里被提升的**旧 schemastery 副本**，不是宿主代际，故不算旧版支持。
- 测试：删除 `test/multimodal-mirror.test.js`；`settings` / `retry-mirror` / `volatile-settings` 的夹具改为新契约（假 seam 去掉 `register`，live 更新改由 `loader/volatile-update` 驱动，写操作落在 apply 拿到的同一份 config 上）；新增「≤0.1.6 风格宿主被明确拒绝」用例。`client-build` / `client-shape-check` 改为断言**旧槽位已消失**。单测 106/106、client 17 项。

## v2.1.1 (2026-10-25)

**DSH 0.2.1 兼容复核 + 直连回退在真实网络下不触发的修复 + 多模态开关按宿主能力隐藏。** 无配置迁移。

- **修复（重要）：直连失败自动回退在真实网络下大多不触发**。原判定是「传输错误码白名单」，而真实 undici + 真实代理实测显示，真实世界的直连失败根本不是白名单里那几种：

  | 失败形态 | 真实错误码 | 旧行为 |
  |---|---|---|
  | 连接被拒 / DNS 失败 | `ECONNREFUSED` / `ENOTFOUND` | ✓ 回退 |
  | **TCP 连上但无响应（黑洞）** | `UND_ERR_HEADERS_TIMEOUT` | ✗ 不回退 |
  | **握手期干扰（TLS）** | `ERR_SSL_*` / `ERR_TLS_*` / `EPROTO` | ✗ 不回退 |

  已有 smoke 只覆盖「连接被重置」，因为那是本地最容易复现的一种，于是「能回退的两种恰好是测试覆盖的两种」。现改为**精确黑名单**：只排除请求本身有错（`UND_ERR_INVALID_ARG` 等）、用户取消（abort）、调度器已销毁（`UND_ERR_DESTROYED`），其余「响应头之前发生的调度失败」一律给一次代理重放。
  同时新增 `directFailoverTimeoutMs`（默认 30000 ms，仅 GET/HEAD）：黑洞路由原本要等 undici 默认 **300 秒**响应头超时才回退，交互式请求早被放弃——这正是「看起来没生效」的主因。慢速 POST 绝不被切断（非流式模型先「想」再答，切断会把一个正常请求换成一次重放）。
- **多模态开关按宿主能力隐藏**：dsh ≥ 0.1.7 起模型输入类型由内置「模型列表」设置统一管理（`@deepseek-ai/dsh-client-ui-settings-models` 持有 `inputModalities`），宿主侧镜像此前已让位，但设置卡仍显示那个开关——点了没有任何效果。现该宿主上替换为一行说明（`multimodalOwnedHint`），不再提供无效控件；≤ 0.1.6 行为完全不变。
- **DSH 0.2.1 兼容复核**（latest `0.2.1-rc.2`、next `0.2.1-rc.3`、alpha `0.2.1-alpha.5`）：`cordis-plugin-loader` 1.0.6 仍发 `loader/volatile-update`；`dsh-settings` 仍以 `volatileForm`/`isVolatile` 工作且无 `register`；`plugins.item` 仍按 `summary`×2 + `page` 渲染、`configForms.get/describe` 未变；primitives 只剩 `IconChevronDownOutlineRegular`（上轮的属性查找链正好命中，无改动）。**注意**：0.2.1 起 `dsh-client-ui-primitives`/`dsh-client-store`/`dsh-client-ui-slots` 不再作为 npm 包发布，但模块 id 仍存在于宿主自己的 client bundle 中，本包 bundle 的 externals 照旧可解析（已复核 0.2.1 产物）。

**适配 DSH 0.1.7 / 0.2.0 的设置机制重构，并修复本插件在新宿主上必然启动失败的问题。** 用户现有配置（`llm-proxy` 命名空间文档、已保存的代理选择）无需迁移。

- 测试：单测 **111/111**（新增回退分类用例：TLS 握手失败、`UND_ERR_HEADERS_TIMEOUT`、请求侧错误不回退、`deadlineFor` 只给 GET/HEAD、挂死 GET 到期回退、挂死 POST 绝不切断）；`test:smoke:failover` 增**黑洞直连**真机用例（accept 后不回包 → 到期回退，代理恰好命中一次）；`test:client` 17 项（增多模态提示与期限字段断言）。

## v2.1.0 (2026-09-29)

- **修复（严重）：客户端在 DSH ≥ 0.1.7 上打开详情页崩溃**。卡片折角图标此前按名字导入 `IconChevronDownOutline14`，而 `@deepseek-ai/dsh-client-ui-primitives` **在 0.1.7 删除了该导出**（改名 `IconChevronDownOutline` / `…Regular` / `…Medium`）。构建期 devDependency 锁在旧世代（`0.1.0-rc.7`，仍有旧名）→ 构建与类型检查全绿；运行时用的是**宿主那份** primitives → 该绑定为 `undefined` → React 抛 `Element type is invalid`，模型代理详情页整个渲染失败（列表摘要行不受影响，宿主侧代理路由也不受影响）。现改为在宿主模块对象上**按属性名查找**（`chevron.tsx`：`…14` → `…Regular` → `…Medium` → `…Outline`），并以**本地内联 SVG 兜底**——未来再改名只会退化成图标外观差异，不会再是白页。同批核对了其余运行时外部符号：`@deepseek-ai/dsh-client-store` 的 `createSnapshotStore`（0.1.2/0.1.7/0.2.0 均在）、`@deepseek-ai/cordis` 的 `Service`（4.0.4 在）均无漂移。
- **修复（严重）：客户端在 DSH ≥ 0.1.7 上启动失败**。0.1.7 删除了 `settingsScope` 服务，而客户端把它放进了**硬 `inject`**——cordis 对已消失服务的硬注入会让该 fiber 永远 pending，宿主启动审计只报「某插件无错误文本」，表现即 renderer boot failed / 插件静默不生效。现改为**动态解析**设置服务，`inject` 只保留 `slots`/`locale`：
  - DSH ≥ 0.1.7：官方 `configForms` 服务，按 **loader entry id `dsh-proxy`** 取设置文档；
  - DSH 0.1.2–0.1.6：`settingsScope.bind({ namespace: 'llm-proxy' })`（原路径不变）；
  - 两者都不可用：回落到本包回环桥（不再 throw，`bind()` 不再会连带整插件挂掉）。
  页面同时注册到两代槽位：旧 keyed `settings.plugin.item`（key 保持命名空间 `llm-proxy`）+ 新根列表 `plugins.item`（id 为 entry id `dsh-proxy`、`order: 50`），一条 bundle 两代通用。
- **宿主半边适配新的设置文档模型**。0.1.7 起 `settings.register()`/`watch()` 不存在，设置文档由插件 `volatile()` 后的 Config 派生、按 loader entry id 寻址，写入由 loader **就地提交**到 live accessor 并触发 `loader/volatile-update`。新增 `volatileDocumentSeam` 把新服务投影成旧的「读 + 监听」面（`describe`/`mutate` 原样透传），使 install/热更新/桥接逻辑两代共用一套；Config 全字段 `live()` 包裹（`Schema#volatile` 缺失时自动降级并 warn 一次），新增 `fieldValue()`/`plainProxyConfig()` 统一读取 live accessor 与普通值。
- **与官方 `@deepseek-ai/dsh-http-proxy` 协作（不再旁路宿主出站策略）**。宿主自 0.1.3 起在插件加载前就装好官方全局 dispatcher（读 `HTTP_PROXY`/`HTTPS_PROXY`）。插件此前用私有 `Agent` 承接**直连**路径，等于静默丢弃部署自身的出站策略。现直连路径**链接**到被自己替换掉的宿主 dispatcher（借用语义：绝不被 close/destroy），插件只接管「走代理的模型」的 host。fork 特有的**直连失败回退 + 负缓存**保持不变（未采用上游 v1.4.0「把策略交给官方层、去掉自身引擎」的做法，那会丢失回退能力）。
- 合并上游 v1.3.0 两项：`trustedOrigins` 反向代理白名单（新增同名 Config 字段，桥接仍强制同源校验，支持 getter 以便热更新生效）；`normalizeProxyEndpoint`（`proxyHost` 接受整条 URL，不再拼出 `http://http://host:7897`）。
- **多模态镜像在 DSH ≥ 0.1.7 主动让位**：官方模型设置页自己拥有 `inputModalities`，两个写者会互相覆盖；新宿主上镜像停用并打一行日志（`owns model input modalities`），≤ 0.1.6 行为完全不变。
- **第三方评审追加修复（同版本发布前折入）**：
  - **宿主 primitives 导出漂移**（见上条「客户端在 DSH ≥ 0.1.7 上打开详情页崩溃」）：本插件全部运行时外部符号已逐一核对，只有该图标漂移。
  - **`normalizeProxyEndpoint` 的裸 `host:port` 双端口 bug**。此前只有带 scheme 的分支走 `URL` 解析，于是从代理客户端复制出来的 `10.0.0.9:1080` 被拼成 `http://10.0.0.9:1080:7897`（`[::1]:1080` 同样），也就是**每个经代理的请求都打不通**——而这恰好是该 helper 存在的意义所在的粘贴形式（原有 4 个用例只覆盖裸 host / 完整 URL / socks5，漏了这一类）。现三种形状统一走 `URL` 解析：内嵌端口优先于配置端口，方括号 IPv6 正确保留。
  - **`proxyHost` 填 socks5 会装错 agent**。undici 的 `ProxyAgent`（只会 HTTP CONNECT）**接受** socks5 URL 且构造时不报错，因此 `socks5://…` 会装上一个人为「配置成功」、却在**每个请求时**才失败的代理——静默且难查。现按 scheme 分派：`socks5:`/`socks:` → `Socks5ProxyAgent`（与 `failoverProxy` 既有做法一致，README 里 socks5 的说法这才成立），其余 → `ProxyAgent`；undici 副本不导出 `Socks5ProxyAgent` 时明确 warn 并停用代理，不装坏 agent。
  - **新槽位的 summary 渲染此前吐出了整张交互卡片**。DSH ≥ 0.1.7 的插件页对同一槽渲染三次：列表行描述与详情页头部各一次 `{ view: 'summary' }`、详情页主体一次 `{ view: 'page', form }`。此前一律输出 `<li>` + 折叠按钮，结果是宿主列表项里再套一层 `<li>`，且点击它只展开表单、丢掉宿主的打开动作。现 `view: 'summary'` 渲染为**内联一行摘要**（`端点 · N 个模型走代理`，未就绪时回落静态说明），只有 page 视图与 ≤ 0.1.6 的 keyed 槽位渲染卡片。宿主 page 视图附带的 `form` 是 `{ state, mutate }` **投影**（无 subscribe/set/unset），故绑定仍由插件自己经 `configForms` 完成（可订阅 + set/unset/recover）。
  - **设置文档绑定时机（时序敏感）**。`ctx.get()` 无法区分「服务未提供」与「provider fiber 尚未激活」，此前在 `apply()` 里就绑定：若 `configForms` 的 provider 稍后激活，会话会静默锁到回环桥。现改为在**槽位声明回调里**懒绑定——声明该槽的包此时必然已就绪，且仍早于任何渲染。
  - 复核结论（不改代码）：评审提到的「`socks5` 会在 ProxyAgent 构造时抛」经实测**不成立**（构造正常、请求时才失败，故按上面第 2 条处理）；`failoverProxy` 的 socks5 路径本就正确。
- 测试：新增 `test/volatile-settings.test.js`（新宿主路径 4 例：live accessor 解包、seam 适配、apply 装/热更新/镜像让位、describe 抛错回落）；**新增 `test/client-chevron.test.js`（6 例，唯一跑在真实构建产物上的用例）**：用桩模块加载器把 `lib/client.js` 当宿主那样加载，按两代宿主各自的 primitives 导出形态驱动真实 `apply()`+渲染，断言旧宿主用旧名、新宿主用新名（而非 `undefined`）、未知改名退化为内联 SVG，以及 summary 视图必须是内联内容、page 视图才是交互卡片——该类「宿主包导出漂移」此前完全测不到。反向对照已做：把上一版已提交的 bundle 换回来跑，本文件挂 3 例（含新宿主下图标为 `undefined` 那条）。`test/routing-dispatcher.test.js` 补端点归一化与「借用 dispatcher 不被关闭」3+3 例，并新增裸 `host:port`、方括号 IPv6、socks5 走到 SOCKS agent（含真实 dispatch 归属）4 例；`test/settings.test.js` 补 `trustedOrigins` 信任与同源护栏用例。`test/client-shape-check.mjs` 修正早已过时的 bundle id 断言并补新版槽位/服务/summary 视图/懒绑定断言，且接入 `npm run test:client`（CI 现在会跑）。全套 106/106。
- 依赖：`@deepseek-ai/schemastery` `^3.18.1` → `^3.18.4`（`Schema#volatile` 的起始版本）。
- 版本 2.1.0（minor：新增配置项 + 宿主适配；无破坏性 API 变更——两代宿主同一份产物）。lock 同步。

## v2.0.3 (2026-09-07)

- **修复：与上游包并存时启动崩溃**（`duplicate loader entry id: llm-proxy`）。根因：`cordis.patch.yml` 显式声明 loader entry `id: llm-proxy`，而同源的上游 `@superfish058/dsh-llm-proxy` 用同一 id——两个包同时装在 profile 时 insert 条目撞车，`dsh web` 无法启动。**loader entry id 改为 `dsh-proxy`**（与 npm 包名对齐）。
- **cordis 插件名同步更名**：`export const name` `dsh-llm-proxy` → `dsh-proxy`；全部日志前缀、设置卡标题、README 示例同步；桥接路由随迁为 `/api/dsh-proxy/settings`（宿主侧与客户端 bundle 同步更名，内部 API）。
- **刻意不变**：settings namespace 仍是 `llm-proxy`——它是已保存配置的持久化键，改名会让现有用户设置失效。
- 已知注意：改 id 后与上游包**并存仍不被支持**——loader 不再冲突，但两个插件会各自注入全局 dispatcher（代理链叠加）。两者只应装一个。

## v2.0.2 (2026-09-06)

- **修复：客户端设置卡在 DSH ≥ 0.1.2-rc.1 上无法加载**。宿主把客户端快照存储引擎从 `@deepseek-ai/dsh-client-runtime/client` 迁到了新模块 `@deepseek-ai/dsh-client-store`（web bundle 的 seed 模块表：`react` / `react/jsx-runtime` / `react-dom` / `react-dom/client` / `@deepseek-ai/cordis` / `@deepseek-ai/dsh-client-store` / `@deepseek-ai/dsh-client-ui-slots` / `@deepseek-ai/dsh-client-ui-primitives`），旧 id 在 0.1.2-rc.1 上不存在，插件 bundle 运行时 `require` 它会直接 throw——设置卡加载失败。现改从 `@deepseek-ai/dsh-client-store` import（新包的 exports map 没有 `./client` 子路径，必须用裸标识符），重建 `lib/client.js` 后 bundle 的 5 个外部依赖全部落在 seed 表内。`createSnapshotStore` 返回面（`getSnapshot`/`subscribe`/`update`/`set`）两版逐行同构，客户端逻辑零改动。**客户端要求宿主 ≥ 0.1.2-rc.1；宿主半边（dispatcher/桥接）继续兼容 0.1.0-rc.7+。**
- **修复：`SettingsConflictError` 跨副本失效**。插件 import 自己 node_modules 里的 dsh-settings 副本，宿主 seam 抛的是宿主副本的类——`instanceof` 跨副本永远 false，真冲突会被错映射成 `settings-rejected`。现改为结构化检测（`error.name === 'SettingsConflictError' || error.code === 'SETTINGS_CONFLICT'` 双标记：两版实现均在构造器设置 `name`、以类字段携带 `code`），并移除对 `@deepseek-ai/dsh-settings` 的运行时 import（`settingsNamespace` 同样本地化：同一 kebab-case 正则 `/^[a-z][a-z0-9-]*$/`）。0.1.2-rc.1 已不导出 `settingsNamespace`，这一改动同时消除了未来 npm dedupe 提升副本版本时的加载崩溃风险。新增跨副本回归测试（含仅 `code` 标记的 belt-and-suspenders 用例，带无标记负控）。
- **pi-ai 目录声明为可选 peer**（`peerDependenciesMeta.optional`）。有意不用 `optionalDependencies`：那会真实安装一份与宿主不同的 pi-ai，模型目录反而可能与官方选择器漂移；可选 peer 只声明契约，运行时继续解析宿主安装的副本（实测 0.84.4 经 `providers/all` exports map 可用）。
- **CI 补全**：`ci.yml` 增加 `npm run typecheck`、两套端到端 smoke、`externals-check`（外部依赖必须落在宿主模块表内——正是本次 0.1.2 断点的回归门）与 `test:client`；`publish.yml` 发布前加 typecheck。`externals-check` 补上失败退出码（此前只打印不退出，CI 门是装饰性的）；`@deepseek-ai/dsh-settings` 从生产依赖移到 devDependencies（C 修复后 `lib/` 已无任何运行时 import，仅测试夹具使用）。
- 已知噪音（不入合并前置）：`lib/client.js` 的 `//#region` 折叠注释含构建机绝对路径（tsdown CSS 模块虚拟 id 的固有行为），换机器重建会产生一行注释 diff；非运行时代码，不影响功能。
- 版本 2.0.2，lock 同步。

## v2.0.1 (2026-09-06)

- **修复：插件卸载后全局 fetch 悬空（teardown）**。`setGlobalDispatcher()` 在 undici 8.x 返回 `undefined`，v2.0.0 的 `previous = setGlobalDispatcher(next)` 因此把 `undefined` 当成了「插件安装前的 dispatcher」：dispose 时 `setGlobalDispatcher(undefined)` 抛 `InvalidArgumentError` 被吞掉，全局 dispatcher 仍指向插件已销毁的栈——宿主进程里之后的**所有** fetch 都会失败，直到重启（插件热重载 / 停用即触发）。现在首次 install 用 `getGlobalDispatcher()` 显式捕获原 dispatcher，teardown 精确还原。
- **修复：响应已开始后的直连失败不再重放**。直连路径在 `onResponseStart` 之后（流式响应进行到一半）发生传输层失败时，failover 层此前会经代理重发整个请求，导致一次 dispatch 向下游投递**两份**响应（重复 `onResponseStart`/data）。现在与 undici `RetryHandler` 一致，用 `headersSent` 守卫直接传播错误（`lib/failover-dispatcher.js`）。
- **改进：保存设置不再掐断进行中的流式请求**。被替换的旧 dispatcher 栈改为优雅退役：立即 `close()`（在途请求在旧栈上正常跑完，新请求走新栈），10 分钟宽限期后才强制 `destroy()` 兜底回收卡死的连接。插件卸载（dispose）仍是立即 destroy——此时语义就是「断开」。
- 新增回归测试：`test/installer.test.js`（teardown 还原原 dispatcher、优雅退役、空 teardown 无副作用）；`test/failover-dispatcher.test.js` 新增「mid-response 失败不回退、下游只收到一份响应生命周期」用例。

## v2.0.0 (2026-09-06)

- **包更名**：npm 包名从 `@superfish058/dsh-llm-proxy` 改为 `@anpiluo/dsh-proxy`（本仓库 fork 自上游 v1.1.0，安装命令相应变为 `dsh plugin --profile web add @anpiluo/dsh-proxy` 或 `github:leg-anpiluo/dsh-proxy#v2.0.0`；client bundle ID 同步更名，设置卡加载不受影响）。
- **直连失败自动回退（failover）**：未走代理的请求（网络搜索、web_fetch、国内模型 API——一切走全局 fetch 且不在「走代理的模型」里的目标）在直连传输层失败（连接拒绝 / DNS 失败 / 超时 / 连接重置，响应未开始）时，自动经代理重发一次（`lib/failover-dispatcher.js`）。走代理的模型不受影响——它们没有直连路径可回退，主代理挂了错误直接暴露，不会被同一个死代理二次重试。默认开启，回退端点默认复用主代理（`proxyHost:proxyPort`），也可用 `failoverProxy` 指定专用回退地址（支持 `http://`、`https://`、`socks5://`，SOCKS5 走 undici 8 原生 `Socks5ProxyAgent`）。该功能吸收了 dsh-proxy-switch 插件的核心场景，且在 dispatcher 层实现（TLS 校验正常、连接池复用、无手写 body 重放）。
- **失败主机负缓存（negativeCacheTtlMs）**：某地址直连失败、经代理成功后，在 TTL 窗口内（默认 60s）后续请求直接走代理，不再重复支付直连超时；窗口内一次直连成功即清除条目，直连恢复可自动切回。设为 0 则每次请求都先试直连。
- **重试分工收窄**：`RetryAgent` 的传输层错误码从 9 个收窄为 `ECONNRESET` / `EPIPE` / `UND_ERR_SOCKET`（连接已建立后的中途断开）；CONNECT 级失败（ECONNREFUSED / ENOTFOUND / 超时等）归 failover 层处理，避免死路径被「重试 3 次 × 回退 1 次」放大锤打。429/5xx 重试语义不变。
- **设置卡「直连回退」分区**：新增 `failoverEnabled`（开关）、`failoverProxy`（回退地址，留空复用主代理，格式校验 http/https/socks5）、`negativeCacheTtlMs` 三个配置项，保存即生效；开关关闭时子表单置灰。
- dispatcher 栈变为 `RetryAgent(FailoverDispatcher(RoutingDispatcher))`，日志相应更新；`RoutingDispatcher` 仅重构出 `routeOf()`（行为不变，原 11 个路由测试原样通过）。
- 新增测试 `test/failover-dispatcher.test.js`（21 个用例，fake undici shim）与 `test/failover-smoke-test.mjs`（12 项端到端检查，真实 undici + 本地双服务器：直连存活、直连死亡回退、负缓存命中与过期、禁用回退、流式 body 不回退）。

## v1.1.0 (2026-08-24)

- **测试连接**：走代理的模型列表每行新增「测试连接」按钮。宿主侧新增 loopback 桥接端点 `POST /api/dsh-llm-proxy/settings/test`，对被勾选模型发一个最小 `chat/completions` 探测请求（走插件自己的全局 dispatcher，即真实代理路径），返回 HTTP 状态 / 耗时 / 是否经代理 / 多模态是否开启；网络超时、认证失败、限流、服务端错误都有明确提示（`lib/connection-test.js`）。
- 凭据不出宿主机：探测请求的 `Authorization` 头在宿主侧组装，卡片只收到结构化结果字段。
- 客户端卡片每行显示 ✓ 连接成功（状态 · 耗时 · 经代理/直连 · 多模态）或 ✗ 连接失败（原因），新增 zh/en 文案与样式。
- **测试连接可靠性修复**：
  - `findTestTarget` 改为基于 `listModels` 匹配，设置卡 UI 能勾选的模型测试必然可解析；`llm-deepseek` 为空文档（`llm-deepseek: {}`）时回退官方内置目录（默认 `https://api.deepseek.com` + `DEEPSEEK_API_KEY`），官方 DeepSeek 模型不再报「未找到模型」。
  - 测试失败时读取并脱敏显示提供方响应 body（截断 2KB），HTTP 400/401/… 直接给出真实原因而不是只有状态码。
  - 探测请求 `max_tokens` 从 1 调整为 8：B.AI 等提供方要求 `max_tokens > 2`，旧值会返回 HTTP 400。
  - 新增 `lib/deepseek-official.js` 共享 llm-deepseek 官方默认（baseURL / apiKeyEnv / 内置模型目录），`listModels` / `findTestTarget` / `resolveProxyHosts` 三处统一回退。
  - 设置卡文案精简：测试连接提示（小字，注明「走已保存配置、改勾选后先保存」）、走代理按 API 地址整组生效、多模态说明。
- 新增测试 `test/connection-test.test.js`（19 个用例）。

## v1.0.9 (2026-08-24)

- **多模态模型镜像**：新增设置项 `multimodalModels`。用户在设置卡「多模态模型」区勾选模型后，宿主侧 `syncMultimodal()` 会把 `[text, image]` 镜像写进所属 provider 命名空间（`llm-pi-ai` 的 `models[].input` 或目录型 `modelOverrides[].input`；`llm-deepseek` 的 `models[].inputModalities`），取消勾选自动还原官方默认；已声明为文本的模型发图不再被 `UNSUPPORTED_CONTENT` 拒绝（对应 B.AI / 官方识图模型）。
- 客户端卡片新增「多模态模型」区（`ProxyModelCard.tsx`）+ zh/en 文案 + 🖼 多模态徽章。
- **深色模式保存按钮修复**：主按钮文字色改用 DSH 官方主按钮一致的 `--dsw-alias-label-primary-foreground`（替换此前会让深色下偏灰的 `--dsw-alias-label-primary-inverted`），深色下文字从混浊的 `#353638` 修正为清晰近黑 `#0f1115`，与平台标准完全一致。
- **设置卡「一直加载中」修复**：`LlmProxySettingsBinder` 兼容层此前只在官方 scope 报告 `unavailable` 时才启动桥接兜底，且 `project()` 会把「官方仍 loading」直接透出——一旦官方 describe 镜像没有沉降出本命名空间的视图，卡片会永久停在「加载中」，即使桥接已经 `ready`。现改为只要官方不是 `ready` 就启动桥接，并在取值时优先任意已 `ready` 的来源（官方 → 桥接），构建时也先 `publish()` 一次，避免卡在初始 loading。
- 原生 `<select>/<input>` 深色模式修复（`color-scheme` + `body[data-ds-dark-theme]` 兜底）。
- 新增测试 `test/multimodal-mirror.test.js`（5 个用例）。

## v1.0.8 (2026-08-21)

- **深色模式修复**：客户端卡片 CSS 用了 7 个主题不存在的别名变量（`--dsw-alias-line-default` / `line-strong` / `accent-default` / `accent-strong` / `bg-subtle` / `danger-default` / `success-default`），深色模式下全部回退浅色硬编码，导致按钮文字浅色+浅底不可读、边框浅色刺眼；已替换为主题真实存在的变量（`border-l2` / `border-l3` / `state-business-primary` / `state-error-primary` / `state-success-primary` / `button-primary-fill` / `button-primary-hover` / `bg-layer-2`），主按钮文字色改用 `--dsw-alias-label-primary-inverted`（浅色=白字，深色=深灰字）

## v1.0.7 (2026-08-19)

- **rc.7 兼容修复**：官方 `settings.plugin.item` 槽位由 `list`（要求 `id`）改为 `keyed`（要求 `key`），注册参数同步改为 `key: 'llm-proxy'`，修复 rc.7 上「Failed to load plugins … keyed slot requires options.key」
- 构建依赖（`dsh-settings` / `dsh-client-*`）升至 `0.1.0-rc.7`，类型声明与 rc.7 运行时一致

## v1.0.6 (2026-08-19)

- 客户端卡片文案字典与官方 `settings.plugins` 规范对齐（小版本直发，未单独记录）

## v1.0.5 (2026-08-19)

- 客户端卡片文案字典与官方 `settings.plugins` 规范对齐（小版本直发，未单独记录）

## v1.0.4 (2026-08-19)

- npm 发布元数据：新增 `repository` / `publishConfig.access=public` / `author` / `homepage` / `bugs`
- README 新增 npm 安装方式（`dsh plugin add @anpiluo/dsh-proxy`）
- 新增 GitHub Actions CI（build + test）

## v1.0.3 (2026-08-19)

- pi-ai 目录回退：只配了 `apiKeyEnv`、未写 `models` 的 provider（如 `xiaomi`），模型列表从 pi-ai 内置目录补齐，与官方模型选择器同步
- retryPolicy 镜像：卡片 `retries`/`retryIntervalMs` 镜像进选中 provider 官方 `retryPolicy`，取消勾选自动还原

## v1.0.2 (2026-08-18)

- 冷启动 provider 命名空间未注册时的退避重试，不再需要手动「恢复默认再保存」

## v1.0.1 (2026-08-18)

- 客户端 bundle id 作用域化；精简中文 README

## v1.0.0 (2026-08-18)

- 首版：按模型走代理（Clash 等）+ 失败自动重试，设置页实时生效
