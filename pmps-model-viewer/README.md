# 永磁推进系统三维模型浏览器

更新时间：2026-12-09

## 1. 项目概述

本项目原名 Web CAD Viewer，是一个三维模型浏览工具，核心能力是加载本地三维模型文件，并在 Three.js 场景中完成浏览、聚焦、隐藏、材质查看和基础场景管理。

当前版本（v2.0.0）已改造为 **Electron 桌面端软件**，并把原来的单一"资源管理器"升级为两个独立模型库：

- **永磁推进系统虚拟试验背景环境库** —— 试验场地、厂房、背景环境等场景类模型
- **永磁推进系统试验设备库** —— 推进系统本体、试验台架、测控设备等装置类模型

两个库各自拥有独立的根目录，支持目录选定、模型导入、模型浏览、搜索、新建文件夹、从库中移除（不删硬盘文件）与文件定位。

原有的自定义 `.vis` / `.vsn` 模型格式支持完整保留，可直接打开由 PE/VIS 系统导出的二进制 VIS 模型并显示内嵌贴图材质。

## 2. 当前技术栈

- Electron 37（桌面端外壳）
- React 18.3.1
- TypeScript 5.6
- Vite 6
- Three.js 0.171
- Ant Design 5
- Zustand 5

主要运行命令：

```bash
npm install
npm run desktop        # 构建前端并启动桌面端
npm run desktop:start  # 仅启动桌面端（需已有 dist）
npm run desktop:pack   # 打包为免安装目录（release/win-unpacked）
npm run desktop:dist   # 打包为 NSIS 安装包 + 便携版 exe
npm run dev            # 浏览器开发模式
npm run build          # 仅构建前端
npm run serve          # 浏览器生产模式（HTTP）
```

Windows 下可直接双击 `启动桌面端.cmd`。

## 3. 目录结构

```text
web-cad-viewer/
  electron/
    main.cjs            Electron 主进程：协议注册、模型库管理、IPC、菜单
    preload.cjs         contextBridge 隔离层，向渲染进程暴露 cadDesktop
  src/
    components/
      LibraryPanel/     双模型库面板（目录选定 / 导入 / 搜索 / 目录树）
      Viewport/ Toolbar/ SceneTree/ PropertyPanel/ StatusBar/
    engine/             Three.js 场景、相机、渲染器、灯光、环境管理
    loaders/            各模型格式加载器
    services/
      libraryApi.ts     统一模型库服务入口（桌面 IPC / 浏览器 HTTP 自动选择）
      webLibraryApi.ts  浏览器模式实现
    stores/             Zustand 状态管理
    types/              公共类型定义（含 library.ts）
    utils/
      meshStats.ts      网格属性统计（顶点 / 三角面 / 边 / 表面积 / 体积 / 包围盒）
  server/               浏览器模式下的静态文件与模型库服务
  public/
    draco/ basis/ occt/ 本地化的解码器与 STEP 内核（离线可用）
  dist/                 前端构建产物
  package.json          项目依赖、脚本与 electron-builder 配置
```

## 4. 桌面端架构

### 4.1 自定义协议

| 协议 | 用途 |
| --- | --- |
| `appbundle://app/...` | 提供 `dist` 前端构建产物 |
| `cadmodel://model/<库key>/<相对路径>` | 流式读取模型库内的文件 |
| `cadlocal://local/<盘符>/<绝对路径>` | 读取用户临时选中的本地模型（不入库） |

三个协议都注册为特权协议（`standard` / `secure` / `supportFetchAPI` / `stream`），并以文件流直出，几百 MB 的 VIS 模型不会整体读入主进程内存。

模型库协议做了路径越界校验：任何 `..` 逃逸都会被拒绝（实测返回 404/403）。

### 4.2 库配置持久化

配置文件位置（可用环境变量 `CAD_LIBRARY_CONFIG` 覆盖）：

```text
%APPDATA%/pmps-model-viewer/library-config.json
```

内容包含两个库的根目录、当前激活的库、窗口位置尺寸。

默认根目录：

```text
%APPDATA%/pmps-model-viewer/model-libraries/environment
%APPDATA%/pmps-model-viewer/model-libraries/equipment
```

用户通过面板上的「选定目录」重新指定后即写入配置。

### 4.3 IPC 能力

