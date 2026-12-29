// 拦烬。在下游点一处河面。遇到冒汽的漂流物，逆推它身边的水。
// 混有烟灰的河水里，尚热的木料即使停止冒汽也值得拦一下。
spell EmberBoom() {
    mana_limit(1168);
    let mark = cast_aim();
    for beat in 0..16 {
        if mana_remaining() < 193 { return; }
        var pushed = false;
        for cargo in query_sphere(mark, 1.75) {
            let p = cargo.position;
            let hot = steam_rate_of(cargo) > 0.0001;
            let smoky = washed_soot_at(p) > 0.000001 && temperature_of(cargo) > 95.0;
            if !pushed && (hot || smoky) && displaced_of(cargo) > 0.00001 && water_at(p) > 0.02 {
                let surface = vec3(p.x, level_at(p), p.z);
                let flow = water_velocity_at(surface);
                let slip = river_slip_of(cargo);
                if length(flow) > 0.45 && length(slip) > 0.1 {
                    let impulse = drive_flow(surface, flow * -1.0, 192);
                    pushed = true;
                }
            }
        }
        wait_ticks(9);
    }
}
