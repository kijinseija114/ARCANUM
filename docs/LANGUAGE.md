# ArcanaScript 语言手册

每个文件定义一个法术入口。把下面的代码放进编辑器，施法时会给选中的实体一个向上的冲量。场景采用米、秒和牛顿，Y 轴朝上。

```arc
spell Push(target: Entity) {
    mana_limit(100);
    apply_impulse(target, vec3(0.0, 10.0, 0.0));
}
```

`spell` 可以没有参数，也可以接收一个 `Entity`。入口返回 `Void`。`mana_limit` 是声明，只允许在入口最外层出现一次。它接受 1 到 32768 的整数字面量，省略时使用 32768。所有函数、并行任务和回调共享本次法术的预算。

## 变量、类型与作用域

标识符区分大小写，支持中文和下划线。使用 `//` 写单行注释，使用 `/* … */` 写可嵌套的多行注释。声明、赋值、调用、`break` 和 `return` 后加分号。条件和循环的主体使用花括号。

局部变量必须初始化。`let` 固定绑定，`var` 允许重新赋值。可以用 `var speed: Float = 2;` 指定类型，也可以写 `var speed = 2.0;` 让编译器推导。`var speed = 2;` 得到 `Int`，之后不能写入 `2.5`。

一个代码块内不能重复声明同名局部变量。内层块允许遮蔽外层名字，初始化表达式仍可读取外层绑定。函数参数和循环变量不能重新赋值。

| 类型 | 写法与语义 |
| --- | --- |
| `Int` | 十进制整数，允许 `1_024` 形式的分隔符。使用精确整数运算，默认绝对值最多占 4096 个二进制位。 |
| `Float` | 有限的双精度浮点数，例如 `1.0`、`.25`、`2e-3`。内置常量 `PI` 和 `TAU` 分别表示 π 和 2π。 |
| `Bool` | `true` 或 `false`。条件表达式必须为此类型。 |
| `Vec2`、`Vec3` | `vec2(x, y)` 和 `vec3(x, y, z)`。只读分量 `.x`、`.y`，三维向量还有 `.z`。 |
| `Color` | `color(r, g, b)`，sRGB 通道范围 0 到 1。字段为 `.r`、`.g`、`.b`。 |
| `BodyKind` | 实体种类常量 `Plasma`、`Stone`、`Cube`、`Crystal`、`Ice`、`Metal`、`Glass`、`Light`、`Shard`。 |
| `Entity` | 带代次的实体句柄。读取 `.position`、`.velocity` 时查询当前场景。 |
| `CollisionEvent` | 碰撞事件，字段见下文。 |
| `Array<T>` | 可变的一维数组。元素类型必须是上表中的某一种，不能再嵌套数组。 |
| `Void` | 无返回值，只能用于声明返回类型。 |

## 表达式与函数

运算符按下表从高到低结合。同一层的二元运算符从左往右求值，可以用括号改变顺序。

| 优先级 | 运算符 | 规则 |
| --- | --- | --- |
| 1 | `()`、`[]`、`.` | 调用、下标、字段或方法 |
| 2 | `!`、一元 `+` 和 `-` | 布尔取反、数值正负号，向量支持取负 |
| 3 | `*`、`/`、`%` | 两个整数相除向零截断，取余仅用于整数 |
| 4 | `+`、`-` | 数值运算，或两个同维向量相加减 |
| 5 | `<`、`<=`、`>`、`>=` | 比较数值 |
| 6 | `==`、`!=` | 比较同类型值或混合数值，数组不可比较 |
| 7 | `&&` | 左边为假时跳过右边 |
| 8 | `\|\|` | 左边为真时跳过右边 |

数值混算时 `Int` 可以提升为 `Float`，超大整数转换后可能失去精度。需要整数时显式调用 `to_int`。向量可乘标量、除以标量，标量也可乘向量。可变变量和数组元素支持 `=`、`+=`、`-=`、`*=`、`/=`、`%=`。复合赋值只求值一次目标和下标。

`fn` 的形参必须标明类型。省略返回类型等价于 `-> Void`。返回值函数的每一条可达路径都必须 `return` 一个匹配的值。顶层函数支持前向调用、递归和相互递归。内置函数名不可重新定义。

```arc
fn gain(distance: Float, strength: Float) -> Float {
    return strength / max(distance, 1.0);
}

spell GravityWell(target: Entity) {
    mana_limit(4096);
    let center = target.position;
    for tick in 0..180 {
        let nearby = query_sphere(center, 15.0);
        for entity in nearby {
            let delta = center - entity.position;
            let distance = length(delta);
            if distance > 0.1 {
                let force = normalize(delta) * gain(distance, strength: 150.0);
                apply_force(entity, force);
            }
        }
        wait_ticks(1);
    }
}
```

