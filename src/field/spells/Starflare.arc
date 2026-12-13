// 主星不受重力影响。调高初速，就能更快抵达远处的准心。
spell Starflare() {
    mana_limit(1024);
    var start = cast_origin();
    if ground_cast() { start += vec3(0, 0.12, 0); }
    let end = cast_aim();
    let forward = normalize(end - start);
    let blue = color(0.34, 0.81, 1);
    let star = summon(Light, start);
    set_color(star, blue);
    set_velocity(star, forward * 18.5);
    emit_light(start, blue, 6);
    star.on_collision(|hit| {
        emit_particles(hit.point, blue, 28);
        emit_light(hit.point, blue, 10);
        unsubscribe(hit.entity);
    });

    // 四颗伴星沿抛物线绕开主星，再从两侧收束。
    var right = normalize(cross(forward, vec3(0, 1, 0)));
    if length(right) < 0.1 { right = vec3(1, 0, 0); }
    let stride = clamp(to_int(distance(start, end) * 0.33) + 1, 2, 7);
    parallel for i in 0..4 {
        var wing = right * 0.68 + vec3(0, 0.95, 0);
        if i > 1 { wing = right * 1.25 + vec3(0, 0.27, 0); }
        if i % 2 == 1 { wing = vec3(-wing.x, wing.y, -wing.z); }
        let wisp = summon(Shard, start);
        set_color(wisp, color(0.58, 0.94, 1));
        for step in 1..13 {
            let u = step / 12.0;
            let point = start + (end - start) * u + wing * (4 * u * (1 - u));
            set_velocity(wisp, (point - wisp.position) * (60.0 / stride));
            wait_ticks(stride);
        }
        emit_particles(wisp.position, blue, 6);
        destroy(wisp);
    }
    // 先停掉仍未触发的订阅，给最后一步接触产生的回调留出时间。
    wait_ticks(110 - 12 * stride);
    unsubscribe(star);
    wait_ticks(5);
    destroy(star);
}
