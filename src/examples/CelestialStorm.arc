spell CelestialStorm(target: Entity) {
    mana_limit(24576);

    let radius = 5.0;
    let count = 32;
    let step = TAU / to_float(count);
    let center = target.position;

    // 两层星轨，沿相反方向旋转
    parallel for i in 0..count {
        let a = step * to_float(i);
        let wave = sin(a * 3.0);
        let offset = vec3(
            cos(a) * radius,
            wave * 1.1 + 0.5,
            sin(a) * radius
        );
        let pos = center + offset;
        let orb = summon(Light, pos);
        var speed = 1.2;
        var r = radius;
        var tint = color(1, 0.72, 0.28);
        if i % 2 == 0 {
            speed = -0.85;
            r += 1.2;
            tint = color(0.35, 0.76, 1);
        }

        set_color(orb, tint);
        orb.orbit(target, radius: r, speed: speed);
        orb.on_collision(|e| {
            emit_particles(e.point, tint, 24);
        });

        // 分散闪烁的时刻，让轨迹保持连续
        wait_ticks(i + 1);
        for t in 0..14 {
            emit_particles(orb.position, tint, 4);
            wait_ticks(32);
        }
        destroy(orb);
    }
}
