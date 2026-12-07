const { chromium } = require('playwright-core');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const out = process.env.CAPTURE_DIR;
const preview = process.env.PREVIEW;
const production = 'https://cnx.nonarkara.org';
const width = Number(process.env.TEST_WIDTH);
const height = ({390:844,768:1024,1024:900,1440:900})[width];
const feeds = new Set('air-quality dustboy river-level twin forecast-field official-warnings fires fires-rfd aerosol aeronet jaxa-aot floodhub aqi-amphoe haze-vision smoke-trajectory social weather-layers flights rain flood-cameras citizen'.split(' '));
const cache = new Map();
const stamp = new Date();
async function feed(name){
  if (name === 'official-warnings') return {status:200,body:JSON.stringify({provenance:'live',fetchedAt:stamp.toISOString(),alerts:[],documentsRead:4,documentsListed:4,source:'TMD · CAP 1.2'})};
  const r=await fetch(production+'/api/cnx/'+name,{signal:AbortSignal.timeout(12000)});
  return {status:r.status,body:await r.text()};
}
function warnResponse(){
  const alerts=['Heavy rain warning','Strong wind warning'].map((event,i)=>({identifier:'fixture-'+i,event,headline_en:event,headline_th:i?'เตือนลมแรง':'เตือนฝนตกหนัก',effective:stamp.toISOString(),expires:new Date(+stamp+3600000).toISOString(),severity:'Severe',urgency:'Expected',certainty:'Likely',instruction_en:'Follow the official instructions for this area',instruction_th:'ปฏิบัติตามประกาศในพื้นที่',areaDesc:'Chiang Mai',geocodeMatch:true,polygons:[]}));
  return {status:200,body:JSON.stringify({provenance:'live',fetchedAt:stamp.toISOString(),alerts,documentsRead:4,documentsListed:4,source:'TMD · CAP 1.2'})};
}
async function measure(page, control, watch) {
  return page.evaluate(({controlSel,watchSel})=>{
    const rect=sel=>{const {x,y,width,height}=document.querySelector(sel).getBoundingClientRect();return {x,y:scrollY+y,width,height};};
    return { chrome:rect('[data-surface="cnx-dashboard"] header'), map:rect('#cnx-operational-map'), control:rect(controlSel), watch:rect(watchSel), official:rect(watchSel+' section[aria-labelledby="watch-official"]'), width:document.documentElement.scrollWidth };
  },{controlSel:control,watchSel:watch});
}
async function perform(browser, mode, lang, theme, urgent=false){
  const th=lang==='th', candidate=mode==='candidate';
  const origin=candidate?preview:production;
  const context=await browser.newContext({viewport:{width,height}, reducedMotion:'reduce'});
  try {
    await context.addInitScript(({lang,theme})=>{localStorage.setItem('cnx-lang',lang);localStorage.setItem('cnx.theme',theme);},{lang,theme});
    await context.route('**/api/cnx/**', async route=>{
      const name=new URL(route.request().url()).pathname.split('/').at(-1);
      if (route.request().method()!=='GET'||!feeds.has(name)) return route.continue();
      if (!cache.has(name)) cache.set(name,feed(name).catch(()=>({status:503,body:'{}'})));
      const data=urgent&&name==='official-warnings'?warnResponse():await cache.get(name);
      return route.fulfill({...data,contentType:'application/json'});
    });
    const page=await context.newPage();
    const pageErrors=[];
    const tileCodes={};
    page.on('pageerror',e=>pageErrors.push(e.message));
    page.on('response',r=>{if(r.url().includes('openfreemap.org')) tileCodes[r.status()]=(tileCodes[r.status()]??0)+1;});
    await page.goto(origin+'/cnx',{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('.maplibregl-canvas').waitFor({timeout:70000});
    const controlName=th?'พยากรณ์ลม ฝน และฝุ่น 48 ชั่วโมง':'48-hour wind, rain and PM2.5 forecast';
    const controlSel='section[aria-label="'+controlName+'"]';
    const watchSel=(width>=1280?'#operation-evidence ':'#hazard-panels ')+'.cnx-watch-board';
    const play=page.getByRole('button',{name:th?'เล่นพยากรณ์ 48 ชั่วโมง':'Play 48-hour forecast',exact:true});
    await play.waitFor({timeout:45000});
    await page.locator('[data-surface="cnx-verdict-band"]').waitFor({timeout:45000});
    const watch=page.locator(watchSel);
    await watch.waitFor({timeout:20000});
    const official=watch.locator('section[aria-labelledby="watch-official"]');
    if (!urgent) await official.getByText(th?'ไม่มีประกาศ TMD ที่มีผลสำหรับเชียงใหม่':'No TMD warning in force for Chiang Mai',{exact:true}).first().waitFor({timeout:20000});
    else await official.getByText(th?/เตือนฝนตกหนัก/:/Heavy rain warning/).first().waitFor({timeout:20000});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(2500);
    const stem=[mode,width,lang,theme,urgent?'alerts':null].filter(Boolean).join('-');
    const geometry=await measure(page,controlSel,watchSel);
    await page.screenshot({path:out+'/map-'+stem+'.jpg',quality:78,timeout:80000});
    const details=page.locator(controlSel).locator('summary[aria-controls="cnx-forecast-details"]');
    let expanded;
    if (candidate) {
      assert.equal(await details.getAttribute('aria-label'),th?'รายละเอียดและชั้นพยากรณ์':'Forecast layers and details');
      const range=page.getByRole('slider',{name:th?'เวลาพยากรณ์':'Forecast time'});
      assert.equal(await range.isVisible(),false);
      await details.press('Enter');
      await range.waitFor();
      await range.press('ArrowRight');
      assert.equal(await range.inputValue(),'1');
      const panel=await page.locator('#cnx-forecast-details').boundingBox();
      const control=await page.locator(controlSel).boundingBox();
      const map=await page.locator('#cnx-operational-map').boundingBox();
      assert.ok(panel.x>=map.x && panel.x+panel.width<=map.x+map.width+1 && panel.y>=map.y && panel.y+panel.height<=control.y+1);
      expanded=panel;
      const rain=page.locator('#cnx-forecast-details').getByRole('button',{name:th?'ฝน':'Rain',exact:true});
      await rain.press('Enter');
      const ramp=page.locator(controlSel).locator('span[style*="linear-gradient"]');
      await ramp.waitFor();
      assert.ok((await ramp.boundingBox()).width>=39, 'Rain legend gradient must be readable');
      await rain.press('Enter');
      if (th && theme==='dark' && !urgent) await page.screenshot({path:out+'/expanded-'+stem+'.jpg',quality:78,timeout:80000});
      await range.press('Escape');
      assert.equal(await range.isVisible(),false);
      assert.equal(await details.evaluate(el=>document.activeElement===el),true);
      await details.press('Enter');
      await range.waitFor();
      await page.evaluate(()=>document.dispatchEvent(new CustomEvent('cnx:exclusive-overlay',{detail:{id:'map-layers'}})));
      assert.equal(await range.isVisible(),false);
      if (urgent) {
        const rows=await official.getByText(th?'ปฏิบัติตามประกาศในพื้นที่':'Follow the official instructions for this area',{exact:false}).all();
        assert.equal(rows.length,2);
        for(const row of rows) assert.equal(await row.isVisible(),true);
      } else {
        const tmd=official.locator('details');
        assert.equal(await tmd.getAttribute('open'),null);
        assert.match(await tmd.locator('summary').innerText(),th?/ไม่ใช่การยืนยันว่าปลอดภัย/:/Not an all-clear/);
        await tmd.locator('summary').press('Enter');
        await tmd.getByRole('link',{name:th?/TMD ประจำวัน/:/TMD daily/}).waitFor();
        await tmd.locator('summary').press('Enter');
      }
      assert.equal(geometry.width,width);
      assert.ok(geometry.control.height<=48,'Closed forecast control must fit two lines and a touch target');
      if (!urgent) {
        const more=watch.locator('summary').filter({hasText:th?/อีก .* ประเด็นเฝ้าระวัง/:/more watch finding/}).first();
        if (await more.count()) {
          const disclosure=more.locator('..');
          assert.equal(await disclosure.getAttribute('open'),null);
          await more.press('Enter');
          assert.notEqual(await disclosure.getAttribute('open'),null);
          await more.press('Enter');
        }
      }
      assert.deepEqual(pageErrors,[]);
    }
    if (width<1280) {
      await page.locator('#hazard-panels').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      await page.screenshot({path:out+'/watch-'+stem+'.jpg',quality:78,timeout:80000});
    }
    return {stem,...geometry,expanded,pageErrors,tileCodes};
  } finally {await context.close();}
}
(async()=>{
 await fs.mkdir(out,{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const cases=width===390?[['en','light'],['th','dark'],['th','light'],['en','dark']]:[['en','light'],['th','dark']];
 const rows=[];
 try {
   for (const [lang,theme] of cases) {
     const baseline=await perform(browser,'baseline',lang,theme);
     const candidate=await perform(browser,'candidate',lang,theme);
     rows.push(baseline,candidate);
     assert.ok(candidate.control.width < baseline.control.width-32);
     assert.ok(candidate.watch.height < baseline.watch.height);
     assert.equal(candidate.map.height,baseline.map.height);
     await fs.writeFile(out+'/geometry.json',JSON.stringify(rows,null,2));
     console.log(JSON.stringify({width,lang,theme,control:[baseline.control.width,candidate.control.width],watch:[baseline.watch.height,candidate.watch.height],mapHeight:candidate.map.height}));
   }
   if(width===390) rows.push(await perform(browser,'candidate','en','light',true));
 } finally {
   await fs.writeFile(out+'/geometry.json',JSON.stringify(rows,null,2));
   await browser.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
