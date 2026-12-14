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
| `BodyKind` | 实体种类常量 `Light`、`Stone`、`Crystal`、`Shard`、`Cube`。 |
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

## 动量、注能和伤害

在法术库打开[星爆术](../src/examples/CometBurst.arc)，按 **F5** 施法，再看调试器的「动量与伤害」。光球会在起点停留 24 步，飞向中心晶体，再于发射 72 步后消散。每次只改 `speed` 或 `energy` 其中一项，能保持光球的维持费用相同。

下表记录自由试验场的实测结果。伤害取决于命中位置、碰撞速度和周围目标的分布。

| 初速（m/s） | 注能（MP） | 峰值动量（kg·m/s） | 总耗魔（MP） | 爆炸半径 | 受伤目标数 | 总伤害 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 | 0 | 2 | 134 | 无 | 1 | 1.66 |
| 24 | 0 | 6 | 138 | 无 | 1 | 16.91 |
| 24 | 256 | 6 | 394 | 5 m | 4 | 199.41 |
| 24 | 400 | 6 | 538 | 6 m | 7 | 460.66 |

### 发射时预付多少法力

`momentum_of(orb)` 返回质量乘以速度的向量，用 `length(momentum_of(orb))` 读取大小。同一召唤物的 `set_velocity`、`apply_impulse` 和 `apply_force` 共用预付额。三种操作的基础费用分别是 1、4 和 1 MP。每次调用后，合计应付 `max(累计基础费用, 1 + ceil(历次操作产生的最大动量))` MP。施力时计入本步合力预计产生的动量。虚拟机只收取尚未支付的差额。

例如，给静止的 `Light` 设置 24 m/s 的速度会扣 7 MP，其中 6 MP 记作「发射预付」。随后给同一光球转向时，能用预付额抵扣费用。「执行追踪」列出每条指令的实际扣费。「总耗魔」已包含预付、注能、召唤和维持等费用。

### 注能与命中

`charge(orb, 400)` 会立即扣除 400 MP，也可以写成 `orb.charge(mana: 400)`。只能为本次施法召唤的实体注能。每次传入正整数，单体当前储量最多 1024 MP。示例的 `energy = 0` 会跳过调用，直接调用 `charge(orb, 0)` 会报错。可以用 `charge_of(orb)` 检查剩余储量。

召唤物撞上晶体、测试物或靶标会造成直击伤害。正面命中的速度越高，直击伤害越大。带储能的召唤物在下一次接触开始时会自动释放全部储量，即使先碰到地面也会爆炸，无需注册回调。注能越多，爆炸半径和中心伤害越大。离接触点越远，范围伤害越小。直接命中的目标可以同时受到两种伤害。

用 `damage_of(target)` 查询目标的累计承伤。工坊每次重新施法或重置世界会清空统计。点击场景实体可查看它的当前速度、动量、储能和承伤。单步调试时，指令执行即扣费，场景统计在物理步结束时更新。详见[魔法与物理](MAGIC_PHYSICS.md)。

## 内置函数速查

数学函数的角度使用弧度。`sin`、`cos`、`sqrt`、`floor`、`ceil` 接收并返回 `Float`。`abs`、`min`、`max`、`clamp` 根据实参选择整数或浮点重载。`to_float` 和 `to_int` 显式转换数值。`length`、`normalize`、`dot`、`distance` 支持二维和三维向量，`cross` 支持三维向量。零向量归一化后仍是零向量。

