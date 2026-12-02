# SCA 参考实现核查与开工前确认

日期：2026-12-01，Asia/Hong_Kong。范围：用户要求的开工前补充核查。本轮只检查源码和公开说明、更新文档；未开始 Alpha、未新增技术原型、未运行参考应用或启动浏览器。

## 1. 已收到的用户确认

- 用户已选择 **C：独立开发**，继续采用本地优先、可选 SQLite 自托管及多设备同步路线，不再重复请求路线确认。
- 用户明确允许 **本会话启动内置浏览器测试本地页面**。这是授权解除，不是测试通过；不扩张为外部网站操作、真实付费 AI 请求或对外发布的授权。
- 多模态配置采用 Base URL、Key、默认模型；图片默认使用同一模型，可选单独指定视觉模型。文本和图片分别实测，不能从模型 ID 推断实际支持。此项澄清已写入架构报告。
- AI 包装识别属于 Alpha，采用字段规则校验、可编辑草稿和用户最终确认。规则通过不代表图片事实正确；确认前不写正式库存、历史或配方。此项已写入架构报告。
- 用户提出 SCA 词表可直接引用，随后要求先检查参考项目如何处理。该意图优先于原始 R05 的产品偏好，但不等同于第三方权利人授予许可。本报告分别记录实现证据、授权证据和建议边界，不把官方轮图的条款直接扩大为“任何普通风味词都禁止使用”。

## 2. 核查方法与范围

优先检查 Phase 0 已固定的官方源码快照，不追随 main 更新，也不修改参考源码。四个替代项目的核查由 `gpt-6.1-sol`、`high` 子代理辅助，主代理抽查关键代码；Roastbook 由主代理核对。判断均为静态源码结论，未宣称 UI 运行验收通过。

| 项目 | 固定 SHA | 该项核查结论 |
|---|---|---|
| Roastbook | `b2acf7a21836607070201bac9e0b80ab6723318b` | 明确内置 SCA 第二层词语，9 类、28 标签；按分组列表管理 |
| Timer.Coffee | `537b9b542bc4e17fe4549a2b8ff07f42b9945272` | 简化分组标签及本地化，注释明确配色参考 SCA 2016 |
| Brewlog | `c4c5ad537c575f75e00be13d2c552d0276f4cd1d` | 用户自由输入；英文词语匹配分类并着色，注释明确参考 SCA |
| Beanconqueror | `2d6aa37d5cdfaa39e601da5ef14c226643c5cd41` | 三级风味 JSON、翻译键、可搜索多选和自定义；未确认这份词库源于 SCA/WCR |
| Open Beans | `1258aea02bdf8097af9546bd029121cc6144be5d` | 已检查范围内未发现 SCA/WCR 风味词表或相关选择器；普通配方标签不能算风味词表 |

以下相对链接指向本工作区的固定快照。替代项目完整文件名目录已检查，但 Beanconqueror 和 Timer.Coffee 是稀疏检出，未检出的原生平台文件和媒体内容未逐项读取；未追溯提交历史、私下授权或联系维护者。“未找到单独授权”仅表示该范围内缺证据，不断言上游从未获得授权。

## 3. Roastbook：SCA 词语做内置标签

