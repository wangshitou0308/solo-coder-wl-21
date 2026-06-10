# 多语言翻译项目协作与术语管理平台

纯后端 API，围绕翻译团队多语种多项目并行的全流程协作设计。

---

## 目录

- [技术栈](#技术栈)
- [功能特性](#功能特性)
- [系统架构](#系统架构)
- [快速开始](#快速开始)
- [角色说明](#角色说明)
- [API 概览](#api-概览)
  - [认证与用户](#认证与用户)
  - [项目管理](#项目管理)
  - [翻译单元](#翻译单元)
  - [术语库](#术语库)
  - [翻译记忆库](#翻译记忆库)
  - [质量统计](#质量统计)
  - [客户工单](#客户工单)
- [数据模型](#数据模型)
- [工作流程](#工作流程)

---

## 技术栈

| 组件 | 技术选型 |
|------|----------|
| 运行时 | Node.js >= 16 |
| Web框架 | Express 4.x |
| 数据库 | MongoDB 6.x + Mongoose 7.x |
| 缓存 | Redis 7.x |
| 认证 | JWT (jsonwebtoken + bcryptjs) |
| 文件解析 | xlsx, xml2js, gettext-parser, subtitle |
| 相似度 | string-similarity, levenshtein-edit-distance |
| 参数校验 | Joi |
| 日志 | Winston + Morgan |

---

## 功能特性

### 🌐 项目管理
- 项目经理创建项目，设定源语言与一对多目标语言
- 批量上传 Word、Excel、Markdown、HTML、JSON、PO/POT、SRT字幕、TXT 等格式文件
- 系统自动解析文件，拆分段落/条目为翻译单元，保留上下文位置信息

### 👥 协作工作流
- **任务池**：未分配的翻译单元供译员自主认领
- **指派制**：项目经理可批量指定译员和审校
- **工作流**：待处理 → 已分配 → 翻译中 → 已翻译 → 审核中 → 审核通过 / 打回修改
- **打回机制**：审校打回时填写原因，状态回退至翻译中重新处理
- **修订历史**：每条翻译单元保留完整的修订记录

### 📚 术语库
- **两级作用域**：全局术语库 + 项目级术语库
- 术语条目包含：源术语、各语言译法、词性、领域标签、禁用标记、定义、例句、使用说明
- **自动匹配**：翻译单元自动携带命中术语列表供译员参考，标注禁用项
- **术语合规检查**：提交译文时自动检查术语使用正确性
- **导入导出**：支持 TBX（行业标准）与 Excel 两种格式

### 💾 翻译记忆库
- **自动沉淀**：审校通过的翻译单元自动写入记忆库（项目级+全局级）
- **相似度匹配**：提交翻译前自动匹配历史记忆，支持精确匹配与模糊匹配
- **自动填充**：相似度高于预设阈值时自动填充译文，减少重复翻译
- **Redis 缓存**：热数据缓存提升匹配速度
- **Excel 导入导出**：支持批量导入历史翻译数据

### 📊 质量统计
- **译员维度**：月度翻译总量、审校通过率、平均修改率、逾期率、综合质量评分排行
- **项目维度**：各语种完成进度对比、日均产出趋势、译员绩效表现
- **概览 Dashboard**：项目总量、翻译单元状态分布、知识库数据统计

### 🎫 客户工单
- 客户对终审通过的译文提出异议，生成修订工单
- 工单自动流转至原审校人员处理
- 完整的工单生命周期：新建 → 处理中 → 已解决 → 已关闭
- 支持评论、附件、优先级、类型标签

---

## 系统架构

```
┌─────────────────────────────────────────────────────────────┐
│                      Client / Frontend                        │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTPS / REST API
┌──────────────────────────────▼──────────────────────────────┐
│                      Express Server                           │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌────────────────┐ │
│  │  CORS    │ │  Helmet  │ │RateLimit │ │  JWT Auth      │ │
│  └──────────┘ └──────────┘ └──────────┘ └────────────────┘ │
└──────────────────────────────┬──────────────────────────────┘
                               │
          ┌────────────────────┼────────────────────┐
          ▼                    ▼                    ▼
┌─────────────────┐ ┌─────────────────┐ ┌─────────────────────┐
│   Controllers   │ │   Services      │ │  Middleware / Utils  │
│  (70+ Routes)   │ │ (TM/Term Match) │ │  Error Handler      │
└────────┬────────┘ └─────────────────┘ └─────────────────────┘
         │
         ▼
┌─────────────────┐     ┌─────────────────┐
│   MongoDB       │     │   Redis         │
│  - Users        │     │ - TM Cache      │
│  - Projects     │     │ - Term Cache    │
│  - Units        │     │ - Session       │
│  - Terms        │     └─────────────────┘
│  - TM           │
│  - Tickets      │
│  - Statistics   │
└─────────────────┘
```

---

## 快速开始

### 环境要求
- Node.js >= 16
- MongoDB >= 5.x
- Redis >= 6.x

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env 修改数据库和 Redis 连接
```

### 3. 启动服务

```bash
# 开发模式（自动重启）
npm run dev

# 生产模式
npm start
```

服务默认运行在 `http://localhost:3000`

### 4. 初始化种子数据（可选）

```bash
npm run seed
```

创建10个测试用户，4个示例项目，5条术语，10条翻译记忆。

### 测试账户

所有测试账户密码均为：`password123`

| 用户名  | 角色         | 说明       |
|---------|--------------|------------|
| admin   | 平台管理员   | 系统最高权限 |
| pm1     | 项目经理     | IT领域     |
| pm2     | 项目经理     | 法律/游戏领域 |
| trans1  | 译员         | 中→英      |
| trans2  | 译员         | 中→日→英   |
| trans3  | 译员         | 中→法      |
| rev1    | 审校         | 中英双语母语 |
| rev2    | 审校         | 中日       |
| client1 | 客户         | 科技公司   |
| client2 | 客户         | 游戏工作室 |

### 健康检查

```bash
GET http://localhost:3000/health
```

---

## 角色说明

### 五级角色权限矩阵

| 权限/功能                      | 平台管理员 | 项目经理 | 译员   | 审校   | 客户   |
|-------------------------------|:----:|:----:|:----:|:----:|:----:|
| 用户管理（增删改）                |  ✓   |  部分  |  ✗   |  ✗   |  ✗   |
| 创建/删除项目                   |  ✓   |  ✓   |  ✗   |  ✗   |  ✗   |
| 上传文件 / 分配任务              |  ✓   |  ✓   |  ✗   |  ✗   |  ✗   |
| 认领翻译任务                    |  ✓   |  ✓   |  ✓   |  ✗   |  ✗   |
| 提交译文                       |  ✓   |  ✓   |  ✓   |  ✗   |  ✗   |
| 审核译文（通过/打回）            |  ✓   |  ✓   |  ✗   |  ✓   |  ✗   |
| 管理全局术语库                  |  ✓   |  ✓   |  ✗   |  ✗   |  ✗   |
| 管理项目级术语库                |  ✓   |  ✓   |  ✗   |  ✗   |  ✗   |
| 查看术语库（只读）               |  ✓   |  ✓   |  ✓   |  ✓   |  ✓*  |
| 管理翻译记忆库                  |  ✓   |  ✓   |  ✗   |  ✗   |  ✗   |
| 查看全部统计                    |  ✓   |  自己项目 | ✗ | 自己项目 | 自己项目 |
| 查看质量排行                    |  ✓   |  ✓   |  自己  |  ✓   |  ✗   |
| 创建客户异议工单                |  ✓   |  ✓   |  ✗   |  ✗   |  ✓   |
| 处理/关闭工单                   |  ✓   |  自己项目 | ✗ |  ✓  |  自己创建 |

*客户只能查看自己项目关联的术语

---

## API 概览

所有 API 均以 `/api` 为前缀，返回 JSON 格式。

> **通用响应格式**
> ```json
> {
>   "success": true,
>   "message": "操作成功",
>   "data": { ... }
> }
> ```
>
> **分页响应格式**
> ```json
> {
>   "success": true,
>   "message": "获取成功",
>   "data": {
>     "items": [ ... ],
>     "pagination": {
>       "page": 1,
>       "limit": 20,
>       "total": 100,
>       "totalPages": 5,
>       "hasNext": true,
>       "hasPrev": false
>     }
>   }
> }
> ```

### 认证与用户

| 方法   | 路径                          | 说明                          | 权限        |
|--------|-------------------------------|-------------------------------|-------------|
| POST   | `/api/auth/register`          | 用户注册                      | 管理员创建  |
| POST   | `/api/auth/login`             | 用户登录，返回JWT Token       | 公开        |
| GET    | `/api/auth/me`                | 获取当前用户信息              | 登录用户    |
| PUT    | `/api/auth/me`                | 更新当前用户信息              | 登录用户    |
| PUT    | `/api/auth/password`          | 修改密码                      | 登录用户    |
| GET    | `/api/users`                  | 列出所有用户（支持筛选）       | 管理员/PM   |
| GET    | `/api/users/:id`              | 获取用户详情                  | 登录用户    |
| PUT    | `/api/users/:id`              | 更新用户                      | 管理员/PM   |
| DELETE | `/api/users/:id`              | 删除用户                      | 管理员      |

> **登录请求示例**
> ```bash
> curl -X POST http://localhost:3000/api/auth/login \
>   -H "Content-Type: application/json" \
>   -d '{ "username": "admin", "password": "password123" }'
> ```

> **之后所有请求需要在Header中携带**
> ```
> Authorization: Bearer <token>
> ```

### 项目管理

| 方法   | 路径                                  | 说明                              | 权限        |
|--------|---------------------------------------|-----------------------------------|-------------|
| POST   | `/api/projects`                       | 创建项目                          | 管理员/PM   |
| GET    | `/api/projects`                       | 列出项目（支持多条件筛选+分页）    | 登录用户（数据隔离） |
| GET    | `/api/projects/:id`                   | 获取项目详情                      | 项目成员    |
| PUT    | `/api/projects/:id`                   | 更新项目信息                      | 管理员/PM   |
| DELETE | `/api/projects/:id`                   | 删除项目（级联删除文件和翻译单元） | 管理员      |
| POST   | `/api/projects/:id/files`             | 上传文件（支持批量，多格式自动解析）| 管理员/PM   |
| GET    | `/api/projects/:id/files`             | 列出项目文件                      | 项目成员    |
| DELETE | `/api/projects/:id/files/:fileId`     | 删除项目文件                      | 管理员/PM   |

> **创建项目请求示例**
> ```json
> {
>   "name": "用户手册本地化项目",
>   "code": "DOC-2024-001",
>   "description": "产品用户手册多语言翻译",
>   "sourceLanguage": { "code": "ZH", "name": "中文" },
>   "targetLanguages": [
>     { "code": "EN", "name": "English" },
>     { "code": "JA", "name": "日本語" }
>   ],
>   "domain": "IT",
>   "client": "<client_user_id>",
>   "projectManager": "<pm_user_id>",
>   "assignedTranslators": ["<trans_id1>", "<trans_id2>"],
>   "assignedReviewers": ["<rev_id1>"],
>   "priority": "high",
>   "deadline": "2024-12-31T23:59:59Z",
>   "useGlossary": true,
>   "useTranslationMemory": true,
>   "tmMatchThreshold": 0.85
> }
> ```

> **上传文件**
> ```bash
> curl -X POST http://localhost:3000/api/projects/{projectId}/files \
>   -H "Authorization: Bearer <token>" \
>   -F "files=@document1.docx" \
>   -F "files=@document2.md" \
>   -F "files=@strings.json"
> ```

### 翻译单元

| 方法   | 路径                              | 说明                           | 权限          |
|--------|-----------------------------------|--------------------------------|---------------|
| GET    | `/api/units`                      | 列出翻译单元（支持多种筛选）    | 登录用户（数据隔离） |
| GET    | `/api/units/pool`                 | 获取任务池（未认领的单元）      | 译员/PM      |
| GET    | `/api/units/mine`                 | 获取我的任务（翻译/审校）       | 登录用户      |
| GET    | `/api/units/:id`                  | 获取翻译单元详情                | 相关人员      |
| POST   | `/api/units/assign`               | 批量指派（译员、审校）          | 管理员/PM    |
| POST   | `/api/units/claim`                | 批量认领任务                    | 译员/PM      |
| POST   | `/api/units/:id/unclaim`          | 放弃认领                        | 译员         |
| POST   | `/api/units/:id/edit`             | 开始编辑（获取术语+TM建议）     | 译员         |
| POST   | `/api/units/:id/submit`           | 提交译文（进入审核）            | 译员         |
| POST   | `/api/units/:id/review`           | 审核（通过/打回）               | 审校/PM      |

> **翻译单元状态流转**
> ```
> PENDING ──认领/指派──▶ ASSIGNED ──开始编辑──▶ IN_PROGRESS
>    │                     │                         │
>    │                     │                         ▼
>    │         ┌────────────┘                    TRANSLATED
>    │         │                                   │
>    │         │                                   ▼
>    │         │                              IN_REVIEW ───┐
>    │         │                                   │       │
>    │         │                    ┌─通过─────────┘       │打回
>    │         │                    ▼                       │
>    │         │              APPROVED                     │
>    │         │              (写入TM)              REJECTED ──┐
>    │         │                                            │
>    │         └────────────────────────────────────────────┘
>    │
>    │   客户异议：APPROVED ──▶ DISPUTED (创建工单) ──解决──▶ APPROVED
> ```

> **提交译文**
> ```json
> {
>   "targetText": "This is the translated text.",
>   "comment": "参考了提供的术语表"
> }
> // 返回中包含 termIssues（术语合规问题）和 tmSuggestions（记忆库匹配）
> ```

> **审核通过**
> ```json
> { "action": "approve", "targetText": "...(可修改)", "comment": "合格" }
> ```

> **审核打回**
> ```json
> { "action": "reject", "comment": "第2段术语错误，请使用术语表中的'应用程序接口'" }
> ```

### 术语库

| 方法   | 路径                          | 说明                        | 权限         |
|--------|-------------------------------|-----------------------------|--------------|
| POST   | `/api/terms`                  | 创建术语条目                | 管理员/PM    |
| GET    | `/api/terms`                  | 列出术语（支持搜索/筛选）    | 登录用户     |
| GET    | `/api/terms/:id`              | 获取术语详情                | 登录用户     |
| PUT    | `/api/terms/:id`              | 更新术语                    | 管理员/PM    |
| DELETE | `/api/terms/:id`              | 删除术语                    | 管理员/PM    |
| POST   | `/api/terms/match`            | 匹配文本中的术语            | 登录用户     |
| POST   | `/api/terms/batch`            | 批量创建/更新术语           | 管理员/PM    |
| GET    | `/api/terms/export/excel`     | 导出术语库为Excel           | 登录用户     |
| POST   | `/api/terms/import/excel`     | 从Excel导入术语库           | 管理员/PM    |
| GET    | `/api/terms/export/tbx`       | 导出术语库为TBX格式         | 登录用户     |
| POST   | `/api/terms/import/tbx`       | 从TBX文件导入术语库         | 管理员/PM    |

> **创建术语示例**
> ```json
> {
>   "scope": "global",
>   "sourceTerm": "API",
>   "sourceLanguage": { "code": "EN", "name": "English" },
>   "translations": [
>     { "language": { "code": "ZH", "name": "中文" }, "text": "应用程序接口", "status": "preferred" },
>     { "language": { "code": "ZH", "name": "中文" }, "text": "API接口", "status": "allowed" }
>   ],
>   "partOfSpeech": "noun",
>   "domain": ["IT", "技术"],
>   "caseSensitive": false,
>   "forbidden": false,
>   "definition": "Application Programming Interface",
>   "example": "We provide REST APIs.",
>   "usageNote": "技术文档中通常直接使用API",
>   "synonyms": ["应用程序编程接口"],
>   "tags": ["编程"]
> }
> ```

> **译法状态说明**
> | 状态          | 说明                       |
> |--------------|----------------------------|
> | preferred    | 首选译法，建议使用          |
> | allowed      | 允许译法，可接受           |
> | deprecated   | 不推荐，尽量避免            |
> | forbidden    | 禁用译法，译文中出现会告警  |

### 翻译记忆库

| 方法   | 路径                          | 说明                        | 权限         |
|--------|-------------------------------|-----------------------------|--------------|
| POST   | `/api/tm`                     | 手动创建记忆条目            | 管理员/PM    |
| GET    | `/api/tm`                     | 列出记忆条目（支持筛选）    | 登录用户     |
| GET    | `/api/tm/statistics`          | 获取记忆库统计              | 登录用户     |
| GET    | `/api/tm/:id`                 | 获取记忆条目详情            | 登录用户     |
| PUT    | `/api/tm/:id`                 | 更新记忆条目                | 管理员/PM    |
| DELETE | `/api/tm/:id`                 | 删除记忆条目                | 管理员/PM    |
| POST   | `/api/tm/match`               | 匹配（精确+模糊）           | 登录用户     |
| POST   | `/api/tm/import`              | 从Excel批量导入             | 管理员/PM    |
| GET    | `/api/tm/export/excel`        | 导出为Excel                 | 登录用户     |

> **匹配接口示例**
> ```json
> {
>   "sourceText": "Please enter your username and password.",
>   "sourceLang": "EN",
>   "targetLang": "ZH",
>   "projectId": "<可选:限定项目级记忆>",
>   "threshold": 0.85,
>   "limit": 5
> }
> ```

> **返回示例**
> ```json
> {
>   "matchType": "exact",  // exact | fuzzy | none
>   "matchCount": 1,
>   "exactMatch": {
>     "sourceText": "Please enter your username and password.",
>     "targetText": "请输入您的用户名和密码。",
>     "similarity": 1.0,
>     "usageCount": 42
>   },
>   "bestMatch": {...},
>   "similarMatches": [...]
> }
> ```

### 质量统计

| 方法   | 路径                                                | 说明                              | 权限              |
|--------|-----------------------------------------------------|-----------------------------------|-------------------|
| GET    | `/api/statistics/dashboard`                         | 获取概览 Dashboard                | 登录用户（数据隔离） |
| GET    | `/api/statistics/translators/monthly`               | 译员月度统计（支持筛选+分页）      | 登录用户（数据隔离） |
| GET    | `/api/statistics/translators/ranking`               | 译员质量评分排行                  | 管理员/PM        |
| GET    | `/api/statistics/projects/:projectId/progress`      | 项目进度概览（多语种对比+译员绩效）| 项目成员         |
| GET    | `/api/statistics/projects/:projectId/trend`         | 项目日均产出趋势                  | 项目成员         |
| POST   | `/api/statistics/projects/daily-progress`           | 手动记录每日进度快照              | 管理员/PM        |

> **质量评分算法（综合分0-100）**
> - 历史审核通过率 × 40%
> - 历史平均修改率（越低越好）× 20%
> - 历史逾期率（越低越好）× 10%
> - 单元质量分（打回次数、词数偏差等）× 30%

### 客户工单

| 方法   | 路径                              | 说明                        | 权限                  |
|--------|-----------------------------------|-----------------------------|-----------------------|
| POST   | `/api/tickets`                    | 创建异议工单               | 客户/管理员/PM       |
| GET    | `/api/tickets`                    | 列出工单（支持筛选）        | 登录用户（数据隔离）  |
| GET    | `/api/tickets/statistics`         | 工单统计                   | 登录用户（数据隔离）  |
| GET    | `/api/tickets/:id`                | 工单详情                   | 相关人员              |
| PUT    | `/api/tickets/:id`                | 更新工单                   | 创建者/处理人/PM     |
| DELETE | `/api/tickets/:id`                | 删除工单（仅未开始）        | 创建者(待处理)/管理员 |
| POST   | `/api/tickets/:id/comments`       | 添加评论                   | 相关人员              |
| POST   | `/api/tickets/:id/assign`         | 指定处理人                 | 管理员/PM            |
| POST   | `/api/tickets/:id/resolve`        | 解决工单（附带方案）        | 处理人/PM/管理员     |
| POST   | `/api/tickets/:id/close`          | 关闭工单                   | 创建者/客户/PM/管理员 |

> **创建工单示例**
> ```json
> {
>   "project": "<project_id>",
>   "translationUnit": "<unit_id>",
>   "title": "第3段术语翻译不准确",
>   "description": "'API'应该翻译为'应用程序接口'而不是'接口程序'",
>   "type": "translation_error",
>   "priority": "high",
>   "dueDate": "2024-12-25T18:00:00Z",
>   "tags": ["术语", "API"]
> }
> ```

> **工单类型**
> | 类型               | 说明                    |
> |-------------------|-------------------------|
> | translation_error | 翻译错误                |
> | term_conflict     | 与术语库冲突            |
> | style_issue       | 风格/表达问题           |
> | context_missing   | 缺少上下文导致翻译不准   |
> | other             | 其他                    |

---

## 数据模型

### 核心实体关系

```
User (5种角色)
  ├── Project (client: User, projectManager: User)
  │     ├── assignedTranslators (User[])
  │     ├── assignedReviewers (User[])
  │     ├── targetLanguages[]
  │     ├── ProjectFile[]
  │     │     └── TranslationUnit[]
  │     │           ├── assignedTranslator: User
  │     │           ├── assignedReviewer: User
  │     │           ├── revisions[] (修改历史)
  │     │           ├── termMatches[] (命中术语)
  │     │           └── tmMatches[] (记忆匹配)
  │     └── Ticket[] (工单)
  │           ├── translationUnit: TranslationUnit
  │           ├── originalReviewer: User
  │           ├── assignee: User
  │           └── comments[]
  │
  ├── Term (scope: global/project, project?: Project)
  │     ├── translations[] (language + text + status)
  │     └── Redis Cache (按语言对)
  │
  ├── TranslationMemory (scope: global/project)
  │     ├── sourceTextHash (精确匹配)
  │     └── Redis Cache (按语言对)
  │
  └── TranslatorMonthlyStat (译员月度统计)
```

---

## 工作流程

### 标准翻译项目流程

```
  项目经理                      译员                         审校                      客户
    │                            │                            │                         │
    │  1. 创建项目(设定语言对)   │                            │                         │
    │───●─────────────────────▶ │                            │                         │
    │  2. 上传文件(自动解析为单元)                             │                         │
    │───●──────┐               │                            │                         │
    │          │               │                            │                         │
    │          ▼               │                            │                         │
    │  ┌──────────────┐  3a.批量指派                         │                         │
    │  │  翻译单元    │───────●───────────▶│  或 3b.认领(译员自助) │                         │
    │  │   (任务池)   │◀──────●────────────│───────────────● │                         │
    │  └──────┬───────┘       │           │                 │                         │
    │         │               ▼           │                 │                         │
    │         │         4. 开始编辑 ──────┤                 │                         │
    │         │               │           │  - 获取术语建议 │                         │
    │         │               │           │  - 获取TM匹配  │                         │
    │         │               ▼           │                 │                         │
    │         │         5. 提交译文 ──────┴──────●────────▶│                         │
    │         │               │                            │  6. 审核                │
    │         │               │                            │───●──┐                  │
    │         │               │                            │      │ 通过              │
    │         │               │  7. 打回(原因)              │      │                  │
    │         │               │◀───────────●────────────────│      ▼                  │
    │         │               ▼                            │   写入TM                │
    │         │            重新提交───────────────────────▶│   项目进度+统计更新      │
    │         │                                            │                          │
    │         │                                            │  8. 项目完成            │
    │         │                                            │─────●─────────────────▶│
    │         │                                            │    9. 查看+导出         │
    │         │                                            │                         │  10. 异议工单
    │         │                                            │                         │───●──┐
    │         │                                            │    11. 工单回退至审校处理 │      │
    │         │                                            │◀────────────────────────●      │ 解决/关闭
    │         │                                            │─────●────────────────────────●────┘
    │         │                                            │                          │
    └─────────┴────────────────────────────────────────────┴──────────────────────────┘
```

---

## 目录结构

```
.
├── package.json
├── .env.example              # 环境变量示例
├── .env                      # 环境变量
├── uploads/                  # 文件上传目录（自动创建）
├── logs/                     # 日志目录（自动创建）
└── src/
    ├── server.js             # 启动入口
    ├── app.js                # Express应用配置
    ├── config/
    │   └── index.js          # 配置加载
    ├── db/
    │   ├── mongoose.js       # MongoDB连接
    │   └── redis.js          # Redis连接 + 封装
    ├── middleware/
    │   ├── auth.js           # JWT认证 + 权限中间件
    │   └── errorHandler.js   # 全局错误处理
    ├── models/               # Mongoose模型
    │   ├── User.js
    │   ├── Project.js
    │   ├── ProjectFile.js
    │   ├── TranslationUnit.js
    │   ├── Term.js
    │   ├── TranslationMemory.js
    │   ├── Ticket.js
    │   └── Statistics.js
    ├── services/             # 业务服务
    │   ├── termMatchingService.js       # 术语匹配
    │   └── translationMemoryService.js  # 记忆库匹配
    ├── controllers/          # 控制器（路由处理）
    │   ├── userController.js
    │   ├── projectController.js
    │   ├── translationUnitController.js
    │   ├── termController.js
    │   ├── translationMemoryController.js
    │   ├── statisticsController.js
    │   └── ticketController.js
    ├── utils/                # 工具
    │   ├── fileParser.js     # 多格式文件解析
    │   ├── logger.js         # 日志
    │   ├── errors.js         # 错误类+响应
    │   └── seed.js           # 种子数据
    └── routes/
        └── index.js          # 路由注册
```

---

## 常用语言代码参考

| 语言         | 代码 |
|-------------|------|
| 中文         | ZH   |
| 英语         | EN   |
| 日语         | JA   |
| 韩语         | KO   |
| 法语         | FR   |
| 德语         | DE   |
| 西班牙语     | ES   |
| 俄语         | RU   |
| 葡萄牙语     | PT   |
| 意大利语     | IT   |
| 阿拉伯语     | AR   |
| 印地语       | HI   |
| 泰语         | TH   |
| 越南语       | VI   |

---

## 常见问题

### Q1: 文件上传后如何解析？
A: 系统根据文件扩展名自动选择解析器：
- `.docx/.doc` → 纯文本解析（后续可集成 mammoth）
- `.xlsx/.xls` → 按单元格逐格提取
- `.md/.markdown` → 按 Markdown 块+段落拆分
- `.html/.htm` → 剥离HTML标签后拆分
- `.json` → 遍历字符串值，保留 JSON 路径
- `.po/.pot` → 按 msgid/msgstr 提取
- `.srt` → 按字幕条目提取（含时间码）
- `.txt` → 按段落+句子拆分

### Q2: 记忆库相似度如何计算？
A: 使用 Dice系数（string-similarity库），先做文本归一化（去标点、统一大小写、合并空格）。阈值默认0.85，可在项目级别配置。

### Q3: Redis 缓存了哪些数据？
A: 
- 术语库：按 `scope:projectId:sourceLang` 粒度缓存30分钟
- 翻译记忆：按 `scope:projectId:sourceLang:targetLang` 粒度缓存1小时
- 写入/更新术语或记忆时自动失效对应缓存

### Q4: 如何扩展更多角色或权限？
A: 
1. 在 `src/config/index.js` 的 `roles` 对象中添加新角色
2. 在 `src/middleware/auth.js` 的 `requireRole` / `requireProjectMembership` 中调整权限
3. 在各控制器中调整对应权限校验

---

## License

MIT