位置实参写在命名实参之前。命名实参可以调整顺序，所有实参按源码出现的顺序求值。方法调用会把接收者放入第一个实参，`orb.orbit(target, radius: 5, speed: 2)` 等价于 `orbit(orb, target, 5, 2)`。

## 数组与循环

`[1, 2, 3]` 推导为 `Array<Int>`，`[1, 2.5]` 推导为 `Array<Float>`。空数组需要由声明、赋值、形参或返回类型提供元素类型。`[0; 25]` 计算一次初始值，重复次数是 0 到 4096 的整数字面量。要按运行时得到的数量初始化，可以在循环中调用 `push`。

数组从下标 0 开始。`let` 绑定的数组可以修改其元素和长度。将数组赋给其他变量或传给普通函数时共享同一个数组。`len(a)`、`a.len()` 和 `a.length` 都返回 `Int`。

```arc
fn appendSquares(a: Array<Int>, count: Int) {
    for i in 0..count { a.push(i * i); }
}

spell Sequence() {
    let a: Array<Int> = [];
    appendSquares(a, 8);
    a[0] += 1;
    var i = 0;
    while i < len(a) {
        if a[i] > 30 { break; }
        wait_ticks(a[i] + 1);
        i += 1;
    }
}
```

`for i in start..end` 在进入循环时求出两个整数边界，从 `start` 开始每次加一，到 `end` 之前停止。起点大于或等于终点时循环零次。`for item in array` 在进入时保存数组引用和初始长度，按下标读取每次迭代的实际元素。循环中追加的元素不会延长本次遍历。

`while` 每轮重新计算布尔条件，允许 `while true`。`break` 退出当前函数内最近的普通循环。`return` 退出当前函数、并行任务或事件回调。`if` 可接 `else if` 和 `else`。

## 模拟时钟、任务与碰撞

模拟每秒推进 60 步。`tick()` 返回施法以来的当前步号。`wait_ticks(n)` 暂停当前任务，`n` 是非负整数，零也会让出至少一步。等待期间其他任务和物理模拟仍能推进。`mana_remaining()` 返回剩余法力。

```arc
spell Halo(target: Entity) {
    mana_limit(4096);
    let tint = color(0.3, 0.8, 1.0);
    parallel for i in 0..6 {
        let angle = TAU * i / 6.0;
        let offset = vec3(cos(angle), 0.2, sin(angle)) * 3;
        let orb = summon(Light, target.position + offset);
        orb.orbit(target, radius: 3.0, speed: 1.5);
        orb.on_collision(|e| {
            emit_particles(e.point, tint, 20);
            release(Impulse, e);
        });
        wait_ticks(120);
        unsubscribe(orb);
        destroy(orb);
    }
}
```

`parallel for` 同时支持整数范围和数组。每次迭代建立独立任务，父任务在循环后等待全部直接子任务结束。可以用 `return;` 提前结束一个迭代任务。任务和回调各自按值捕获实际用到的外层变量，最多 32 个。数组会复制，实体句柄仍指向同一场景中的实体。修改捕获的局部变量不会写回父任务。

`on_collision(entity, |e| { … })` 订阅碰撞，也可以写成 `entity.on_collision(|e| release(Impulse, e));`。后续物理步的事件会触发新任务。`e.entity` 是订阅对象，`e.other` 是碰撞对方，`e.point` 是接触点，`e.normal` 是从对方指向订阅对象的法线，`e.speed` 是碰撞求解前相对速度在法线方向上的绝对值。`release(Impulse, e)` 先检查 `is_dynamic(e.other)`，再向对方施加 `-e.normal * e.speed` 的冲量。

`unsubscribe(entity)` 取消该实体的所有碰撞订阅。销毁实体也会清理它的订阅。如果入口已经返回，但仍有订阅或存活的召唤实体，模拟会继续运行并计费。

## 用动能发射，用余热制动

从工坊试验场打开「物理装配」，选等离子体、岩石或方块。每次切换弹体后，把发射动能调回 8.1 J，比较速度和杖端净反冲，再固定弹体调整注能。工坊会用独立的物理世界试射。下面的程序可直接在默认试验场运行。它把热量送到中心晶体，命中后用晶体的余热施加反向冲量。

```arc
spell HeatJet() {
    mana_limit(256);
    let start = cast_origin();
    let direction = normalize(cast_aim() - start);
    let bolt = summon(Plasma, start);
    charge(bolt, 32);
    launch(bolt, direction, joules: 8.1);
    bolt.on_collision(|hit| {
        if is_dynamic(hit.other) && heat_of(hit.other) > 0.0 {
            let impulse = vent(hit.other, -direction);
            emit_light(hit.point, color(0.3, 1, 0.76), impulse);
        }
    });
}
```

