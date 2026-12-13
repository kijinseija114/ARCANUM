spell AutonomousBlades(target: Entity) {
    mana_limit(16384);
    let tint = color(0.48, 0.88, 1);
    let origin = target.position;

    parallel for i in 0..6 {
        let angle = TAU * to_float(i) / 6.0;
        let offset = vec3(cos(angle), 1, sin(angle)) * 2.2;
        let shard = summon(Shard, origin + offset);
        set_color(shard, tint);
        on_collision(shard, |e| {
            emit_particles(e.point, tint, 24);
        });

        // 自己寻找低处的测试物，每隔四步修正航向
        wait_ticks(i * 5 + 1);
        for frame in 0..60 {
            let pos = shard.position;
            var best = 18.0;
            var goal = origin + offset;
            for body in query_sphere(pos, best) {
                let d = distance(pos, body.position);
                if body != shard && body != target
                    && body.position.y < 0.6 && d < best {
                    best = d;
                    goal = body.position;
                }
            }
            let ideal = normalize(goal - pos) * 8.0;
            set_velocity(shard, ideal * 0.6 + shard.velocity * 0.4);
            wait_ticks(4);
        }
        destroy(shard);
    }
}
