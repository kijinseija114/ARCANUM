// 工坊左侧的木箱和岩石充当燃料和散热体。每次试验重置场地。
spell Foundry() {
    mana_limit(32768);
    let wood = query_sphere(vec3(-4.25, 0.42, 0.65), 0.1);
    let rock = query_sphere(vec3(-5.32, 0.35, 1.6), 0.1);
    if len(wood) == 0 || len(rock) == 0 { return; }
    let hearth = wood[0];
    let sink = rock[0];
    let at = vec3(-3.0, 0.19, 0.7);
    if creation_cost(Metal, at) > 400 { return; }
    let ingot = summon(Metal, at);
    heat(hearth, 28800);
    wait_ticks(1);
    // 只在木料真正燃烧且达到熔炼温度后导热。
    for step in 0..36 {
        if !is_burning(hearth) || temperature_of(hearth) >= 340.0 { break; }
        wait_ticks(6);
    }
    if is_burning(hearth) {
        transfer_heat(hearth, ingot, 256);
        transfer_heat(hearth, sink, 900);
        wait_ticks(1);
        // 借岩石吸收的热喷气。观察杖端、熔块和岩石三者的动量变化。
        if !is_burning(hearth) && melt_of(ingot) > 0.95 {
            let thrust = vent(sink, vec3(0.48, 0.3, 1));
            emit_particles(sink.position, color(1, 0.75, 0.36), 26);
        }
    }
    wait_ticks(300);
    if is_alive(ingot) { destroy(ingot); }
}