`launch(entity, direction, joules)` 的第三个参数是目标平动动能，单位 J。编译器把它拆成符文图上可检查的质量查询、动量查询、向量运算及一次 `apply_impulse`。目标动量为 `normalize(direction) × √(2 × mass_of(entity) × joules)`，需要施加的冲量为目标动量减去当前动量。因此重复发射同一运动物体会计入它已有的运动。使用非零方向和非负动能。单次冲量最多 80 N·s，等离子体限速 120 m/s，其余物体 48 m/s。超过限制时实际动能可能低于所填数值。

静止的 8 g 等离子弹得到 8.1 J 后，出手速度为 45 m/s，动量为 0.36 kg·m/s。换成 1 kg 方块，出手速度约 4.02 m/s，动量约 4.02 kg·m/s。村庄中的角色会承受对应的反冲，地阵施法则由地面承受。工坊没有角色，仍会记录杖端净冲量。在「动量与伤害」里查看正功、风阻耗散、靶体吸热、冲击波做功和回收的余热。

`Plasma` 用半径 4.5 cm 的轻质球近似受约束的亚音速等离子团，受重力和相对气流的平方阻力影响。注能按 16 J/MP 转为热能，飞行中每 0.85 秒减半。`charge_of` 显示为这发弹存入的名义 MP，`heat_of` 才是当前剩余的 J。首次接触时放出剩余热能，下一步可在回调中读取命中结果。未命中也只飞行约 2 秒。等离子弹无法调用 `set_gravity` 或作为 `orbit` 的被控物体。可用 `apply_force` 主动修正弹道。

`vent(entity, direction)` 用受热的常驻动态物体驱动一股反向气流。参数方向是物体所受冲量方向，不能为零。每次最多取用 1,024 J，至多 25% 用于物体与气流的机械运动。返回实际施加的冲量大小，单位 N·s。没有余热可用时返回零，调用仍需 2 MP。只能对常驻动态物体使用。固定靶、运动学靶和召唤物均不适用。示例面向默认试验场，若改成与其他召唤物混战，应先确认命中的目标身份。

## 动量、注能和伤害

在法术库打开[星爆术](../src/examples/CometBurst.arc)，按 **F5** 施法，再看调试器的「动量与伤害」。光球会在起点停留 24 步，飞向中心晶体，再于发射 72 步后消散。每次只改 `speed` 或 `energy` 其中一项，能保持光球的维持费用相同。

下表记录静风自由试验场的实测结果。星爆术沿用悬浮的 `Light`，便于单独比较速度和注能。需要研究重力、飞行散热和反冲时，可换用上面的 `Plasma` 示例。

| 初速（m/s） | 注能（MP） | 峰值动量（kg·m/s） | 总耗魔（MP） | 爆炸半径 | 受伤目标数 | 总伤害 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 | 0 | 2 | 134 | 无 | 1 | 1.60 |
| 24 | 0 | 6 | 138 | 无 | 1 | 16.22 |
| 24 | 256 | 6 | 394 | 5 m | 4 | 198.34 |
| 24 | 400 | 6 | 538 | 6 m | 7 | 459.70 |

### 发射时预付多少法力

`momentum_of(orb)` 返回质量乘以速度的向量，用 `length(momentum_of(orb))` 读取大小。同一召唤物的 `set_velocity`、`apply_impulse` 和 `apply_force` 共用操控预付额。三种操作的基础费用分别是 1、4 和 1 MP。操控费累计为 `max(累计基础费用, 1 + ceil(历次操作产生的最大动量))` MP。施力时计入本步合力预计产生的动量。虚拟机收取操控费的未付差额。

另外还要为物体动能的正增量和反冲给角色增加的动能付费。按 16 J/MP 向上取整，与这次应付的操控费取较高值。制动不退还法力。地阵把反冲交给地面。召唤的 `Light` 和 `Shard` 由场支撑，运动时有一笔有限的场能可用，超额正功仍要付费。持续控制重力或轨道时，这两类召唤物共用各自的每步维持费，其他物体另付控制费用。法术结束时解除控制。

例如，给静止的 `Light` 设置 24 m/s 的速度会扣 7 MP，其中 6 MP 记作「发射预付」。随后给同一光球转向时，能用预付额抵扣费用。「执行追踪」列出每条指令的实际扣费。「总耗魔」已包含预付、注能、召唤和维持等费用。

### 注能与命中

`charge(orb, 400)` 会立即扣除 400 MP，也可以写成 `orb.charge(mana: 400)`。只能为本次施法召唤的实体注能。每次传入正整数，单体当前储量最多 1024 MP。示例的 `energy = 0` 会跳过调用，直接调用 `charge(orb, 0)` 会报错。可以用 `charge_of(orb)` 检查剩余储量。

召唤物撞上晶体、测试物或靶标会造成直击伤害。正面命中的速度越高，直击伤害越大。下一次接触开始时会自动释放剩余储能，先碰到地面也会引爆，无需注册回调。释放的能量按距离、目标大小及遮挡分配，最多 12% 用于推动物体，88% 传为热量。附近物体可能被推开，受热后还可喷气。直接命中的目标能同时承受直击和范围伤害。`Light` 和 `Shard` 沿用按名义储量与距离衰减的范围伤害，其他弹体按目标吸收的热量计算范围伤害。

