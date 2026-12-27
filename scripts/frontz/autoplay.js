/**
 * Plays a match by itself, to test a city end to end. In the dev server's console:
 *   (await import("/@fs/<repo>/scripts/frontz/autoplay.js")).play("tallinn", "Easy", 460, 330)
 */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function play(city, level, x, y) {
  document.querySelector(`input[value=${city}]`).click();
  [...document.querySelectorAll(".levels label")]
    .find((l) => l.textContent.trim() === level)
    .click();
  await wait(2500);
  document.querySelector("form").requestSubmit();
  while (!frontz.match) await wait(200);
  const m = frontz.match;
  const v = m.view;
  while (v.ticks() < 30) await wait(100);
  m.speed = 8;
  m.send({ type: "spawn", tile: v.ref(x, y) });
  const built = {};
  const timer = setInterval(async () => {
    const me = m.me;
    if (m.result) clearInterval(timer);
    if (!me?.isAlive() || v.inSpawnPhase() || m.result) return;
    if (me.troops() < v.config().maxTroops(me) * 0.4) return;
    const border = [...(await me.borderTiles()).borderTiles];
    const near = new Map();
    for (const t of border)
      for (const n of v.neighbors(t)) {
        if (v.isLand(n) && v.owner(n).smallID() !== me.smallID())
          near.set(v.owner(n).smallID(), v.owner(n));
      }
    const target =
      near.get(0) ??
      [...near.values()]
        .filter((o) => !me.isAlliedWith(o))
        .sort((a, b) => a.troops() - b.troops())[0];
    if (target)
      m.send({
        type: "attack",
        targetID: target.isPlayer() ? target.id() : null,
        troops: me.troops() * 0.35,
      });
    else {
      // Boxed in by water: raid the nearest rival shore.
      for (let k = 0; k < 40; k++) {
        const t = v.ref(
          Math.floor(Math.random() * v.width()),
          Math.floor(Math.random() * v.height()),
        );
        if (!v.isLand(t) || v.owner(t).smallID() === me.smallID()) continue;
        const can = await me.actions(t, ["Transport"]);
        if (can.buildableUnits[0]?.canBuild) {
          m.send({ type: "boat", dst: t, troops: me.troops() * 0.3 });
          built.boat = (built.boat ?? 0) + 1;
          break;
        }
      }
    }
    for (const type of ["City", "Port", "Factory"]) {
      if (me.gold() < (frontz.costs().get(type) ?? 1n << 60n)) continue;
      const t = border[Math.floor(Math.random() * border.length)];
      const [b] = await me.buildables(t, [type]);
      if (b?.canBuild) {
        m.send({ type: "build_unit", unit: type, tile: t });
        built[type] = (built[type] ?? 0) + 1;
        break;
      }
    }
  }, 600);
  window.report = () => ({
    city,
    ticks: v.ticks(),
    result: m.result,
    alive: m.me?.isAlive(),
    built,
    standings: m
      .standings()
      .slice(0, 5)
      .map((p) => `${p.displayName()} ${(m.share(p) * 100).toFixed(1)}`),
    rivals: m.standings().length,
    units: [...new Set(v.units().map((u) => u.type()))],
  });
}
