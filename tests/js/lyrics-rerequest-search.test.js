'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'main.js'), 'utf8');

function functionBody(code, name) {
  const startMatch = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(code);
  assert.ok(startMatch, `function ${name} not found`);
  const signatureOpen = startMatch.index + startMatch[0].length - 1;
  let parenDepth = 0;
  let quote = '';
  let escaped = false;
  let signatureClose = -1;
  for (let i = signatureOpen; i < code.length; i++) {
    const ch = code[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '(') parenDepth++;
    if (ch === ')' && --parenDepth === 0) { signatureClose = i; break; }
  }
  assert.notEqual(signatureClose, -1, `function ${name} has an unterminated signature`);
  const open = code.indexOf('{', signatureClose + 1);
  assert.notEqual(open, -1, `function ${name} has no body`);

  let depth = 0;
  quote = '';
  let lineComment = false;
  let blockComment = false;
  escaped = false;
  for (let i = open; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') { blockComment = false; i++; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) return code.slice(open + 1, i);
  }
  assert.fail(`function ${name} has an unterminated body`);
}

test('all lyrics ID matching uses one Harmonia search independent of caller', () => {
  const resolver = functionBody(source, 'resolveNeteaseSongId');
  assert.doesNotMatch(resolver, /searchProvider/);
  assert.match(resolver, /api\.harmoniamusicplayer\.dpdns\.org\/search/);
  assert.match(resolver, /searchParams\.set\(['"]keywords['"]/);
  assert.match(resolver, /searchParams\.set\(['"]limit['"]/);
  assert.match(resolver, /searchParams\.set\(['"]type['"],\s*['"]1['"]\)/);
  assert.match(resolver, /queries\[0\]/);
  assert.match(resolver, /getNeteaseSearchResultItems\(data\)/);
  assert.doesNotMatch(resolver, /Promise\.allSettled\(queries\.map/);
  assert.doesNotMatch(resolver, /music-api\.gdstudio\.xyz/);
});

test('rerequest does not need to select a search provider', () => {
  const handler = functionBody(source, 'handleLyricsRerequest');
  const request = functionBody(source, 'requestLyricsOnlyForSong');
  assert.doesNotMatch(handler, /searchProvider/);
  assert.doesNotMatch(request, /searchProvider/);
});

test('Kugou result uses OriSongName before parsing FileName with artist hyphens', () => {
  const normalize = functionBody(source, 'normalizeKugouSearchResult');
  assert.match(normalize, /if\s*\(item\.OriSongName\)[\s\S]*?name\s*=\s*item\.OriSongName/);
  assert.match(normalize, /item\.Suffix/);
  assert.ok(normalize.indexOf('item.OriSongName') < normalize.indexOf('extractNameFromKugouFileName'));
});

test('lyrics ID matching returns the first API song even when a later title is a closer match', async () => {
  const functionNames = [
    'normalizeNeteaseSearchText', 'splitArtistCandidates', 'getNeteaseSearchResultItems',
    'getNeteaseCandidateId', 'getNeteaseCandidateArtistText', 'buildNeteaseSearchQueriesForSong',
    'resolveNeteaseSongId',
  ];
  const signatures = {
    normalizeNeteaseSearchText: 'value',
    splitArtistCandidates: 'artist',
    getNeteaseSearchResultItems: 'data',
    getNeteaseCandidateId: 'item',
    getNeteaseCandidateArtistText: 'item',
    buildNeteaseSearchQueriesForSong: 'song',
    resolveNeteaseSongId: 'song, options = {}',
  };
  const functions = functionNames.map(name => `${name === 'resolveNeteaseSongId' ? 'async ' : ''}function ${name}(${signatures[name]}) {${functionBody(source, name)}}`).join('\n');
  const context = {
    neteaseIdResolveCache: new Map(),
    getSongSource: () => 'kugou',
    wrappedFetch: async () => ({
      ok: true,
      json: async () => ({ result: { songs: [
        { id: 1896087128, name: 'We Don’t Talk About Bruno', artists: [{ name: 'Other artist' }] },
        { id: 1912588250, name: 'We Don\'t Talk About Bruno (From "Encanto"/Soundtrack Version)', artists: [{ name: 'Carolina Gaitán - La Gaita' }] },
      ] } }),
    }),
    console,
  };
  const resolver = new Function('context', `return async song => { with (context) { ${functions}; return await resolveNeteaseSongId(song, { forceSearch: true, bypassCache: true, count: 8 }); } };`)(context);
  const id = await resolver({
    source: 'kugou',
    name: 'We Don\'t Talk About Bruno (From "Encanto"/Soundtrack Version)',
    artist: 'Carolina Gaitán - La Gaita、Mauro Castillo、Adassa、Rhenzy Feliz、Diane Guerrero、Stephanie Beatriz、Encanto - Cast',
  });
  assert.equal(id, '1896087128');
});
