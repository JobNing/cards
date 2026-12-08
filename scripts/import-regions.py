"""Rebuild the pinned five-level region seed from upstream CSV files."""
import csv
import gzip
import io
import json
import pathlib
import urllib.request

COMMIT = 'c49d495b40ac73eb1a66f6eeae5f8fd10696f035'
ROOT = pathlib.Path(__file__).resolve().parents[1]
FILES = [('provinces', None), ('cities', 'provinceCode'), ('areas', 'cityCode'),
         ('streets', 'areaCode'), ('villages', 'streetCode')]


def main():
    records, counts = [], {}
    for level, (name, parent) in enumerate(FILES, 1):
        url = f'https://raw.githubusercontent.com/modood/Administrative-divisions-of-China/{COMMIT}/dist/{name}.csv'
        with urllib.request.urlopen(url, timeout=60) as response:
            rows = list(csv.DictReader(io.StringIO(response.read().decode('utf-8-sig'))))
        counts[name] = len(rows)
        records.extend(dict(code=r['code'], name=r['name'], parent=r[parent] if parent else '', level=level) for r in rows)
    codes = {r['code'] for r in records}
    assert len(codes) == len(records), 'Duplicate region codes'
    assert all(not r['parent'] or r['parent'] in codes for r in records), 'Missing parent regions'
    metadata = dict(source='https://github.com/modood/Administrative-divisions-of-China',
                    commit=COMMIT, dataYear=2023, counts=counts, total=len(records))
    output = ROOT / 'backend/regions'
    output.mkdir(exist_ok=True)
    with (output / 'regions.jsonl.gz').open('wb') as file:
        with gzip.GzipFile(filename='', fileobj=file, mode='wb', mtime=0, compresslevel=9) as compressed:
            for row in [metadata, *records]:
                compressed.write((json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n').encode())
    (output / 'source.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(metadata, ensure_ascii=False))


if __name__ == '__main__':
    main()
