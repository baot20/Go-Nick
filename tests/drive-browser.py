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
    pairs={}
    for side,wing in [(-1,'backhand'),(1,'forehand')]:
        for stance in ['good','cramped','late']:
            page.evaluate('([side,stance])=>fixture(side,stance)',[side,stance])
            assert page.evaluate('game.reachable()')
            page.keyboard.down('j')
            page.evaluate('game.shotPress.started=game.elapsed-CHARGE_DELAY-.7*(FULL_CHARGE-CHARGE_DELAY)')
            page.keyboard.up('j')
            shot=page.evaluate('inspect()');pairs[f'{wing}-{stance}']=shot
            assert shot['wing']==wing and shot['type']=='straight',shot
            assert shot['depthMetres']>=7.09,shot
            if stance=='good':
                assert shot['gap']<.22 and shot['setup']['advantage']>.8
                page.evaluate('game.shake=null;game.impacts=[];game.draw(game)')
                page.screenshot(path=f'/tmp/rebound-drive-{wing}.png')
                box=page.locator('#court').bounding_box()
                page.screenshot(path=f'/tmp/rebound-drive-{wing}-detail.png',clip={'x':box['x']+(360 if side<0 else 660),'y':box['y']+270,'width':190,'height':220})
        assert pairs[f'{wing}-good']['speed']>pairs[f'{wing}-cramped']['speed']*1.10
        assert pairs[f'{wing}-good']['gap']+.15<pairs[f'{wing}-cramped']['gap']
    print('Keyboard strokes:',{k:{j:v[j] for j in ['wing','quality','speed','gap']} for k,v in pairs.items()})
    ai=page.evaluate('''()=>{
      const out=[];
      for(const side of [-1,1]){
        fixture(side);const from={...game.ball.position};
        Object.assign(game.bot,{x:game.user.x,z:game.user.z,motion:0});
        game.ball.receiver=game.bot;game.ball.sender=game.user;
        game.hitBot();out.push({type:game.ball.type,wing:game.bot.stroke,gap:Math.min(game.ball.firstBounce.to.x,12-game.ball.firstBounce.to.x)*6.4/12});
      }return out;
    }''')
    assert all(s['type']=='straight' and s['gap']<.22 for s in ai),ai
    print('AI shared wall drives:',ai)
    rallies=page.evaluate('''()=>{
      game.reset();game.serve();game.impacts=[];let hits=0,botDrives=0,weak=0,maxChain=0,chain=0,botReturns=0,botVolleys=0,botRearReturns=0;
      let previous=game.ball;
      const active=()=>game.phase==='rally';
      for(let i=0;i<3600&&game.phase!=='finished';i++){
        if(game.phase==='serve'&&game.server===game.user)game.serve();
        if(active()&&game.ball.receiver===game.user){
          const ball=game.ball,target=interceptionTarget(ball,game.user,Math.max(ball.frontTime,ball.firstBounce.endTime-.27));
          const dx=target.x-game.user.x,dz=target.z-game.user.z;game.movement.clear();
          if(Math.abs(dx)>.06)game.movement.set('x',dx<0?'left':'right');
          if(Math.abs(dz)>.06)game.movement.set('z',dz<0?'up':'down');
          if(game.reachable()){
            const q=contactQuality(game.user,ball,game.hitRadius(game.user));
            const setup=driveSetup(game.user,ball.position,q);
            if((q>.83&&setup.alignment>.70)||ball.time>ball.firstBounce.endTime+.08||ball.endTime-ball.time<.16){
              game.hitUser('straight',.2);hits++;
            }
          }
        }else game.movement.clear();
        tick();
        if(game.ball&&game.ball!==previous){
          if(game.ball.sender===game.bot){botDrives+=Number(game.ball.type==='straight');weak+=Number(game.ball.quality<.6);if(previous){botReturns++;botVolleys+=Number(previous.floorBounces===0);botRearReturns+=Number(previous.position.z*9.75/16>=7);}}
          chain++;maxChain=Math.max(maxChain,chain);previous=game.ball;
        }else if(!game.ball){chain=0;previous=null;}
      }
      return {hits,botDrives,weak,maxChain,botReturns,botVolleys,botRearReturns,score:[game.user.score,game.bot.score],phase:game.phase};
    }''')
    print('Length exchanges:',{k:v for k,v in rallies.items() if k!='notes'})
    assert rallies['botDrives']>=3 and rallies['maxChain']>=5,rallies
    assert rallies['botVolleys']<=rallies['botReturns']*.25+1,rallies
    assert rallies['botRearReturns']>=rallies['botReturns']*.65,rallies
    page.evaluate('game.reset();tick()')
    page.keyboard.press('k')
    page.keyboard.press('Escape')
    assert page.get_by_role('heading',name='Paused').is_visible()
    page.locator('#menu-action').click()
    page.evaluate('tick(5000)')
    assert page.evaluate('game.bot.score')==7
    assert not errors,errors
    browser.close()
