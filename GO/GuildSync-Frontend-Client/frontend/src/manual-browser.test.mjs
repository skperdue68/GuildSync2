import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source = await readFile(new URL('./manual-browser.js', import.meta.url), 'utf8');
const {manualBrowserURL} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
test('external manual uses the configured backend and preserves the current page and section', () => {
 assert.equal(manualBrowserURL({pathname:'/manual/banking.html',hash:'#receipts'}, 'https://guild.example/socket'), 'https://guild.example/manual/banking.html#receipts');
 assert.equal(manualBrowserURL({pathname:'/manual/faq.html',hash:'#receipt-mail'}, 'http://localhost:3000'), 'http://localhost:3000/manual/faq.html#receipt-mail');
});
test('a loading or unrelated frame falls back to the manual index without its fragment', () => {
 assert.equal(manualBrowserURL(null), 'https://guildsync.perdues.me/manual/index.html');
 assert.equal(manualBrowserURL({pathname:'/oauth',hash:'#token'}), 'https://guildsync.perdues.me/manual/index.html');
});
test('external manual rejects unsafe backend protocols and credentials', () => {
 for (const base of ['javascript:alert(1)','file:///tmp/help.html','https://name:password@guild.example']) assert.throws(()=>manualBrowserURL(null,base));
});
