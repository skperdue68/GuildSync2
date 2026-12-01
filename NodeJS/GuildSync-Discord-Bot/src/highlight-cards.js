import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

// Cards are drawn rather than described: a themed banner carries the card name, the group
// emblem sits in the corner, and the ranking is painted underneath. The embed only supplies
// the colour bar and the footer, so the artwork and the Discord chrome line up.
export const CARD_WIDTH = 520;
export const BANNER_HEIGHT = 160;
const BODY = '#2b2d31';
const TITLE_COLOUR = '#f2e2b6';

const ASSETS = fileURLToPath(new URL('../assets/highlights/', import.meta.url));
const loaded = new Map();

// Artwork is read once per process; a digest and a slash command share the same images.
const artwork = file => {
  if (!loaded.has(file)) loaded.set(file, loadImage(path.join(ASSETS, file)));
  return loaded.get(file);
};

const roundedPath = (ctx, x, y, width, height, radius) => {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
};

// Fill the area with the image, cropping the overflow, so every banner reaches both edges.
const drawCover = (ctx, image, width, height) => {
  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  ctx.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
};

const wrapTitle = (ctx, text, maxWidth) => {
  const lines = [];
  let line = '';
  for (const word of String(text || '').split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
};

// Shorten with an ellipsis instead of letting a long name run under the value column.
const fit = (ctx, text, maxWidth) => {
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= maxWidth) return value;
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
};

/**
 * Paint one highlight card.
 * rows are `{ label, value }`; ranked cards are numbered and right-align their totals,
 * the overview card lists label/value pairs with no numbers.
 * Returns a JPEG buffer ready to attach.
 */
