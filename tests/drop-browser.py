from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("window.requestAnimationFrame=()=>1;")
    page.goto(Path("index.html").resolve().as_uri(), wait_until="networkidle")
    page.locator("#quick-match").click();page.locator('[data-difficulty="easy"]').click()
    page.evaluate("""window.dropFixture=(from)=>{
      game.reset();game.serve();
      game.sendBall(game.bot,{x:6,z:11,y:.8},{
        type:"return",target:{x:from.x,z:9,y:BOUNCE_HEIGHT},speed:.9,wallHeight:2.47});
      Object.assign(game.ball,{position:from,frontHit:true,floorBounces:1});
      game.ball.time=game.ball.endTime-.75;
      Object.assign(game.user,{x:from.x+(from.x<6?1:-1)*.45*12/6.4,
        z:from.z+.16*16/9.75,motion:0});
    };void 0;""")
    results = []
    for x in [1, 6, 11]:
        for z in [4.4, 8.5, 12]:
            previous = None
            for power in [0, .5, 1]:
                page.evaluate("(point)=>dropFixture(point)", {"x": x, "z": z, "y": .8})
                assert page.evaluate("game.reachable()")
                page.keyboard.down("l")
                page.evaluate("(power)=>{game.shotPress.started=game.elapsed-CHARGE_DELAY-power*(FULL_CHARGE-CHARGE_DELAY)}", power)
                page.keyboard.up("l")
                result = page.evaluate("""()=>{
                  const b=game.ball,tail=b.legs.slice(b.legs.indexOf(b.firstBounce)+1);
                  let peak=.055,peakTime=b.firstBounce.endTime;
                  for(let i=0;i<=200;i++){
                    const t=b.firstBounce.endTime+(b.endTime-b.firstBounce.endTime)*i/200;
                    const y=sample(b,t).y;
                    if(y>peak){peak=y;peakTime=t}
                  }
                  return {type:b.type,power:b.power,wall:b.legs.find(l=>l.surface==="front").to.y,
                    first:b.firstBounce.to.z,peak,peakTime,
                    travel:tail.reduce((sum,l)=>sum+Court.groundDistance(l.from,l.to),0)};
                }""")
                assert result["type"] == "drop" and abs(result["power"]-power) < 1e-9
                if previous:
                    for key in ["wall", "first", "peak", "travel"]:
                        assert result[key] < previous[key], (key, previous, result)
                previous = result
                if x == 6 and z == 4.4 and power in [0, 1]:
                    page.evaluate("""(t)=>{
                      const b=game.ball;b.time=t;b.position=sample(b,t);
                      b.frontHit=true;b.floorBounces=1;
                      b.leg=b.legs.findIndex(l=>l.endTime>t);
                      b.trail=[b.position,sample(b,t-.02),sample(b,t-.04)];
                      game.impacts=[];game.shake=null;game.user.swing=0;game.bot.swing=0;game.draw(game);
                    }""", result["peakTime"])
                    page.screenshot(path=f"/tmp/rebound-drop-charge-{int(power)}.png")
            results.append({"x": x, "z": z, "fullChargePeak": previous["peak"], "fullChargeTravel": previous["travel"]})
    assert not errors, errors
    print({"keyboardDropProfiles": 27, "results": results, "consoleErrors": errors})
    browser.close()