| 通道 | 作用 |
| --- | --- |
| `library:list` | 获取两个库的定义与根目录 |
| `library:setActive` | 记录当前激活的库 |
| `library:pickRoot` | 弹出目录选择框设定库根目录 |
| `library:scan` | 递归扫描库内模型与文件夹 |
| `library:import` | 选择本地文件并复制入库（同名自动加序号，不覆盖） |
| `library:createFolder` | 库内新建文件夹 |
| `library:remove` | 从库列表中移除模型（仅隐藏，**不删除硬盘文件**） |
| `library:restore` | 恢复已移除的模型 |
| `library:reveal` | 在系统文件管理器中定位 |
| `model:readLocal` | 读取库内辅助资源文件 |

渲染进程通过 `window.cadDesktop` 访问，`contextIsolation` 开启、`nodeIntegration` 关闭、`sandbox` 开启。

### 4.4 离线化

原先依赖 CDN 的资源已全部本地化到 `public/`：

- Draco 解码器 → `public/draco/`
- Basis/KTX2 转码器 → `public/basis/`
- occt-import-js（STEP 解析）→ `public/occt/`

桌面端在完全断网环境下可正常加载所有格式。

## 5. 浏览器模式（保留）

同一套前端在浏览器下也能运行，此时模型库服务由 `server/resource-server.mjs` 提供：

```bash
LIBRARY_ENV_DIR=D:/Models/环境 LIBRARY_EQUIP_DIR=D:/Models/设备 npm run serve
```

未设置 `LIBRARY_ENV_DIR` / `LIBRARY_EQUIP_DIR` 时，两个库都回退到 `MODEL_DIR`。

浏览器模式与桌面端的差异：

- 无法弹出目录选择框（目录由服务端环境变量决定）
- 导入改为「上传」，需要管理员登录（默认 `admin` / `cjms`，可用 `ADMIN_USER` / `ADMIN_PASSWORD` 覆盖）
- 不支持"在文件管理器中定位"

## 6. 已支持模型格式

当前加载器工厂支持以下格式：

- `.glb`
- `.gltf`
- `.fbx`
- `.obj`
- `.stl`
- `.step`
- `.stp`
- `.vis`
- `.vsn`

入口文件：

- `src/loaders/ModelLoaderFactory.ts`
- `src/loaders/VisLoader.ts`

## 5. VIS/VSN 支持小结

本版本新增并验证了 `.vis` / `.vsn` 自定义格式加载能力。解析逻辑参考 `FbxVisConverter` 中的 VIS 流读取方式实现。

### 5.1 已支持的 VIS 内容

- VIS 文件头版本识别
  - 支持 `VIS V6.17`
  - 支持 `VIS V6.20`
  - 支持无 `V` 的 `VIS 6.xx` 写法
- 节点层级
  - field open/close
  - 节点名称
  - 局部矩阵
  - include shell 引用解析
- 几何数据
  - `TriMesh`
  - legacy `Mesh`
  - `Shell`
  - 16-bit / 32-bit 索引自动切换
- 材质数据
  - diffuse / ambient / specular / emission
  - attribute 中 6 个贴图槽名称
- 纹理数据
  - 内嵌 RGB / RGBA / 单通道纹理转换为 `THREE.DataTexture`
  - `sRGBColorSpace`
  - `flipY = false`
  - 线性采样
- 大模型显示
  - 根据模型包围盒动态调整相机距离
  - 动态调整 `camera.near` / `camera.far`
  - 动态调整 `OrbitControls.maxDistance`

### 5.2 VIS 材质处理策略

VIS 中部分节点即使有贴图，也会携带较暗或偏色的 diffuse 材质因子。Three.js 会将贴图颜色与材质颜色相乘，容易导致贴图变黑、偏橙或颜色异常。

当前策略与 `FbxVisConverter` 的导出逻辑保持一致：

- 当节点存在 diffuse 贴图时：
  - 材质 base color 使用白色
  - 关闭 emissive 影响
  - 关闭透明影响
  - 关闭 vertexColors 对贴图的二次染色
- 当节点没有贴图时：
  - 使用 VIS 原始材质颜色

这能保证贴图模型优先按纹理本身显示。

## 6. 已验证模型

测试模型目录：

```text
D:\AI_Projects\JS可视化\model
```

### 6.1 机械手.vis

```text
文件大小: 64,391,841 bytes
meshes: 14
vertices: 385,182
triangles: 128,394
mappedMaterials: 10
textureSizes: 2048x2048
结果: 加载成功，贴图材质正常
```

### 6.2 船桨pbr.vis

```text
文件大小: 278,686,189 bytes
VIS 版本: V6.17
meshes: 87
vertices: 395,238
triangles: 131,746
mappedMaterials: 87
textureSizes: 2048x2048
结果: 加载成功，贴图材质正常，大尺寸模型可完整显示
```

