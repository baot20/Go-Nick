from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path.cwd()
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    page=browser.new_page(viewport={'width':1440,'height':900},device_scale_factor=1)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('let callback,time=100;window.requestAnimationFrame=f=>{callback=f;return 1};window.tick=(n=1)=>{for(let i=0;i<n;i++)callback(time+=1000/60)};')
    page.goto((ROOT/'index.html').as_uri(),wait_until='networkidle')
    page.locator("#quick-match").click();page.locator('[data-difficulty="easy"]').click()
    page.evaluate('''tick(2);
      window.fixture=(side=-1,posture='good')=>{
        game.reset();game.serve();const from={x:side<0?.55:11.45,z:8.5,y:.8};
        game.sendBall(game.bot,{x:6,z:10,y:.8},{type:'return',target:{...from,y:BOUNCE_HEIGHT},speed:1,wallHeight:2.4});
        game.ball.position=from;game.ball.frontHit=true;game.ball.floorBounces=1;game.ball.time=game.ball.endTime-.65;
        Object.assign(game.user,{x:from.x-side*(posture==='cramped'?.03:.55)*12/6.4,z:from.z+(posture==='late'?-.75:.16)*16/9.75,motion:0,swing:0});
      };
      window.inspect=()=>({type:game.ball.type,wing:game.user.stroke,power:game.ball.power,quality:game.ball.quality,
        depthMetres:game.ball.firstBounce.to.z*9.75/16,setup:game.ball.drive,speed:Math.hypot(...legVelocity(game.ball.legs[0])),gap:Math.min(game.ball.firstBounce.to.x,12-game.ball.firstBounce.to.x)*6.4/12});void 0;''')
    trajectories=[]
    for side in [-1,1]:
        for power in [0,.5,1]:
            page.evaluate('(side)=>fixture(side)',side)
            page.keyboard.down('j')
            page.evaluate('(power)=>game.shotPress.started=game.elapsed-CHARGE_DELAY-power*(FULL_CHARGE-CHARGE_DELAY)',power)
            page.keyboard.up('j')
            result=page.evaluate("""()=>({power:game.ball.power,sequence:game.ball.legs.map(l=>l.surface).join(','),
              first:game.ball.firstBounce.to.z*9.75/16,
              exit:game.ball.legs.at(-1).to.z*9.75/16,
              wall:game.ball.legs.find(l=>l.surface==='front').to.y})""")
            assert result['sequence']=='front,floor,back,floor',result
            assert result['first']>7.7 and result['exit']<9.1,result
            trajectories.append(result)
    crosses=[]
    for side in [-1,1]:
        for power in [0,.5,1]:
            page.evaluate('(side)=>fixture(side)',side)
            page.keyboard.down('k')
            page.evaluate('(power)=>game.shotPress.started=game.elapsed-CHARGE_DELAY-power*(FULL_CHARGE-CHARGE_DELAY)',power)
            page.keyboard.up('k')
            result=page.evaluate("""()=>({type:game.ball.type,first:game.ball.firstBounce.to.z*9.75/16,
              back:game.ball.legs.some(l=>l.surface==='back'),
              wall:game.ball.legs.find(l=>l.surface==='front').to.y})""")
            assert result['type']=='cross' and result['first']>=7.59 and result['back'],result
            if power==0:
                assert result['wall']>3,result
            crosses.append(result)
    print('Keyboard crosses:',crosses)
    # Return a genuine incoming ball after the back wall using the normal J input.
    for side in [-1,1]:
        page.evaluate("""side=>{
          game.reset();game.serve();
          const from={x:side<0?.45:11.55,z:12.8,y:.8};
          const actor={x:from.x-side*.55*12/6.4,z:from.z+.16*16/9.75,motion:0};
          game.sendBall(game.bot,from,playerShot(from,'straight',0,false,.95,actor));
          const ball=game.ball,back=ball.legs.find(l=>l.surface==='back');
          ball.time=back.endTime+.04;ball.position=sample(ball,ball.time);
          ball.frontHit=true;ball.floorBounces=1;ball.leg=ball.legs.indexOf(back)+1;
          Object.assign(game.user,receivingPosition(ball.position),{motion:0});
          game.draw(game);
        }""",side)
        assert page.evaluate('game.reachable()')
        page.keyboard.press('j')
        assert page.evaluate('game.ball.sender===game.user && game.ball.type==="straight"')
    assert not errors,errors
    print('Keyboard drives and post-back-wall returns:',trajectories)
    browser.close()
