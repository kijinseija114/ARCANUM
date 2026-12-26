// 引热 · 在取样点附近寻找木料和冷石。两者之间有墙则不能传热。
spell ColdLink(target: Entity) {
    mana_limit(2112);
    let point = cast_aim();
    var hot = target;
    var sink = target;
    for body in query_sphere(point, 2.5) {
        if fuel_of(body) > 0.0 { hot = body; }
        if mass_of(body) > 5.0 { sink = body; }
    }
    if hot == sink { return; }
    let center = hot.position;
    if gas_fuel_at(center) > 0.0 && temperature_of(hot) >= 200.0 {
        let moved = transfer_heat(hot, sink, 2048);
        if moved > 0.0 {
            emit_light(point, color(0.3, 0.8, 1), 4);
            emit_particles(point, color(0.5, 0.9, 1), 18);
        }
    }
}
