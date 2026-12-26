// 八克主弹。8.1 J 决定出手速度，64 MP 决定热量，两者分开。
spell Starflare() {
    mana_limit(1024);
    var start = cast_origin();
    if ground_cast() { start += vec3(0, 0.12, 0); }
    let end = cast_aim();
    // 只在出手前估一次提前量，之后完全由空气和重力改变轨迹。
    let t = min(0.65, distance(start, end) / 30.0);
    let forward = normalize(end - start + vec3(0, 4.9 * t * t, 0)
                            - wind_velocity() * (0.32 * t));
    let blue = color(0.34, 0.81, 1);
    let star = summon(Plasma, start);
    set_color(star, blue);
    charge(star, 64);
    launch(star, forward, 8.1);
    emit_light(start, blue, 6);
    star.on_collision(|hit| {
        emit_particles(hit.point, blue, 28);
        emit_light(hit.point, blue, 10);
        unsubscribe(hit.entity);
    });

    // 四发低能散弹，各自碰撞、冷却和消散。散角越大，近处越容易误伤。
    var right = normalize(cross(forward, vec3(0, 1, 0)));
    if length(right) < 0.1 { right = vec3(1, 0, 0); }
    for i in 0..4 {
        var wing = right * 0.048 + vec3(0, 0.041, 0);
        if i > 1 { wing = right * 0.086 + vec3(0, 0.012, 0); }
        if i % 2 == 1 { wing = vec3(-wing.x, wing.y, -wing.z); }
        let wisp = summon(Plasma, start);
        set_color(wisp, color(0.58, 0.94, 1));
        charge(wisp, 12);
        launch(wisp, forward + wing, 5.0);
    }
}
