// 7 × 7 环面上的康威生命游戏
fn cell(board: Array<Int>, x: Int, y: Int) -> Int {
    return board[(y + 7) % 7 * 7 + (x + 7) % 7];
}

fn neighbors(board: Array<Int>, x: Int, y: Int) -> Int {
    return cell(board, x-1, y-1) + cell(board, x, y-1)
         + cell(board, x+1, y-1) + cell(board, x-1, y)
         + cell(board, x+1, y) + cell(board, x-1, y+1)
         + cell(board, x, y+1) + cell(board, x+1, y+1);
}

spell ArcaneLife(target: Entity) {
    mana_limit(16384);
    var board = [0; 49];
    // 一个滑翔机
    for k in [9, 17, 22, 23, 24] { board[k] = 1; }

    let center = target.position + vec3(0, 2, -2);
    for generation in 0..16 {
        let next = [0; 49];
        let stars: Array<Entity> = [];
        for i in 0..49 {
            let x = i % 7;
            let y = i / 7;
            if board[i] == 1 {
                let p = vec3(to_float(x - 3), to_float(3 - y), 0);
                let star = summon(Light, center + p * 0.86);
                set_color(star, color(0.21, 1.0, 0.71));
                push(stars, star);
            }
            let n = neighbors(board, x, y);
            if n == 3 || (n == 2 && board[i] == 1) {
                next[i] = 1;
            }
        }
        wait_ticks(26);
        for star in stars { destroy(star); }
        board = next;
    }
}
