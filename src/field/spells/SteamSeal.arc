// 启扉 · 杖术开关所指的门窗。地阵等待房间真正封闭后再加热。
spell SteamSeal(target: Entity) {
    mana_limit(16384);
    if !ground_cast() {
        let panel = cast_aim();
        set_open(panel, !opening_at(panel));
        return;
    }
    let hearth = cast_origin();
    let probe = hearth + vec3(0, 0.65, 0);
    for check in 0..150 {
        if sealed_at(probe) {
            for pulse in 0..4 {
                if !sealed_at(probe) || !is_dynamic(target) { return; }
                if distance(hearth, target.position) > 1.5 || melt_of(target) < 0.95 { return; }
                heat(target, 3000);
                emit_light(hearth, color(1, 0.6, 0.3), 3);
                wait_ticks(18);
            }
            return;
        }
        wait_ticks(6);
    }
}