用 `damage_of(target)` 查询目标的累计承伤。工坊每次重新施法或重置世界会清空统计。点击场景实体可查看它的当前速度、动量、储能和承伤。单步调试时，指令执行即扣费，场景统计在物理步结束时更新。详见[魔法与物理](MAGIC_PHYSICS.md)。

## 自由漫游中的杖尖与笔迹

[直接施法](COMMONS.md)也运行编译后的 Arc 程序。单击或按住选择操作，出手时重新检查遮挡、材料、容器姿态和施法距离。沿水面拖动会补齐跨过的格子。区域内的有效落点分摊同一份法力，上限为 48 点。给一条长长的水路凝霜，通常需要来回多划几次。

内置手势由[随身术式](../src/field/touchSpells.ts)把笔迹传给虚拟机，坐标和预算在出手时固定。一般的工坊运行或随身法术没有笔迹，可以用 `cast_aim()` 取单一落点。实体之间的手势在出手时将较热者交给 `transfer_heat` 的第一个参数。自己写代码时该原语仍然只从第一端传向第二端。

在室外自由漫游时，工坊杖术只要读取 `cast_aim()`，便与直接施法共用可见表面的命中检测。从源码编译或从符文图载入都一样。瞄准麦穗取该丛的内部点，瞄准梁柱则保留接触面的局部坐标。若梁柱在起手后倒下，落点会跟随它移动到出手那一刻。之后同一法术再次读取的是出手时锁定的世界坐标。可在[金穗原](LANDSCAPE.md)用「守烬」试验。

| 调用 | 返回 | MP | 物理意义 |
| --- | --- | --- | --- |
| `stroke_size()` | `Int` | 0 | 采样数，未提供笔迹时为 0 |
| `stroke_point(i)`、`stroke_mana(i)` | `Vec3`、`Int` | 0 | 世界坐标和分得的法力。序号从 0 开始，越界会中止，读取预算不会划走法力 |
| `stroke_impulse()` | `Vec3` | 0 | 请求的冲量，倾倒时为角冲量，扬水时为初速，开沟与送风时为方向。缺省为零向量 |
| `lid_at(point)` | `Float` | 0 | 容器开盖比例，0 合盖，1 全开 |
| `chill(entity, mana)`、`chill_fuel(point, mana)` | `Float` | `mana` | 返回实际抽热 J。材料以初始固相为能量下限，油最低 −40 °C。与 `chill_water` 一样，每 MP 供 16 J 功，最多抽 64 J。抽出的热和消耗的功一起排入周围空气 |
| `conduct_water(body, point, mana)`、`conduct_fuel(body, point, mana)` | `Float` | `mana` | 五种固体材料与水、冰或油导热。两端可见，间距至多 8 m，每 MP 最多转移 256 J，上限 4096 MP。返回流入水或油的 J，负值表示它向实体放热 |
| `push_water(point, impulse, mana)` | `Vec3` | `mana` | 在连续水面施加水平冲量，返回实际传给水的 N·s。可用功同时限制水流和反冲 |
| `push_air(point, impulse, mana)` | `Vec3` | `mana` | 在可见开口施加一物理步的法向冲量，返回实际 N·s。门窗关闭时作用为零，持续送风时可先检查 `opening_at` |

## 室外地表与承重

[麦田、风与水](LANDSCAPE.md)使用世界坐标。下表的 `point`、`land`、`water`、方向与速度均为 `Vec3`，`body` 是 `Entity`。指定的 `mana` 为正整数，传热上限 4,096，其他操作上限 32,768。操作需要可见的落点，最远 24 m。未命中材料时，质量、承载力和载荷比读数为零。可改写[守烬](examples/WatchEmbers.arc)以不同温度触发抽热，也可以改写[分烟](examples/PartSmoke.arc)，根据烟尘浓度和局部风速决定何时送风。[越岸水](examples/AcrossBank.arc)通过 `ground_at` 取得对岸高度，按重力计算一条抛物线的初速并调用 `spray_water`。试试[托烟](examples/SmokeLift.arc)和[缓流](examples/HoldBank.arc)，前者检查呼吸高度的烟与上升速度，后者根据河床阻力和实际水流调整出力。详见[风、烟与上游来水](WATERSHED.md)。

