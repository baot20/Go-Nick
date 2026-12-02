from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    page=browser.new_page(viewport={"width":1440,"height":900})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.add_init_script("let cb,time=100;window.requestAnimationFrame=f=>{cb=f;return 1};window.tick=(n=1)=>{for(let i=0;i<n;i++)cb(time+=1000/60)};")
    page.goto(Path("index.html").resolve().as_uri(),wait_until="networkidle")
    page.locator("#quick-match").click();page.locator('[data-difficulty="easy"]').click()
    page.evaluate("tick(2)")
    assert page.get_by_role("meter",name="Nick stamina").get_attribute("aria-valuenow")=="100"
    assert page.get_by_role("meter",name="Opponent stamina").get_attribute("aria-valuenow")=="100"
    page.evaluate("""game.reset();game.serve();
      window.originalBallStep=game.advanceBall;game.advanceBall=()=>{};
      Object.assign(game.user,{x:6,z:8.5});
      window.arrow=(key,down)=>document.dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",{code:key,bubbles:true}));
      arrow("ArrowRight",true);
      for(let i=0;i<1200;i++){
        if(game.user.x>10.9){arrow("ArrowRight",false);arrow("ArrowLeft",true)}
        if(game.user.x<1.1){arrow("ArrowLeft",false);arrow("ArrowRight",true)}
        tick();
      }
      arrow("ArrowLeft",false);arrow("ArrowRight",false);
    """)
    stamina=page.evaluate("game.user.stamina")
    assert 24<stamina<27,stamina
    assert page.locator("#user-stamina").get_attribute("data-low")=="true"
    page.keyboard.press("Escape")
    before=page.evaluate("game.user.stamina")
    page.evaluate("tick(300)")
    assert page.evaluate("game.user.stamina")==before
    page.locator("#menu-action").click()
    page.evaluate("game.user.stamina=20;game.syncStamina();tick(495)")
    recovered=page.evaluate("game.user.stamina")
    assert 30<recovered<31,recovered
    assert page.locator("#user-stamina").get_attribute("data-low")=="true"

    page.evaluate("""game.user.stamina=25;game.bot.stamina=10;game.syncStamina();
      game.advanceBall=originalBallStep;game.draw(game);""")
    assert "movement 93%" in page.locator("#user-stamina").get_attribute("aria-valuetext")
    page.wait_for_timeout(220)
    page.screenshot(path="/tmp/rebound-stamina-desktop.png")
    page.evaluate("""window.originalHidden=Object.getOwnPropertyDescriptor(document,"hidden");
      Object.defineProperty(document,"hidden",{configurable:true,get:()=>true});
      document.dispatchEvent(new Event("visibilitychange"));""")
    before=page.evaluate("game.user.stamina")
    page.evaluate("tick(300)")
    assert page.evaluate("game.user.stamina")==before
    page.evaluate("""delete document.hidden;document.dispatchEvent(new Event("visibilitychange"));""")
    assert page.evaluate("game.paused")
    page.locator("#menu-action").click()

    page.evaluate("""game.reset();game.serve();game.user.stamina=20;game.bot.stamina=30;
      game.award(game.user);""")
    assert page.evaluate("[game.user.stamina,game.bot.stamina]")==[25,35]
    page.evaluate("tick(60)")
    assert page.evaluate("game.phase")=="serve"
    assert 25<page.evaluate("game.user.stamina")<30
    page.evaluate("game.reset();tick()")
    assert page.locator("#user-stamina").get_attribute("aria-valuenow")=="100"

    # Real semicolon input at three charge levels.
    profiles=[]
    for power in [0,.5,1]:
        page.evaluate("""game.reset();game.serve();
          game.sendBall(game.bot,{x:6,z:11,y:.8},{type:"return",target:{x:1,z:9,y:BOUNCE_HEIGHT},speed:.9,wallHeight:2.47});
          Object.assign(game.ball,{position:{x:1,z:5.4,y:.8},frontHit:true,floorBounces:1});
          game.ball.time=game.ball.endTime-.75;
          Object.assign(game.user,{x:1.8,z:5.6,motion:0});
        """)
        page.keyboard.down("Semicolon")
        page.evaluate("(power)=>{game.shotPress.started=game.elapsed-CHARGE_DELAY-power*(FULL_CHARGE-CHARGE_DELAY)}",power)
        page.keyboard.up("Semicolon")
        result=page.evaluate("""()=>{
          const b=game.ball,fi=b.legs.findIndex(l=>l.surface==="front"),bi=b.legs.indexOf(b.firstBounce);
          const length=parts=>parts.reduce((s,l)=>s+Court.groundDistance(l.from,l.to),0);
          return {type:b.type,first:b.firstBounce.to.z,air:length(b.legs.slice(fi+1,bi+1)),roll:length(b.legs.slice(bi+1))};
        }""")
        assert result["type"]=="boost"
        profiles.append(result)
    for a,b in zip(profiles,profiles[1:]):
        assert b["first"]<a["first"] and b["air"]<a["air"] and b["roll"]<a["roll"],profiles

    mobile=browser.new_page(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True)
    mobile.on("pageerror",lambda e:errors.append(str(e)))
    mobile.goto(Path("index.html").resolve().as_uri(),wait_until="networkidle")
    mobile.locator("#quick-match").tap();mobile.locator('[data-difficulty="easy"]').tap()
    mobile.get_by_role("button",name="Flat serve",exact=True).tap()
    assert mobile.get_by_role("meter",name="Nick stamina").is_visible()
    assert mobile.evaluate("document.documentElement.scrollWidth")==390
    mobile.screenshot(path="/tmp/rebound-stamina-mobile.png")
    assert not errors,errors
    print({"running20s":stamina,"recovery8_25s":recovered,"pausedAndHidden":"frozen","pointRecovery":5,"boast":profiles,"mobile":"passed","errors":errors})
    browser.close()