该模型暴露出的关键问题已经修复：

- 文件头 `VIS V6.17` 之前未被正确识别，导致解析器误用 6.20 的 32-bit 索引规则。
- 修复后 6.17 文件会正确使用 16-bit 索引。
- 大尺寸模型会自动扩展相机裁剪范围和控制器缩放范围。

## 7. 场景与相机行为

模型加载后会执行以下流程：

1. 计算原始模型包围盒。
2. 将模型移动到场景中心。
3. 基于居中后的包围盒重新计算中心点和尺寸。
4. 自动设置相机位置、控制器目标点、裁剪面和最大缩放距离。
5. 将当前视角保存为重置视角。

相关文件：

- `src/engine/SceneManager.ts`
- `src/engine/CameraManager.ts`

### 7.1 鼠标点选与联动

| 操作 | 行为 |
| --- | --- |
| 左键拖拽 | 旋转视角 |
| 右键拖拽 | 平移视角 |
| 滚轮 | 缩放 |
| 右键单击模型 | 射线拾取命中节点 → 三维轮廓高亮 + 场景树节点高亮并自动展开定位 |
| 右键单击空白 | 取消选中 |
| 中键单击模型 | 朝鼠标指向的世界坐标点放大视角（保持视线方向） |
| 场景树点击节点 | 三维中对应节点同步轮廓高亮 |

实现要点：

- 拾取只针对已加载模型，被隐藏的节点会被跳过（回溯父链时检查 `visible`）。
- 命中模型根对象时按「整个模型」选中，否则选中具体节点。
- 「单击」判定：位移 ≤ 5px 且按压时长 ≤ 400ms，避免与拖拽旋转/平移冲突。
- 轮廓高亮用 `OutlinePass`，插在 `OutputPass` 之后、SMAA 之前，颜色不被色调映射压暗。
- 后处理关闭时，只要存在选中高亮仍走 composer，保证轮廓可见。
- 选中状态存 `modelStore`（`selectedModelId` / `selectedNodeUuid` / `selectionSource`），
  `SceneManager` 订阅后刷新高亮；`selectionSource` 用于区分点选来源，
  只有视口发起的选中才触发场景树自动展开与滚动。

相关文件：

- `src/stores/modelStore.ts`
- `src/engine/SceneManager.ts`
- `src/engine/PostProcessingManager.ts`
- `src/components/Viewport/Viewport.tsx`
- `src/components/SceneTree/SceneTree.tsx`

### 7.2 属性面板「模型」页（网格属性统计）

属性面板新增「模型」页，展示当前选中对象的网格属性，与场景树 / 视口选中联动。

| 分区 | 指标 |
| --- | --- |
| 几何 | 网格数、顶点数、三角面数、边数 |
| 尺寸 | 包围盒 X/Y/Z、对角线、表面积、体积 |
| 结构 | 节点数、层级深度、材质数、贴图数、可见网格 |

选中范围：选中节点时统计该节点子树，选中模型行时统计整个模型；
未选中任何对象时显示场景汇总 + 已加载模型列表（点列表项可选中）。

实现要点：

- **统计与显隐无关**：几何指标只看几何数据，隐藏的部件也算在内；
  另给「可见网格 n / 总数」单独一行反映显隐结果。
- **边数按几何体分别去重**：不同几何体的顶点索引各自从 0 开始，
  混在一起去重会把两个网格的同号顶点对误判成同一条边。
- **表面积 / 体积按世界坐标算**：顶点先 `applyMatrix4(matrixWorld)`，
  缩放过的模型结果才准。体积用有符号体积累加（散度定理），
  **仅对封闭网格有意义**，开口部件数值不可靠。
- **性能保护**：三角形超过 200 万时跳过边数 / 表面积 / 体积，面板提示「未计算」。
  未选中时的模型总览固定用 `{ exact: false }`，只算基础指标。
- **可见性刷新**：节点显隐直接改 three 对象的 `visible`，store 感知不到，
  因此 `modelStore` 加了 `visibilityVersion` 计数，`SceneManager.setNodeVisibility`
  变化时递增；面板只重算轻量的 `countVisibleMeshes`，不重算昂贵指标。

相关文件：

- `src/utils/meshStats.ts`
- `src/components/PropertyPanel/ModelInfo.tsx` / `.css`
- `src/stores/modelStore.ts`（`visibilityVersion` / `bumpVisibility`）
- `src/engine/SceneManager.ts`（`setNodeVisibility`）

