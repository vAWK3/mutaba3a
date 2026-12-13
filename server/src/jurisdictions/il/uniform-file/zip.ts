import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

/**
 * MUT-569 (D7): the download. `OPENFRMT/<vat>.<YY>/<MMDDhhmm>/INI.TXT` and `…/BKMVDATA.zip` holding `BKMVDATA.TXT`
 * (spec §2.2, §2.5 ד: BKMVDATA is archived in a common format), and `report.html`, the printable production summary and
 * documents report.
 *
 * MUT-875 (TD-323): streamed. INI and the report are small and written whole; BKMVDATA.TXT is deflated into the inner zip
 * as its chunks arrive, and the inner zip's bytes go into the outer zip as they come (STORE: already compressed). Memory is
 * one BKMVDATA chunk plus fflate's buffers, whatever the file's size. No ZIP64: the caps keep it far below.
 */
export const UNIFORM_FILE_MIME = 'application/zip';

export interface UniformFileZipParts {
  folder: string;
  ini: Uint8Array;
  bkmv(): AsyncIterable<Uint8Array>;
}

export async function* uniformFileZipStream(file: UniformFileZipParts, reportHtml: string): AsyncGenerator<Uint8Array, void, undefined> {
  const queue: Uint8Array[] = [];
  let failure: unknown = null;
  const outer = new Zip((error, chunk) => {
    if (error) failure = error;
    else queue.push(chunk);
  });
  const settle = function* (): Generator<Uint8Array> {
    if (failure) throw failure;
    while (queue.length > 0) yield queue.shift()!;
  };

  const ini = new ZipDeflate(`${file.folder}/INI.TXT`, { level: 6 });
  outer.add(ini);
  ini.push(file.ini, true);

  const bkmvZip = new ZipPassThrough(`${file.folder}/BKMVDATA.zip`);
  outer.add(bkmvZip);
  const inner = new Zip((error, chunk, final) => {
    if (error) failure = error;
    else bkmvZip.push(chunk, final);
  });
  const text = new ZipDeflate('BKMVDATA.TXT', { level: 6 });
  inner.add(text);
  yield* settle();
  try {
    for await (const chunk of file.bkmv()) {
      text.push(chunk);
      yield* settle();
    }
  } catch (error) {
    outer.terminate();
    inner.terminate();
    throw error;
  }
  text.push(new Uint8Array(0), true);
  inner.end();

  const report = new ZipDeflate('report.html', { level: 6 });
  outer.add(report);
  report.push(strToU8(reportHtml), true);
  outer.end();
  yield* settle();
}
