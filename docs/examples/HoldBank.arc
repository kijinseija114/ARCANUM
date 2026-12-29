// 缓流。点有冲刷风险的河床，等水来。
// 每次都用当地的新水位和实际流向。反推会把水挤向两侧。
spell HoldBank() {
    mana_limit(3840);
    let mark = cast_aim();
    for t in 0..60 {
        if mana_remaining() < 192 { return; }
        let limit = critical_shear_at(mark);
        if limit > 0.0 && bed_shear_at(mark) > limit && water_at(mark) > 0.02 {
            let surface = vec3(mark.x, level_at(mark), mark.z);
            let flow = water_velocity_at(surface);
            if length(flow) > 0.6 {
                let j = drive_flow(surface, flow * -1.0, 192);
            }
        }
        wait_ticks(12);
    }
}
