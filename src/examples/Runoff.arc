// 融泉。用地阵在坡顶放两块冰，融水会自行沿地形流向低处。
// 挥杖时给冰一个初始冲量。移热以实际接触为准。
spell Runoff() {
    mana_limit(32768);
    parallel for i in 0..2 {
        let offset = vec3(to_float(i) * 0.6 - 0.3, 0.32, 0);
        let source = cast_origin() + offset;
        let ice = summon(Ice, source);
        if !ground_cast() {
            let d = cast_aim() - source;
            let flat = vec3(d.x, 0, d.z);
            if length(flat) > 0.01 {
                apply_impulse(ice, normalize(flat) * 1.0);
            }
        }
        // 5,700 MP = 91,200 J，足以熔化 250 g 冰。
        heat(ice, 5700);
        for sample in 0..40 {
            wait_ticks(15);
            if !is_alive(ice) { break; }
            let point = ice.position;
            if water_at(point) > 0.0 {
                emit_particles(point, color(0.45, 0.78, 1), 4);
            }
        }
        if is_alive(ice) { destroy(ice); }
    }
}
