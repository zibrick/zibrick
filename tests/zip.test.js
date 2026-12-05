import { describe, it, expect } from 'vitest';
import { readZip, writeZip, zipText, zipJson, isZip } from '../src/lib/zip.js';

// a deflated zip made by Python's zipfile (a.txt, sub/b.json)
const PY_ZIP = 'UEsDBBQAAAAIACtPhV3jUT2NCgAAABcAAAAFAAAAYS50eHTLSM3JyVfIQCcBUEsDBBQAAAAIACtPhV0V8DFQCgAAAAgAAAAKAAAAc3ViL2IuanNvbqtWqlCyMqzlAgBQSwECFAMUAAAACAArT4Vd41E9jQoAAAAXAAAABQAAAAAAAAAAAAAApIEAAAAAYS50eHRQSwECFAMUAAAACAArT4VdFfAxUAoAAAAIAAAACgAAAAAAAAAAAAAApIEtAAAAc3ViL2IuanNvblBLBQYAAAAAAgACAGsAAABfAAAAAAA=';

describe('zip', () => {
  it('reads deflated zips', async () => {
    const bytes = Uint8Array.from(atob(PY_ZIP), (c) => c.charCodeAt(0));
    expect(isZip(bytes)).toBe(true);
    const files = await readZip(bytes);
    expect(zipText(files, 'a.txt')).toBe('hello hello hello hello');
    expect(zipJson(files, 'sub/b.json')).toEqual({ x: 1 });
  });

  it('writes zips it (and others) can read, nested too', async () => {
    const inner = writeZip({ 'project.json': '{"a":"ü"}' });
    const outer = writeZip({ 'manifest.json': '{}', 'scratch.sb3': inner });
    const files = await readZip(outer);
    expect(zipJson(await readZip(files.get('scratch.sb3')), 'project.json')).toEqual({ a: 'ü' });
  });
});
