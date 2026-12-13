// 一瓣是一条首尾相接的弧线。五颗花露依次涌起，落回花心。
fn petal(angle: Float, phase: Float) -> Vec3 {
    let reach = 1 - cos(phase);
    let radius = 0.48 + 1.68 * reach;
    let width = 0.86 * sin(phase);
    let height = 1.5 + 1.12 * sin(phase) + 0.61 * reach;
    return vec3(
        radius * cos(angle) - width * sin(angle),
        height,
        radius * sin(angle) + width * cos(angle)
    );
}

spell Sunbloom() {
    mana_limit(15360);
    var site = cast_aim();
    if ground_cast() { site = cast_origin(); }
    let root = vec3(site.x, 0, site.z);
    emit_light(root, color(1, 0.74, 0.31), 9);

    // 一朵六瓣花，每瓣五星。每多一颗花露，约需另备 507 MP。
    let petals = 6;
    parallel for i in 0..(petals * 5) {
        // 六瓣中相同位置的花露同时升起，五层依次跟上。
        wait_ticks(1 + i % 5);
        let angle = TAU * (i / 5) / petals;
        let phase = TAU * (i % 5) / 5.0;
        let amber = color(1, 0.51 + 0.1 * (i % 5), 0.18 + 0.1 * (i % 5));
        let drop = summon(Light, root + vec3(cos(angle), 0.32, sin(angle)));
        set_color(drop, amber);

        // 每 2.2 秒流转一周，整朵花在三周里缓慢转向。
        for step in 1..67 {
            let offset = petal(angle + step * 0.022, phase + TAU * step / 22);
            let open = min(1.0, min(step, 67 - step) / 6.0);
            let goal = root + offset * open + vec3(0, 0.25 * (1 - open), 0);
            set_velocity(drop, (goal - drop.position) * 10);
            if (step + i) % 11 == 0 { emit_particles(drop.position, amber, 7); }
            wait_ticks(6);
        }
        destroy(drop);
    }
    emit_particles(root, color(1, 0.93, 0.55), 36);
}
