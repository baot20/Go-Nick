from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path.cwd();OUT=ROOT/'设计/GoNick-locker-v2';OUT.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
 page=b.new_page(viewport={'width':1440,'height':1000});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto((ROOT/'index.html').as_uri(),wait_until='networkidle')
 page.locator('#nick-portrait').evaluate('(img)=>img.decode()')
 assert page.locator('#start-journey strong').inner_text()=='STORY MODE'
 assert page.locator('#quick-match strong').inner_text()=='ARCADE'
 primary=page.locator('#start-journey').bounding_box();secondary=page.locator('#player-profile').bounding_box()
 assert primary['height']>secondary['height']*1.8
 page.screenshot(path=str(OUT/'home-arcade.png'))
 page.locator('#start-journey').click();page.locator('[data-chapter="0"]').click();assert page.locator('#match').is_visible()
 page.locator('#match-home').click();page.locator('#quick-match').click();page.locator('[data-difficulty="easy"]').click();assert page.evaluate('journey.mode')=='quick'
 page.locator('#match-home').click();page.locator('#player-profile').click()
 page.wait_for_selector('#art-loading',state='hidden')
 assert page.get_by_role('heading',name='Player Profile',exact=True).is_visible()
 assert page.evaluate('''()=>['male','female'].every(key=>{
  const d=artwork[key].data;
  return [[0,0],[15,180],[15,600],[490,500]].every(([x,y])=>d.data[(y*d.width+x)*4+3]===0);
 })'''),'Character art must have a clean transparent background'
 # Canvas exports also prove offline file:// sources remain readable for instant color previews.
 def previews():return page.evaluate('[portrait.toDataURL(),pixel.toDataURL()]')
 previous=previews()
 for name in ['Shirt: Coral','Shorts: Sky','Shoes: Lilac']:
  page.get_by_role('button',name=name,exact=True).click();current=previews()
  assert all(a!=b for a,b in zip(previous,current)),name
  previous=current
 page.get_by_role('button',name='Female',exact=True).click();current=previews();assert all(a!=b for a,b in zip(previous,current));previous=current
 page.locator('[data-racket="classic"]').click();current=previews();assert all(a!=b for a,b in zip(previous,current))
 assert page.locator('[data-racket="classic"]').get_attribute('aria-pressed')=='true'
 page.locator('#save').click();page.reload(wait_until='networkidle');page.wait_for_selector('#art-loading',state='hidden')
 assert page.get_by_role('button',name='Female',exact=True).get_attribute('aria-pressed')=='true'
 assert page.get_by_role('button',name='Shirt: Coral',exact=True).get_attribute('aria-pressed')=='true'
 assert page.locator('button[data-layout]').count()==0
 assert page.locator('.locker-scene').is_visible()
 for gender in ['male','female']:
  page.get_by_role('button',name=gender.title(),exact=True).click()
  for shape in ['teardrop','classic']:
   page.locator(f'button[data-racket="{shape}"]').click()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   # A continuous opaque shaft must begin at the original grip socket for both frame shapes.
   assert page.evaluate('''()=>{
    const {socket,direction,scale}=RACKET_ANCHORS[look.gender];const ctx=portrait.getContext('2d');
    for(let t=0;t<=54;t+=2){const x=Math.round(socket[0]+direction[0]*t*scale),y=Math.round(socket[1]+direction[1]*t*scale);
     if(ctx.getImageData(x,y,1,1).data[3]<200)return false;
    }return true;
   }'''),(gender,shape,'disconnected shaft')
   page.screenshot(path=str(OUT/(gender+'-'+shape+'.png')),full_page=True)
  assert page.evaluate('''()=>{
   look.racket='teardrop';sync();const ctx=portrait.getContext('2d');const before=ctx.getImageData(190,0,320,410).data;
   look.racket='classic';sync();const after=ctx.getImageData(190,0,320,410).data;
   return before.every((v,i)=>v===after[i]);
  }'''),'Racket change must not erase face or torso'
 page.locator('#reset').click();assert page.get_by_role('button',name='Male',exact=True).get_attribute('aria-pressed')=='true'
 page.screenshot(path=str(OUT/'locker-default.png'),full_page=True)
 assert not errors,errors
 mobile=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True)
 mp=mobile.new_page();mp.on('pageerror',lambda e:errors.append(str(e)))
 mp.goto((ROOT/'index.html').as_uri(),wait_until='networkidle');assert mp.evaluate('document.documentElement.scrollWidth<=innerWidth')
 mp.screenshot(path=str(OUT/'home-mobile.png'),full_page=True)
 mp.locator('#player-profile').tap();mp.wait_for_selector('#art-loading',state='hidden')
 assert mp.evaluate('document.documentElement.scrollWidth<=innerWidth')
 mp.get_by_role('button',name='Female',exact=True).tap();mp.get_by_role('button',name='Shirt: Sky',exact=True).tap()
 mp.screenshot(path=str(OUT/'profile-mobile.png'),full_page=True)
 assert not errors,errors
 print('Passed: single Arcade Locker, 4 gender/racket combinations, continuous grip/shaft join, unchanged face/torso, live dual previews, save/reload/reset, mobile, game entry and zero page errors.')
 b.close()