| 场景操作 | 返回值 | MP | 用途 |
| --- | --- | ---: | --- |
| `summon(kind, position)` | `Entity` | 32 | 召唤实体，存活期间每步另付 1 MP |
| `destroy(entity)` | `Void` | 0 | 销毁本次施法召唤的实体 |
| `position_of(entity)`、`velocity_of(entity)` | `Vec3` | 0 | 读取位置或线速度 |
| `momentum_of(entity)` | `Vec3` | 0 | 读取线动量，单位为 kg·m/s |
| `charge(entity, mana)` | `Void` | `mana` | 为自己的召唤物注能，参数类型为 `Int` |
| `charge_of(entity)` | `Int` | 0 | 读取剩余储量，单位为 MP |
| `damage_of(entity)` | `Float` | 0 | 读取目标在当前世界中的累计承伤 |
| `is_alive(entity)`、`is_dynamic(entity)` | `Bool` | 0 | 检查句柄有效性或实体能否受力 |
| `query_sphere(center, radius)` | `Array<Entity>` | 1 | 查询球内的可控动态实体 |
| `raycast(origin, direction, distance)` | `Entity` | 1 | 获取射线的首个命中，用 `is_alive` 判断是否命中 |
| `apply_force(entity, force)` | `Void` | 基础 1 | 施加当前物理步的力，召唤物按合力预计产生的动量预付 |
| `apply_impulse(entity, impulse)` | `Void` | 基础 4 | 施加瞬时冲量，召唤物按动量预付 |
| `set_velocity(entity, velocity)` | `Void` | 基础 1 | 设置速度，召唤物按动量预付 |
| `set_gravity(entity, scale)` | `Void` | 1 | 设置重力倍率 |
| `set_color(entity, color)` | `Void` | 1 | 设置颜色 |
| `attach_constraint(entity, anchor, length)` | `Void` | 8 | 连接两个实体 |
| `orbit(entity, target, radius, speed)` | `Void` | 6 | 设置绕 Y 轴运动的约束，速度单位为弧度每秒 |
| `emit_light(position, color, intensity)` | `Void` | 2 | 发出短暂亮光 |
| `emit_particles(position, color, count)` | `Void` | 2 | 发射指定整数数量的粒子 |
| `cast_origin()` | `Vec3` | 0 | 施法时的杖尖，或固定阵心 |
| `cast_aim()` | `Vec3` | 0 | 本次施法锁定的三维瞄准点 |
| `caster_position()` | `Vec3` | 0 | 施法者当前脚下的坐标，每次调用重新读取 |
| `ground_cast()` | `Bool` | 0 | 此次施法是否来自地面法阵 |

### 从工坊到星栖村

四个上下文函数在两处都能运行。工坊提供固定的起点 `(0, 1.4, 4)` 和脚下坐标 `(0, 0, 4)`，以中心晶体为瞄准点，`ground_cast()` 为假。村庄用动作出手时的杖头位置，地阵取离地 0.12 米的阵心。留阵锁定当时的起点和瞄准点，启阵后读取的角色位置仍是实时值。入口的可选实体参数与三维瞄准点相互独立。

可对照[翡翠环](../src/field/spells/JadeWard.arc)的移动与固定分支、[星芒](../src/field/spells/Starflare.arc)的出射方向，以及[旅行手册](FIELD.md)中的跟随示例。

## 运行边界与诊断

编译器接受最多 131072 个 UTF-16 代码单元、32768 个词法单元、128 个 UTF-16 代码单元长的标识符和 96 层语法或表达式嵌套。一个程序至多包含 1024 个函数与回调、16384 个基本块、65536 条指令。单个函数最多占用 4096 个形参、临时值及局部变量位置。源码偏移从 0 开始，区间左闭右开，行列从 1 开始，列按 UTF-16 计算。

语法错误和类型错误会阻止生成程序。不可达语句会收到警告。编译器不要求静态证明循环会结束。默认执行预算为 100 万 Gas，每步最多调度 2 万条指令，最长持续 1800 步。默认堆预算 4 MiB，任务上限 256，召唤实体上限 512，事件预算 256，调用栈深度上限 96。除零、数组越界、无效实体、非有限浮点结果与资源耗尽都会让虚拟机停止本次施法。

可在 [示例目录](../src/examples/) 继续阅读递归分形、并行控制与细胞自动机。完整签名和代价见 [内置函数表](../src/contracts/builtins.ts)，默认执行预算见 [运行时契约](../src/contracts/runtime.ts)。
