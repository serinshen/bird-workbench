# 观鸟工作台

个人观鸟名录。主页就是工作台：AviList v2026（11,172 种；AviList Core Team. 2026. AviList: The Global Avian Checklist, v2026. https://doi.org/10.2173/avilist.v2026），按中文名、英文名、拉丁名检索，目 → 科 → 属级联筛选。一种鸟至少有一条「看到」才算已发现；记录若全部是「听到」，则是仅听到，不计入已发现；没有记录就是未发现。状态只由记录推导。每种鸟有自己的观察、野外照片和手记。收藏的野外照片在「影像记录」。

正在用的页面从 Cloudflare Worker 读记录、手记和照片。git 里的 `data/observations.json`、`data/notes.json` 和 `photos/` 是备份。登录只用邮箱里的一次性登录码或链接，详见 [SETUP.md](SETUP.md)。

工作台的 GitHub Pages 保持关闭（源分支 None）。<https://serinshen.github.io/bird-workbench/> 打不开，这次改动也不发布到那里。

晨间物种卡仍是独立的静态归档，不进工作台页面。Worker 从 [species-archive](https://github.com/serinshen/species-archive) 的 `main` 读取文件，挂在 `/species-archive/`。正式地址是 <https://birdingportfolio.top/species-archive/>，`www.birdingportfolio.top` 上是同一路径。单卡仍用原来的 `#` 加卡片 id，例如 `#2026-11-17-spoon-billed-sandpiper`。侧栏和物种页链到这个路径。`data/morning-cards.json` 只存卡片 id、学名和中文名；物种页用 id 拼链接，文件里没有图鉴网址。

野生小助手继续把新卡提交到 species-archive 的 `main`：照片、`data/cards.json`、`js/cards-data.js`，以及需要改无脚本后备时的 `index.html`。不要把这些文件拷进本仓库，也不必为每一张新卡部署工作台。挂载的缓存和 raw.githubusercontent.com 的缓存各大约五分钟，所以新卡提交后可能要五到十分钟才出现在正式域名上。某张卡要出现在物种页时，才把对应的 `{id, scientificName, zh}` 写进 `data/morning-cards.json` 并部署。文件名保持现在的英文、数字、点和横线。旧的 `https://serinshen.github.io/species-archive/` 跳转还要在 species-archive 仓库里做，不能在这个仓库完成。

鸟况周报的目录在 `#/weekly`，点标题进入 `#/weekly/1` 这样的一期。各期写在 `data/weekly-issues.json`。正文是手写的公开鸟况，不从观察记录生成。第一期覆盖 2026-11-13 至 2026-11-19，刊期 2026-11-20。

## 数据

- `data/pack.b64`：AviList v2026 名录（gzip + base64），物种级，不含亚种。英文名和分类用 AviList。中文名优先用 eBird 简体中文名，并且只在 AviList 给出了对应的 Cornell 物种代码时使用；对不上的，沿用原先 1:1 学名上的中文名。没有中文名的种留空。
- `data/china-recordable-sci.json`：中国可记录 1,482 种，只做筛选，不是另一套分类。由原来的 1,491 个 IOC 学名按 1:1 改名或归并到 AviList 上。
- `data/protection-ranks.json`：AviList v2026 的 IUCN 等级，以及 2021 年《国家重点保护野生动物名录》的国家一级、二级。无危只在同时有国家保护等级时写入。
- `data/scientific-name-remap.json`、`data/avilist-v2026-migration.md`：学名迁移。生产库的改名要另跑，见 [SETUP.md](SETUP.md)。
- `data/observations.json`：备份。观察方式在导入时把原来的 `seen`、`seen_heard` 记为看到，`heard_only` 记为听到。`可疑` 只在原来的 `tentative` 为 true 时打开。
- `data/notes.json`：手记备份，按学名保存。
- `data/weekly-issues.json`：鸟况周报。每期手写。目录按刊期从新到旧，只显示日期和题目；正文用少量 Markdown（标题、列表、强调、链接）。
- `photos/`：野外照片备份。长边不超过 2000 像素，画面上有 `@SerinS`。文件里的 JPEG 注释 `WBWM:@SerinS` 用来跳过已经处理过的照片。

目、科在筛选里显示「中文名 + 拉丁名」。没有中文名时只显示拉丁名。属只显示拉丁属名。屏幕上的科名来自 AviList。导入记录里原来的类群写法留在每条记录的 `sourceGroup`，不覆盖名录。

时间按 Asia/Shanghai 保存，页面只显示日期和小时:分钟，不显示时区名称。没有钟点的记录只显示日期。

## 本地查看

先按 [SETUP.md](SETUP.md) 做本地迁移，再：

```bash
npx wrangler dev
```

名录本身也可以用静态服务器打开，但观察记录要等 Worker：

```bash
python3 -m http.server 8765
```

## 谁可以写

不登录可以看名录、记录和影像记录。只有 `ALLOWED_EMAIL` 里的邮箱登录之后才能添加、修改、收藏、上传和删除。允许名单留空时，登录框还在，但登录不会成功。

朋友用只读链接打开 `#/share/…`，不登录也能看全部观察，不能改。

删除一条观察前会先确认。删掉之后，只属于这条记录的照片会从 R2 去掉，收藏也会一起离开影像记录。
