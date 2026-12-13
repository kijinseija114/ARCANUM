// 同组星体共用圆心和两根半轴。改变半轴的方向，就能把星轨倾向空中。
fn arc(stars: Array<Entity>, center: Vec3, x: Vec3, y: Vec3,
       phase: Float, step: Float, count: Int) {
    for i in 0..count {
        let a = phase + step * i;
        let goal = center + x * cos(a) + y * sin(a);
        let star = stars[i];
        set_velocity(star, (goal - star.position) * 10);
    }
}

// 日、月各有一颗主星与八颗卫星。两颗主星从相反的方向升起。
fn luminary(stars: Array<Entity>, center: Vec3, beat: Int, group: Int, scale: Float) {
    let a = beat * 0.153 + PI * group;
    let core = center + vec3(3.12 * cos(a), 1.35 * sin(a), 3.12 * sin(a)) * scale;
    set_velocity(stars[8], (core - stars[8].position) * 10);
    let r = 0.92 * scale;
    arc(stars, core, vec3(r, 0, 0), vec3(0, r, 0.55 * r), -beat * 0.26, TAU / 8, 8);
}

// 四条旋臂由内向外卷曲，群星在臂上描出高低相错的金边。
fn spiral(stars: Array<Entity>, center: Vec3, beat: Int, group: Int, scale: Float) {
    let phase = TAU * group / 4 - beat * 0.119;
    for i in 0..9 {
        let u = i / 8.0;
        let a = phase + u * 2.65;
        let r = 1.65 + 5.78 * u;
        let goal = center + vec3(cos(a) * r, 2.5 * sin(a * 2 + u), sin(a) * r) * scale;
        let star = stars[i];
        set_velocity(star, (goal - star.position) * 10);
    }
}

// 每两组半圆拼出一重天环。三重天环各自倾斜，交点绕竖轴缓慢旋转。
fn meridian(stars: Array<Entity>, center: Vec3, beat: Int, group: Int, scale: Float) {
    let phase = PI * (group % 2) + beat * 0.116;
    let tilt = TAU * (group / 2) / 3 + beat * 0.035;
    let x = vec3(cos(tilt), 0, sin(tilt)) * (6.32 * scale);
    let y = vec3(-4.42 * sin(tilt), 4.22, 4.42 * cos(tilt)) * scale;
    arc(stars, center, x, y, phase, TAU / 18, 9);
}

spell CelestialOrrery() {
    mana_limit(32768);
    var site = cast_aim();
    let anchored = ground_cast();
    if anchored { site = cast_origin(); }
    let base = vec3(site.x, 0, site.z);
    var gold = color(1, 0.78, 0.29);
    if !anchored { gold = color(0.48, 1, 0.85); }
    emit_light(base, gold, 16);

    // 每拍六步。日月先升，旋臂和天环随后展开，共十二组、108 颗星。
    parallel for group in 0..12 {
        var first = 0;
        var last = 56;
        var inner = 0.24;
        var tint = gold;
        var shape = Light;
        if group >= 6 {
            first = 20;
            last = 50;
            tint = color(0.35 + 0.23 * (group / 2 - 3), 0.43, 1);
        } else if group >= 2 {
            first = 14;
            last = 48;
            shape = Shard;
            tint = color(0.67, 0.41, 1);
        } else {
            inner = 0.02;
            if group == 1 { tint = color(0.57, 0.86, 1); }
        }

        // 地阵呈金紫色，法杖引出的另一片星空以蓝绿为主。
        if !anchored {
            if group >= 6 { tint = color(0.22, 0.62 + 0.17 * (group / 2 - 3), 1); }
            else if group >= 2 { tint = color(0.27, 0.96, 0.83); }
        }
        // 将各组的起拍错开，分摊每一步的计算。
        wait_ticks(first * 6 + 1 + group / 2);
        let stars: Array<Entity> = [];
        let height = min(4.9, 0.5 + 0.44 * first);
        for i in 0..9 {
            let a = TAU * i / 9 + group * 0.35;
            let star = summon(shape, base + vec3(cos(a), height, sin(a)));
            if shape == Shard && i % 3 == 2 { set_color(star, gold); }
            else { set_color(star, tint); }
            stars.push(star);
        }

        // 第四十拍只让日月重叠，天环仍留出空隙供其他法阵起星。
        for beat in (first + 1)..(last + 1) {
            let center = base + vec3(0, min(4.9, 0.5 + 0.44 * beat), 0);
            let expand = min(1.0, (beat - first) / 7.0);
            let eclipse = min(1.0, inner + abs(beat - 40) * 0.15);
            let scale = expand * eclipse;
            if group < 2 { luminary(stars, center, beat, group, scale); }
            else if group < 6 { spiral(stars, center, beat, group - 2, scale); }
            else { meridian(stars, center, beat, group - 6, scale); }
            if beat == 40 && group < 2 { emit_light(center, gold, 24); }
            if beat == 41 { emit_particles(center, tint, 16); }
            wait_ticks(6);
        }
        for star in stars {
            emit_particles(star.position, tint, 6);
            destroy(star);
        }
    }
}
