# 02 · 物理与魔法运行时

你负责 Rapier 世界与 VM 的事实边界。读 docs/MAGIC_PHYSICS.md、docs/ISA.md、src/world/contacts.ts、src/world/index.ts、src/contracts/world.ts 及 tests/physics/field.test.ts。可写 src/world/、src/contracts/world.ts、tests/physics/ 和本单专项测试。VM、编译器和关卡实现保持只读。

## A5 · 让拥挤场景的目标命中可靠
前置｜A1

先复现同一步生成一个接触晶灯的光点，以及 254、255、256 个接触地面的光点。将灯旁光点分别最先和最后创建。记录投递条数、丢弃计数、是否能还原目标接触。用真实 Rapier，避免依靠渲染推断。

在原队列截断前汇总有界的目标接触事实。只对符合场景角色的真实接触记录目标、代次与施法归属，去重、定义上界、每步清空。世界层不判断风灯资格或任务成败。保留 VM 事件方向、稳定顺序、上限、成对完整性和 droppedCollisions 统计。新字段兼容旧世界帧。

验证上述六组排列、非目标、同灯重复、不同施法同时接触、清场和代次更新。运行 npm test -- tests/physics tests/vm --maxWorkers=1。向 03 提交含字段名、空值含义、容量与一帧样例的说明，向 10 提供可复用复现方法。只承诺接触事实正确，关卡计分由 A6 与 A10 联验。
