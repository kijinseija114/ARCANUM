// 锁壶 · 金印地阵合上壶口，挥杖打开壶底的活板。
spell DropGuard() {
    mana_limit(128);
    let mouth = vec3(-0.62, 0.51, 0);
    let tray = vec3(-0.62, 0.316, 0);
    if ground_cast() {
        if vessel_oil_at(mouth) > 0.0 {
            set_lid(mouth, 0.0);
        }
    } else {
        if !opening_at(tray) { set_open(tray, true); }
    }
}
