// 避烟。点一扇开着的外窗。只有烟正往屋里灌，才把窗关上。
// 留出正在排烟的出口。窗框破损或被物件卡住时，开合会失败。
spell SmokeLatch() {
    mana_limit(16);
    let pane = cast_aim();
    for t in 0..40 {
        if !opening_at(pane) { return; }
        if smoke_flux_at(pane) > 0.00004 {
            set_open(pane, false);
            return;
        }
        wait_ticks(6);
    }
}
