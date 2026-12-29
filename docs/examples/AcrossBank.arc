// 越岸水。站在岸上，让水面和对岸的火头排成一线，点水面。
// 只从没有冰和浮油的露天水面取水。
spell AcrossBank() {
    mana_limit(12);
    let p = cast_aim();
    let d = p - cast_origin();
    let line = vec3(d.x, 0.0, d.z);
    if length(line) < 0.5 || water_at(p) < 0.02 { return; }
    if abs(level_at(p) - p.y) > 0.025 || ice_at(p) > 0.0 || fuel_at(p) > 0.0 { return; }
    let forward = normalize(line);
    for i in 0..15 {
        let probe = p + forward * (1.25 + 0.5 * to_float(i));
        let leaf = vec3(probe.x, ground_at(probe) + 0.25, probe.z);
        if dry_mass_at(leaf) > 0.0 && land_temp_at(leaf) > 105.0 {
            // 水团从水面上 18 cm 处出发，瞄准热区稍靠里的一点。
            let far = leaf + forward * 0.25;
            let target = vec3(far.x, ground_at(far) + 0.04, far.z);
            let delta = target - (p + vec3(0.0, 0.18, 0.0));
            let time = clamp(sqrt(2.0 * length(delta) / 9.81), 0.69, 1.85);
            let v = delta / time + vec3(0.0, 4.905 * time, 0.0);
            if v.y >= 0.15 && length(v) <= 16.0 {
                let kg = spray_water(p, v, 12);
            }
            return;
        }
    }
}
