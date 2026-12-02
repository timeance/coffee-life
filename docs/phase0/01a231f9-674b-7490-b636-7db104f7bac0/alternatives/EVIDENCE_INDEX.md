# 固定 SHA 源码证据索引

由 `python evidence_catalog.py` 生成；行号来自 Git blob，不执行候选代码。语义说明是审计定位，不是运行通过证明。

| ID | 候选 | 路径与行号 / 官方固定链接 | 说明 |
|---|---|---|---|
| B01 | brewlog | [Cargo.toml:1–56](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/Cargo.toml#L1-L56) | Rust/Axum/Askama/SQLx dependencies |
| B02 | brewlog | [src/infrastructure/database.rs:16–55](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/database.rs#L16-L55) | SQLite WAL, FK, single connection, migrations |
| B03 | brewlog | [migrations/0002_coffee.sql:14–50](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/migrations/0002_coffee.sql#L14-L50) | Roast/Bag/Gear schema and required numeric weights |
| B04 | brewlog | [src/domain/coffee/bags.rs:45–91](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/coffee/bags.rs#L45-L91) | Bag stable server id, remaining and optional roast date |
| B05 | brewlog | [src/domain/coffee/brews.rs:80–114](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/coffee/brews.rs#L80-L114) | Brew fields and live relation names |
| B06 | brewlog | [src/infrastructure/repositories/coffee/brews.rs:65–143](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L65-L143) | Clamped stock deductions and adjustment tracking |
| B07 | brewlog | [src/infrastructure/repositories/coffee/brews.rs:198–240](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L198-L240) | Transactional insert, server-generated id, no operation id |
| B08 | brewlog | [src/infrastructure/repositories/coffee/brews.rs:395–408](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L395-L408) | Delete does not refund stock |
| B09 | brewlog | [src/infrastructure/repositories/coffee/bags.rs:171–219](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/bags.rs#L171-L219) | Stocktake clears historical refundable deductions |
| B10 | brewlog | [migrations/0009_brew_inventory.sql:1–4](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/migrations/0009_brew_inventory.sql#L1-L4) | Legacy/imported deduction baseline defaults to zero |
| B11 | brewlog | [tests/server/brew_inventory.rs:80–151](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/tests/server/brew_inventory.rs#L80-L151) | Existing tests explicitly expect clamp and non-refunding delete; not run |
| B12 | brewlog | [src/infrastructure/backup.rs:61–147](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L61-L147) | Backup v2, embedded image bytes, sequential export, transactional restore |
| B13 | brewlog | [src/infrastructure/backup.rs:445–476](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L445-L476) | Restore does not restore inventory_deducted |
| B14 | brewlog | [src/infrastructure/backup.rs:572–588](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L572-L588) | Image restore writes bytes and polymorphic references |
| B15 | brewlog | [src/application/routes/api/system/backup.rs:11–75](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/system/backup.rs#L11-L75) | Authenticated global export/restore/reset endpoints |
| B16 | brewlog | [src/infrastructure/ai.rs:65–127](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L65-L127) | OpenRouter versus OpenAI-compatible providers |
| B17 | brewlog | [src/infrastructure/ai.rs:219–305](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L219-L305) | Server-side Chat Completions/image_url and raw provider error body |
| B18 | brewlog | [src/infrastructure/ai.rs:39–63](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L39-L63) | Packaging prompt requests external web search |
| B19 | brewlog | [src/application/routes/api/coffee/scan.rs:23–102](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/scan.rs#L23-L102) | AI extraction returns editable signals/JSON before save |
| B20 | brewlog | [templates/base.html:1–64](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/templates/base.html#L1-L64) | English root, theme, manifest and CDN Datastar |
| B21 | brewlog | [src/application/routes/mod.rs:26–70](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/mod.rs#L26-L70) | Server routing and CSP default-src self |
| B22 | brewlog | [Dockerfile:1–71](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/Dockerfile#L1-L71) | Docker build downloads tools and runtime uses SQLite volume |
| B23 | brewlog | [build.rs:1–52](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/build.rs#L1-L52) | Build executes git/tailwind and can write placeholder CSS |
| B24 | brewlog | [.mise.toml:1–44](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/.mise.toml#L1-L44) | Tool install, browser/e2e and format scripts |
| B25 | brewlog | [LICENSE:89–128](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/LICENSE#L89-L128) | Apache-2.0 redistribution obligations |
| B26 | brewlog | [src/application/routes/api/mod.rs:20–114](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/mod.rs#L20-L114) | REST write/image/backup endpoints, no sync protocol in router |
| B27 | brewlog | [src/application/services/brews.rs:26–38](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/services/brews.rs#L26-L38) | Timeline creation is outside stock transaction |
| B28 | brewlog | [src/application/routes/api/coffee/brews.rs:50–90](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/brews.rs#L50-L90) | Recent brew initializes form defaults |
| B29 | brewlog | [src/domain/ids.rs:6–19](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/ids.rs#L6-L19) | i64 server entity IDs |
| B30 | brewlog | [scripts/bootstrap-db.sh:1–33](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/scripts/bootstrap-db.sh#L1-L33) | Bootstrap builds and writes authenticated sample data |
| B31 | brewlog | [src/application/routes/api/images.rs:154–183](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/images.rs#L154-L183) | Image reads have no authentication extractor |
| B32 | brewlog | [src/application/routes/api/coffee/brews.rs:353–377](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/brews.rs#L353-L377) | Brew list/detail read routes are public |
| C01 | beanconqueror | [src/main.ts:35–45](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/main.ts#L35-L45) | IndexedDB before Cordova SQLite and LocalStorage |
| C02 | beanconqueror | [src/services/uiStorage.ts:144–157](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiStorage.ts#L144-L157) | Storage export strips only Visualizer username/password |
| C03 | beanconqueror | [src/classes/settings/settings.ts:259–272](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/settings/settings.ts#L259-L272) | Cloud AI key is part of persisted Settings |
| C04 | beanconqueror | [src/services/uiExportImportHelper.ts:73–118](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiExportImportHelper.ts#L73-L118) | ZIP exports cloned storage JSON |
| C05 | beanconqueror | [src/services/aiBeanImport/cloud-llm-communication.service.ts:16–26](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L16-L26) | Cloud config and text-only message type |
| C06 | beanconqueror | [src/services/aiBeanImport/cloud-llm-communication.service.ts:92–132](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L92-L132) | OpenAI Chat Completions endpoint and string content |
| C07 | beanconqueror | [src/services/aiBeanImport/cloud-llm-communication.service.ts:191–230](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L191-L230) | Custom baseUrl removes trailing slash only |
| C08 | beanconqueror | [src/services/aiBeanImport/cloud-llm-communication.service.ts:286–319](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L286-L319) | Client fetch with abort timeout |
| C09 | beanconqueror | [src/services/aiBeanImport/cloud-ai-bean-import.service.ts:162–181](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-ai-bean-import.service.ts#L162-L181) | OCR text enrichment then cloud extraction |
| C10 | beanconqueror | [src/services/aiBeanImport/camera-ocr.service.ts:1–16](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/camera-ocr.service.ts#L1-L16) | Capacitor camera/MLKit native dependencies |
| C11 | beanconqueror | [src/classes/bean/bean.ts:21–96](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/bean/bean.ts#L21-L96) | Rich bean fields, default zero weights/cost, no Coffee parent |
| C12 | beanconqueror | [src/classes/brew/brew.ts:50–111](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/brew/brew.ts#L50-L111) | Rich espresso/bloom/timer/rating parameters |
| C13 | beanconqueror | [src/classes/brew/brew.ts:247–280](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/brew/brew.ts#L247-L280) | Equipment resolved from current storage, not immutable snapshots |
| C14 | beanconqueror | [src/components/bean-information/bean-information.component.ts:228–240](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/components/bean-information/bean-information.component.ts#L228-L240) | Derived used weight from related brews |
| C15 | beanconqueror | [src/data/cupping-flavors/cupping-flavors.json:1–55](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/data/cupping-flavors/cupping-flavors.json#L1-L55) | Bundled flavor taxonomy with colors; no provenance in opening data |
| C16 | beanconqueror | [package.json:1–20](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/package.json#L1-L20) | Build/test/husky scripts |
| C17 | beanconqueror | [pnpm-workspace.yaml:1–18](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/pnpm-workspace.yaml#L1-L18) | Dependency release-age and build-script allowlist |
| C18 | beanconqueror | [LICENSE:552–561](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/LICENSE#L552-L561) | GPLv3 section 13 allows combination with AGPLv3 while retaining GPL parts |
| C19 | beanconqueror | [src/services/uiStorage.ts:238–253](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiStorage.ts#L238-L253) | Import attempts safety backup and rollback |
| C20 | beanconqueror | [src/assets/i18n/zh.json:1–12](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/assets/i18n/zh.json#L1-L12) | Chinese translation resource exists; completeness untested |
| T01 | timer-coffee | [pubspec.yaml:1–120](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/pubspec.yaml#L1-L120) | Flutter/Drift/Supabase/Firebase/purchase and git dependency overrides |
| T02 | timer-coffee | [lib/database/connection/web.dart:6–26](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/connection/web.dart#L6-L26) | Drift SQLite WASM web executor |
| T03 | timer-coffee | [lib/database/connection/native.dart:9–15](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/connection/native.dart#L9-L15) | Native SQLite file executor |
| T04 | timer-coffee | [lib/database/account_data_store.dart:44–126](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/account_data_store.dart#L44-L126) | Offline partition and anonymous Supabase claim/handoff |
| T05 | timer-coffee | [lib/screens/brewing_process_screen.dart:150–158](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L150-L158) | Wall-clock timer anchors and lifecycle listener |
| T06 | timer-coffee | [lib/screens/brewing_process_screen.dart:702–765](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L702-L765) | Step timer transitions |
| T07 | timer-coffee | [lib/screens/brewing_process_screen.dart:1190–1224](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L1190-L1224) | Elapsed time reconstructed from UTC anchors |
| T08 | timer-coffee | [lib/models/brew_step_model.dart:1–32](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/models/brew_step_model.dart#L1-L32) | Step ID, order, duration and description |
| T09 | timer-coffee | [lib/services/clients/beans_label_parser_client.dart:17–68](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/clients/beans_label_parser_client.dart#L17-L68) | Recognition invokes authenticated parse-coffee-label Edge Function |
| T10 | timer-coffee | [lib/services/clients/beans_label_parser_client.dart:72–106](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/clients/beans_label_parser_client.dart#L72-L106) | Image resizing and metadata stripping before recognition |
| T11 | timer-coffee | [lib/providers/coffee_beans_provider.dart:816–938](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/providers/coffee_beans_provider.dart#L816-L938) | Bean sync compares version and upserts whole rows |
| T12 | timer-coffee | [lib/utils/version_vector.dart:5–75](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/utils/version_vector.dart#L5-L75) | Single device/counter, lexical tie breaker; not a causal vector |
| T13 | timer-coffee | [lib/providers/coffee_beans_provider.dart:1091–1138](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/providers/coffee_beans_provider.dart#L1091-L1138) | Read-modify-write inventory clamps to zero |
| T14 | timer-coffee | [lib/services/brew_recording_service.dart:45–79](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/brew_recording_service.dart#L45-L79) | Brew and inventory writes are separate concurrent futures |
| T15 | timer-coffee | [lib/services/brew_recording_service.dart:140–154](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/brew_recording_service.dart#L140-L154) | In-memory stat UUID idempotence set |
| T16 | timer-coffee | [lib/services/data_export_service.dart:104–156](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/data_export_service.dart#L104-L156) | Local JSON export scope excludes catalog; not full media backup |
| T17 | timer-coffee | [assets/CONTRIBUTORS.md:1–11](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/assets/CONTRIBUTORS.md#L1-L11) | Recipe contributions and third-party icon credit |
| T18 | timer-coffee | [fonts/ProviderLabelSans-OFL.txt:1–25](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/fonts/ProviderLabelSans-OFL.txt#L1-L25) | A bundled font has an explicit OFL license |
| T19 | timer-coffee | [ios/ci_scripts/ci_post_clone.sh:1–23](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/ios/ci_scripts/ci_post_clone.sh#L1-L23) | Installs Flutter/CocoaPods; not executed |
| T20 | timer-coffee | [LICENSE:552–561](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/LICENSE#L552-L561) | GPLv3/AGPLv3 combination rule |
| T21 | timer-coffee | [pubspec.yaml:135–173](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/pubspec.yaml#L135-L173) | Bundled fonts/audio/seed assets |
| O01 | open-beans | [app/db/index.ts:1–19](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/db/index.ts#L1-L19) | Cloudflare D1 database binding |
| O02 | open-beans | [app/db/schema.ts:7–63](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/db/schema.ts#L7-L63) | Settings, tags, beans, recipe templates and recipes only |
| O03 | open-beans | [public/sw.js:1–5](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/public/sw.js#L1-L5) | Pass-through service worker explicitly does not cache |
| O04 | open-beans | [workers/app.ts:103–148](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/workers/app.ts#L103-L148) | Shared passphrase auth and fail-open if unset |
| O05 | open-beans | [app/lib/images.server.ts:3–32](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/lib/images.server.ts#L3-L32) | R2 image upload allowlist and limit |
| O06 | open-beans | [app/components/RecipeCard.tsx:31–116](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/components/RecipeCard.tsx#L31-L116) | Four sliders, defaults, 400ms server autosave |
| O07 | open-beans | [app/routes/bean.tsx:52–114](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/routes/bean.tsx#L52-L114) | Recipe writes to server database; no brew history entity |
| O08 | open-beans | [app/root.tsx:16–95](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/root.tsx#L16-L95) | Google Fonts and responsive theme shell, hardcoded English |
| O09 | open-beans | [app/app.css:1–19](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/app.css#L1-L19) | Reusable theme tokens |
| O10 | open-beans | [package.json:5–38](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/package.json#L5-L38) | Build/postinstall/deploy/remote migration entrypoints |
| O11 | open-beans | [wrangler.jsonc:7–33](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/wrangler.jsonc#L7-L33) | Workers/D1/R2 topology, not Docker SQLite self-hosting |
| O12 | open-beans | [LICENSE:1–21](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/LICENSE#L1-L21) | MIT copyright/permission retention |
| O13 | open-beans | [scripts/export-data.py:1–31](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/scripts/export-data.py#L1-L31) | Legacy SQLite to D1 SQL export, not full user backup |

## 报告链接定义

可复制以下固定链接定义至审计报告：

```markdown
[B01]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/Cargo.toml#L1-L56
[B02]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/database.rs#L16-L55
[B03]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/migrations/0002_coffee.sql#L14-L50
[B04]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/coffee/bags.rs#L45-L91
[B05]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/coffee/brews.rs#L80-L114
[B06]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L65-L143
[B07]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L198-L240
[B08]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L395-L408
[B09]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/bags.rs#L171-L219
[B10]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/migrations/0009_brew_inventory.sql#L1-L4
[B11]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/tests/server/brew_inventory.rs#L80-L151
[B12]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L61-L147
[B13]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L445-L476
[B14]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L572-L588
[B15]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/system/backup.rs#L11-L75
[B16]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L65-L127
[B17]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L219-L305
[B18]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L39-L63
[B19]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/scan.rs#L23-L102
[B20]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/templates/base.html#L1-L64
[B21]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/mod.rs#L26-L70
[B22]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/Dockerfile#L1-L71
[B23]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/build.rs#L1-L52
[B24]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/.mise.toml#L1-L44
[B25]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/LICENSE#L89-L128
[B26]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/mod.rs#L20-L114
[B27]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/services/brews.rs#L26-L38
[B28]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/brews.rs#L50-L90
[B29]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/ids.rs#L6-L19
[B30]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/scripts/bootstrap-db.sh#L1-L33
[B31]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/images.rs#L154-L183
[B32]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/brews.rs#L353-L377
[C01]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/main.ts#L35-L45
[C02]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiStorage.ts#L144-L157
[C03]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/settings/settings.ts#L259-L272
[C04]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiExportImportHelper.ts#L73-L118
[C05]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L16-L26
[C06]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L92-L132
[C07]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L191-L230
[C08]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L286-L319
[C09]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-ai-bean-import.service.ts#L162-L181
[C10]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/camera-ocr.service.ts#L1-L16
[C11]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/bean/bean.ts#L21-L96
[C12]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/brew/brew.ts#L50-L111
[C13]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/brew/brew.ts#L247-L280
[C14]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/components/bean-information/bean-information.component.ts#L228-L240
[C15]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/data/cupping-flavors/cupping-flavors.json#L1-L55
[C16]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/package.json#L1-L20
[C17]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/pnpm-workspace.yaml#L1-L18
[C18]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/LICENSE#L552-L561
[C19]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiStorage.ts#L238-L253
[C20]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/assets/i18n/zh.json#L1-L12
[T01]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/pubspec.yaml#L1-L120
[T02]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/connection/web.dart#L6-L26
[T03]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/connection/native.dart#L9-L15
[T04]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/account_data_store.dart#L44-L126
[T05]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L150-L158
[T06]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L702-L765
[T07]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L1190-L1224
[T08]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/models/brew_step_model.dart#L1-L32
[T09]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/clients/beans_label_parser_client.dart#L17-L68
[T10]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/clients/beans_label_parser_client.dart#L72-L106
[T11]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/providers/coffee_beans_provider.dart#L816-L938
[T12]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/utils/version_vector.dart#L5-L75
[T13]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/providers/coffee_beans_provider.dart#L1091-L1138
[T14]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/brew_recording_service.dart#L45-L79
[T15]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/brew_recording_service.dart#L140-L154
[T16]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/data_export_service.dart#L104-L156
[T17]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/assets/CONTRIBUTORS.md#L1-L11
[T18]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/fonts/ProviderLabelSans-OFL.txt#L1-L25
[T19]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/ios/ci_scripts/ci_post_clone.sh#L1-L23
[T20]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/LICENSE#L552-L561
[T21]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/pubspec.yaml#L135-L173
[O01]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/db/index.ts#L1-L19
[O02]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/db/schema.ts#L7-L63
[O03]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/public/sw.js#L1-L5
[O04]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/workers/app.ts#L103-L148
[O05]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/lib/images.server.ts#L3-L32
[O06]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/components/RecipeCard.tsx#L31-L116
[O07]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/routes/bean.tsx#L52-L114
[O08]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/root.tsx#L16-L95
[O09]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/app.css#L1-L19
[O10]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/package.json#L5-L38
[O11]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/wrangler.jsonc#L7-L33
[O12]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/LICENSE#L1-L21
[O13]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/scripts/export-data.py#L1-L31
```
