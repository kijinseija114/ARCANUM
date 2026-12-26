// 汽鸣 · 杖术给水加热。地阵只管阀门，不能替你产汽。
spell SteamPulse(target: Entity) {
    mana_limit(4096);
    if ground_cast() {
        // 每 0.1 秒重测表压。超过 10 kPa 时逐渐开阀，回落后关阀。
        let probe = cast_origin() + vec3(0, 0.42, 0);
        for i in 0..100 {
            let gauge = pressure_at(probe) - 101325.0;
            let opening = clamp((gauge - 10000.0) / 2250.0, 0.0, 1.0);
            if abs(valve_at(probe) - opening) > 0.01 {
                set_valve(probe, opening);
            }
            wait_ticks(6);
        }
    } else if is_dynamic(target) && melt_of(target) >= 0.99 {
        // 以当地沸点为准。降压后仍有过热水时，先让它自行闪蒸。
        if temperature_of(target) > boiling_at(target.position) + 0.1 { return; }
        heat(target, 3000);
        emit_light(target.position, color(1, 0.53, 0.25), 3);
    }
}