## 8. 构建与运行验证

当前版本已通过：

```bash
npx tsc -b          # 类型检查通过
npx vite build      # 前端构建通过
```

并在真实 Electron 环境下完成冒烟验证：

- 窗口正常加载，标题为「永磁推进系统三维模型浏览器」
- `window.cadDesktop` 桥接正常暴露，React 正常渲染
- 双库切换控件显示「背景环境库 / 试验设备库」
- 中文文件名模型经 `cadmodel://` 读取返回 200
- 路径越界请求（`../../../../etc/passwd`）被拒绝
- 64MB 的 `机械手.vis` 经新协议加载成功，状态栏显示"加载完成"，场景树出现该模型

## 9. 浏览器模式启动器

`启动WebCADViewer.cmd` 与 `launcher/start-web-cad-viewer.ps1` 仍可用于浏览器模式，读取 `launcher.config.json`：

```json
{
  "MODEL-DIR": "D:/AI_Projects/JS可视化/model",
  "PORT": 8866,
  "HOST": "0.0.0.0",
  "OPEN-BROWSER": true
}
```

两个库共用 `MODEL-DIR`；如需分开，请改用环境变量 `LIBRARY_ENV_DIR` / `LIBRARY_EQUIP_DIR` 直接运行 `npm run serve`。

### 9.1 服务端接口

- `GET /api/libraries`
  - 返回两个库的 key 与根目录。
- `GET /api/libraries/<key>/scan`
  - 递归列出该库下的模型与文件夹。
- `POST /api/libraries/<key>/folders`
  - 在库内新建文件夹。
- `POST /api/libraries/<key>/upload?name=<fileName>&dir=<相对目录>`
  - 上传模型，需要管理员权限。
- `DELETE /api/libraries/<key>/models?path=<相对路径>`
  - 从库列表中移除模型（仅隐藏，**不删除硬盘文件**），需要管理员权限。
- `POST /api/libraries/<key>/restore?path=<相对路径>`
  - 恢复已移除的模型，需要管理员权限。
- `GET /models/<key>/<相对路径>`
  - 下载或在线加载模型文件。
- `POST /api/auth/login`
  - 管理员登录校验。

### 9.2 管理员账号

默认管理员：

```text
账号: admin
密码: cjms
```

也可以用环境变量覆盖：

```bash
ADMIN_USER=admin ADMIN_PASSWORD=cjms npm run serve
```

当前管理员认证使用 Basic Auth，仅适用于浏览器模式。桌面端为单机应用，不设登录环节。

## 10. 当前限制

- VIS 压缩流 `VTK_StartCompression` 尚未支持。
- 目前只把贴图槽 0 作为 diffuse map 使用。
- normal / specular / reflection / emissive / bump 等 PBR 贴图槽尚未完整映射到 Three.js 材质。
- 大型 VIS 文件仍在主线程解析，几百 MB 文件可能造成短时间 UI 卡顿。
- 目前主要依赖真实模型烟测，尚未建立自动化单元测试或视觉回归测试。
- 模型库直接使用本地文件夹，尚未接入数据库、缩略图、标签、权限分组和审计日志。
- 浏览器模式的上传接口按文件名写入，同名文件会覆盖（桌面端导入则自动加序号，不覆盖）。
- 浏览器模式的管理员密码是轻量配置，公网部署前建议改为环境变量、HTTPS 和更完整的认证机制。
- 桌面端暂未做代码签名，首次运行 Windows SmartScreen 可能提示未知发布者。

## 11. 后续建议

优先级较高：

- 将 VIS 解析迁移到 Web Worker，避免大文件阻塞 UI。
- 为模型库增加缩略图、模型元数据和标签。
- 导入时生成模型预览缩略图与基本几何统计信息。
- 完善 VIS PBR 贴图槽映射：
  - slot 0: diffuse
  - slot 1: normal
  - slot 2: specular
  - slot 3: reflection
  - slot 4: emissive
  - slot 5: bump
- 增加 VIS 加载器自动化测试，用小型二进制样本覆盖版本头、索引宽度、贴图、Shell、TriMesh。
- 对大模型增加加载进度和取消加载能力。
- 为桌面端接入代码签名与自动更新。

中期可考虑：

- 模型树节点级定位和隔离显示。
- 包围盒、坐标轴、测量工具。
- 材质贴图调试面板。
- 按格式拆分加载器 chunk，降低首包体积。
- 库内模型拖拽移动、批量导入整个文件夹。
