import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import {
  buildTraderSaleEmbed,
  buildTraderSaleFallbackEmbed,
  buildTraderInvoiceEmbed,
  buildTraderInvoiceFallbackEmbed,
  createTraderSendQueue,
  startTraderSaleNotifications
} from './trader-sale-notifications.js';
import { createCanvas } from '@napi-rs/canvas';
import {
  SOLD_COLUMN_W,
  defaultInvoiceHeadline,
  font,
  planReceiptPages,
  renderTraderInvoiceImages,
  shortSaleDate
} from './trader-invoice-image.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

const sale = {
  eventId: 501,
  guildName: 'Example Guild',
  world: 'EU Megaserver',
  seller: '@Seller',
  buyer: '@Buyer',
  itemName: 'Dreugh Wax',
  quantity: 10,
  price: 100000,
  unitPrice: 10000,
  tax: 7000,
  net: 93000,
  time: 1780000501
};

test('a sale DM is a short caption plus the math because the image carries the details', () => {
  const embed = buildTraderSaleEmbed(sale);

  assert.equal(embed.title, 'Trader sale receipt');
  assert.match(embed.description, /Congratulations/);
  assert.match(embed.description, /\*\*Example Guild\*\* Trader/);
  assert.match(embed.description, /10 × 10,000g = 100,000g − 7,000g tax = \*\*93,000g\*\* net profit/);
  assert.equal(embed.description.split('\n').length, 2, 'the caption is two lines');
  assert.equal(embed.fields, undefined, 'details live in the attached receipt, not the embed');
  assert.equal(embed.footer.text, 'Example Guild · EU Megaserver');
});

test('the sale fallback keeps every detail in the embed', () => {
  const embed = buildTraderSaleFallbackEmbed(sale);

  assert.match(embed.description, /10 × 10,000g = 100,000g − 7,000g tax = \*\*93,000g\*\* net profit/);
  assert.deepEqual(embed.fields.map((field) => field.name), [
    'Date', 'Transaction ID', 'Buyer', 'Item', 'Quantity', 'Price per unit', 'Tax', 'Net profit'
  ]);
  assert.equal(embed.fields[0].value, '<t:1780000501:f>');
  assert.equal(embed.fields[1].value, '#501');
  assert.equal(embed.fields[2].value, '@Buyer');
  assert.equal(embed.fields[5].value, '10,000g');
  assert.equal(embed.fields[7].value, '93,000g');
});

test('the combined fallback caption keeps the congratulations and the totals math', () => {
  const embed = buildTraderInvoiceEmbed([
    { ...sale, eventId: 3, buyer: '@BuyerB', itemName: 'Sword', quantity: 1, price: 1000, unitPrice: 1000, tax: 70, net: 930, time: 1780000300 },
    { ...sale, eventId: 1, buyer: '@BuyerA', itemName: 'Ruby', quantity: 2, price: 20000, unitPrice: 10000, tax: 1400, net: 18600, time: 1780000100 }
  ]);

  assert.match(embed.title, /Trader sales receipt/);
  assert.match(embed.description, /You made \*\*2\*\* sales on your \*\*Example Guild\*\* Trader/);
  assert.match(embed.description, /3 items across 2 sales: 21,000g − 1,470g tax = \*\*19,530g\*\* net profit/);
  assert.equal(embed.fields, undefined);
  assert.equal(embed.footer.text, 'Example Guild · EU Megaserver');
});

