// 汲火 · 优先用剩冰较多的冷源，冰用尽后改用较凉的融水。
fn drain(hot: Entity, budget: Int) {
    var sink = hot;
    var melt = 1.0;
    var water = 100.0;
    for candidate in query_sphere(hot.position, 8.0) {
        let t = temperature_of(candidate);
        let f = melt_of(candidate);
        let ice = t <= 0.0 && f < melt;
        let liquid = melt == 1.0 && f == 1.0 && t < water;
        if (ice || liquid) && distance(hot.position, candidate.position) <= 8.0 {
            sink = candidate;
            melt = f;
            water = t;
        }
    }
    if sink == hot { return; }
    let start = hot.position;
    let ray = sink.position - start;
    let moved = transfer_heat(hot, sink, budget);
    if moved > 0.0 {
        for i in 0..7 {
            let t = i / 6.0;
            emit_particles(start + ray * t, color(1.0 - 0.6 * t, 0.55 + 0.4 * t, 0.3 + 0.7 * t), 5);
        }
    }
}

spell DrawHeat(target: Entity) {
    mana_limit(8192);
    if ground_cast() {
        // 4 秒巡查。地阵只压住明火，还需用法杖把余温降到安全线以下。
        for beat in 0..16 {
            for body in query_sphere(cast_origin(), 1.65) {
                if is_burning(body) { drain(body, 200); }
            }
            wait_ticks(15);
        }
    } else if is_dynamic(target) && temperature_of(target) >= 200.0 {
        // 按当前热容计算降到 190°C 所需热量，单发最多搬走 464 × 256 J。
        let excess = (temperature_of(target) - 190.0) * heat_capacity_of(target);
        let cost = to_int(ceil(excess / 256.0));
        drain(target, min(464, cost));
    }
}
