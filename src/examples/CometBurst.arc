spell CometBurst() {
    mana_limit(1536);
    // 每次只改一项，施法后打开「动量与伤害」比较。
    let speed = 24.0;  // 初速，试试 8.0 或 48.0
    let energy = 400;  // 注能，设为 0 可单独观察直击

    var start = cast_origin();
    if ground_cast() { start += vec3(0, 0.2, 0); }
    let orb = summon(Light, start);
    let gold = color(1, 0.65, 0.23);
    set_color(orb, gold);
    if energy != 0 { charge(orb, energy); }
    emit_light(start, gold, 5);
    wait_ticks(24);

    // 光球第一次碰撞时会自动释放储存的魔力。
    let direction = normalize(cast_aim() - start);
    set_velocity(orb, direction * speed);
    wait_ticks(72);
    destroy(orb);
}
