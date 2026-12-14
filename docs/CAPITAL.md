# 赤霄皇城

[观看 54 秒巡游](images/capital-tour.mp4) · [打开皇城坊图](images/capital-map.png) · [查看六种民居陈设](images/capital-homes.jpg) · [返回世界地图](WORLD.md)

皇城的室外范围从 44 × 44 米扩到 80 × 80 米。日轮广场以北是王宫前朝与内苑，南侧御道贯穿住宅街。沿东桥大街能抵达河边，西门大街通往草原。**39 个门牌可以进入**，包括 4 处王宫建筑、3 家商铺、18 户单层民宅和 14 户两层民宅。

![赤霄皇城鸟瞰、宫门与庭院、四座殿阁、街市、河桥、商铺和民居](images/capital.jpg)

## 第一次进城

1. 在[星栖村](http://127.0.0.1:5173/#village)按 **M**，点击「赤霄皇城」并标记路线。沿北桥进风咏草原，到十字路口向东走。也可以从晶脉矿山向北进城。以后在世界地图点击已经到访的皇城即可传送。
2. 进城时面向承天殿。先按 **N**，点「承天殿」或选中屋顶，点「标记步行路线」。镜头会朝向第一段路。用 **WASD** 和拖动视角跟随金色箭头，走上白石御阶。绕去别的巷子后，路线会从当前位置重新接上。
3. 门前地面有一枚金印。走近后按 **G** 或点击「进入承天殿」。沿红毯走到大殿另一端，可以登上御座前的九级台阶。原路回到室内南门，按 **G** 返回同一门外。
4. 想直接去下一处时，在室内按 **N**，选好下一个门牌再点「出门并引路」。例如，从承天殿门外沿金色箭头绕行东阙或西阙，就能抵达后方内苑的摘星台。只想出门时点「回到门外」。

触屏可点左上方的「皇城坊图」或从暂停菜单进入。民宅显示为屋顶金点。小屏上也能从「按街巷选择建筑」名录选门牌，再推动摇杆步行。**N** 或 **Esc** 关闭坊图。**C** 恢复朝北视角。布阵预览中先按 **Esc** 取消预览再进门。

![从朱雀御道经西阙到摘星台的步行路线，右侧为按街巷分组的名录](images/capital-map.png)

![夜间前往摘星台，金色箭头从绸庄与路灯间穿过，绕向西阙](images/capital-route.jpg)

## 去哪里看什么

| 地段 | 建议路线与室内 |
| --- | --- |
| 王宫前朝 | 承天殿居中。西侧天禄阁摆着高书架和卷轴，东侧含章殿设有宴席、宫灯与山水屏。 |
| 王宫内苑 | 由两侧宫门进入。池中有游鱼和荷叶，两边的棋亭可以走入。摘星台内的浑天仪沿星图旋转。 |
| 长乐坊、锦官坊 | 御道东侧进栖霞茶楼，向西过街进春锦绸庄。百草堂在东桥大街北边。 |
| 铜雀市、杏花巷 | 向西看果摊、瓷器和布匹，穿过市集到花架与盆景较多的杏花巷。 |
| 曲水里、南门街 | 东侧三座桥可双向过河。沿河向南走到水月阁，再往西回到灯市。南城门通往晶脉矿山。 |

**游览范围**　王宫和商铺各有专用室内。民宅共用单层、两层两种户型，可镜像摆放，并组合琴案、茶席、彩瓷、花木、书画、织物六套陈设。进门时单独载入适合跟随镜头的房间，内外尺寸不按一比一衔接。城墙、塔楼、街摊和城外远景用于布景。店内可自由走动，本阶段没有交易、住户对话或拾取家具。

![风铃小院的琴案，莲心小院的花架，锦鲤居的瓷器，织云居的绣布，竹影斋的书案和梅影居的茶席](images/capital-homes.jpg)

## 进出与存档

- 进出房间保留装备、所选法术槽、生命、体力、法力和时钟。场景内的法术、留阵和召唤物随切换结束。房间内按 **R** 会从同一房间的入口重新开始。
- **M** 仍使用世界探索记录，室内也能传送至其他已探索地区。从室内为未探索地区引路会先返回门外，再通往城门。城内的门牌只提供步行引导。进入 39 个房间均沿用 `capital` 这一地区 ID。
- 浏览器保存已探索地区。重新进入旅途从村庄出发，房间位置和临时路线不写入存档。同一台机器上更换浏览器配置或本机端口会使用独立的记录。

## 按分区修改

模型直接用项目的 Three.js 几何工具生成。米制坐标中，东为 +X，北为 −Z。城内 11 个静态区块可分别构建和裁剪。编辑一处民居时，无需重新制作王宫或世界地图底图。

| 想调整的内容 | 主要入口 |
| --- | --- |
| 王宫尺度、台阶和门前平台 | [主殿](../src/field/regions/palace.ts)定义御阶高度与承天殿门位。[侧殿、宫门和北殿](../src/field/regions/imperial/court.ts)从各自占地推导门位。 |
| 街巷、水系和花园 | [街道数据](../src/field/regions/imperial/streets.ts)统一管理铺装中心线、河宽、桥、宫门、棋亭和池塘。[水岸](../src/field/regions/imperial/water.ts)、[庭园与城墙](../src/field/regions/imperial/garden.ts)和[集市](../src/field/regions/imperial/market.ts)分别生成模型。 |
| 民宅与商铺 | [地块表](../src/field/regions/imperial/plots.ts)分东、西、集市、沿河四组。修改位置、朝向、宽深、瓦色、房型和陈设。[立面](../src/field/regions/residences.ts)处理门窗、飞檐和店旗。 |
| 室内与陈设 | [房型注册](../src/field/regions/imperial/rooms/index.ts)分派到[御座大殿](../src/field/regions/imperial/rooms/throne.ts)、[藏书宴饮与观星](../src/field/regions/imperial/rooms/royal.ts)、[商铺](../src/field/regions/imperial/rooms/trades.ts)和[民宅](../src/field/regions/imperial/rooms/homes.ts)。[六种陈设](../src/field/regions/imperial/rooms/studio.ts)共用桌面和侧墙的占地。 |
| 门牌、地图和路线 | [门框坐标](../src/field/regions/doors.ts)决定入口判定和出门位置。[匾额与箭头](../src/field/regions/imperial/signage.ts)、[坊图](../src/field/atlas/City.tsx)和[步行引路](../src/field/regions/imperial/navigation.ts)共用门牌与障碍数据。 |
| 新区块和区域边界 | 在[皇城总装](../src/field/regions/capital.ts)将区块加入 `combine`。世界边界与城门出口见[道路表](../src/field/atlas/routes.ts)。如改变整个城市的边长，还要调整坊图比例尺、城墙、道路、远景及地表采样范围。 |

### 改一户民居

下面是地块表中的风铃小院。参数依次为稳定 ID、显示名、中心 X/Z、正门朝向、宽、深、瓦色、户型和陈设。

```ts
tea('bell', '风铃小院', 10.5, 14.6, west, 5.6, 4.5, 'dusk', 'home', 'strings')
```

- `tea` 在这里是长乐坊的地块函数。把末尾的 `'strings'` 换成 `'porcelain'` 就能只更换这户的陈设。省略最后一项时使用该街巷的默认陈设。将 `'home'` 换成 `'loft'` 会同时生成二层立面、楼梯、楼板和卧房。
- 移动或重命名房屋时保留 ID。添加新房时给它唯一 ID。局部 +Z 指向门外，`yaw = 0` 朝南。前门中心向外 1.22 米处是引路终点和出门落点，需要留出角色转身空间。
- 变更道路时同时检查建筑、摊位、围栏和门前净空。铺装控制视觉走向，碰撞数据决定哪里能走。寻路使用 0.5 米网格，并在简化拐点时检测斜向遮挡，避免城内路线触发出城。

### 改房型或增加新室内

[Layout](../src/field/regions/imperial/rooms/layout.ts) 的 `size` 依次为室内半宽、半深、净高。`plan.place` 用同一组坐标放置模型和碰撞盒，`plan.detail` 只绘制装饰。家具默认贴合当地 `walkHeight`。围墙可传显式基高，吊灯用 [pendant](../src/field/regions/imperial/rooms/shell.ts) 自动登记镜头净空。带台阶的北侧平台还需设置 `room.platform`，供[地板与地毯](../src/field/regions/imperial/floor.ts)贴合高差。

新增房型时，在 `Chamber` 中增加类型，注册 `Blueprint`，填写布局配色和坊图说明，再给对应地块指定房型。房间和街景在切换时使用各自的物理世界。城外 8 区无需修改。

修改后运行 `npm test -- tests/integration/capital.test.ts tests/integration/atlas.test.ts`。再按[项目验收步骤](VERIFICATION.md)构建并运行浏览器测试。

移动街区后，可以额外检查任意两扇门之间的步行路线。下面的 PowerShell 命令临时打开全路线检查，运行结束后恢复原来的环境变量。当前 39 个门牌会产生 1,482 条有向路线，新增门牌也会自动纳入。

```powershell
$previous = $env:ARCANUM_ALL_STREETS
try {
  $env:ARCANUM_ALL_STREETS = "1"
  npm test -- tests/integration/capital.test.ts
} finally {
  $env:ARCANUM_ALL_STREETS = $previous
}
```
