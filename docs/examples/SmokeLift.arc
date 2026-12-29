// 托烟。点露天的烟柱或烟下的地面。
// 只在呼吸高度仍然有烟、气流又升得慢时向上送风。
spell SmokeLift() {
    mana_limit(240);
    let p = cast_aim();
    let breath = vec3(p.x, ground_at(p) + 1.45, p.z);
    for t in 0..20 {
        if mana_remaining() < 48 { return; }
        if smoke_at(breath) > 0.00001 && air_velocity_at(breath).y < 1.0 {
            let j = draft_at(breath, vec3(0.0, 1.0, 0.0), 48);
        }
        wait_ticks(12);
    }
}
