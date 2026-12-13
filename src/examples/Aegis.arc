spell Aegis(target: Entity) {
    mana_limit(16384);
    let center = target.position;
    let gold = color(1.0, 0.73, 0.22);
    let incoming: Array<Entity> = [];

    // 从四周放入测试球，给反馈控制器提供输入
    for i in 0..12 {
        let a = to_float(i) * TAU / 12.0;
        let v = vec3(cos(a), 0.08, sin(a));
        let ball = summon(Light, center + v * 9.0);
        set_velocity(ball, v * -5.0);
        push(incoming, ball);
    }

    for frame in 0..260 {
        for body in query_sphere(center, 3.8) {
            let normal = normalize(body.position - center);
            let approach = dot(body.velocity, normal);
            if approach < -0.1 {
                apply_impulse(body, normal * (-approach * 0.7));
                emit_particles(body.position, gold, 42);
                emit_light(body.position, gold, 5.0);
            }
        }
        if frame % 6 == 0 {
            let a = to_float(frame) * 0.24;
            let p = vec3(cos(a), 0, sin(a)) * 3.8;
            emit_particles(center + p, gold, 20);
        }
        wait_ticks(1);
    }
    for ball in incoming { destroy(ball); }
}
