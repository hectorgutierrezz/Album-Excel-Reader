#!/usr/bin/env python3
"""
Busca la portada de cada álbum de la Google Sheet y la guarda en data/covers.json.

La web lee ese JSON para mostrar las portadas sin tener que buscarlas cada vez.
Solo busca los álbumes que todavía no están en el fichero, así que las
correcciones hechas a mano se conservan.

Uso:
    python3 scripts/fetch_covers.py                 # añade los álbumes nuevos
    python3 scripts/fetch_covers.py --retry-missing # reintenta los que no se encontraron (null)
    python3 scripts/fetch_covers.py --refresh       # vuelve a buscarlos todos

Fuentes: Deezer (rápida) y, si no encuentra nada, iTunes Search API.
Solo usa la librería estándar de Python.
"""

import argparse
import difflib
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_JS = ROOT / 'js' / 'config.js'
DEFAULT_OUT = ROOT / 'data' / 'covers.json'
USER_AGENT = 'AlbumExcelReader-CoverFetcher/1.0'
COVER_SIZE = 600

# Same column aliases as js/music_library.js
TITLE_HEADERS = {'RECORDS', 'RECORD', 'TITLE', 'ALBUM'}
CREATOR_HEADERS = {'CREATOR', 'ARTIST', 'ARTISTS', 'ARTISTA', 'ARTISTAS'}

# Suffixes the stores add that are not in the sheet ("AM - EP", "Swimming (Deluxe)")
EDITION_WORDS = (
    'deluxe', 'remaster', 'remastered', 'edition', 'expanded', 'bonus', 'anniversary',
    'version', 'explicit', 'clean', 'special', 'collector', 'super', 'reissue', 'mono', 'stereo',
    'soundtrack', 'original', 'cast', 'recording', 'motion picture', 'score', 'ost'
)
EDITION_RE = re.compile(r'\b(' + '|'.join(EDITION_WORDS) + ')')
# Short names used in the sheet -> name used by the stores (lowercase keys)
ARTIST_ALIASES = {
    'idkhow': 'I DONT KNOW HOW BUT THEY FOUND ME',
}

VARIOUS_ARTISTS = {'various artists', 'various', 'varios artistas', 'va'}


# --- Keys and normalisation ----------------------------------------------------

def norm_key(value):
    """Must match CoverArt.normKey() in js/covers.js."""
    return ' '.join(str(value or '').split()).lower()


def record_key(creator, title):
    return f'{norm_key(creator)}|{norm_key(title)}'


def simplify(text):
    """Loose form used only to compare search results with the sheet."""
    s = unicodedata.normalize('NFKD', str(text or ''))
    s = ''.join(c for c in s if not unicodedata.combining(c)).lower()
    s = s.replace('&', ' and ').replace("'", '').replace('’', '')
    s = re.sub(r'\s+-\s+(ep|single)\s*$', '', s)
    # Drop "(Deluxe Edition)" / "[Remastered 2011]" style suffixes
    s = re.sub(r'[\(\[][^\)\]]*[\)\]]', lambda m: '' if EDITION_RE.search(m.group(0)) else m.group(0), s)
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    return ' '.join(s.split())


def similarity(a, b):
    a, b = simplify(a), simplify(b)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    ratio = difflib.SequenceMatcher(None, a, b).ratio()
    # "Dont Forget About Me, Demos" vs "Don't Forget About Me, Demos - EP" etc.
    if a in b or b in a:
        ratio = max(ratio, 0.85 * min(len(a), len(b)) / max(len(a), len(b)) + 0.15)
    return ratio


def pick_best(candidates, artist, title):
    """candidates: list of (artist_name, album_title, cover_url). Returns url or None."""
    best_url, best_score = None, 0.0
    various = artist is None
    for cand_artist, cand_title, url in candidates:
        if not url:
            continue
        a_sim = 1.0 if various else similarity(artist, cand_artist)
        t_sim = similarity(title, cand_title)
        # Without an artist to compare, only accept (almost) identical titles.
        if a_sim < 0.6 or t_sim < (0.9 if various else 0.7):
            continue
        score = t_sim * 0.65 + a_sim * 0.35
        if score > best_score:
            best_url, best_score = url, score
    return best_url


# --- HTTP ------------------------------------------------------------------------

def get_json(url, retries=3):
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT, 'Accept': 'application/json'})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as err:
            if err.code in (403, 429, 503) and attempt < retries - 1:
                wait = 30 * (attempt + 1)
                print(f'    HTTP {err.code}, esperando {wait}s...', file=sys.stderr)
                time.sleep(wait)
                continue
            raise
        except (urllib.error.URLError, TimeoutError):
            if attempt < retries - 1:
                time.sleep(5)
                continue
            raise
    return None


# --- Sources ---------------------------------------------------------------------

_last_deezer = 0.0


def search_deezer(artist, title):
    global _last_deezer
    if artist is None:
        queries = [f'album:"{title}"', title]
    else:
        queries = [
            f'artist:"{artist}" album:"{title}"',
            f'{artist} {title}',
        ]
    for q in queries:
        # Deezer allows 50 requests / 5 s; stay well below.
        wait = 0.15 - (time.time() - _last_deezer)
        if wait > 0:
            time.sleep(wait)
        _last_deezer = time.time()

        url = 'https://api.deezer.com/search/album?' + urllib.parse.urlencode({'q': q, 'limit': 15})
        data = get_json(url)
        if isinstance(data, dict) and data.get('error'):
            if data['error'].get('code') == 4:  # quota exceeded
                time.sleep(6)
                data = get_json(url)
            else:
                continue
        items = (data or {}).get('data') or []
        candidates = []
        for it in items:
            cover = it.get('cover_xl') or it.get('cover_big')
            if cover:
                cover = re.sub(r'/\d+x\d+-', f'/{COVER_SIZE}x{COVER_SIZE}-', cover)
            candidates.append(((it.get('artist') or {}).get('name', ''), it.get('title', ''), cover))
        found = pick_best(candidates, artist, title)
        if found:
            return found
    return None