- [taste-tags.ts:1](https://github.com/roastbook/app/blob/b2acf7a21836607070201bac9e0b80ab6723318b/src/lib/taste-tags.ts#L1)：注释明确是 SCA Coffee Taster's Flavor Wheel 的第二层；第 2–18 行定义 9 类、28 个英文标签，第 22–30 行展开标签并按名称查所属类别。数量已通过只读脚本重新计数，纠正中间汇报中的 29 个。
- [README.md:164](https://github.com/roastbook/app/blob/b2acf7a21836607070201bac9e0b80ab6723318b/README.md#L164)：向用户说明内置标签来自 SCA，可停用不用的标签并添加自定义标签。
- [taste-tag-settings.tsx:39](https://github.com/roastbook/app/blob/b2acf7a21836607070201bac9e0b80ab6723318b/src/components/settings/taste-tag-settings.tsx#L39)：按 SCA 类别、Custom、Disabled 分组；第 98–102 行再次说明来源，第 110–169 行渲染标题、标签、启停及删除入口。该模块是列表，而非圆形海报。
- [journal/taste-tags.ts:22](https://github.com/roastbook/app/blob/b2acf7a21836607070201bac9e0b80ab6723318b/src/journal/taste-tags.ts#L22)：创建自定义标签、处理重名；第 45–73 行规定内置标签可停用/恢复，自定义标签可删除。
- [0087_sca-taste-tags.sql:2](https://github.com/roastbook/app/blob/b2acf7a21836607070201bac9e0b80ab6723318b/drizzle/0087_sca-taste-tags.sql#L2)：按账户补入这组标签，兼容旧名称大小写/空格，并注明浏览器通过同步取得数据。此迁移流程不能直接套入本项目免登录本地初始化。
- [LICENSE](https://github.com/roastbook/app/blob/b2acf7a21836607070201bac9e0b80ab6723318b/LICENSE)：根软件许可证为 MIT。已检查相关源码、README、根 LICENSE、docs/public 文本及通知文件名；未找到 SCA 数据专门授权或对其另行解释的通知。

结论：**确实直接使用了 SCA 的一部分词语和分类，并明确署名来源；没有取得“完整官方词表已可自由再分发”的证据。** 不能把 28 个标签描述为完整风味轮，也不能只凭根 MIT 认为外部资料已完成授权核查。

## 4. 其他项目

### Timer.Coffee

[flavor_notes_picker.dart:3](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/widgets/roaster_profile/flavor_notes_picker.dart#L3) 明确为分组选择器，第 6 行注明配色匹配 SCA 2016；第 24–107 行用父类、子类与叶标签定义简化分类，不能说它原样内置官方完整词表。第 109–159、235–244 行以稳定 key 和本地化标签兼容旧值；第 262–353 行渲染 `FilterChip`。

[review_form.dart:793](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/widgets/roaster_profile/review_form.dart#L793) 在高级评价中调用；[review_body.dart:123](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/widgets/roaster_profile/review_body.dart#L123) 展示已选标签。[app_en.arb:2028](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/l10n/app_en.arb#L2028) 和 [app_zh.arb:1199](https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/l10n/app_zh.arb#L1199) 有中英标签。

已查到 SCA 来源注释和 GPLv3 软件许可入口；未找到该风味数据、配色或翻译的专项授权文件。感官维度页面的 SCA 说明不是风味词表授权。可参考稳定 key、本地化和分组交互，不据此复制官方配色或宣称许可已清关。

### Brewlog

[tasting_notes.rs:1](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/presentation/web/views/tasting_notes.rs#L1) 注明按 SCA 风味轮分类；第 5–15 行为九种颜色类别及默认类，第 41–69 行保留用户原文、按逗号/换行拆分，再依次精确、子串、模糊匹配，未知项回退；第 83–270 行是英文词语到类别的平面映射。

[add.html:393](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/templates/pages/add.html#L393) 使用自由文本框，[detail_cards.html:72](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/templates/partials/detail_cards.html#L72) 显示标签；[input.css:323](https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/static/css/input.css#L323) 的颜色样式注释也提到 SCA。

这是自由输入后分类着色，不是完整轮图选择器；该映射未见中文层。根 Apache-2.0 和源码署名不等于已查到数据专项授权。对本项目而言，可参考保留用户原文及未知词回退，不能把模糊匹配结果当作 AI 识别事实自动写入。

### Beanconqueror

[cupping-flavors.json:1](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/data/cupping-flavors/cupping-flavors.json#L1) 包含英文名、颜色、三级 `children`、数值 ID 和 `CUPPING_*` 翻译键。[cupping-flavors.component.ts:75](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/components/cupping-flavors/cupping-flavors.component.ts#L75) 解析各层翻译；[组件 HTML:6](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/components/cupping-flavors/cupping-flavors.component.html#L6) 提供自定义词、搜索及三级彩色复选列表。中英文映射分别在 [en.json:643](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/assets/i18n/en.json#L643)、[zh.json:643](https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/assets/i18n/zh.json#L643)。

JSON 未见来源或许可字段。README 中 “Cup your brews by SCA” 及 SCAA 杯测接口注释涉及评分，不能证明这份 JSON 就是官方 SCA 词库。已查 credits/licences 入口及根 GPLv3，未找到风味数据专项授权；其中 ngx-stars 的 CC0 不可借用于风味数据。该词库不能标为“官方 SCA 已授权中文词表”。

### Open Beans

[schema.ts:13](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/db/schema.ts#L13) 的 tag 对应配方模板类别；豆子和配方字段中未见风味词表实体。[bean.tsx:233](https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/routes/bean.tsx#L233) 也不能作为风味轮实现证据。已检索工作树中的 SCA/WCR、机构名称、flavor/flavour、tasting、aroma、lexicon、wheel；未发现相关文本实现。根 MIT 软件许可不构成风味数据授权证据。

## 5. 官方公开说明及其适用边界

- [SCA Digital Store](https://sca.coffee/store)：本轮实际读取到官方页面，第 144–149 行说明数字风味轮文件及 **CC BY-NC-ND 4.0**。该说明针对官方数字作品，不能据此反向认定每个普通单词均禁止用于标签，也不能认定整套层级、颜色、说明和译文可无条件按 AGPL 再分发。
- [SCA Flavor Wheel Guidelines](https://specialtycoffee.my.site.com/s/article/Flavor-Wheel-Guidelines)：搜索索引显示要求保留海报形式、正确标题、署名及出版审核等。直接打开返回 Loading/CSS Error，**未取得其当前完整正文**，仅把索引摘要作为补充，不伪称整页已读。核心许可结论以已读取的官方商店页面为依据。

本轮没有找到官方发布的、明确允许完整官方词表层级及译文自由再分发的独立数据许可证。参考项目已有代码、根软件许可证或来源署名都不能补足这条授权链；本报告也不据缺少公开证据断言参考项目侵权。

## 6. 本项目建议与未完成项

建议借鉴已定位模块的**术语标签、分组、本地化和自定义**方式。普通风味词按本项目的数据结构整理，使用自己的界面和配色；术语参考来源如实说明，不冒充 SCA 官方产品或官方中文译本。采用固定标签 ID 分离中英文显示；AI 返回的陌生风味词保持为可编辑草稿，不以“未命中内置词表”判定内容错误，也不自动强行归类。

“引用普通术语”“复制一个参考项目的小段代码”“原样复制完整官方分类/译文/轮图”分别判断。若实际提取许可明确的代码，保留对应版权和许可；不会仅凭这次静态核查，把完整官方素材标记为已清关。未确认的官方整套数据与素材不作为 Alpha 的必要依赖，通用风味标签、用户自定义及 AI 草稿可继续实现。不开新词库平台、通用规则引擎或导入插件来处理这项问题。

当前未完成的是完整官方数据/图像的再分发授权查证、正式应用的实际实现、真实 AI 端点测试及浏览器/Android 验收；这些均未标记通过。C 路线和本会话本地页面内置浏览器权限已确认，不再作为待审批事项。本轮未开始正式业务开发。

## 7. 实际检查与结果

- 使用 `rg` 按 `\bSCA\b`、`\bWCR\b`、机构名、风味/许可相关词搜索，避免把 Scale 误作 SCA；按固定文件行号读取上述源码、翻译及相关通知入口。
- 对 Roastbook 的 `SCA_FLAVOR_WHEEL` 对象执行只读 Python 计数：**9 类、28 标签**；各类个数为 2/4/2/4/2/4/3/2/5。没有修改或运行该对象作为业务代码。
- GitHub 连接器文件读取遇到传输错误，使用已有固定源码与公开网页读取交叉核对；未因此更换版本、克隆新仓库、改动 Git 配置或使用浏览器。
- 本轮更新仅限 `docs/phase0/` 中的补充报告、路线状态、浏览器授权记录及 AI 设计澄清。未改原始 v1.0.0 输入、未接入真实模型、未新增第三个 Phase 0 原型。
- 文档一致性检查 **PASS**：15 个原始输入文件哈希均未改变；4 份本轮报告的 37 个本地链接及适用行号均有效。这是文档检查，不是业务、浏览器或许可验收。

返回 [Phase 0 总报告](PHASE_0_REPORT.md)。
