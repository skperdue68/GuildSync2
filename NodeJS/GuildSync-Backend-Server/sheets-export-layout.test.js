import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const flags = ['--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : [])];
const browser = [process.env.GUILDSYNC_TEST_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(file => file && fs.existsSync(file)).find(file => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'guildsync-queue-probe-'));
    try {
      const result = spawnSync(file, [...flags, `--user-data-dir=${profile}`, '--dump-dom', 'about:blank'], {encoding:'utf8',timeout:60000});
      return result.status === 0 && /<html/i.test(result.stdout);
    } finally { fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100}); }
  });
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

for (const [client, directory] of [['web','./web/src/'], ['desktop','../../GO/GuildSync-Frontend-Client/frontend/src/']]) {
  test(`${client} export queue shows every field and all purchases without horizontal overflow`, {skip: !browser && 'no usable headless browser'}, async () => {
    const {createSheetsExportQueuePanel} = await import(new URL(directory+'sheets-export-queue-panel.js',import.meta.url));
    const error = "ENOENT: no such file or directory, open '/home/stephanie/GuildSync-Server/NodeJS/GuildSync-Backend-Server/guildsync-service-account.json'";
    const rows = Array.from({length:26},(_,index)=>({spreadsheetId:'sheet',eventId:String(index),accountName:'@LongMemberName',
      purchasedAt:1796514788,amount:100001,tickets:200,attempts:8,nextAttemptAt:1796518388,lastError:error}));
    const panel = createSheetsExportQueuePanel({canAdmin:()=>true,request:async()=>({ok:true,exports:rows})});
    await panel.load({querySelector:()=>null});
    const markup = panel.render().replace('class="report-section-content" inert','class="report-section-content is-open"');
    const css = ['style.css','discord-reminders.css','sheets-export-queue.css'].map(name=>fs.readFileSync(new URL(directory+name,import.meta.url),'utf8')).join('\n');
    const frames = [[1800,0],[1250,0],[1100,0],[560,0],[380,0],[1800,720]].map(([width,cardWidth])=>`<iframe data-width="${width}" style="width:${width}px;height:700px" srcdoc="${escape(`<style>${css}\n.report-option-card{${cardWidth ? `max-width:${cardWidth}px` : ""}}html,body{margin:0;display:block;width:100%;height:auto;overflow:auto}</style>${markup}`)}"></iframe>`);
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(),'guildsync-queue-layout-'));
    try {
      const file = path.join(temporary,'layout.html');
      fs.writeFileSync(file,`<html><body>${frames.join('')}<pre id="results"></pre><script>
      function measure(){
        const frames=[...document.querySelectorAll('iframe')];
        if(!frames.every(f=>f.contentDocument?.readyState==='complete' && f.contentDocument.querySelector('tbody tr'))) {setTimeout(measure,25);return;}
        document.querySelector('#results').textContent=JSON.stringify(frames.map(f=>{
          const d=f.contentDocument, rows=[...d.querySelectorAll('tbody tr')], cells=[...rows[0].children];
          const error=cells[6], shell=d.querySelector('table').parentElement;
          const buttons=[...rows[0].querySelectorAll('button')];
          return {width:Number(f.dataset.width),count:rows.length,pageWidth:d.documentElement.scrollWidth,
            viewport:f.contentWindow.innerWidth,errorWidth:error.getBoundingClientRect().width,errorHeight:error.getBoundingClientRect().height,
            fields:cells.map(c=>({width:c.getBoundingClientRect().width,height:c.getBoundingClientRect().height,display:f.contentWindow.getComputedStyle(c).display})),
            nestedScroll:shell.scrollHeight>shell.clientHeight+1,buttons:buttons.map(button=>({
              label:button.textContent,color:f.contentWindow.getComputedStyle(button).backgroundColor,
              top:button.getBoundingClientRect().top,right:button.getBoundingClientRect().right,
              left:button.getBoundingClientRect().left
            }))};
        }));
      } measure();</script></body></html>`);
      const result = spawnSync(browser,[...flags,`--user-data-dir=${path.join(temporary,'profile')}`,'--virtual-time-budget=10000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
      assert.equal(result.status,0,result.stderr);
      const raw=result.stdout.match(/<pre id="results">([^]*?)<\/pre>/)?.[1];
      assert.ok(raw,'Browser did not return queue measurements');
      for(const layout of JSON.parse(raw)) {
        assert.equal(layout.count,26,JSON.stringify(layout));
        assert.ok(layout.pageWidth<=layout.viewport+1,`Horizontal overflow: ${JSON.stringify(layout)}`);
        assert.ok(layout.errorWidth>=200,`Error squeezed: ${JSON.stringify(layout)}`);
        assert.ok(layout.errorHeight<180,`Error wraps vertically: ${JSON.stringify(layout)}`);
        assert.ok(layout.fields.every(c=>c.width>20&&c.height>0&&c.display!=='none'),`Hidden field: ${JSON.stringify(layout)}`);
        assert.deepEqual(layout.buttons.map(b=>b.label),['PROCESS','CANCEL']);
        assert.ok(Math.abs(layout.buttons[0].top-layout.buttons[1].top)<1,`Actions stacked: ${JSON.stringify(layout)}`);
        assert.ok(layout.buttons.every(b=>b.left>=0&&b.right<=layout.viewport),`Action clipped: ${JSON.stringify(layout)}`);
        const [processColor,cancelColor]=layout.buttons.map(b=>b.color.match(/\d+/g).map(Number));
        assert.ok(processColor[1]>processColor[0],'PROCESS should be green');
        assert.ok(cancelColor[0]>cancelColor[1],'CANCEL should be red');
        assert.equal(layout.nestedScroll,false,`Queue traps rows in a nested scroll: ${JSON.stringify(layout)}`);
      }
    } finally {fs.rmSync(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
  });

  test(`${client} PROCESS and CANCEL preserve real Admin scrolling`,{skip:!browser&&'no usable headless browser'},()=>{
    const source=fs.readFileSync(new URL(directory+'sheets-export-queue-panel.js',import.meta.url),'utf8').replace('export function','function');
    const css=['style.css','discord-reminders.css','sheets-export-queue.css'].map(name=>fs.readFileSync(new URL(directory+name,import.meta.url),'utf8')).join('\n');
    const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'guildsync-queue-scroll-'));
    try{
      const file=path.join(temporary,'scroll.html');
      const frame=width=>`<iframe style="width:${width}px;height:700px" srcdoc="${escape(`<style>${css}\nhtml,body{display:block;margin:0;width:100%;height:auto;overflow:auto}.reports-scroll-area{display:block;height:600px;max-height:none;overflow:auto;scroll-behavior:auto}.report-section-content{transition:none}</style><div class="reports-scroll-area"></div><pre id="scroll-results"></pre><script>${source}
      (async()=>{
        let rows=Array.from({length:30},(_,i)=>({spreadsheetId:'sheet',eventId:String(i+1),accountName:'@Member',purchasedAt:1796514788,amount:10001,tickets:20,attempts:2,nextAttemptAt:1796518388,lastError:'An error with normal readable wrapping.'}));
        const panel=createSheetsExportQueuePanel({canAdmin:()=>true,request:async(event,payload)=>{
          if(event.includes('action')&&payload.action==='stop')rows=rows.filter(row=>row.eventId!==payload.eventId);
          return {ok:true,exports:rows};
        }});
        const pane=document.querySelector('.reports-scroll-area');
        pane.innerHTML=panel.render().replace('class="report-section-content" inert','class="report-section-content is-open"');
        panel.wire(document);await panel.load(document);
        pane.scrollTop=760;const before=pane.scrollTop;
        pane.querySelector('[data-sheets-export-action="retry"]').click();
        await new Promise(resolve=>setTimeout(resolve,50));const afterProcess=pane.scrollTop;
        pane.querySelector('[data-sheets-export-action="stop"]').click();
        await new Promise(resolve=>setTimeout(resolve,50));
        document.querySelector('#scroll-results').textContent=JSON.stringify({before,afterProcess,afterCancel:pane.scrollTop,count:pane.querySelectorAll('tbody tr').length});
      })();</script>`)}"></iframe>`;
      fs.writeFileSync(file,`<html><body>${[1800,560].map(frame).join('')}<pre id="results"></pre><script>
      function report(){const frames=[...document.querySelectorAll('iframe')];const values=frames.map(f=>f.contentDocument?.querySelector('#scroll-results')?.textContent);if(values.some(v=>!v)){setTimeout(report,25);return;}document.querySelector('#results').textContent=JSON.stringify(values.map(JSON.parse));}report();
      </script></body></html>`);
      const result=spawnSync(browser,[...flags,`--user-data-dir=${path.join(temporary,'profile')}`,'--virtual-time-budget=10000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
      assert.equal(result.status,0,result.stderr);
      const raw=result.stdout.match(/<pre id="results">([^]*?)<\/pre>/)?.[1];
      assert.ok(raw,'Browser did not return scroll measurements');
      for(const measurement of JSON.parse(raw)){
        assert.ok(measurement.before>500,'Test must actually scroll the Admin pane');
        assert.equal(measurement.afterProcess,measurement.before,'PROCESS moved the viewport');
        assert.equal(measurement.afterCancel,measurement.before,'CANCEL moved the viewport');
        assert.equal(measurement.count,29,'CANCEL should remove exactly one visible transaction');
      }
    }finally{fs.rmSync(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
  });
}
