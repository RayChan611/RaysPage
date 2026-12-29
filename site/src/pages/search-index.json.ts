import {
  compareContentNewestFirst,
  formatContentDate,
  getPublishedEssays,
  getPublishedNotes,
} from '../lib/content';
import { photoCount, photoSeries } from '../data/photos';
import { aboutLetter } from '../data/about';

export const prerender = true;

function plainText(value = '') {
  return value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!?\[([^\]]+)\]\([^\n)]+\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+\.\s+)/gm, '')
    .replace(/(?:\*\*|__|~~|`)/g, '')
    .replace(/&(?:rarr|mdash|middot|nbsp);/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .replace(/\s*READ NOTES\s*$/i, '')
    .trim();
}

export async function GET() {
  const [essays, notes] = await Promise.all([
    getPublishedEssays(),
    getPublishedNotes(),
  ]);

  essays.sort(compareContentNewestFirst);
  notes.sort(compareContentNewestFirst);

  const pages = [
    {
      type: 'page',
      title: 'Ray Chan',
      description: 'Ground-up rebuild · 产品、工程、交易与摄影。',
      href: '/index.html',
      meta: 'Home',
      keywords: ['home', '首页', 'Ray Chan'],
      featured: true,
    },
    {
      type: 'page',
      title: '关于我',
      description: aboutLetter.join(''),
      href: '/index.html#about',
      meta: 'About Me',
      keywords: ['关于', '自白'],
      featured: false,
    },
    {
      type: 'page',
      title: '联系我',
      description: '邮箱、微信与社交平台。',
      href: '/index.html#contact',
      meta: 'Get In Touch',
      keywords: ['联系方式', 'contact', 'email', 'wechat'],
      featured: false,
    },
    {
      type: 'page',
      title: '随笔',
      description: 'Soul-Searching · 自省、思考与随手记录。',
      href: '/essays.html',
      meta: `${essays.length} entries`,
      keywords: ['Soul-Searching', 'essays', 'writing', '思考', '文章'],
      featured: true,
    },
    {
      type: 'page',
      title: '读书笔记',
      description: '读过的书、留下的摘录与笔记。',
      href: '/notes.html',
      meta: `${notes.length} notes`,
      keywords: ['Reading Notes', 'notes', 'books', '读书', '摘录'],
      featured: true,
    },
    {
      type: 'page',
      title: '摄影',
      description: '光、时间与日常瞬间，按系列收录。',
      href: '/photos.html',
      meta: `${photoCount} frames`,
      keywords: ['photography', 'photos', '摄影', '照片'],
      featured: true,
    },
  ];

  const photoItems = photoSeries.map((series) => ({
    type: 'photo',
    title: series.nav,
    description: series.description,
    href: `/photos.html#series-${series.id}`,
    meta: `${series.photos.length} photos`,
    keywords: ['photography', '摄影', series.name, series.nameEn],
    featured: false,
  }));

  // 单张照片复用图库的描述与轻量图片，编号在各自系列内从 1 开始。
  const frames = photoSeries.flatMap((series) => series.photos.map((photo, index) => ({
    type: 'frame',
    title: photo.title,
    description: photo.alt,
    summary: photo.description,
    thumbnail: photo.small,
    href: `/photos.html#view-photo-${series.id}-${index + 1}`,
    meta: series.nav,
    keywords: [series.name, series.nameEn, '照片', '摄影'],
    featured: false,
  })));

  const essayItems = essays.map((entry, index) => ({
    type: 'essay',
    title: entry.data.title,
    description: plainText(entry.data.excerpt),
    summary: plainText(entry.data.description),
    content: plainText(entry.body),
    href: `/essay-${entry.id}.html`,
    meta: formatContentDate(entry.data.date),
    keywords: entry.data.tags,
    featured: index < 3,
  }));

  const noteItems = notes.map((entry) => ({
    type: 'note',
    title: entry.data.book || entry.data.title,
    description: plainText(entry.data.excerpt),
    summary: plainText(entry.data.description),
    author: plainText(entry.data.author),
    content: plainText(entry.body),
    href: entry.data.hasDetail === false
      ? `/notes.html#note-${entry.id}`
      : `/note-${entry.id}.html`,
    meta: formatContentDate(entry.data.date),
    keywords: [...entry.data.tags, ...(entry.data.detailTags || []), entry.data.detailTitle || ''],
    featured: false,
  }));

  return new Response(JSON.stringify([...pages, ...photoItems, ...essayItems, ...noteItems, ...frames]), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
