from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path.cwd()
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    page=browser.new_page(viewport={'width':1440,'height':900})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('let cb,time=100;window.requestAnimationFrame=f=>{cb=f;return 1};window.tick=(n=1)=>{for(let i=0;i<n;i++)cb(time+=1000/60)};')
    page.goto((ROOT/'index.html').as_uri(),wait_until='networkidle')
    page.evaluate('tick(2)')
    assert page.locator('#home').is_visible()
    assert page.evaluate('game.suspended')
    page.keyboard.press('j'); assert page.evaluate('game.phase')=='serve'
    page.locator('#player-profile').click()
    page.wait_for_selector('#art-loading',state='hidden')
    assert page.get_by_role('heading',name='Player Profile',exact=True).is_visible()
    page.get_by_role('link',name='Back to game',exact=True).click()
    page.locator('#home-settings').click()
    page.locator('#settings-sound').click()
    assert page.locator('#settings-sound').inner_text()=='Sound: off'
    page.locator('#close-dialog').click()
    page.screenshot(path='/tmp/gonick-story-home.png')
    page.locator('#start-journey').click()
    assert page.locator('[data-chapter="1"]').is_disabled()
    page.locator('[data-chapter="0"]').click()
    assert page.evaluate('game.scene')=='club'
    page.keyboard.press('j');page.evaluate('tick(30)')
    assert page.evaluate('game.phase')=='rally'
    page.screenshot(path='/tmp/gonick-story-club.png')
    page.keyboard.press('Escape')
    assert page.get_by_role('heading',name='Paused').is_visible()
    page.locator('#menu-action').click()
    # Controlled score fixtures exercise the real win/end-of-match/unlock callbacks.
    for i in range(7):
        assert page.evaluate('journey.selected')==i
        page.evaluate('game.user.score=6;game.award(game.user);tick(90)')
        assert page.evaluate('journey.completed')==i+1
        assert page.evaluate('game.phase')=='finished'
        if i<6:
            page.locator('#menu-action').click()
            assert page.evaluate('game.phase')=='serve'
            page.evaluate('tick(2)')
            page.screenshot(path=f'/tmp/gonick-story-scene-{i+1}.png')
        else:
            page.locator('#menu-action').click()
    assert page.locator('#journey').is_visible()
    assert page.locator('[data-state="complete"]').count()==7
    page.screenshot(path='/tmp/gonick-story-map.png')
    page.reload(wait_until='networkidle')
    assert 'Continue your journey' in page.locator('#story-mode-detail').inner_text()
    assert page.evaluate('journey.completed')==7
    page.locator('#start-journey').click()
    page.locator('[data-chapter="3"]').click()
    page.evaluate('game.bot.score=6;game.award(game.bot);tick(90)')
    assert page.locator('#menu-action').inner_text()=='Try again'
    page.locator('#menu-action').click()
    assert page.evaluate('journey.selected')==3
    assert page.evaluate('game.user.score')==0
    page.locator('#match-home').click()
    page.locator('#quick-match').click();page.locator('[data-difficulty="easy"]').click()
    assert page.evaluate('journey.mode')=='quick'
    assert page.evaluate('game.scene')=='glass'
    page.keyboard.press('k');page.evaluate('tick(30)')
    assert page.evaluate('game.phase')=='rally'
    assert not errors,errors
    mobile=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True)
    mp=mobile.new_page();mp.on('pageerror',lambda e:errors.append(str(e)))
    mp.goto((ROOT/'index.html').as_uri(),wait_until='networkidle')
    assert mp.evaluate('document.documentElement.scrollWidth<=innerWidth')
    mp.screenshot(path='/tmp/gonick-story-mobile-home.png',full_page=True)
    mp.locator('#start-journey').tap();mp.locator('[data-chapter="0"]').tap()
    mp.get_by_role('button',name='Flat serve',exact=True).tap()
    assert mp.evaluate('game.phase')=='rally'
    mp.locator('#pause').tap()
    assert mp.get_by_role('heading',name='Paused').is_visible()
    assert mp.evaluate('document.documentElement.scrollWidth<=innerWidth')
    mp.screenshot(path='/tmp/gonick-story-mobile-match.png',full_page=True)
    assert not errors,errors
    print('Passed: home/profile/settings, 7 chapters, win unlocks, loss retry, final map, reload save, quick match, keyboard, mobile touch, no page errors.')
    browser.close()
