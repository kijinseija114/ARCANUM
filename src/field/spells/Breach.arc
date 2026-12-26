// 破风 · 杖术对准墙板做功。地阵用粒子显示当地空气的流向。
spell Breach(target: Entity) {
    mana_limit(1024);
    if !ground_cast() {
        breach(cast_aim(), 400);
        return;
    }
    let point = cast_origin() + vec3(0, 0.85, 0);
    for i in 0..50 {
        let wind = air_velocity_at(point);
        if length(wind) > 0.05 {
            let step = normalize(wind) * min(0.5, length(wind) / 4.0);
            for n in 0..4 {
                emit_particles(point + step * (n / 1.0), color(0.5, 0.9, 1), 3);
            }
        }
        wait_ticks(6);
    }
}