export async function renderHighlightCard({ title, subtitle, accent, banner, emblem, rows = [], numbered = true, sinceLabel = '' }) {
  // Tighten the rows on a long card, and keep the whole card inside the 400px box Discord
  // renders an embed image in, so the client never has to shrink it.
  const dense = rows.length > 7;
  let rowHeight = dense ? 21 : 25;
  let fontSize = dense ? 12.5 : 14;
  const paddingTop = dense ? 18 : 24;
  const bottom = 14;
  // The movement baseline line sits under the ranking; reserve room before shrinking rows.
  const footerHeight = sinceLabel ? 18 : 0;
  let height = Math.round(BANNER_HEIGHT + paddingTop + rows.length * rowHeight + bottom + footerHeight);
  if (height > 400) {
    rowHeight = (400 - BANNER_HEIGHT - paddingTop - bottom - footerHeight) / rows.length;
    fontSize = Math.min(fontSize, 12);
    height = 400;
  }
  const accentColour = typeof accent === 'number' ? `#${accent.toString(16).padStart(6, '0')}` : accent;

  const canvas = createCanvas(CARD_WIDTH, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BODY;
  ctx.fillRect(0, 0, CARD_WIDTH, height);

  // Banner: cropped to its strip so no artwork bleeds over the ranking.
  const bannerImage = await artwork(banner);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, CARD_WIDTH, BANNER_HEIGHT);
  ctx.clip();
  drawCover(ctx, bannerImage, CARD_WIDTH, BANNER_HEIGHT);
  ctx.restore();

  // Darken the left and the foot of the banner so the title reads over any artwork.
  const shade = ctx.createLinearGradient(0, 0, CARD_WIDTH * 0.82, 0);
  shade.addColorStop(0, 'rgba(9,11,18,0.94)');
  shade.addColorStop(0.6, 'rgba(9,11,18,0.6)');
  shade.addColorStop(1, 'rgba(9,11,18,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, CARD_WIDTH, BANNER_HEIGHT);
  const band = ctx.createLinearGradient(0, BANNER_HEIGHT * 0.2, 0, BANNER_HEIGHT);
  band.addColorStop(0, 'rgba(9,11,18,0)');
  band.addColorStop(1, 'rgba(9,11,18,0.9)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, CARD_WIDTH, BANNER_HEIGHT);

  // Card name, at the foot of the banner.
  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 21px "Palatino Linotype", Georgia, serif';
  ctx.fillStyle = TITLE_COLOUR;
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 10;
  const titleLines = wrapTitle(ctx, title, CARD_WIDTH - 150).slice(0, 2);
  const lastBaseline = BANNER_HEIGHT - (subtitle ? 32 : 16);
  titleLines.forEach((line, index) => {
    ctx.fillText(line, 18, lastBaseline - (titleLines.length - 1 - index) * 25);
  });
  ctx.shadowBlur = 0;

  if (subtitle) {
    ctx.font = 'italic 12px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = 'rgba(232,220,190,0.85)';
    ctx.fillText(fit(ctx, subtitle, CARD_WIDTH - 150), 18, BANNER_HEIGHT - 14);
  }

  // The group emblem stays in the upper-right corner, framed in the group colour.
  const emblemImage = await artwork(emblem);
  const size = 58;
  const emblemX = CARD_WIDTH - size - 16;
  const emblemY = 14;
  ctx.save();
  roundedPath(ctx, emblemX, emblemY, size, size, 8);
  ctx.clip();
  ctx.drawImage(emblemImage, emblemX, emblemY, size, size);
  ctx.restore();
  ctx.strokeStyle = accentColour;
  ctx.lineWidth = 1.5;
  roundedPath(ctx, emblemX + 0.75, emblemY + 0.75, size - 1.5, size - 1.5, 8);
  ctx.stroke();

  // The ranking.
  const edge = 18;
  const valueColumn = 14;
  rows.forEach((row, index) => {
    const centre = BANNER_HEIGHT + paddingTop + index * rowHeight + rowHeight / 2;
    ctx.textBaseline = 'middle';

    const value = String(row.value ?? '');
    ctx.font = `${fontSize}px "Segoe UI", Arial, sans-serif`;
    const valueWidth = value ? ctx.measureText(value).width : 0;
    if (value) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#c9ced6';
      ctx.fillText(value, CARD_WIDTH - edge, centre);
      ctx.textAlign = 'left';
    }

    const labelX = numbered ? 40 : edge;
    if (numbered) {
      ctx.font = `${fontSize}px "Segoe UI", Arial, sans-serif`;
      ctx.fillStyle = '#8f959e';
      ctx.fillText(`${index + 1}.`, edge, centre);
    }
    const movement = row.movement || null;
    const marker = movement
      ? movement.kind === 'new' ? 'NEW' : `${movement.kind === 'up' ? '▲' : '▼'}${movement.places || 1}`
      : '';
    const markerFont = `700 ${Math.max(9, fontSize - 4)}px "Segoe UI", Arial, sans-serif`;
    let markerWidth = 0;
    if (marker) {
      ctx.font = markerFont;
      markerWidth = ctx.measureText(marker).width;
    }
    const labelWidth = CARD_WIDTH - labelX - edge - (value ? valueWidth + valueColumn : 0)
      - (marker ? markerWidth + 6 : 0);
    const labelFont = `600 ${fontSize}px "Segoe UI", Arial, sans-serif`;
    ctx.font = labelFont;
    ctx.fillStyle = '#f2f3f5';
    const label = fit(ctx, row.label, labelWidth);
    ctx.fillText(label, labelX, centre);
    // Measure while the label font is still active; switching to markerFont first
    // would place the marker using the smaller bold width and overlap the label.
    const labelDisplayWidth = ctx.measureText(label).width;
    if (marker) {
      ctx.font = markerFont;
      ctx.fillStyle = movement.kind === 'new' ? '#f1c40f' : movement.kind === 'up' ? '#57f287' : '#ed4245';
      ctx.fillText(marker, labelX + labelDisplayWidth + 6, centre);
    }
  });

  if (sinceLabel) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'italic 10.5px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#9aa0a8';
    ctx.fillText(fit(ctx, `Since ${sinceLabel}`, CARD_WIDTH - edge * 2), edge, height - 5);
  }

  return canvas.encode('jpeg', 90);
}
