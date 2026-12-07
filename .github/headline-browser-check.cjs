const { chromium } = require('playwright-core');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const origin = process.env.PREVIEW ?? 'http://127.0.0.1:3066';
const out = process.env.CAPTURE_DIR;
const publicOrigin = 'https://cnx.nonarkara.org';
const feeds = new Set('aerosol air-quality aqi-amphoe asmc cctv citizen dustboy fires fires-rfd flights flood flood-cameras haze-vision heritage outbound rain river-level smoke-trajectory social story twin weather-layers arrivals floodhub aeronet open-data snapshot-trend visitors official-warnings manifest'.split(' '));
const fixtures = new Map();
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
async function feed(name) {
  const res = await fetch(publicOrigin + '/api/cnx/' + name, { signal: AbortSignal.timeout(12000) }).catch(() => null);
  const backup = {
    dustboy: { stations: [{ stationId:'fang-fixture', latitude:19.92, longitude:99.21, nameTh:'ฝาง' }] },
    'air-quality': { stations: [{ stationId:'pcd-fixture', latitude:18.79, longitude:98.98, source:'pcd', name:'PCD fixture', aqiLevel:'good' }] },
    'river-level': { gauges: [{ id:'upstream-fixture', agency:'HII', latitude:19.36, longitude:98.97 }] },
    'official-warnings': { documentsRead:4, documentsListed:4, source:"TMD · CAP 1.2" },
  }[name];
  const status = res?.ok || backup ? 200 : res?.status ?? 503;
  let body = res?.ok ? await res.text() : JSON.stringify(backup ?? {});
  if (status === 200 && ['dustboy', 'air-quality', 'river-level', 'twin', 'official-warnings'].includes(name)) {
    const data = JSON.parse(body);
    if (name === 'dustboy') {
      const base = data.stations.find(x => x.district === 'ฝาง') ?? data.stations[0];
      data.stations = [{...base, district:'ฝาง', province:'เชียงใหม่', pm25:47, suspect:false, observedAt:ago(20), readingAgeHours: 1/3}];
      data.provenance = 'live';
    } else if (name === 'air-quality') {
      const base = data.stations.find(x => x.source === 'pcd') ?? data.stations[0];
      data.stations = [{...base, source:'pcd', pm25:17.6, observedAt:ago(42)}];
    } else if (name === 'river-level') {
      const g = data.gauges.find(x => x.code === 'CHM004') ?? data.gauges[0];
      data.gauges = [
        {...g, code:'CHM004', nameTh:'เชียงดาว', nameEn:'Chiang Dao', riverTh:'แม่น้ำปิง', levelMsl:378.94, bankLevelMsl:381.72, criticalLevelMsl:null, belowBankM:2.78, observedAt:ago(20)},
        {...g, id:'P.1-fixture', code:'P.1', nameTh:'สะพานนวรัฐ', nameEn:'Nawarat', levelMsl:300, bankLevelMsl:302, observedAt:ago(390)},
      ];
      data.provenance='live';
    } else if (name === 'twin' && data.deltas?.flood?.measured) {
      data.deltas.flood.measured.observed_at = ago(390);
    } else if (name === 'official-warnings') {
      data.alerts = []; data.fetchedAt = ago(3); data.provenance = 'live';
    }
    body = JSON.stringify(data);
  }
  return { body, status, contentType:'application/json' };
}
async function capture(browser, width, height, lang, theme, alerts = false) {
  const stem = [width,lang,theme,alerts?'alerts':null].filter(Boolean).join('-');
  const ctx = await browser.newContext({ viewport:{ width, height }, reducedMotion:'reduce', permissions:['clipboard-read', 'clipboard-write'] });
  try {
  await ctx.addInitScript(({lang,theme})=>{
    localStorage.setItem('cnx-lang',lang); localStorage.setItem('cnx.theme',theme);
  }, {lang,theme});
  await ctx.route(origin+'/api/cnx/**', async route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1);
    if (route.request().method() !== 'GET' || !feeds.has(name)) return route.continue();
    if (!fixtures.has(name)) fixtures.set(name, feed(name).catch(()=>({status:503, body:'{}',contentType:'application/json'})));
    const response = await fixtures.get(name);
    if (!alerts || name !== 'official-warnings') return route.fulfill(response);
    const data = JSON.parse(response.body);
    data.alerts = ['Heavy rain','Strong wind'].map((event,i)=>({identifier:'fixture-'+i,event,headline_en:event+' fixture',headline_th:i?'ลมแรง (ทดสอบ)':'ฝนหนัก (ทดสอบ)',effective:ago(5),expires:ago(-60),severity:'Severe',urgency:'Expected',certainty:'Likely',areaDesc:'Chiang Mai',geocodeMatch:true,polygons:[]}));
    return route.fulfill({...response,body:JSON.stringify(data)});
  });
  const page = await ctx.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', e=>pageErrors.push(e.message));
  page.on('console', m=>{ if(m.type()==='error') consoleErrors.push(m.text()); });
  await page.goto(origin+'/cnx',{waitUntil:'domcontentloaded',timeout:160000});
  const map = page.locator('#cnx-operational-map');
  await map.waitFor({timeout:90000});
  const pulse = page.locator('[data-surface="cnx-pulse"]');
  await pulse.getByText(/47 µg\/m³/).first().waitFor({timeout:45000});
  await page.locator('.maplibregl-canvas').waitFor({timeout:120000});
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(2000);
  await page.screenshot({timeout:90000,path:out+'/map-'+stem+'.jpg',quality:82});
  const mapBox = await map.boundingBox();
  const result = {stem,mapBox,pageWidth:await page.evaluate(()=>document.documentElement.scrollWidth)};
  if (alerts) {
    assert.equal(await page.getByRole('list', { name:/TMD warnings in force/ }).getByRole('button').count(),2);
  }
  const briefName = lang==='th' ? /^(สรุปผู้ว่าฯ|สรุปสำหรับผู้ว่าฯ)$/ : /^Governor brief$/;
  let opener = page.getByRole('button',{name:briefName,exact:true}).filter({visible:true}).first();
  if (!await opener.count()) await page.getByLabel(lang==='th'?'เมนูหลัก':'Main menu',{exact:true}).click();
  await opener.press('Enter',{timeout:30000});
  const dialog = page.getByRole('dialog',{name:lang==='th'?'สรุปสถานการณ์สำหรับผู้ว่าฯ':'Governor brief'});
  await dialog.waitFor();
  await dialog.getByText(/47 µg\/m³/).first().waitFor({timeout:25000});
  await page.screenshot({timeout:90000,path:out+'/brief-'+stem+'.jpg',quality:85});
  const air = dialog.locator('summary').filter({hasText:'47 µg/m³'}).first();
  const water = dialog.locator('summary').filter({hasText:lang==='th'?'ยังประเมินระดับน้ำในตัวเมืองไม่ได้':'City river level unverified'}).first();
  result.briefBox = await dialog.boundingBox();
  result.airBox = await air.boundingBox();
  result.waterBox = await water.boundingBox();
  result.pageErrors = pageErrors;
  result.waterSource = await water.locator('time').first().evaluate(time => time.parentElement.textContent);
  if (result.waterSource.includes('Google Flood Hub')) throw Error('The model shares the measured-gauge time');
  await page.emulateMedia({media:'print'});
  result.printInk = await dialog.evaluate(el => getComputedStyle(el).color);
  await page.emulateMedia({media:'screen'});
  if (result.printInk !== 'rgb(17, 17, 17)') throw Error('Unexpected print ink: ' + result.printInk);
  result.consoleErrors = [...new Set(consoleErrors)].slice(0,10);
  result.contrast = await dialog.evaluate(el => {
    const parse = css => css.startsWith('rgb') ? css.match(/[\d.]+/g)?.map(Number) : null;
    const linear = channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    const luminance = color => color.slice(0,3).map(channel => linear(channel/255)).reduce((total, channel, i) => total + channel * [.2126,.7152,.0722][i],0);
    const measure = node => {
      const ink = parse(getComputedStyle(node).color);
      let surface = node;
      let bg = parse(getComputedStyle(surface).backgroundColor);
      while (bg?.[3] === 0 && surface.parentElement) {
        surface = surface.parentElement;
        bg = parse(getComputedStyle(surface).backgroundColor);
      }
      if (!ink || !bg || ink.length < 3 || bg.length < 3) return null;
      const [high, low] = [luminance(ink), luminance(bg)].sort((a,b)=>b-a);
      return { text:node.textContent.trim().slice(0,100), ratio:Number(((high+.05)/(low+.05)).toFixed(2)) };
    };
    return [...el.querySelectorAll('summary strong, summary time, summary > span > span.text-xs')].map(measure).filter(Boolean);
  });
  if (!alerts && width === 390) {
    result.phoneTarget = { map:mapBox.y <= 150 && mapBox.height >= 506, water:result.waterBox.y+result.waterBox.height<=height, air:result.airBox.y+result.airBox.height<=height };
  }
  if (width === 390 && !alerts) {
    await air.focus();
    await page.keyboard.press('Enter');
    await water.focus();
    await page.keyboard.press('Space');
    assert.equal(await dialog.locator('details[open]').count(),2);
    await page.screenshot({timeout:90000,path:out+'/expanded-'+stem+'.jpg',quality:82});
    await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
    assert.equal(await dialog.locator('details[data-print-detail]:not([open])').count(),0);
    await page.emulateMedia({media:'print'});
    await page.pdf({path:out+'/print-'+lang+'.pdf',format:'A4'});
    await page.emulateMedia({media:null});
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    assert.equal(await dialog.locator('details[open]').count(),2);
    await dialog.getByRole('button',{name:/คัดลอกส่ง LINE|Copy Thai text/}).click();
    const copy = await page.evaluate(()=>navigator.clipboard.readText());
    assert.ok(copy.includes('สถานี P.1') && copy.includes('ฝาง'));
    await dialog.getByRole('button',{name:/Inspect evidence · Water|ตรวจหลักฐาน · น้ำ/}).click();
    const focus = await page.evaluate(()=>document.activeElement?.id);
    result.evidenceFocus=focus;
    assert.equal(await dialog.count(),0);
  }
  if (!alerts) {
    if (await dialog.count()) await page.keyboard.press('Escape');
    await page.getByRole('button',{name:lang==='th'?'ภาพรวมจังหวัด':'Province overview',exact:true}).click();
    const overview = page.getByRole('region',{name:lang==='th'?'ภาพรวมเชียงใหม่เพื่อการตัดสินใจ':'Chiang Mai overview for decisions'});
    await overview.waitFor();
    await page.screenshot({timeout:90000,path:out+'/overview-'+stem+'.jpg',quality:82});
    result.overviewBox=await overview.boundingBox();
  }
  return result;
  } finally { await ctx.close(); }
}
(async()=>{
  const browser=await chromium.launch({ executablePath:process.env.CHROME_PATH, headless:true, args:['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling'] });
  const results=[];
  try {
    const variants=process.env.QUICK ? [[390,844,'th','light']] : [[390,844],[768,1024],[1024,900],[1440,900]].flatMap(([w,h])=>['th','en'].flatMap(l=>['light','dark'].map(t=>[w,h,l,t])));
    variants.push([390,844,'en','light',true]);
    await fs.mkdir(out,{recursive:true});
    for (const variant of variants.filter(v=>v[0]===Number(process.env.TEST_WIDTH))) {
      try {
        const result=await capture(browser,...variant);
        results.push(result); console.log(JSON.stringify(result));
      } catch(error) {
        results.push({variant,error:String(error)}); console.error(String(error));
      }
      await fs.writeFile(out+(process.env.QUICK ? '/geometry-quick.json' : '/geometry.json'),JSON.stringify(results,null,2));
    }
    if (results.some(r=>r.error || r.pageWidth>r.mapBox?.width+r.mapBox?.x && r.stem.startsWith('390') || (r.phoneTarget && Object.values(r.phoneTarget).includes(false)))) process.exitCode=1;
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
