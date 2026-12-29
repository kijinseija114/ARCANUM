// 分烟。面朝开阔地面，烟到了才往右送风。
// 改成 vec3(d.z, 0.0, -d.x) 就会向左送风。
spell PartSmoke() {
    mana_limit(96);
    let aim = cast_aim();
    let d = aim - cast_origin();
    let side = vec3(-d.z, 0.0, d.x);
    if length(side) < 0.5 { return; }
    let right = normalize(side);
    let air = vec3(aim.x, ground_at(aim) + 1.35, aim.z);
    for beat in 0..24 {
        if mana_remaining() < 12 { return; }
        if smoke_at(air) > 0.00001 && dot(air_velocity_at(air), right) < 1.5 {
            let sent = gust_at(air, right, 12);
        }
        wait_ticks(10);
    }
}
