from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path.cwd()
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
 page=b.new_page(viewport={'width':1440,'height':900});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.add_init_script('let cb,time=100;window.requestAnimationFrame=f=>{cb=f;return 1};window.tick=(n=1)=>{for(let i=0;i<n;i++)cb(time+=1000/60)};')
 page.goto((root/'index.html').as_uri(),wait_until='networkidle')
 def open_menu():
  page.locator('#quick-match').click()
  assert page.locator('#arcade-difficulty').is_visible()
  assert page.evaluate('game.suspended')
  assert page.locator('[data-difficulty="normal"]').evaluate('(e)=>e===document.activeElement')
 open_menu();page.screenshot(path='/tmp/gonick-difficulty-desktop.png')
 page.keyboard.press('Escape');assert not page.locator('#arcade-difficulty').is_visible()
 assert page.locator('#quick-match').evaluate('(e)=>e===document.activeElement')
 open_menu();page.locator('#close-difficulty').click();assert not page.locator('#arcade-difficulty').is_visible()
 open_menu();page.mouse.click(5,5);assert not page.locator('#arcade-difficulty').is_visible()
 settings=[]
 for level,pace,scale in [('easy',1,1),('normal',1.03,.85),('hard',1.06,.75)]:
  open_menu();page.locator(f'[data-difficulty="{level}"]').click()
  assert page.locator('#match').is_visible() and not page.locator('#arcade-difficulty').is_visible()
  tuning=page.evaluate('game.botTuning');settings.append(tuning)
  assert tuning['pace']==pace and tuning['reactionScale']==scale
  assert level.upper() in page.locator('#match-location').inner_text()
  page.keyboard.press('j');page.evaluate('tick(30)');assert page.evaluate('game.phase')=='rally'
  page.keyboard.press('Escape');assert page.get_by_role('heading',name='Paused').is_visible()
  assert not page.locator('[data-difficulty]:visible').count()
  page.locator('#menu-action').click()
  page.evaluate('game.user.score=6;game.award(game.user);tick(90)')
  page.locator('#menu-action').click()
  assert page.evaluate('game.botTuning.pace')==pace
  page.locator('#match-home').click()
 open_menu();assert page.locator('[data-difficulty="normal"]').evaluate('(e)=>e===document.activeElement')
 page.keyboard.press('Escape');page.locator('#start-journey').click();page.locator('[data-chapter="0"]').click()
 assert page.evaluate('game.botTuning.pace')==.70 and page.evaluate('game.botTuning.control===undefined')
 mobile=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 mobile.on('pageerror',lambda e:errors.append(str(e)))
 mobile.goto((root/'index.html').as_uri(),wait_until='networkidle')
 mobile.locator('#quick-match').tap()
 assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert mobile.locator('#arcade-difficulty').evaluate('(e)=>e.scrollWidth===e.clientWidth')
 mobile.screenshot(path='/tmp/gonick-difficulty-mobile.png')
 mobile.locator('[data-difficulty="hard"]').tap();assert mobile.evaluate('game.botTuning.pace')==1.06
 assert not errors,errors
 print('Passed: modal, Normal focus every time, Esc/close/backdrop, all 3 levels, labels, rematch, story isolation, mobile touch, no errors.',settings)
 b.close()
