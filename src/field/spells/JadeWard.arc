// 法杖每五步读取一次脚下位置。地面阵以施法瞬间的位置为锚。
spell JadeWard() {
    mana_limit(7168);
    let anchored = ground_cast();
    let anchor = cast_origin();
    let count = 9;
    parallel for i in 0..(count * 2) {
        var spin = 1.0;
        var radius = 1.72;
        var jade = color(0.19, 1, 0.62);
        if i >= count {
            spin = -1.0;
            radius = 2.18;
            jade = color(0.52, 1, 0.91);
        }
        var center = anchor;
        if !anchored { center = caster_position(); }
        let a = TAU * i / count;
        let leaf = summon(Light, center + vec3(cos(a), 1, sin(a)));
        set_color(leaf, jade);

        // 一高一低的两圈波峰迎面交错，在最后半秒回到阵心。
        for step in 1..55 {
            if !anchored { center = caster_position(); }
            let angle = a + spin * step * 0.22;
            let r = radius * clamp(min(step, 55 - step) * 0.2, 0.32, 1.0);
            let y = 1.12 + spin * (0.3 + 0.52 * sin(angle * 2 + step * 0.1));
            let goal = center + vec3(r * cos(angle), y, r * sin(angle));
            set_velocity(leaf, (goal - leaf.position) * 12);
            if (step + i) % 9 == 0 { emit_particles(leaf.position, jade, 5); }
            wait_ticks(5);
        }
        destroy(leaf);
    }
}
