#!/usr/bin/env python3
"""Build helper for Sevens.

The app is split into files: index.html (page skeleton), css/styles.css, js/*.js and sounds/*.mp3.

  python3 tools/build.py                 -> refresh the ?v= version numbers in index.html
  python3 tools/build.py --single OUT    -> also write one self-contained page to OUT (for the Claude copy
                                            and the tests): styles and code inlined, voice clips embedded,
                                            and Firebase switched off so it uses the Claude shared database.
"""
import base64, hashlib, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
read = lambda p: open(os.path.join(ROOT, p), encoding='utf-8').read()

# ---- Version numbers: a short fingerprint of each file, so phones never mix old and new code ----
def stamp():
    idx = read('index.html')
    def bump(m):
        return f'{m.group(1)}{m.group(2)}?v={hashlib.sha1(read(m.group(2)).encode()).hexdigest()[:8]}"'
    new = re.sub(r'((?:src|href)=")((?:js|css)/[\w.-]+)\?v=\w*"', bump, idx)
    open(os.path.join(ROOT, 'index.html'), 'w', encoding='utf-8').write(new)
    return new

# ---- One-page build: inline the CSS and JS in the order index.html loads them ----
def single(idx):
    scripts = re.findall(r'<script src="(js/[\w.-]+)\?v=\w*"></script>', idx)
    js = '\n'.join(read(p).rstrip('\n') for p in scripts)
    # Firebase off: the Claude copy saves to its own shared database
    js, n = re.subn(r'const FIREBASE_CONFIG = [\s\S]*?;\n', 'const FIREBASE_CONFIG = null;\n', js, count=1)
    assert n == 1, 'FIREBASE_CONFIG not found'
    # Voice clips: embed the MP3s so the page needs no other files
    def embed(m):
        data = open(os.path.join(ROOT, m.group(2)), 'rb').read()
        return f'{m.group(1)}"data:audio/mpeg;base64,{base64.b64encode(data).decode()}"'
    js = re.sub(r'(const \w+_CLIP = )"(sounds/[\w.-]+\.mp3)"', embed, js)
    body = idx[idx.index('<body>'):]
    fonts = re.findall(r'<link rel="(?:preconnect|stylesheet)" href="https://fonts[^>]*>', body)
    return '\n'.join([
        '<title>Sevens Card Table</title>',
        '<meta name="claude:viewport-fit-sides" content="cover">',
        *fonts,
        '<style>', read('css/styles.css').rstrip('\n'), '</style>', '',
        '<div id="app"></div>', '<div id="chatbar" hidden></div>', '',
        '<script>', js, '</script>', ''])

if __name__ == '__main__':
    idx = stamp()
    if '--single' in sys.argv:
        out = sys.argv[sys.argv.index('--single') + 1]
        open(out, 'w', encoding='utf-8').write(single(idx))
        print('wrote', out)
    print('index.html version numbers updated')
