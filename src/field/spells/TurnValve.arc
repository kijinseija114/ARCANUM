// 旋阀 · 点击切换全开与关闭。地阵小火补热，每拍都按实测表压决定是否停手。
spell TurnValve(target: Entity) {
    mana_limit(4096);
    if !is_dynamic(target) { return; }
    let point = target.position;
    if ground_cast() {
        if distance(cast_origin(), point) > 1.65 { return; }
        for beat in 0..12 {
            if !is_dynamic(target) || pressure_at(point) >= 111325.0 { return; }
            if melt_of(target) < 0.99 || temperature_of(target) > boiling_at(target.position) + 0.1 { return; }
            heat(target, 250);
            wait_ticks(12);
        }
    } else if valve_at(point) > 0.0 {
        set_valve(point, 0.0);
    } else {
        set_valve(point, 1.0);
    }
}