_last_itunes = 0.0


def search_itunes(artist, title):
    global _last_itunes
    # iTunes allows ~20 requests per minute.
    wait = 3.2 - (time.time() - _last_itunes)
    if wait > 0:
        time.sleep(wait)
    _last_itunes = time.time()

    url = 'https://itunes.apple.com/search?' + urllib.parse.urlencode({
        'term': title if artist is None else f'{artist} {title}', 'entity': 'album', 'limit': 25
    })
    data = get_json(url)
    candidates = []
    for it in (data or {}).get('results') or []:
        art = it.get('artworkUrl100')
        if art:
            art = re.sub(r'/\d+x\d+bb\.(jpg|png|webp)$', f'/{COVER_SIZE}x{COVER_SIZE}bb.jpg', art)
        candidates.append((it.get('artistName', ''), it.get('collectionName', ''), art))
    return pick_best(candidates, artist, title)


def artist_candidates(creator):
    """'A; B', 'A, B', 'A & B' → ['A; B' as written, 'A', ...]; None means 'search by title only'."""
    creator = str(creator).strip()
    creator = ARTIST_ALIASES.get(creator.lower(), creator)
    parts = [p.strip() for p in re.split(r';|,|&| x | feat\.? | ft\.? ', creator) if p.strip()]
    names = [p for p in parts if p.lower() not in VARIOUS_ARTISTS]
    result = []
    for name in ([creator] if len(parts) > 1 else []) + names[:1]:
        if name.lower() not in VARIOUS_ARTISTS and name not in result:
            result.append(name)
    if not names or len(names) < len(parts):  # "Various Artists" involved
        result.append(None)
    return result or [None]


def find_cover(creator, title):
    for source in (search_deezer, search_itunes):
        for artist in artist_candidates(creator):
            try:
                url = source(artist, title)
            except Exception as err:  # network errors should not stop the whole run
                print(f'    {source.__name__}: {err}', file=sys.stderr)
                url = None
            if url:
                return url
    return None


# --- Sheet -----------------------------------------------------------------------

def read_proxy_url():
    text = CONFIG_JS.read_text(encoding='utf-8')
    match = re.search(r"driveProxyUrl\s*:\s*['\"]([^'\"]+)['\"]", text)
    if not match:
        sys.exit('No se encontró driveProxyUrl en js/config.js')
    return match.group(1)


def load_albums(proxy_url):
    payload = get_json(proxy_url)
    if not payload or not payload.get('ok'):
        sys.exit(f'El proxy de la Sheet devolvió un error: {payload and payload.get("error")}')
    rows = payload.get('rows') or []
    if len(rows) < 2:
        return []

    header = [str(c or '').strip().upper() for c in rows[0]]
    idx_title = next((i for i, h in enumerate(header) if h in TITLE_HEADERS), 0)
    idx_creator = next((i for i, h in enumerate(header) if h in CREATOR_HEADERS), 1)

    albums, seen = [], set()
    for row in rows[1:]:
        title = str(row[idx_title]).strip() if idx_title < len(row) and row[idx_title] is not None else ''
        creator = str(row[idx_creator]).strip() if idx_creator < len(row) and row[idx_creator] is not None else ''
        if not title or not creator:
            continue
        key = record_key(creator, title)
        if key in seen:
            continue
        seen.add(key)
        albums.append((key, creator, title))
    return albums


# --- Main ------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', type=Path, default=DEFAULT_OUT, help='fichero de salida (data/covers.json)')
    parser.add_argument('--proxy-url', help='URL del Apps Script (por defecto, la de js/config.js)')
    parser.add_argument('--retry-missing', action='store_true', help='reintentar los álbumes guardados como null')
    parser.add_argument('--refresh', action='store_true', help='volver a buscar todos los álbumes')
    parser.add_argument('--keep-stale', action='store_true', help='no borrar entradas de álbumes que ya no están en la Sheet')
    args = parser.parse_args()

    albums = load_albums(args.proxy_url or read_proxy_url())
    print(f'{len(albums)} álbumes en la Sheet')

    covers = {}
    if args.out.exists():
        covers = json.loads(args.out.read_text(encoding='utf-8'))

    todo = []
    for key, creator, title in albums:
        if args.refresh or key not in covers or (args.retry_missing and covers[key] is None):
            todo.append((key, creator, title))
    print(f'{len(todo)} por buscar')

    found = 0
    for n, (key, creator, title) in enumerate(todo, 1):
        url = find_cover(creator, title)
        covers[key] = url
        found += bool(url)
        print(f'[{n}/{len(todo)}] {"OK " if url else "-- "} {creator} — {title}')
        if n % 25 == 0:  # save progress in case the run is interrupted
            write_covers(args.out, covers)

    if not args.keep_stale:
        valid = {key for key, _, _ in albums}
        covers = {k: v for k, v in covers.items() if k in valid}

    write_covers(args.out, covers)
    missing = sum(1 for v in covers.values() if v is None)
    print(f'Encontradas {found}/{len(todo)} nuevas. Total: {len(covers) - missing} con portada, {missing} sin portada.')


def write_covers(path, covers):
    path.parent.mkdir(parents=True, exist_ok=True)
    ordered = dict(sorted(covers.items()))
    path.write_text(json.dumps(ordered, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
