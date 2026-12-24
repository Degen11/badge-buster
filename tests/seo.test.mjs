// Crawls the site the way a bot without JavaScript would. Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const ORIGIN = 'https://badgebuster.app';
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const html = read('index.html');
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const tags = (name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? [];
const meta = (key) => {
  const found = tags('meta').filter((t) => attr(t, 'name') === key || attr(t, 'property') === key);
  assert.equal(found.length, 1, `expected exactly one ${key} tag`);
  return attr(found[0], 'content');
};
const canonical = () => tags('link').filter((t) => attr(t, 'rel') === 'canonical').map((t) => attr(t, 'href'));
const jsonLd = () => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const localFile = (url) => {
  const { pathname } = new URL(url, ORIGIN);
  return pathname === '/' ? 'index.html' : pathname.slice(1);
};

test('metadata is complete and on the live domain', () => {
  assert.deepEqual(canonical(), [`${ORIGIN}/`]);
  assert.equal(meta('og:url'), `${ORIGIN}/`);
  for (const key of ['og:image', 'twitter:image']) {
    assert.ok(meta(key).startsWith(`${ORIGIN}/`), key);
    assert.ok(existsSync(new URL(localFile(meta(key)), root)), key);
  }
  const title = html.match(/<title>(.*?)<\/title>/)[1];
  assert.ok(title.length >= 30 && title.length <= 65, `title is ${title.length} characters`);
  const description = meta('description');
  assert.ok(description.length >= 70 && description.length <= 160, `description is ${description.length} characters`);
  assert.ok(meta('og:image:alt'));
  assert.doesNotMatch(html, /noindex/i);
});

test('the retired vercel.app domain is gone everywhere', () => {
  for (const file of ['index.html', 'README.md', 'og-image.svg', 'robots.txt', 'sitemap.xml', 'llms.txt']) {
    assert.doesNotMatch(read(file), /badge-buster\.vercel\.app/, file);
  }
});

test('robots.txt allows crawling and names the sitemap', () => {
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: *\S/m);
  assert.match(robots, new RegExp(`^Sitemap: ${ORIGIN}/sitemap\\.xml$`, 'm'));
});

test('the sitemap lists exactly the canonical page', () => {
  const locs = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, canonical());
});

test('structured data resolves and agrees with the page and sitemap', () => {
  const graph = jsonLd()['@graph'];
  const ids = new Set(graph.map((node) => node['@id']));
  JSON.stringify(graph, (key, value) => {
    if (value?.['@id']) assert.ok(ids.has(value['@id']), `dangling reference ${value['@id']}`);
    return value;
  });
  const page = graph.find((node) => node['@type'] === 'WebPage');
  assert.equal(page.url, canonical()[0]);
  assert.equal(page.description, meta('description'));
  assert.ok(read('sitemap.xml').includes(`<lastmod>${page.dateModified}</lastmod>`));
  // It never shipped, so it must not claim to be installable software
  assert.ok(!graph.some((node) => /Application|Product/.test(node['@type'])));
});

test('content is readable without JavaScript or CSS', () => {
  const text = html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<head>[\s\S]*?<\/head>/g, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const phrase of ['Badge Buster', 'How to wipe every red dot', 'iOS and Android sandbox every app', 'Badge Buster will never ship']) {
    assert.ok(text.includes(phrase), phrase);
  }
  // Mock badge counts are decoration, so they stay out of the extracted text
  assert.ok(text.trim().startsWith('Badge Buster How to wipe every red dot off your home screen. Clear all 208 badges'), text.slice(0, 120));
  assert.equal(tags('h1').length, 1);
  assert.equal(tags('main').length, 1);
  assert.ok(tags('img').every((t) => attr(t, 'alt')));
});

test('llms.txt has a title, a summary and absolute links', () => {
  const llms = read('llms.txt');
  assert.match(llms, /^# Badge Buster\n\n> \S/);
  for (const [, url] of llms.matchAll(/\]\((.*?)\)/g)) assert.match(url, /^https:\/\//);
});
