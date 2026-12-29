spell WatchEmbers() {
    mana_limit(12288);
    let p = cast_aim();
    for t in 0..30 {
        if dry_mass_at(p) <= 0.0 || mana_remaining() < 2048 {
            return;
        }
        if land_temp_at(p) > 85.0 {
            let removed = chill_land(p, 2048);
        }
        wait_ticks(10);
    }
}
