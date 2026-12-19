import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { createApp } from './community-app.mjs';

const campaign = 'https://www.zeffy.com/en-US/donation-form/make-a-difference-for-houston-tigray-community';
const server = process.argv[2] ? null : createApp(null).listen(0,'127.0.0.1');
if (server) await once(server,'listening');
const base = process.argv[2] || 'http://127.0.0.1:' + server.address().port;
let browser;
let embed;
try {
  browser = await chromium.launch({channel:'msedge'});
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  for (const kind of ['membership','donation']) {
    const url = base + '/thank-you/' + kind;
    const response = await page.goto(url + '?name=PrivateTest&amount=12345');
    assert.equal(response.status(),200);
    assert.equal(page.url(),url);
    assert.equal(response.headers()['x-robots-tag'],'noindex, nofollow');
    assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex, nofollow');
    assert.doesNotMatch(await page.content(),/PrivateTest|12345|\{\{/);
    assert.deepEqual(await page.locator('.actions a').evaluateAll(links=>links.map(a=>[a.pathname+a.hash,a.target])),[['/','_top'],['/#events','_top']]);
    for (const width of [320,390,1280]) {
      await page.setViewportSize({width,height:844});
      assert(await page.evaluate(()=>document.body.scrollWidth<=document.documentElement.clientWidth &&
        [...document.querySelectorAll('a,button')].every(a=>a.scrollWidth<=a.clientWidth+1 && a.offsetHeight>=44)));
      if (process.env.PREVIEW_THANKS && width===390)
        await page.screenshot({path:'.vercel/'+kind+'-thanks.png',fullPage:true});
    }
    assert.equal(await page.locator('.campaign-share').count(),Number(kind==='donation'));
    if (kind==='donation') {
      const links = await page.locator('.share-options a').evaluateAll(as=>as.map(a=>a.href));
      assert.equal(links.length,3);
      for (const [index,key] of ['text','u','body'].entries()) {
        const text = new URL(links[index]).searchParams.get(key);
        assert(text.endsWith(campaign) && !text.includes('thank-you'));
      }
      await page.evaluate(()=>{
        navigator.clipboard.writeText=async text=>{document.body.dataset.copied=text;};
      });
      await page.click('#copy-campaign');
      await page.waitForSelector('.campaign-share small:not(:empty)');
      assert.equal(await page.locator('body').getAttribute('data-copied'),campaign);
    }
    embed=createServer((_req,res)=>{
      res.setHeader('Content-Type','text/html');
      res.end(`<iframe width="350" height="600" src="${url}" allow="clipboard-write 'none'"></iframe>`);
    }).listen(0,'127.0.0.1');
    await once(embed,'listening');
    await page.goto('http://127.0.0.1:'+embed.address().port);
    embed.close();
    embed=null;
    const frame=page.frameLocator('iframe');
    await frame.locator('h1').waitFor();
    if (kind==='donation') {
      await frame.locator('#copy-campaign').click();
      await frame.locator('.campaign-share input').waitFor();
      assert.equal(await frame.locator('.campaign-share input').inputValue(),campaign);
    }
    console.log(kind,'passed');
  }
} finally {
  await browser?.close();
  embed?.close();
  server?.close();
}