test('the invoice fallback groups items by buyer, then by sale time, with column totals', () => {
  const embed = buildTraderInvoiceFallbackEmbed([
    { ...sale, eventId: 3, buyer: '@BuyerB', itemName: 'Sword', quantity: 1, price: 1000, unitPrice: 1000, tax: 70, net: 930, time: 1780000300 },
    { ...sale, eventId: 1, buyer: '@BuyerA', itemName: 'Dreugh Wax', quantity: 2, price: 20000, unitPrice: 10000, tax: 1400, net: 18600, time: 1780000100 },
    { ...sale, eventId: 2, buyer: '@BuyerA', itemName: 'Ruby', quantity: 1, price: 5000, unitPrice: 5000, tax: 350, net: 4650, time: 1780000200 }
  ]);

  assert.match(embed.title, /Trader sales receipt/);
  assert.match(embed.description, /\*\*3\*\* sales on your \*\*Example Guild\*\* Trader/);

  const buyerA = embed.description.indexOf('**@BuyerA**');
  const buyerB = embed.description.indexOf('**@BuyerB**');
  assert.ok(buyerA >= 0 && buyerB > buyerA, 'buyers are grouped in name order');

  const wax = embed.description.indexOf('Dreugh Wax');
  const ruby = embed.description.indexOf('Ruby');
  assert.ok(wax >= 0 && ruby > wax, 'BuyerA items are ordered by sale time');
  assert.ok(embed.description.indexOf('Sword') > buyerB, 'BuyerB follows BuyerA');

  assert.match(embed.description, /2 × 10,000g = 20,000g − 1,400g tax = 18,600g net/);
  assert.ok(embed.fields.some((field) => field.name === 'Sales' && field.value === '3'));
  assert.ok(embed.fields.some((field) => field.name === 'Quantity' && field.value === '4'));
  assert.ok(embed.fields.some((field) => field.name === 'Gross' && field.value === '26,000g'));
  assert.ok(embed.fields.some((field) => field.name === 'Tax' && field.value === '1,820g'));
  assert.ok(embed.fields.some((field) => field.name === 'Net profit' && field.value === '24,180g'));
});

test('the invoice graphic renders as a PNG page for a sale or a short list', async () => {
  const [single] = await renderTraderInvoiceImages({ sales: [sale], kind: 'sale' });
  assert.deepEqual(Buffer.from(single.subarray(0, 4)), PNG_SIGNATURE);
  assert.ok(single.length > 2000, 'the PNG carries a real page');
  assert.equal(single.readUInt32BE(16), 1920, 'the receipt renders at 2x for the full-size view');

  const [captioned] = await renderTraderInvoiceImages({ sales: [sale], kind: 'sale', caption: 'Your sale of Dreugh Wax.' });
  assert.notDeepEqual(Buffer.from(captioned), Buffer.from(single), 'a custom caption replaces the congratulations line');

  const invoice = await renderTraderInvoiceImages({
    sales: [sale, { ...sale, eventId: 502, buyer: '@Other', time: 1780000600 }, { ...sale, eventId: 503, buyer: '@Third', time: 1780000700 }],
    kind: 'invoice'
  });
  assert.equal(invoice.length, 1, 'a short list still fits one page');
  assert.deepEqual(Buffer.from(invoice[0].subarray(0, 4)), PNG_SIGNATURE);
});

test('a long list continues on more pages instead of dropping sales', async () => {
  const many = Array.from({ length: 50 }, (_, index) => ({
    ...sale,
    eventId: 600 + index,
    buyer: `@Buyer${index % 7}`,
    itemName: index % 2 ? 'Blueprint: Driftwood Arrangement, Hanging' : 'Dreugh Wax',
    time: 1780000000 + index * 3600
  }));

  const pages = planReceiptPages(many);
  assert.ok(pages.length > 1, '50 sales need more than one graphic');

  const drawn = pages.flat().filter((row) => row.type === 'item').map((row) => row.sale.eventId);
  assert.equal(drawn.length, 50, 'every sale is drawn');
  assert.deepEqual(
    [...drawn].sort((a, b) => a - b),
    many.map((item) => item.eventId).sort((a, b) => a - b),
    'no sale is repeated or left out across the pages'
  );

  const images = await renderTraderInvoiceImages({ sales: many, kind: 'invoice' });
  assert.equal(images.length, pages.length, 'one image per planned page');
  for (const image of images) {
    assert.deepEqual(Buffer.from(image.subarray(0, 4)), PNG_SIGNATURE);
  }
});

