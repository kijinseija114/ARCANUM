// 牵星 · 杖术短暂牵引，走位决定方向。地阵循环施加反向冲量。
spell Tow() {
    mana_limit(2048);
    let gold = color(1, 0.75, 0.31);
    if ground_cast() {
        let center = cast_origin();
        for beat in 0..70 {
            for cargo in query_sphere(center, 2.25) {
                let offset = cargo.position - center;
                let v = cargo.velocity;
                let flat = vec3(v.x, 0, v.z);
                if length(offset) < 2.25 && length(flat) > 0.15 {
                    apply_impulse(cargo, -flat * mass_of(cargo) * 0.84);
                    emit_particles(cargo.position, gold, 4);
                }
            }
            wait_ticks(6);
        }
    } else {
        // 每 0.1 秒重新读一次速度和方向，平动加速量每拍最多 5 m/s。
        for cargo in query_sphere(cast_aim(), 0.1) {
            for beat in 0..7 {
                let offset = caster_position() - cargo.position;
                let tow = vec3(offset.x, 0, offset.z);
                let v = cargo.velocity;
                let desired = normalize(tow) * min(6.0, length(tow) * 2.0);
                let delta = desired - vec3(v.x, 0, v.z);
                apply_impulse(cargo, normalize(delta) * min(5.0, length(delta)) * mass_of(cargo));
                emit_particles(cargo.position, gold, 6);
                wait_ticks(6);
            }
        }
    }
}