| 调用 | 返回 | MP | 物理意义 |
| --- | --- | --- | --- |
| `heat_land(point, mana)` | `Void` | `mana` | 供给草木或构件 16 J/MP。含水、散热、氧气和燃料决定能否持续燃烧 |
| `chill_land(point, mana)` | `Float` | `mana` | 抽取高于 20 °C 的余热，返回实际 J，每 MP 最多抽 64 J |
| `conduct_land(body, land, mana)`、`conduct_shore(water, land, mana)` | `Float` | `mana` | 在可见固体或槽渠冰水面与草木、构件间转移热量。两端相距至多 8 m，传热上限 256 J/MP，正值为地表材料得到的 J |
| `conduct_surfaces(a, b, mana)` | `Float` | `mana` | 两个位置分别命中不同的草木或构件，两端相互可见、间距至多 8 m。每 MP 最多 256 J，额度上限 4,096 MP。正值为流向 b 的 J，负值为流向 a 的 J。温度相同时返回零 |
| `gust_at(point, direction, mana)` | `Vec3` | `mana` | 沿水平投影给附近空气施加动量，返回实际冲量 N·s。障碍物、可用功和施法者反冲影响结果 |
| `draft_at(point, direction, mana)` | `Vec3` | `mana` | 对室外空气施加三维冲量。落点须露出水面。点中临街门窗时作用于外侧空气。上托、下压或斜吹都会反冲，返回实际 N·s |
| `drive_flow(point, direction, mana)` | `Vec3` | `mana` | 沿水平投影推动相连的地表水，返回实际冲量 N·s。只改变动量，不增加水量 |
| `soil_change_at(point)` | `Float` | 0 | 相对初始标高的变化 m，包括开沟、冲刷、堆土和淤积 |
| `sediment_at(point)` | `Float` | 0 | 地表水携带的泥沙浓度 kg/m³，干床为零 |
| `washed_soot_at(point)` | `Float` | 0 | 当地一平方米内随水迁移的烟尘和退水后留下的烟灰总量 kg。悬沙与空中的烟另计 |
| `bed_shear_at(point)` | `Float` | 0 | 最近地表水步对床面或岸脚的峰值剪应力 Pa |
| `critical_shear_at(point)` | `Float` | 0 | 当地开始起沙的剪应力 Pa，随根系、含水和翻土变化。零表示不可冲刷，判断起沙前先排除零 |
| `spray_water(point, velocity, mana)` | `Float` | `mana` | 从可见的室外水面取水，按请求的初速 m/s 抛出，返回实际取走的 kg |
| `furrow(point, axis, mana)` | `Float` | `mana` | 沿轴线开沟，把土填到两边，返回搬动的 kg。水床、坡度、松土范围和能量会限制开挖 |
| `dry_mass_at(point)`、`moisture_at(point)` | `Float` | 0 | 命中的可燃干料 kg、可接触的水 kg。贴地材料含同格孔隙水和积水 |
| `land_temp_at(point)`、`ground_at(point)` | `Float` | 0 | 材料温度 °C，未命中则查地表水，缺省 20 °C。后者为含土方位移的标高 m |
| `support_at(point)`、`load_ratio_at(point)` | `Float` | 0 | 剩余强度比例、竖向与侧向合计载荷占承载力的比例。超过 1 或失去力矩平衡将失稳，脱落后两者为零 |

## 内置函数速查

数学函数的角度使用弧度。`sin`、`cos`、`sqrt`、`floor`、`ceil` 接收并返回 `Float`。`abs`、`min`、`max`、`clamp` 根据实参选择整数或浮点重载。`to_float` 和 `to_int` 显式转换数值。`length`、`normalize`、`dot`、`distance` 支持二维和三维向量，`cross` 支持三维向量。零向量归一化后仍是零向量。

