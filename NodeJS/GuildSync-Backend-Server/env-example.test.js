// Guards the three .env.example templates against drifting from the code that
// reads them. Run from NodeJS/GuildSync-Backend-Server with `node --test`.
//
// Limitation: keys assembled at runtime (for example prefixed bot names) cannot
// be discovered statically. Those are covered through the Administrator
// Configuration catalog, and the returning-member application keys, which are
// read through a spread of process.env, are listed explicitly below.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {configurationCatalog} from './admin-configuration.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const components = {
 backend: {example: 'NodeJS/GuildSync-Backend-Server/.env.example', dir: 'NodeJS/GuildSync-Backend-Server'},
 bot: {example: 'NodeJS/GuildSync-Discord-Bot/.env.example', dir: 'NodeJS/GuildSync-Discord-Bot'},
 desktop: {example: 'GO/GuildSync-Frontend-Client/.env.example', dir: 'GO/GuildSync-Frontend-Client'}
};
const sourceExtensions = new Set(['.js', '.mjs', '.cjs', '.go']);
const skippedDirectories = new Set(['node_modules', 'dist', 'release', '.git', 'public']);
const uiOnlyBotKeys = new Set(['GUILDSYNC_HIGHLIGHTS_ENABLED','GUILDSYNC_HIGHLIGHTS_SCHEDULES','GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED']);
const botIndirectKeys = ['GUILDSYNC_APPLICATION_RESTORE_RANK_ENABLED', 'GUILDSYNC_APPLICATION_OFFICER_ROLE'];
// Operating-system variables the desktop client inspects; they are not settings.
const systemVariables = new Set(['DISPLAY', 'SNAP', 'WAYLAND_DISPLAY', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_SESSION_TYPE', 'GUILDSYNC_TEST_X11']);

function readSources(directory) {
 const contents = [];
 const walk = relative => {
  for (const entry of fs.readdirSync(path.join(repo, relative), {withFileTypes: true})) {
   if (entry.isDirectory()) {
    if (!skippedDirectories.has(entry.name)) walk(path.join(relative, entry.name));
    continue;
   }
   if (!sourceExtensions.has(path.extname(entry.name))) continue;
   if (/\.test\.(?:js|mjs|cjs)$/.test(entry.name) || entry.name.endsWith('_test.go')) continue;
   contents.push(fs.readFileSync(path.join(repo, relative, entry.name), 'utf8'));
  }
 };
 walk(directory);
 return contents.join('\n');
}

function readExample(file) {
 const text = fs.readFileSync(path.join(repo, file), 'utf8');
 return {text, keys: [...text.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(match => match[1]), documentedKeys: [...text.matchAll(/^(?:# )?([A-Z][A-Z0-9_]*)=/gm)].map(match => match[1])};
}

function staticallyReadKeys(component, source) {
 const found = new Set();
 for (const pattern of [/\b(?:process\.)?env\.([A-Z][A-Z0-9_]*)/g, /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g]) {
  for (const match of source.matchAll(pattern)) found.add(match[1]);
 }
 if (component === 'backend') {
  for (const pattern of [/requiredEnv\(\s*'([A-Z][A-Z0-9_]*)'\s*\)/g, /requiredDatabaseEnv\(\s*'([A-Z][A-Z0-9_]*)'\s*\)/g]) {
   for (const match of source.matchAll(pattern)) found.add(match[1]);
  }
 }
 if (component === 'bot') {
  for (const match of source.matchAll(/const\s*\{([\s\S]*?)\}\s*=\s*process\.env;/g)) {
   for (const entry of match[1].split(',')) {
    const key = entry.trim().split(':')[0].trim();
    if (/^[A-Z][A-Z0-9_]*$/.test(key)) found.add(key);
   }
  }
 }
 if (component === 'desktop') {
  for (const pattern of [
   /os\.Getenv\(\s*"([A-Z][A-Z0-9_]*)"\s*\)/g,
   /getSavedVarsFileNameFromEnv\(\s*"([A-Z][A-Z0-9_]*)"\s*,/g
  ]) {
   for (const match of source.matchAll(pattern)) found.add(match[1]);
  }
 }
 for (const key of systemVariables) found.delete(key);
 return found;
}

test('every documented setting is still read by its own component', () => {
 for (const [name, {example, dir}] of Object.entries(components)) {
  const {keys} = readExample(example);
  assert.equal(new Set(keys).size, keys.length, `${example} repeats a key`);
  const source = readSources(dir);
  // Prefixed bot keys are assembled at runtime, so the catalog test below
  // covers those instead of a literal source search.
  const assembled = name === 'bot'
    ? new Set(configurationCatalog.filter(setting => setting.owner === 'bot').map(setting => setting.key))
    : new Set();
  for (const key of keys) {
   if (assembled.has(key)) continue;
   assert.ok(source.includes(key), `${example} documents ${key}, but no source reads it`);
  }
 }
});

test('every statically read setting is documented in that component example', () => {
 for (const [name, {example, dir}] of Object.entries(components)) {
  const documented = new Set(readExample(example).documentedKeys);
  for (const key of staticallyReadKeys(name, readSources(dir))) {
   assert.ok(documented.has(key), `${key} is read by ${name} source but missing from ${example}`);
  }
 }
});

test('every live-configurable setting exists in the example of its owning component', () => {
 const backend = new Set(readExample(components.backend.example).keys);
 const bot = new Set(readExample(components.bot.example).documentedKeys);
 for (const setting of configurationCatalog) {
  const documented = setting.owner === 'backend' ? backend : bot;
  assert.ok(documented.has(setting.key), `${setting.key} is configurable in GuildSync but missing from the ${setting.owner} example`);
 }
});

test('bot settings read through an environment spread are documented', () => {
 const {text} = readExample(components.bot.example);
 for (const key of botIndirectKeys) assert.match(text, new RegExp(`^${key}=`, 'm'), `${key} is read indirectly but missing from the bot example`);
});


test('each active setting states its control location or lifecycle immediately above the value',()=>{
 for(const {example} of Object.values(components)){
  const lines=readExample(example).text.split(/\r?\n/);
  for(let index=0;index<lines.length;index++)if(/^[A-Z][A-Z0-9_]*=/.test(lines[index]))assert.match(lines[index-1]||'',/^# Control: .+/,`${example}: ${lines[index].split('=')[0]} needs an ownership/override note`);
 }
});

test('administrator-owned highlight controls are documented without activating ignored bot environment keys',()=>{
 const {text,keys,documentedKeys}=readExample(components.bot.example);
 for(const key of uiOnlyBotKeys){assert.ok(!keys.includes(key),`${key} is UI-owned and ignored in the bot .env`);assert.ok(documentedKeys.includes(key));}
 assert.match(text,/Admin > Administrator Configuration > Community highlights/);
});

test('deployment, account migration, and live diagnostics ownership are explicit',()=>{
 const backend=readExample(components.backend.example).text,bot=readExample(components.bot.example).text,desktop=readExample(components.desktop.example).text;
 assert.match(backend,/Admin > Diagnostics Settings/);assert.match(backend,/Saved overrides survive restarts/);
 assert.match(bot,/backend.*diagnostics.*replace/is);assert.match(desktop,/Migration only/);assert.match(desktop,/account.*SavedVariables/is);
 for(const text of [backend,bot])assert.doesNotMatch(text,/Reports & Admin|no public\/live browser log stream/);
});


test('the inventory covers every tracked environment example in the repository',()=>{
 const tracked=execFileSync('git',['-C',repo,'ls-files','-z','--','**/.env.example'],{encoding:'utf8'}).split('\0').filter(Boolean).sort();
 assert.deepEqual(tracked,Object.values(components).map(component=>component.example).sort());
});
