// 卸托 · 打开悬球下方的活板。薄冰或裸露水面也允许试投。
spell Unlatch(target: Entity) {
    mana_limit(128);
    let tray = target.position - vec3(0, 0.09, 0);
    if !opening_at(tray) { set_open(tray, true); }
}