test('the sold column fits the whole stamp, timezone included', () => {
  const ctx = createCanvas(8, 8).getContext('2d');
  ctx.font = font(500, 13);

  const stamps = [
    Date.UTC(2026, 8, 30, 16, 59) / 1000, // Sep 30, 12:59 PM EDT
    Date.UTC(2026, 11, 31, 22, 59) / 1000, // Dec 31, 5:59 PM EST
    Date.UTC(2026, 6, 1, 16, 0) / 1000 // Jul 1, 12:00 PM EDT
  ];

  for (const stamp of stamps) {
    const text = shortSaleDate(stamp);
    assert.match(text, / (EST|EDT)$/, `${text} keeps its timezone label`);
    assert.ok(ctx.measureText(text).width <= SOLD_COLUMN_W - 14, `${text} must not be clipped`);
  }
});

test('a list receipt says how many of the last sales it covers', () => {
  assert.equal(defaultInvoiceHeadline(50), 'Last 50 sales.');
  assert.equal(defaultInvoiceHeadline(1), 'Last 1 sale.');
  assert.equal(defaultInvoiceHeadline(0), 'Last 0 sales.');
});

test('the DM queue spaces sends out and pauses every fifth', async () => {
  const waits = [];
  const enqueue = createTraderSendQueue({ sleep: async (ms) => waits.push(ms), random: () => 0 });
  const sent = [];

  for (let index = 0; index < 7; index += 1) await enqueue(async () => sent.push(index));

  assert.deepEqual(sent, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(
    waits,
    [2000, 2000, 2000, 2000, 60000, 2000],
    'a gap between each DM, then a full pause after the fifth'
  );
});

test('the queue resets its batch after a long idle and survives a failed task', async () => {
  let clock = 0;
  const waits = [];
  const logs = [];
  const enqueue = createTraderSendQueue({
    sleep: async (ms) => waits.push(ms),
    random: () => 0,
    now: () => clock,
    log: (line) => logs.push(line)
  });

  for (let index = 0; index < 5; index += 1) await enqueue(async () => { clock += 10; });
  clock += 10 * 60 * 1000;

  const sent = [];
  await enqueue(async () => sent.push('after idle'));
  await enqueue(async () => { throw new Error('boom'); });
  await enqueue(async () => sent.push('after failure'));

  assert.deepEqual(waits, [2000, 2000, 2000, 2000, 2000, 2000], 'no 60-120s pause after an idle gap');
  assert.deepEqual(sent, ['after idle', 'after failure'], 'a failing DM does not stall the queue');
  assert.ok(logs.some((line) => line.includes('boom')));
});

test('a failed invoice render falls back to the details embed', async () => {
  const sent = [];
  const handlers = new Map();
  const socket = { on: (event, handler) => handlers.set(event, handler), off() {} };
  const client = { users: { async fetch() { return { async send(message) { sent.push(message); } }; } } };
  const logs = [];

  startTraderSaleNotifications(client, socket, (line) => logs.push(line), {
    renderInvoiceImage: () => { throw new Error('canvas unavailable'); },
    enqueue: (task) => task()
  });

  const handler = handlers.get('guildsync:trader-sale-notice');
  await handler({ discord_user_id: '42', kind: 'sale', sales: [sale] });
  await handler({ discord_user_id: '42', kind: 'invoice', sales: [sale, { ...sale, eventId: 502, buyer: '@Other' }] });

  assert.equal(sent.length, 2, 'both DMs still go out');

  const single = sent[0];
  assert.equal(single.files, undefined, 'nothing is attached when rendering failed');
  assert.equal(single.embeds[0].image, undefined);
  assert.ok(single.embeds[0].fields.some((field) => field.name === 'Transaction ID' && field.value === '#501'));
  assert.ok(single.embeds[0].fields.some((field) => field.name === 'Buyer' && field.value === '@Buyer'));
  assert.ok(single.embeds[0].fields.some((field) => field.name === 'Net profit' && field.value === '93,000g'));

  const invoice = sent[1];
  assert.equal(invoice.files, undefined);
  assert.ok(invoice.embeds[0].fields.some((field) => field.name === 'Sales' && field.value === '2'));
  assert.match(invoice.embeds[0].description, /@Other/, 'the buyer-grouped item list survives');
  assert.match(invoice.embeds[0].description, /Dreugh Wax/);

  assert.equal(logs.filter((line) => line.includes('canvas unavailable')).length, 2, 'each failure is logged');
});

test('a long receipt arrives as several pages in a single DM', async () => {
  const sent = [];
  const handlers = new Map();
  const socket = { on: (event, handler) => handlers.set(event, handler), off() {} };
  const client = { users: { async fetch() { return { async send(message) { sent.push(message); } }; } } };
  startTraderSaleNotifications(client, socket, () => {}, { enqueue: (task) => task() });

  const many = Array.from({ length: 50 }, (_, index) => ({
    ...sale,
    eventId: 700 + index,
    buyer: `@Buyer${index}`,
    time: 1780000000 + index
  }));
  await handlers.get('guildsync:trader-sale-notice')({ discord_user_id: '42', kind: 'invoice', sales: many });

  assert.equal(sent.length, 1, 'the pages travel together in one DM');
  assert.ok(sent[0].files.length > 1, 'a long list needs more than one page');
  assert.equal(sent[0].files[0].name, 'trader-sales-receipt-1.png');
  assert.equal(sent[0].files.at(-1).name, `trader-sales-receipt-${sent[0].files.length}.png`);
  assert.equal(sent[0].embeds, undefined);
});

test('a receipt DM says how fresh the data is, then the images', async () => {
  const sent = [];
  const handlers = new Map();
  const socket = { on: (event, handler) => handlers.set(event, handler), off() {} };
  const client = { users: { async fetch() { return { async send(message) { sent.push(message); } }; } } };
  startTraderSaleNotifications(client, socket, () => {}, { enqueue: (task) => task() });

  const handler = handlers.get('guildsync:trader-sale-notice');
  await handler({ discord_user_id: '42', kind: 'sale', sales: [sale], latest_entry_time: 1780000501 });
  await handler({ discord_user_id: '42', kind: 'sale', sales: [sale] });

  assert.match(
    sent[0].content,
    /^As of <t:\d+:f> — most recent GuildSync info at <t:1780000501:f>\.\n1 sale · 100,000g gross · 7,000g tax · 93,000g net$/
  );
  assert.equal(sent[0].files.length, 1, 'the receipt still follows the line');
  assert.equal(sent[0].embeds, undefined);

  assert.match(
    sent[1].content,
    /the GuildSync backend did not report when its trader data was last updated/,
    'a notice without the field is not called empty'
  );
});

test('a notice is acknowledged once its DM has been handled', async () => {
  const acks = [];
  const handlers = new Map();
  const socket = { on: (event, handler) => handlers.set(event, handler), off() {} };
  const client = { users: { async fetch() { return { async send() {} }; } } };
  startTraderSaleNotifications(client, socket, () => {}, { enqueue: (task) => task() });

  await handlers.get('guildsync:trader-sale-notice')(
    { discord_user_id: '42', kind: 'sale', sales: [sale] },
    () => acks.push('delivered')
  );
  assert.deepEqual(acks, ['delivered'], 'the backend can mark the notice delivered');

  const broken = new Map();
  startTraderSaleNotifications(
    { users: { async fetch() { throw new Error('DMs closed'); } } },
    { on: (event, handler) => broken.set(event, handler), off() {} },
    () => {},
    { enqueue: (task) => task() }
  );
  await broken.get('guildsync:trader-sale-notice')(
    { discord_user_id: '42', kind: 'sale', sales: [sale] },
    () => acks.push('attempted')
  );
  assert.deepEqual(acks, ['delivered', 'attempted'], 'an attempted send is acknowledged too, so it is not replayed forever');
});

test('a failed or successful DM is reported so /trader status can show it', async () => {
  const emitted = [];
  const handlers = new Map();
  const socket = {
    connected: true,
    on: (event, handler) => handlers.set(event, handler),
    off() {},
    emit(event, payload) { emitted.push({ event, payload }); }
  };
  const client = {
    users: {
      async fetch(id) {
        if (id === 'closed') throw new Error('DMs closed');
        return { async send() {} };
      }
    }
  };
  startTraderSaleNotifications(client, socket, () => {}, { enqueue: (task) => task() });

  const handler = handlers.get('guildsync:trader-sale-notice');
  await handler({ discord_user_id: '42', kind: 'sale', sales: [sale] });
  await handler({ discord_user_id: 'closed', kind: 'sale', sales: [sale] });

  assert.deepEqual(emitted, [
    { event: 'guildsync:trader-sales-subscription', payload: { discord_user_id: '42', action: 'dm-failed', failed: false } },
    { event: 'guildsync:trader-sales-subscription', payload: { discord_user_id: 'closed', action: 'dm-failed', failed: true } }
  ]);
});

test('the bot replays receipts the backend kept while it was offline', async () => {
  const sent = [];
  const emitted = [];
  const handlers = new Map();
  const socket = {
    connected: true,
    on: (event, handler) => handlers.set(event, handler),
    off() {},
    emit(event, payload) { emitted.push({ event, payload }); },
    timeout() {
      return {
        emit: (event, payload, callback) => callback(null, {
          ok: true,
          protocol: 2,
          notices: [{ discord_user_id: '42', kind: 'sale', sales: [sale], latest_entry_time: 1780000501, notice_ids: [7] }]
        })
      };
    }
  };
  const client = { users: { async fetch() { return { async send(message) { sent.push(message); } }; } } };
  startTraderSaleNotifications(client, socket, () => {}, { enqueue: (task) => task() });

  handlers.get('connect')();
  // The DM resolves before the delivered acknowledgement is emitted, so waiting only
  // for the send can assert in that gap and see no receipts at all.
  for (let wait = 0; wait < 50 && !emitted.some((item) => item.payload?.action === 'delivered'); wait += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  assert.equal(sent.length, 1, 'the kept receipt is sent when the bot comes back');
  assert.deepEqual(emitted, [
    { event: 'guildsync:trader-sales-subscription', payload: { discord_user_id: '42', action: 'dm-failed', failed: false } },
    { event: 'guildsync:trader-sales-subscription', payload: { action: 'delivered', ids: [7] } }
  ]);
});

test('the socket listener sends only the receipt image and deletes the temp file', async () => {
  const before = new Set(await fs.readdir(os.tmpdir()));
  const sent = [];
  const handlers = new Map();
  const socket = { on: (event, handler) => handlers.set(event, handler), off() {} };
  const client = {
    users: {
      async fetch(id) {
        if (id === 'broken') throw new Error('DMs closed');
        return { async send(message) { sent.push({ id, message }); } };
      }
    }
  };
  const logs = [];
  startTraderSaleNotifications(client, socket, (line) => logs.push(line), { enqueue: (task) => task() });

  const handler = handlers.get('guildsync:trader-sale-notice');
  await handler({ discord_user_id: '42', kind: 'sale', sales: [sale] });
  await handler({ discord_user_id: '42', kind: 'invoice', sales: [sale, { ...sale, eventId: 502, buyer: '@Other' }] });
  await handler({ discord_user_id: 'broken', kind: 'sale', sales: [sale] });
  await handler({ discord_user_id: '', kind: 'sale', sales: [] });

  assert.equal(sent.length, 2);

  for (const { message } of sent) {
    assert.equal(message.embeds, undefined, 'the DM is the receipt image and nothing else');
    assert.equal(message.files.length, 1);
    assert.equal(message.files[0].name, 'trader-sales-receipt.png');
    assert.equal(message.files[0].description, 'GuildSync trader sales receipt');
  }

  const leftovers = (await fs.readdir(os.tmpdir()))
    .filter((name) => name.startsWith('guildsync-trader-') && !before.has(name));
  assert.deepEqual(leftovers, [], 'rendered receipt files are deleted after sending');
  assert.ok(logs.some((line) => line.includes('DMs closed')));
});