| 场景操作 | 返回值 | MP | 用途 |
| --- | --- | ---: | --- |
| `summon(kind, position)` | `Entity` | 32 起 | 另付成形、提升和制冷费，存活每步再付 1 MP |
| `creation_cost(kind, position)` | `Int` | 0 | [生成报价](MATERIALS.md#生成与回收)，不预占资源 |
| `heat(entity, mana)` | `Void` | `mana` | 24 m 内无遮挡，每 MP 输入 16 J，整数 1 至 32,768 |
| `transfer_heat(source, target, mana)` | `Float` | `mana` | 两端间距不超过 8 m，每 MP 最多导出 256 J，整数 1 至 4,096。返回实际转移的 J，受阻或无正温差时仍扣费 |
| `temperature_of(entity)` | `Float` | 0 | 材料温度 °C。无材料热容时返回环境温度 |
| `heat_capacity_of(entity)` | `Float` | 0 | 当前显热热容 J/K。不含潜热，光场与等离子体返回 0 |
| `melt_of(entity)`、`vapor_of(entity)` | `Float` | 0 | 当前水样的熔化比例与待分离汽相比例。物理步结束时蒸汽离开水样，查询蒸汽积存请用 `steam_at` |
| `integrity_of(entity)` | `Float` | 0 | 结构完好度 0 至 1，碎块为 0 |
| `stress_of(entity)` | `Float` | 0 | 最近物理步测得的材料峰值拉应力，单位 Pa |
| `water_at(point)` | `Float` | 0 | 读取内腔或槽内液深 m。槽外取覆盖该三维位置的最大水团厚度，加上当地地表积水深度 |
| `water_temp_at(point)` | `Float` | 0 | 依次读取内腔、槽内水柱、对应地表积水或覆盖此点的水团温度 °C。无水时返回当地气温 |
| `heat_water(point, mana)` | `Void` | `mana` | 加热[槽内水柱](BASIN.md)、内腔格或上述[单个水团](WATER_HEAT.md)，水团须能控制水源，距施法原点 24 m 内且无遮挡。整数 1 至 32,768，每 MP 输入 16 J |
| `level_at(point)` | `Float` | 0 | 按 X、Z 查槽内水位或槽外地表水位的世界标高 m，槽内含冰的等质量排水，无水返回 0 |
| `ice_at(point)` | `Float` | 0 | 连续可承重冰面厚度 m，低于 1 mm、碎裂或淹没时返回 0 |
| `ice_stress_at(point)` | `Float` | 0 | 最近一步冰面该格的应力 Pa |
| `spilled_at(point)` | `Float` | 0 | 该槽累计越过边界的水量 kg，包含待汇入外部水团的部分 |
| `chill_water(point, mana)` | `Float` | `mana` | 在 24 m 内从可见的湿水柱、内腔格或可控水团抽热。整数 1 至 32,768，每 MP 输入 16 J 工作，最多转移 64 J，返回实际抽热 J。[凝桥](../src/field/spells/Weave.arc)逐列调用 |
| `fuel_at(point)` | `Float` | 0 | 命中的[琥珀油](FUEL.md)盘、内腔格、地表油斑或水面油格内剩余液体质量 kg |
| `oil_at(point)` | `Float` | 0 | 当地浮油或内腔格等效油层厚度 m，水槽按 X、Z 寻址 |
| `oil_burning_at(point)` | `Bool` | 0 | 命中的油斑或水槽油格表面正在燃烧。需采样到油层高度 |
| `floe_spin_at(point)` | `Float` | 0 | 对应水槽格中碎冰绕 +Y 轴的角速度 rad/s，未命中返回 0 |
| `pockets_at(point)` | `Int` | 0 | [动态容器](POCKETS.md)内独立气室总数，未命中返回 0 |
| `vessel_flame_at(point)` | `Bool` | 0 | 当前气室刚完成的物理步是否有气相燃烧，未命中返回假 |
| `floe_angular_at(point)` | `Vec3` | 0 | [冰片](FROST.md)在世界坐标中的角速度 rad/s，未命中返回零向量 |
| `floe_breaks_at(point)` | `Int` | 0 | 所在槽内冰片二次破裂累计次数，未命中返回 0 |
| `energy_total()` | `Float` | 0 | 最近结算的全场热、相变、化学、储能与机械能之和 J |
| `energy_error()` | `Float` | 0 | [全场能量](ENERGY.md)相对初始状态的库存变化减累计净输入，单位 J，有正负号 |
| `water_velocity_at(point)` | `Vec3` | 0 | 槽内相邻格面平均后的水平流速或槽外地表水流速 m/s |
| `ice_load_at(point)` | `Float` | 0 | 该格实际承受的角色和试件载荷 N，取最近一步 |
| `gas_volume_at(point)` | `Float` | 0 | 当地有限气体单元可用体积 m³，室外返回零 |
| `surge_at(point)` | `Float` | 0 | 水槽排水管上一步有符号瞬态压差峰值 Pa |
| `gate_at(point)` | `Float` | 0 | 水槽的排水阀开度，缺少管道返回 0 |
| `set_gate(point, opening)` | `Void` | 12 | 调节 24 m 内可见水槽的排水阀，范围 0 至 1。分多步关阀可降低[水锤](HYDRAULICS.md) |
| `vessel_mass_at(point)`、`vessel_spill_at(point)` | `Float` | 0 | [动态容器](VESSELS.md)当前装水量、累计排水量 kg，未命中返回 0 |
| `tip_vessel(point, axis)` | `Void` | 4 | 通过地阵施加世界坐标角冲量 N·m·s。需可见、距离不超过 24 m，做功不超过 64 J，转速不超过 18 rad/s |
| `vessel_pressure_at(point)` | `Float` | 0 | 命中[动态内腔](DELTA.md)的绝对气压 Pa，未命中返回 0。表压等于命中读数减 101325 Pa |
| `vessel_ice_at(point)`、`vessel_oil_at(point)` | `Float` | 0 | 整只容器内的冰或油质量 kg。冰已包含在 `vessel_mass_at` 的水量中 |
| `set_lid(point, opening)` | `Void` | 12 | 地阵调整 24 m 内可见动态容器的开口面积比例。0 关闭，1 全开。无开孔的壳体无法开盖 |
| `fuel_vapor_at(point)` | `Float` | 0 | 当地琥珀油蒸气浓度 kg/m³，含室外气层 |
| `heat_fuel(point, mana)` | `Void` | `mana` | 加热 24 m 内无遮挡的琥珀油盘或水面油格。整数 1 至 32,768，每 MP 16 J，超过求解温度上限时拒绝 |
| `panel_load_at(point)` | `Float` | 0 | 附近围护板沿局部正法向的有符号合力，或室外承重构件承担的竖向重量 N |
| `panel_bend_at(point)` | `Float` | 0 | 板上[分布载荷](LOADS.md)产生的跨内峰值弯矩 N·m |
| `displaced_of(entity)` | `Float` | 0 | 上一物理步的平均排水体积 m³ |
| `steam_rate_of(entity)` | `Float` | 0 | 上一步物体与地表水接触产生的蒸汽 kg/s。离水为零。见[拦烬](examples/EmberBoom.arc) |
| `river_slip_of(entity)` | `Vec3` | 0 | 上一步浸水处的水速减去物体接触点速度，含转动，单位 m/s。未接触地表水时为零向量 |
| `buoyancy_of(entity)` | `Float` | 0 | 上一物理步的[静浮力](BUOY.md) N，撞水和阻力另计 |
| `smoke_at(point)` | `Float` | 0 | 烟尘质量浓度 kg/m³，室外按距地高度选取七层中的一层 |
| `gas_fuel_at(point)` | `Float` | 0 | [未燃气体化学能](SMOKE.md)密度 J/m³，气室与室外网格均可读。烟尘与未燃气体分开计算 |
| `heat_air(point, mana)` | `Void` | `mana` | 加热 24 m 内无遮挡的空气单元，每 MP 输入 16 J。室内与容器上限 3,000 K，室外上限 640 °C |
| `chill_air(point, mana)` | `Float` | `mana` | 从 24 m 内可见的室外空气抽热，返回抽出的 J。下限 1 °C，近地水蒸气过饱和时可凝水 |
| `pressure_at(point)` | `Float` | 0 | 当地绝压 Pa，室外含近似风压，水柱内另含静压。减去 101325.0 得表压 |
| `boiling_at(point)` | `Float` | 0 | 当地气压下水的沸点 °C，室外为 100。泄压后热水可能闪蒸 |
| `oxygen_at(point)` | `Float` | 0 | 氧气体积分数，室外参考值 0.2095 |
| `steam_at(point)` | `Float` | 0 | 采样点所在的室内、室外空气单元或压力舱内的水蒸气质量 kg，和可见水雾分开记录 |
| `air_velocity_at(point)` | `Vec3` | 0 | 局部流速 m/s，含破口、门窗射流及室外风 |
| `air_temp_at(point)` | `Float` | 0 | 局部气温 °C，室外参考值 20 |
| `sealed_at(point)` | `Bool` | 0 | 当地空气与室外隔绝。显式舱按阀门判断，建筑按全部相连空间判断 |
| `opening_at(point)` | `Bool` | 0 | 最近的构件已打开或破裂，距表面超过约 0.22 m 时为假 |
| `smoke_flux_at(point)` | `Float` | 0 | 上一步穿过外门窗的烟尘净流量 kg/s。进屋为正，向街上排出为负。关闭或未找到外开口时为零。见[避烟](examples/SmokeLatch.arc) |
| `set_open(point, open)` | `Void` | 16 | 用 Bool 指定门窗状态，要求 24 m 内可见。受阻无法关闭，已破裂无法复原 |
| `breach(point, mana)` | `Void` | 指定额度 | 向 24 m 内可见的实体构件做功。Int 为 1 至 32768，每 MP 16 J，可累积损伤 |
| `valve_at(point)` | `Float` | 0 | 读取开度 0 至 1，舱外及破裂后为 1 |
| `set_valve(point, opening)` | `Void` | 12 | 选择包含该点的舱室，`opening` 为 0 至 1 的 Float。超过 24 m、建筑遮挡或舱不存在时无效果，仍收费 |
| `is_burning(entity)` | `Bool` | 0 | 检查是否正在燃烧 |
| `fuel_of(entity)`、`fuel_stock()` | `Float` | 0 | 实体剩余化学能、世界可召唤木料的化学能库存，单位 J |
| `destroy(entity)` | `Void` | 0 | 销毁本次施法召唤的实体 |
| `position_of(entity)`、`velocity_of(entity)` | `Vec3` | 0 | 读取位置或线速度 |
| `mass_of(entity)` | `Float` | 0 | 读取可动质量，单位 kg。固定和运动学刚体返回零 |
| `momentum_of(entity)` | `Vec3` | 0 | 读取线动量，单位为 kg·m/s |
| `kinetic_of(entity)` | `Float` | 0 | 读取平动动能，单位 J |
| `wind_velocity()` | `Vec3` | 0 | 读施法原点的空气速度，单位 m/s，向量指向风吹去的方向 |
| `drag_of(entity)` | `Vec3` | 0 | 读取当前空气阻力，单位 N |
| `charge(entity, mana)` | `Void` | `mana` | 为自己的召唤物注能，参数类型为 `Int` |
| `charge_of(entity)` | `Int` | 0 | 读取尚未释放的名义储量，单位 MP |
| `heat_of(entity)` | `Float` | 0 | 实物相对初始固态的焓，可为负。等离子体返回剩余热量，单位 J |
| `vent(entity, direction)` | `Float` | 2 | 消耗常驻动态物体的余热喷气，返回物体获得的冲量大小，单位 N·s |
| `damage_of(entity)` | `Float` | 0 | 读取目标在当前世界中的累计承伤 |
| `is_alive(entity)`、`is_dynamic(entity)` | `Bool` | 0 | 检查句柄有效性或实体能否受力 |
| `query_sphere(center, radius)` | `Array<Entity>` | 1 | 查询球内的可控动态实体 |
| `raycast(origin, direction, distance)` | `Entity` | 1 | 获取射线的首个命中，用 `is_alive` 判断是否命中 |
| `launch(entity, direction, joules)` | `Void` | 同冲量 | 按目标动能编译为质量、动量查询和一次冲量 |
| `apply_force(entity, force)` | `Void` | 基础 1 | 施加当前步的力，单位 N，按合力预计动量和正功预付 |
| `apply_impulse(entity, impulse)` | `Void` | 基础 4 | 施加瞬时冲量，单位 N·s，计算动量、正功及反冲 |
| `set_velocity(entity, velocity)` | `Void` | 基础 1 | 给出目标速度，单位 m/s，按实际变化计算正功及反冲 |
| `set_gravity(entity, scale)` | `Void` | 1 | 用竖直力控制等效重力，非场类物体后续每步另付 1 MP |
| `set_color(entity, color)` | `Void` | 1 | 设置颜色 |
| `attach_constraint(entity, anchor, length)` | `Void` | 8 | 连接两个实体 |
| `orbit(entity, target, radius, speed)` | `Void` | 6 | 绕 Y 轴运动，角速度单位 rad/s，非场类物体后续每步另付 6 MP |
| `emit_light(position, color, intensity)` | `Void` | 2 | 发出短暂亮光 |
| `emit_particles(position, color, count)` | `Void` | 2 | 发射指定整数数量的粒子 |
| `cast_origin()` | `Vec3` | 0 | 施法时的杖尖，或固定阵心 |
| `cast_aim()` | `Vec3` | 0 | 本次施法锁定的三维瞄准点 |
| `caster_position()` | `Vec3` | 0 | 施法者当前脚下的坐标，每次调用重新读取 |
| `ground_cast()` | `Bool` | 0 | 此次施法是否来自地面法阵 |

### 从工坊到星栖村

四个上下文函数在两处都能运行。工坊提供固定的起点 `(0, 1.4, 4)` 和脚下坐标 `(0, 0, 4)`，以中心晶体为瞄准点，`ground_cast()` 为假。村庄用动作出手时的杖头位置，地阵取离地 0.12 米的阵心。留阵锁定当时的起点和瞄准点，启阵后读取的角色位置仍是实时值。入口的可选实体参数与三维瞄准点相互独立。

可对照[翡翠环](../src/field/spells/JadeWard.arc)的移动与固定分支、[星芒](../src/field/spells/Starflare.arc)的风偏与重力补偿，以及[牵星](../src/field/spells/Tow.arc)的牵引与制动。在星栖村按 **J** 选择[广场抢运](SALVAGE.md)，即可用第 1 格牵星对比第 6 格工坊术。

## 运行边界与诊断

编译器接受最多 131072 个 UTF-16 代码单元、32768 个词法单元、128 个 UTF-16 代码单元长的标识符和 96 层语法或表达式嵌套。一个程序至多包含 1024 个函数与回调、16384 个基本块、65536 条指令。单个函数最多占用 4096 个形参、临时值及局部变量位置。源码偏移从 0 开始，区间左闭右开，行列从 1 开始，列按 UTF-16 计算。

语法错误和类型错误会阻止生成程序。不可达语句会收到警告。编译器不要求静态证明循环会结束。默认执行预算为 100 万 Gas，每步最多调度 2 万条指令，最长持续 1800 步。默认堆预算 4 MiB，任务上限 256，召唤实体上限 512，事件预算 256，调用栈深度上限 96。除零、数组越界、无效实体、非有限浮点结果与资源耗尽都会让虚拟机停止本次施法。

可在 [示例目录](../src/examples/) 继续阅读递归分形、并行控制与细胞自动机。完整签名和代价见 [内置函数表](../src/contracts/builtins.ts)，默认执行预算见 [运行时契约](../src/contracts/runtime.ts)。
