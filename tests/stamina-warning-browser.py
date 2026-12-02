from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops
ROOT=Path.cwd()
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
 page=b.new_page(viewport={'width':1440,'height':900});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.add_init_script('window.requestAnimationFrame=()=>1;')
 page.goto((ROOT/'index.html').as_uri(),wait_until='networkidle')
 page.locator('#quick-match').click();page.locator('[data-difficulty="easy"]').click()
 page.evaluate('game.elapsed=2.6;game.user.z=10;game.bot.z=6;game.shake=null;game.impacts=[];game.draw(game)')
 def set_stamina(user,bot):
  page.evaluate('([u,b])=>{game.user.stamina=u;game.bot.stamina=b;game.syncStamina();game.draw(game)}',[user,bot])
 def warning(key):return page.locator('#'+key+'-stamina').get_attribute('data-warning')
 set_stamina(100/3+.0001,100)
 assert warning('user')=='false'
 page.locator('#court').screenshot(path='/tmp/gonick-stamina-above.png')
 set_stamina(100/3,100)
 assert warning('user')=='true' and warning('bot')=='false'
 assert page.locator('#user-stamina').evaluate('(e)=>getComputedStyle(e).animationName')=='stamina-warning'
 assert page.locator('#user-stamina').evaluate('(e)=>getComputedStyle(e).animationDuration')=='2.4s'
 page.locator('#court').screenshot(path='/tmp/gonick-stamina-user-sweat.png')
 assert ImageChops.difference(Image.open('/tmp/gonick-stamina-above.png').convert('RGB'),Image.open('/tmp/gonick-stamina-user-sweat.png').convert('RGB')).getbbox(),'Low stamina must visibly add sweat'
 set_stamina(100/3,25)
 assert warning('bot')=='true'
 page.locator('#court').screenshot(path='/tmp/gonick-stamina-both-sweat.png')
 assert ImageChops.difference(Image.open('/tmp/gonick-stamina-user-sweat.png').convert('RGB'),Image.open('/tmp/gonick-stamina-both-sweat.png').convert('RGB')).getbbox(),'Opponent must also sweat'
 page.screenshot(path='/tmp/gonick-low-stamina-screen.png')
 set_stamina(100,100)
 assert warning('user')=='false' and warning('bot')=='false'
 assert page.locator('#user-stamina').evaluate('(e)=>getComputedStyle(e).animationName')=='none'
 set_stamina(33.32,100)
 page.evaluate('game.user.runEffort=0;game.bot.runEffort=0;game.updateStamina(.1)')
 assert warning('user')=='false','Natural recovery must clear warning at the exact threshold'
 set_stamina(32,100);page.evaluate('game.award(game.user)')
 assert warning('user')=='false','Point recovery must clear warning'
 page.emulate_media(reduced_motion='reduce');set_stamina(10,10)
 assert page.locator('#user-stamina').evaluate('(e)=>getComputedStyle(e).animationName')=='none'
 page.emulate_media(reduced_motion='no-preference')
 page.evaluate("""()=>{
  window.spriteCalls=[];window.captureSprites=false;window.mouthRects=0;
  const originalRect=CanvasRenderingContext2D.prototype.fillRect;
  CanvasRenderingContext2D.prototype.fillRect=function(...args){
   if(window.captureSprites && this.fillStyle==='#432a31')window.mouthRects++;
   return originalRect.apply(this,args);
  };
  const original=CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage=function(...args){
   if(window.captureSprites && args[0]?.src?.includes('/players/'))window.spriteCalls.push({src:args[0].src.split('/').pop(),args:args.slice(1)});
   return original.apply(this,args);
  };
  window.breathFrame=(stamina,time)=>{
   game.user.stamina=stamina;game.bot.stamina=stamina;game.elapsed=time;
   for(const actor of [game.user,game.bot])Object.assign(actor,{motion:0,lunge:0,swing:0,celebrate:0});
   window.spriteCalls=[];window.mouthRects=0;window.captureSprites=true;game.draw(game);window.captureSprites=false;
   return window.spriteCalls;
  };
 }""")
 def frame(stamina,time):return page.evaluate('([s,t])=>breathFrame(s,t)',[stamina,time])
 assert frame(100/3,2.3)==frame(100/3,2.875),'Panting starts strictly below one third'
 assert page.evaluate('window.mouthRects')==0,'Normal expression remains original'
 cycle=[frame(20,2.3+i*1.15/8) for i in range(8)]
 assert page.evaluate('window.mouthRects')==6,'Both tired players must visibly open their mouths'
 for name in ['nick.png','rival.png']:
  frames=[[c['args'] for c in calls if c['src']==name] for calls in cycle]
  assert all(len(f)==3 for f in frames),(name,frames)
  heights=[f[0][5] for f in frames]
  assert max(heights)-min(heights)>1.5,'Upper body must visibly heave'
  assert all(f[1:]==frames[0][1:] for f in frames),'Panting must not slide the feet'
 page.evaluate('breathFrame(20,2.875)');page.screenshot(path='/tmp/gonick-panting.png')
 page.emulate_media(reduced_motion='reduce')
 assert frame(20,2.3)==frame(20,2.875),'Reduced motion must suppress panting animation'
 assert page.evaluate('window.mouthRects')==6,'Reduced motion retains the tired expression and static posture'
 page.emulate_media(reduced_motion='no-preference')
 assert frame(40,2.3)==frame(40,2.875),'Recovery must stop panting'
 assert page.evaluate('window.mouthRects')==0,'Recovery must restore the original face'
 page.evaluate('game.reset();game.draw(game)')
 assert warning('user')=='false' and warning('bot')=='false'
 assert not errors,errors
 print('Passed: exact one-third boundary, both pixel players sweating/panting with planted feet, 2.4s meter pulse, natural/point recovery, reset, reduced motion, no errors.')
 b.close()
